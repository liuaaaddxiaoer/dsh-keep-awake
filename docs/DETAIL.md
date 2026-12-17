# 防休眠插件技术细节

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半：`caffeinate` 进程管理、`pmset` 读写、锁屏、`/api/keep-awake/*` 路由 |
| `client.js` | Client 半：侧栏图标 + 右侧面板 UI，轮询 state 并派发 action |
| `cordis.patch.yml` | bundle patch，插入 `keep-awake` 条目 |
| `locale/zh.json`、`locale/en.json` | 插件元信息（标题/描述/详情页） |

## Slot 注册

- 侧栏按钮：`sidebar.panellist`，`{ id: 'keep-awake', order: 30, locale: 'keepAwake', label: () => t('panelLabel') }`，组件收到 `{ size, active }`。
- 右侧面板：`main`，`{ key: 'keep-awake' }`。`main` 是 keyed slot，key 必须与侧栏 id 一致，点击侧栏条目时 layout 按该 key 选面板。

## HTTP 接口

两者都要求 owner 浏览器会话，否则返回 401/403。两者都用 `POST`：同源 `GET` 不携带 `Origin`，而信任检查依赖它。

### `POST /api/keep-awake/state`

请求体为空对象 `{}`。

```json
{
  "now": 1730000000000,
  "platform": "darwin",
  "supported": true,
  "watch": true,
  "display": true,
  "runningSessions": 1,
  "reasons": ["sessions"],
  "active": true,
  "timer": { "endsAt": 1730003600000, "minutes": 60, "remainingMs": 3600000 },
  "assertion": { "pid": 12345, "since": 1730000000000, "flags": "-dims" },
  "clamshell": { "wanted": false, "applied": false, "system": 1 },
  "error": null
}
```

### `POST /api/keep-awake/action`

```json
{ "action": "start", "minutes": 60, "display": true, "clamshell": false }
```

`action` 取值：`watch`（`{ enabled: boolean }`）、`start`、`stop`、`clamshell`（`{ enabled: boolean }`）、`lock`、`refresh`。返回体与 `state` 相同。

## 保活进程策略

- 每次 `startChild()` 启动 `caffeinate -dims -t 1800`（`-dims` = display+idle+disk+system；不勾选显示器常亮时为 `-ims`）。
- 25 分钟处主动重启子进程续期，形成「一直在跑」的观感，同时任何时刻 host 崩溃最多 30 分钟后系统自动恢复睡眠。
- 停止时 `SIGTERM` 子进程；host 卸载时 `ctx.on('dispose')` 同样清理。

## 会话感知

- 初始化：`ctx.get('agents').list()` 过滤 `status === 'running'`。
- 增量：监听 `agent/status`（idle⇄running）与 `agent/disposed` 维护 `running` Set。
- `watch` 开关为 true 且 `running.size > 0` 时，保活理由包含 `sessions`。

## 合盖不休眠

`disablesleep` 是 root-only 设置：

1. 先试 `sudo -n pmset -a disablesleep 1`（免密 sudo 场景）。
2. 失败则 `osascript -e 'do shell script "..." with administrator privileges'`，弹出系统授权框；用户取消时 stderr 含 `User canceled` 或退出码 `-128`，映射为 `cancelled` 错误。
3. `snapshot().clamshell.system` 始终回读 `pmset -g` 的真实值，面板据此显示，避免 UI 与实际不符。

## 已知边界

- 非 macOS 返回 `supported: false`，面板只显示说明。
- `pmset displaysleepnow` 只关显示器；是否立即要求密码取决于系统「需要密码」设置。
