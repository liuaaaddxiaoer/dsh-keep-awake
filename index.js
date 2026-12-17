/**
 * Host half: keeps this Mac awake while Sessions run or a timer is armed, and
 * answers the Keep-awake panel over one owner-only local HTTP route.
 *
 * The panel is a browser surface, so it cannot run `caffeinate` itself. Every
 * system action (caffeinate, pmset, lock) is performed here and reported back
 * as a plain JSON snapshot.
 */
import { execFile, spawn } from 'node:child_process'
import { isIP } from 'node:net'

export const inject = ['connection', 'webServer']

const ROOT = '/api/keep-awake/'
const MARK = 'x-dsh-keep-awake'
const PROXY_HEADER = /^(?:forwarded|via|x-real-ip|cf-connecting-ip|true-client-ip|x-forwarded(?:-.*)?)$/i
const MAX_BODY = 4096
const MAX_MINUTES = 12 * 60
const CAFFEINATE = '/usr/bin/caffeinate'
const PMSET = '/usr/bin/pmset'
const OSASCRIPT = '/usr/bin/osascript'
const SUDO = '/usr/bin/sudo'
// A bounded assertion lets an orphaned child expire on its own; the engine
// re-arms it before the bound is reached.
const ASSERTION_SECONDS = 1800
const REARM_MS = 25 * 60 * 1000
const SYSTEM_TTL_MS = 5000

function loopback(address) {
  if (typeof address !== 'string') return false
  const ip = address.replace(/^::ffff:/i, '')
  return ip === '::1' || (isIP(ip) === 4 && ip.startsWith('127.'))
}

function localBrowserRequest(req, origin) {
  const { headers, socket } = req
  if (!loopback(socket?.remoteAddress) || !loopback(socket?.localAddress)) return false
  const bound = new URL(origin)
  if (!loopback(bound.hostname.replace(/^\[|\]$/g, ''))) return false
  const host = headers.host
  const port = bound.port ? `:${bound.port}` : ''
  if (headers[MARK] !== '1' || Object.keys(headers).some(key => PROXY_HEADER.test(key))) return false
  return (host === bound.host || host === `localhost${port}`) &&
    headers.origin === `${bound.protocol}//${host}` && headers['sec-fetch-site'] === 'same-origin'
}

function run(file, args, { timeout = 15000 } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, maxBuffer: 65536, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({
        ok: error === null,
        code: typeof error?.code === 'number' ? error.code : 0,
        stdout: typeof stdout === 'string' ? stdout : '',
        stderr: typeof stderr === 'string' ? stderr : '',
        timedOut: error?.killed === true,
      })
    })
  })
}

async function readSleepDisabled() {
  const { ok, stdout } = await run(PMSET, ['-g'], { timeout: 8000 })
  if (!ok) return null
  const match = /SleepDisabled\s+(\d)/.exec(stdout)
  return match ? match[1] === '1' : null
}

/**
 * `disablesleep` is the only switch that survives a closed lid. It needs root,
 * so try the passwordless path first and fall back to the system authorisation
 * dialog the user is already used to.
 */
async function setSleepDisabled(on) {
  const value = on ? '1' : '0'
  const direct = await run(SUDO, ['-n', PMSET, '-a', 'disablesleep', value], { timeout: 8000 })
  if (direct.ok) return { ok: true, via: 'sudo' }
  const script = `do shell script "${PMSET} -a disablesleep ${value}" with administrator privileges`
  const elevated = await run(OSASCRIPT, ['-e', script], { timeout: 120000 })
  if (elevated.ok) return { ok: true, via: 'osascript' }
  const detail = elevated.stderr.trim()
  return {
    ok: false,
    canceled: /user cancell?ed|-128/i.test(detail),
    detail: detail || (elevated.timedOut ? 'authorization timed out' : 'authorization denied'),
  }
}

function actionError(code, message, status = 400) {
  const error = new Error(message)
  error.code = code
  error.status = status
  return error
}

