/**
 * Client half: a sidebar entry plus the Keep-awake panel it opens.
 *
 * Everything that touches the Mac (caffeinate, pmset, the lock screen) lives in
 * the Host half; this file only renders state and asks for actions over the
 * owner-only `/api/keep-awake/*` routes.
 */
window.__ModuleLoader__.load({
  id: '@liuaaaddxiaoer/dsh-keep-awake',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ns = 'keepAwake'
    const PANEL_SLOT = 'sidebar.panellist'
    const MAIN_SLOT = 'main'
    const ID = 'keep-awake'
    const BASE = '/api/keep-awake/'
    const MARK = 'X-DSH-Keep-Awake'

    const messages = {
      zh: {
        panelLabel: '防休眠',
        title: '防休眠',
        subtitle: '让这台 Mac 在长任务期间保持清醒，到点或手动恢复。',
        on: '保活中',
        off: '未保活',
        unsupported: '此功能仅支持 macOS。',
        sessionsTitle: '会话运行期间不休眠',
        sessionsDesc: '有会话在跑时自动阻止系统睡眠，全部结束后自动恢复。',
        sessionsRunning: '{n} 个会话正在运行',
        sessionsIdle: '当前没有运行中的会话',
        timerTitle: '定时防休眠',
        timerDesc: '在指定时长内阻止睡眠，倒计时结束后自动恢复。',
        timerRunning: '定时保活进行中',
        timerIdle: '未设置定时保活',
        hours: '小时',
        quick: '快捷时长',
        displayLabel: '同时保持显示器常亮',
        clamshellLabel: '合盖也不休眠',
        clamshellHint: '需要管理员授权，取消时会再次请求授权以恢复系统设置。',
        clamshellSystem: '系统当前 SleepDisabled = {v}',
        start: '开始保活',
        starting: '处理中…',
        stop: '取消休眠',
        stopping: '正在恢复…',
        lock: '锁屏',
        locking: '锁屏中…',
        remaining: '剩余时间',
        endsAt: '结束于 {time}',
        bySessions: '由运行中的会话保活',
        assertion: 'caffeinate 运行中（pid {pid}）',
        noAssertion: 'caffeinate 未运行',
        lockHint: '锁屏只关显示器；若系统设置为需要密码，屏幕会立即锁定。',
        failed: '操作失败，请重试。',
        invalidHours: '请输入 0.1 到 12 之间的小时数。',
      },
      en: {
        panelLabel: 'Keep awake',
        title: 'Keep awake',
        subtitle: 'Keep this Mac awake during long runs, then restore sleep on a timer or by hand.',
        on: 'Awake',
        off: 'Sleep allowed',
        unsupported: 'This feature requires macOS.',
        sessionsTitle: 'Stay awake while Sessions run',
        sessionsDesc: 'Blocks sleep while any Session is running and restores it once all are idle.',
        sessionsRunning: '{n} Session(s) running',
        sessionsIdle: 'No Session is running',
        timerTitle: 'Timed keep-awake',
        timerDesc: 'Blocks sleep for the chosen duration and restores it when the countdown ends.',
        timerRunning: 'Timed keep-awake is active',
        timerIdle: 'No timer armed',
        hours: 'hours',
        quick: 'Quick pick',
        displayLabel: 'Also keep the display on',
        clamshellLabel: 'Stay awake with the lid closed',
        clamshellHint: 'Needs administrator approval; turning it off asks again to restore the system setting.',
        clamshellSystem: 'System SleepDisabled = {v}',
        start: 'Start',
        starting: 'Working…',
        stop: 'Stop keeping awake',
        stopping: 'Restoring…',
        lock: 'Lock screen',
        locking: 'Locking…',
        remaining: 'Remaining',
        endsAt: 'Ends at {time}',
        bySessions: 'Held by running Sessions',
        assertion: 'caffeinate running (pid {pid})',
        noAssertion: 'caffeinate is not running',
        lockHint: 'Locking turns the display off; the screen locks at once when a password is required.',
        failed: 'The action failed. Try again.',
        invalidHours: 'Enter a number of hours between 0.1 and 12.',
      },
    }

    const css = `
      .dsh-ka {height:100%;overflow-y:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
      .dsh-ka-inner {max-width:680px;margin:0 auto;padding:28px 28px 56px;box-sizing:border-box}
      .dsh-ka-head {display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:22px}
      .dsh-ka-head h1 {margin:0 0 6px;font-size:19px;font-weight:600;letter-spacing:-.01em}
      .dsh-ka-sub {margin:0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-badge {flex:none;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
      .dsh-ka-badge[data-on="true"] {border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
      .dsh-ka-badge i {width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary);font-style:normal}
      .dsh-ka-badge[data-on="true"] i {background:var(--dsw-alias-state-success-primary)}
      .dsh-ka-card {border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:16px 16px 14px;margin-bottom:14px}
      .dsh-ka-row {display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
      .dsh-ka-title {font-size:14px;font-weight:600;line-height:1.4}
      .dsh-ka-desc {margin-top:4px;font-size:12.5px;line-height:1.55;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-hint {display:block;margin-top:8px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-switch {flex:none;position:relative;width:40px;height:24px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);cursor:pointer;padding:0;transition:background .15s ease,border-color .15s ease}
      .dsh-ka-switch span {position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);transition:transform .15s ease}
      .dsh-ka-switch[data-on="true"] {background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
      .dsh-ka-switch[data-on="true"] span {transform:translateX(16px);background:#fff;border-color:transparent}
      .dsh-ka-switch:disabled {opacity:.5;cursor:default}
      .dsh-ka-chips {display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
      .dsh-ka-chip {height:28px;padding:0 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer}
      .dsh-ka-chip[data-active="true"] {border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
      .dsh-ka-custom {display:flex;align-items:center;gap:8px;margin-top:12px;font-size:12.5px;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-input {width:88px;height:28px;padding:0 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px}
      .dsh-ka-input:focus-visible {outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
      .dsh-ka-opts {display:flex;flex-direction:column;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
      .dsh-ka-check {display:flex;align-items:flex-start;gap:8px;font-size:12.5px;line-height:1.5;cursor:pointer}
      .dsh-ka-check input {margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary)}
      .dsh-ka-count {margin-top:14px;padding:14px 16px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
      .dsh-ka-count-label {font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-count-value {margin-top:6px;font-size:30px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.02em;line-height:1.1}
      .dsh-ka-count-note {margin-top:6px;font-size:12px;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-actions {display:flex;flex-wrap:wrap;gap:10px;margin-top:6px}
      .dsh-ka-btn {height:34px;padding:0 16px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;font-weight:500;cursor:pointer}
      .dsh-ka-btn:hover:not(:disabled) {border-color:var(--dsw-alias-border-l2)}
      .dsh-ka-btn:focus-visible {outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
      .dsh-ka-btn:disabled {opacity:.55;cursor:default}
      .dsh-ka-btn[data-primary="true"] {background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:#fff}
      .dsh-ka-btn[data-danger="true"] {color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
      .dsh-ka-error {margin:12px 0 0;font-size:12.5px;line-height:1.5;color:var(--dsw-alias-state-error-primary)}
      .dsh-ka-foot {margin-top:18px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-icon {display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}
      .dsh-ka-icon[data-active="true"] {color:var(--dsw-alias-label-primary)}
    `

    function fill(template, values) {
      return String(template ?? '').replace(/\{(\w+)\}/g, (match, key) => (values && key in values ? String(values[key]) : match))
    }

    async function call(path, body) {
      const headers = { [MARK]: '1' }
      if (body) headers['Content-Type'] = 'application/json'
      const res = await fetch(BASE + path, {
        method: body ? 'POST' : 'GET',
        credentials: 'same-origin',
        mode: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers,
        body: body ? JSON.stringify(body) : undefined,
      })
      const text = await res.text()
      let data = null
      if (text) {
        try { data = JSON.parse(text) } catch { data = null }
      }
      if (!res.ok) {
        const error = new Error(data?.message ?? `HTTP ${res.status}`)
        error.code = data?.code ?? 'http'
        throw error
      }
      return data
    }

    function pad(value) {
      return String(value).padStart(2, '0')
    }

    function formatRemaining(ms) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const hours = Math.floor(total / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      const seconds = total % 60
      return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    }

    function formatClock(ms) {
      const date = new Date(ms)
      if (Number.isNaN(date.getTime())) return ''
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function Icon(props) {
      const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 20
      return h('span', { className: 'dsh-ka-icon', 'data-active': props?.active === true ? 'true' : 'false' },
        h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M4 9.5h10.5V15a3.5 3.5 0 0 1-3.5 3.5H7.5A3.5 3.5 0 0 1 4 15V9.5Z' }),
        h('path', { d: 'M14.5 10.5h2.25a2.25 2.25 0 0 1 0 4.5H14.5' }),
        h('path', { d: 'M7.5 3.2c0 1.1.9 1.5.9 2.6M11 2.8c0 1.3.9 1.7.9 3' })))
    }

    function Switch(props) {
      return h('button', {
        type: 'button',
        className: 'dsh-ka-switch',
        role: 'switch',
        'aria-checked': props.checked === true ? 'true' : 'false',
        'data-on': props.checked === true ? 'true' : 'false',
        disabled: props.disabled === true,
        title: props.title,
        onClick: props.onToggle,
      }, h('span', null))
    }

    function Panel() {
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [now, setNow] = React.useState(Date.now())
      const [hours, setHours] = React.useState('1')
      const [display, setDisplay] = React.useState(true)
      const [clamshell, setClamshell] = React.useState(false)

      React.useEffect(() => {
        let live = true
        function load() {
          call('state', {})
            .then((value) => { if (live && value) setState(value) })
            .catch((cause) => { if (live) setError(cause?.message ?? '') })
        }
        load()
        const id = setInterval(load, 3000)
        return () => { live = false; clearInterval(id) }
      }, [])

      React.useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(id)
      }, [])

      const t = React.useCallback((key, values) => fill(messages.zh?.[key] ?? messages.en?.[key] ?? key, values), [])

      async function run(label, body) {
        setBusy(label)
        setError('')
        try {
          const next = await call('action', body)
          if (next) setState(next)
        } catch (cause) {
          setError(cause?.message ?? t('failed'))
        } finally {
          setBusy('')
        }
      }

      if (state && state.supported === false) {
        return h('div', { className: 'dsh-ka' }, h('style', null, css),
          h('div', { className: 'dsh-ka-inner' },
            h('div', { className: 'dsh-ka-head' }, h('div', null,
              h('h1', null, t('title')),
              h('p', { className: 'dsh-ka-sub' }, t('unsupported'))))))
      }

      const timer = state?.timer ?? null
      const remaining = timer ? Math.max(0, timer.endsAt - now) : 0
      const runningSessions = typeof state?.runningSessions === 'number' ? state.runningSessions : 0
      const active = state?.active === true
      const watch = state?.watch !== false
      const busyLabel = busy

      function start() {
        const value = Number(hours)
        if (!Number.isFinite(value) || value < 0.1 || value > 12) {
          setError(t('invalidHours'))
          return
        }
        void run('start', { action: 'start', minutes: Math.round(value * 60), display, clamshell })
      }

      return h('div', { className: 'dsh-ka' },
        h('style', null, css),
        h('div', { className: 'dsh-ka-inner' },
          h('div', { className: 'dsh-ka-head' },
            h('div', null,
              h('h1', null, t('title')),
              h('p', { className: 'dsh-ka-sub' }, t('subtitle'))),
            h('span', { className: 'dsh-ka-badge', 'data-on': active ? 'true' : 'false' },
              h('i', null), active ? t('on') : t('off'))),

          h('section', { className: 'dsh-ka-card' },
            h('div', { className: 'dsh-ka-row' },
              h('div', null,
                h('div', { className: 'dsh-ka-title' }, t('sessionsTitle')),
                h('div', { className: 'dsh-ka-desc' }, t('sessionsDesc')),
                h('div', { className: 'dsh-ka-hint' },
                  runningSessions > 0 ? t('sessionsRunning', { n: runningSessions }) : t('sessionsIdle'))),
              h(Switch, {
                checked: watch,
                disabled: busyLabel !== '',
                title: t('sessionsTitle'),
                onToggle: () => void run('watch', { action: 'watch', enabled: !watch }),
              }))),

          h('section', { className: 'dsh-ka-card' },
            h('div', { className: 'dsh-ka-title' }, t('timerTitle')),
            h('div', { className: 'dsh-ka-desc' }, t('timerDesc')),
            h('div', { className: 'dsh-ka-chips' },
              [0.5, 1, 2, 4, 8].map(value => h('button', {
                key: `chip:${value}`,
                type: 'button',
                className: 'dsh-ka-chip',
                'data-active': String(Number(hours)) === String(value) ? 'true' : 'false',
                onClick: () => setHours(String(value)),
              }, `${value} ${t('hours')}`))),
            h('div', { className: 'dsh-ka-custom' },
              h('input', {
                className: 'dsh-ka-input',
                type: 'number',
                min: '0.1',
                max: '12',
                step: '0.5',
                value: hours,
                'aria-label': t('hours'),
                onChange: (event) => setHours(event.target.value),
              }),
              h('span', null, t('hours'))),
            h('div', { className: 'dsh-ka-opts' },
              h('label', { className: 'dsh-ka-check' },
                h('input', {
                  type: 'checkbox',
                  checked: display,
                  onChange: (event) => setDisplay(event.target.checked),
                }),
                h('span', null, t('displayLabel'))),
              h('label', { className: 'dsh-ka-check' },
                h('input', {
                  type: 'checkbox',
                  checked: clamshell,
                  onChange: (event) => setClamshell(event.target.checked),
                }),
                h('span', null,
                  t('clamshellLabel'),
                  h('span', { className: 'dsh-ka-hint' }, t('clamshellHint')),
                  h('span', { className: 'dsh-ka-hint' }, t('clamshellSystem', {
                    v: state?.clamshell?.system === null || state?.clamshell?.system === undefined
                      ? '?'
                      : (state.clamshell.system ? '1' : '0'),
                  }))))),

            timer
              ? h('div', { className: 'dsh-ka-count' },
                  h('div', { className: 'dsh-ka-count-label' }, t('remaining')),
                  h('div', { className: 'dsh-ka-count-value' }, formatRemaining(remaining)),
                  h('div', { className: 'dsh-ka-count-note' }, t('endsAt', { time: formatClock(timer.endsAt) })))
              : h('div', { className: 'dsh-ka-count' },
                  h('div', { className: 'dsh-ka-count-label' }, t('timerTitle')),
                  h('div', { className: 'dsh-ka-count-note' }, active ? t('bySessions') : t('timerIdle'))),

            h('div', { className: 'dsh-ka-actions' },
              h('button', {
                type: 'button',
                className: 'dsh-ka-btn',
                'data-primary': 'true',
                disabled: busyLabel !== '',
                onClick: start,
              }, busyLabel === 'start' ? t('starting') : t('start')))),

          h('section', { className: 'dsh-ka-card' },
            h('div', { className: 'dsh-ka-row' },
              h('div', null,
                h('div', { className: 'dsh-ka-title' }, t('stop')),
                h('div', { className: 'dsh-ka-desc' },
                  state?.assertion ? t('assertion', { pid: state.assertion.pid ?? '?' }) : t('noAssertion'))),
              h('div', { className: 'dsh-ka-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsh-ka-btn',
                  'data-danger': 'true',
                  disabled: busyLabel !== '',
                  onClick: () => void run('stop', { action: 'stop' }),
                }, busyLabel === 'stop' ? t('stopping') : t('stop')),
                h('button', {
                  type: 'button',
                  className: 'dsh-ka-btn',
                  disabled: busyLabel !== '',
                  onClick: () => void run('lock', { action: 'lock' }),
                }, busyLabel === 'lock' ? t('locking') : t('lock'))))),

          error ? h('p', { className: 'dsh-ka-error' }, error) : null,
          h('div', { className: 'dsh-ka-foot' }, t('lockHint'))))
    }

    return {
      inject: ['locale', 'slots'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, messages), 'keep-awake: locale')
        const t = ctx.locale.bind(ns)

        ctx.slots.inject(PANEL_SLOT, () => ctx.slots.register({
          name: PANEL_SLOT,
          id: ID,
          order: 30,
          locale: ns,
          label: () => t('panelLabel'),
        }, props => h(Icon, { key: ID, size: props?.size, active: props?.active })))

        ctx.slots.inject(MAIN_SLOT, () => ctx.slots.register({
          name: MAIN_SLOT,
          key: ID,
          locale: ns,
        }, () => h(Panel, { key: ID })))
      },
    }
  },
})
