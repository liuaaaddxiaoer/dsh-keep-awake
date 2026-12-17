# 防休眠 (Keep awake)

在 DeepSeek Harness 的左侧栏加一个「防休眠」入口，右侧面板集中管理这台 Mac 的休眠行为：

1. **会话运行期间不休眠** —— 有会话在跑时自动保活，全部结束自动恢复。
2. **定时防休眠** —— 0.5/1/2/4/8 小时快捷选择，或自定义 0.1–12 小时。
3. **倒计时** —— 定时保活期间显示 `HH:MM:SS` 剩余时间与结束时刻。
4. **取消休眠** —— 立即杀掉保活进程、解除合盖设置、恢复系统睡眠。
5. **锁屏** —— 关闭显示器并立即锁屏。

此外还支持「合盖也不休眠」（`pmset -a disablesleep`，需要一次管理员授权）与「同时保持显示器常亮」。

## 实现方式

- 保活进程：`/usr/bin/caffeinate -dims -t 1800`，每 25 分钟自动续期；host 退出后最多 30 分钟自动失效，不会留下永久阻止休眠的孤儿进程。
- 合盖不休眠：`sudo -n pmset -a disablesleep 1`，无免密 sudo 时回落到 `osascript ... with administrator privileges` 授权弹窗。
- 锁屏：`pmset displaysleepnow`（新系统上 `CGSession -suspend` 已不存在）。
- 所有动作经 Host 侧 `/api/keep-awake/*` 路由执行，仅接受本机浏览器 owner 会话（loopback + Host/Origin/Sec-Fetch-Site 校验 + `connection.admit`）。

## 安装

```sh
dsh plugin --profile web add github:liuaaaddxiaoer/dsh-keep-awake
```

安装后重启 DeepSeek Harness。使用其他配置时，将 `web` 换成对应配置名。

卸载：`dsh plugin --profile web remove @liuaaaddxiaoer/dsh-keep-awake`。

## 限制

- 仅 macOS，面向本机同源浏览器访问 DSH Web，不支持远程代理。
- 合盖不休眠需要管理员权限；取消时若授权被拒绝，系统 `disablesleep` 可能仍为 1，面板会显示实际值供核对。
- 「会话运行期间不休眠」开关只保存在内存，重启后回到默认开启。