function createEngine(ctx) {
  const running = new Set()
  const listeners = new Set()
  let watch = true
  let display = true
  let timerEnd = 0
  let timerMinutes = 0
  let clamshellWanted = false
  let clamshellApplied = false
  let systemDisabled = null
  let child = null
  let childFlags = ''
  let childSince = 0
  let lastError = ''
  let clamshellBusy = false
  let systemCheckedAt = 0
  let disposed = false

  const supported = process.platform === 'darwin'

  function emit() {
    for (const listener of listeners) {
      try { listener() } catch { /* observers must never break the engine */ }
    }
  }

  function activeReasons() {
    const reasons = []
    if (watch && running.size > 0) reasons.push('sessions')
    if (timerEnd > 0 && Date.now() < timerEnd) reasons.push('timer')
    return reasons
  }

  function stopChild() {
    const current = child
    child = null
    childFlags = ''
    childSince = 0
    if (!current) return
    try { current.kill('SIGTERM') } catch { /* already gone */ }
  }

  function startChild() {
    const flags = display ? '-dims' : '-ims'
    if (child && childFlags === flags) return
    stopChild()
    if (!supported) return
    try {
      const proc = spawn(CAFFEINATE, [flags, '-t', String(ASSERTION_SECONDS)], { stdio: 'ignore' })
      proc.on('error', () => {
        if (child !== proc) return
        child = null
        childFlags = ''
        lastError = 'caffeinate_failed'
        emit()
      })
      proc.on('exit', () => {
        if (child !== proc) return
        child = null
        childFlags = ''
        childSince = 0
        emit()
      })
      child = proc
      childFlags = flags
      childSince = Date.now()
    } catch {
      child = null
      childFlags = ''
      lastError = 'caffeinate_failed'
    }
  }

  function sync() {
    if (disposed) return
    if (activeReasons().length > 0) startChild()
    else stopChild()
  }

  function snapshot() {
    const now = Date.now()
    const reasons = activeReasons()
    return {
      now,
      platform: process.platform,
      supported,
      watch,
      display,
      runningSessions: running.size,
      reasons,
      active: reasons.length > 0,
      timer: timerEnd > 0
        ? { endsAt: timerEnd, minutes: timerMinutes, remainingMs: Math.max(0, timerEnd - now) }
        : null,
      assertion: child ? { pid: typeof child.pid === 'number' ? child.pid : null, since: childSince, flags: childFlags } : null,
      clamshell: { wanted: clamshellWanted, applied: clamshellApplied, system: systemDisabled },
      error: lastError,
    }
  }

  async function applyClamshell(wanted) {
    clamshellWanted = wanted
    if (wanted === clamshellApplied) {
      systemDisabled = await readSleepDisabled()
      return
    }
    if (clamshellBusy) throw actionError('busy', '正在等待系统授权，请稍候。', 409)
    clamshellBusy = true
    try {
      const result = await setSleepDisabled(wanted)
      if (!result.ok) {
        clamshellWanted = clamshellApplied
        systemDisabled = await readSleepDisabled()
        throw actionError(
          'clamshell_denied',
          result.canceled
            ? '已取消系统授权，合盖不休眠未生效。'
            : `未能修改系统电源设置（${result.detail}）。可在终端手动执行：sudo pmset -a disablesleep ${wanted ? 1 : 0}`,
          403,
        )
      }
      clamshellApplied = wanted
      systemDisabled = wanted
      lastError = ''
    } finally {
      clamshellBusy = false
    }
  }

  async function act(body) {    const action = typeof body?.action === 'string' ? body.action : ''
    if (action === 'watch') {
      watch = body.enabled === true
      sync()
      emit()
      return
    }
    if (action === 'start') {
      const minutes = Number(body.minutes)
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
        throw actionError('bad_minutes', '请填写 1 分钟到 12 小时之间的时长。')
      }
      display = body.display !== false
      if (body.clamshell === true) await applyClamshell(true)
      else if (clamshellApplied) await applyClamshell(false)
      timerMinutes = Math.round(minutes)
      timerEnd = Date.now() + timerMinutes * 60000
      lastError = ''
      sync()
      emit()
      return
    }
    if (action === 'stop') {
      timerEnd = 0
      timerMinutes = 0
      watch = false
      if (clamshellApplied) {
        try { await applyClamshell(false) } catch { /* keep the panel usable */ }
      }
      sync()
      emit()
      return
    }
    if (action === 'clamshell') {
      await applyClamshell(body.enabled === true)
      sync()
      emit()
      return
    }
    if (action === 'lock') {
      const result = await run(PMSET, ['displaysleepnow'], { timeout: 8000 })
      if (!result.ok) throw actionError('lock_failed', '未能锁定屏幕，请检查系统权限。', 502)
      return
    }
    if (action === 'refresh') {
      systemDisabled = await readSleepDisabled()
      emit()
      return
    }
    throw actionError('bad_action', '未知操作。')
  }

  const tick = setInterval(() => {
    if (disposed) return
    if (timerEnd > 0 && Date.now() >= timerEnd) {
      timerEnd = 0
      timerMinutes = 0
      sync()
      emit()
      return
    }
    if (child && childSince > 0 && Date.now() - childSince > REARM_MS) {
      stopChild()
      sync()
    }
  }, 1000)
  if (typeof tick.unref === 'function') tick.unref()

  function setRunning(id, active) {
    if (typeof id !== 'string' || id === '') return
    const before = running.size
    if (active) running.add(id)
    else if (!running.delete(id)) return
    if (running.size === before && active) return
    sync()
    emit()
  }

  function noteStatus(agent, status) {
    setRunning(agent?.id, status === 'running')
  }

  function forget(agent) {
    setRunning(agent?.id, false)
  }

  // `Agent` publishes only its id, so a freshly loaded Host starts with an empty
  // set; both status events below fill it as turns begin. An agent that was
  // already running before this plugin loaded is picked up on its next change.
  try {
    const agents = ctx.get('agents')
    for (const agent of agents?.list?.() ?? []) {
      if (agent?.status === 'running') setRunning(agent.id, true)
    }
  } catch { /* an older Host may not expose the registry */ }

  ctx.on('agent/status', payload => noteStatus(payload?.agent, payload?.status))
  ctx.on('agent/disposed', payload => forget(payload?.agent))
  ctx.on('api-session/status', (sessionId, active) => setRunning(sessionId, active === true))

  ctx.effect(() => () => {
    disposed = true
    clearInterval(tick)
    listeners.clear()
    stopChild()
  })

  return {
    snapshot,
    act,
    supported,
    refreshSystem: async () => {
      // The panel polls, so re-reading `pmset -g` on every poll would spawn a
      // process every couple of seconds for a value that rarely moves.
      if (Date.now() - systemCheckedAt < SYSTEM_TTL_MS) return
      systemCheckedAt = Date.now()
      systemDisabled = await readSleepDisabled()
    },
  }
}

function reply(res, status, body, headers = {}) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, {
    'Cache-Control': 'no-store, no-transform',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...headers,
  })
  res.end(body)
}

function fail(res, status, code, message) {
  reply(res, status, JSON.stringify({ code, message }))
}

async function readJson(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw actionError('too_large', '请求内容过大。', 413)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  let parsed
  try { parsed = JSON.parse(text) } catch { throw actionError('bad_json', '请求内容不是有效的 JSON。', 400) }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw actionError('bad_json', '请求内容必须是一个 JSON 对象。', 400)
  }
  return parsed
}

export function apply(ctx) {
  const engine = createEngine(ctx)

  function authorize(req, res) {
    if (!localBrowserRequest(req, ctx.webServer.getOrigin())) {
      fail(res, 403, 'local_only', '仅本机同源的 DSH 页面可以控制防休眠。')
      return false
    }
    const { peer, rejection } = ctx.connection.admit(req)
    if (rejection || !peer || peer !== ctx.connection.browserPeer || peer.principal?.kind !== 'owner' || peer.signal.aborted) {
      fail(res, rejection === 401 ? 401 : 403, 'browser_only', '请在已登录的本机 DSH 页面操作。')
      return false
    }
    return true
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROOT + 'state',
    async handler(req, res) {
      // A same-origin GET carries no `Origin`, so the browser surface polls with
      // POST to keep the same trust check on every request.
      if (req.method !== 'POST') return fail(res, 405, 'method', '请使用 POST。')
      if (!authorize(req, res)) return
      if (req.url !== ROOT + 'state') return fail(res, 400, 'unexpected_input', '请求不接受额外参数。')
      await engine.refreshSystem()
      return reply(res, 200, JSON.stringify(engine.snapshot()))
    },
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROOT + 'action',
    async handler(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'method', '请使用 POST。')
      if (!authorize(req, res)) return
      if (req.url !== ROOT + 'action') return fail(res, 400, 'unexpected_input', '请求不接受额外参数。')
      if (!engine.supported) return fail(res, 501, 'unsupported', '此功能仅支持 macOS。')
      let body
      try {
        body = await readJson(req)
        await engine.act(body)
      } catch (error) {
        if (res.destroyed) return
        if (typeof error?.status === 'number' && typeof error?.code === 'string') {
          return fail(res, error.status, error.code, error.message)
        }
        return fail(res, 500, 'system_error', '系统操作未完成，请重试。')
      }
      if (res.destroyed) return
      return reply(res, 200, JSON.stringify(engine.snapshot()))
    },
  }))
}
