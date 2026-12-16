# v1.4.4–1.4.7 背景音乐 / 曲库 / 运行页控件 验收证据（2026-12-06 补记，2026-12-16 复盘落盘）

- 版本：1.4.7(16)；commit `7a64283`（1.4.4–1.4.7 合并提交）｜工作树 clean
- 范围：46 首离线内置曲库、原生播放列表循环、上一首/下一首、全局曲目记忆、首页紧凑化、运行页控制行（暂停/继续·上一个·重来·下一个）、运行页单行音乐行（上首 / N / 46 / 下首 · 减 / % / 加）
- 自动化：`npx tsc --noEmit` 无错；`npx jest` 63 套件 / 497 用例全绿（新增/改动：`domain/musicService.test.ts`、`integration/runnerControlsUi.test.tsx`、`integration/lastTrainingCard.test.tsx`、`integration/runnerMusicUi.test.tsx`、`repositories/backupSnapshot.test.ts`）
- 证据来源：会话内真机命令输出与截图（截图文件未入库，`/tmp` 临时产物已按复盘清理；结论留在本条与 `CHANGELOG.md` 1.4.4–1.4.7 条目）

## 真机验收（Redmi Note 12T Pro，1080×2460）

| # | 用例 | 结果 | 证据一句 |
|---|---|---|---|
| 1 | 切歌：下一首 / 上一首 | 过 | 第 1 首点上一首 → 第 46 首；第 46 首点下一首 → 第 1 首（列表循环）；切歌后序号与曲名即时刷新（乐观更新） |
| 2 | 冷启动全局记忆 | 过 | 听到第 3 首（FANTASTIC BABY）→ force-stop → 重开 → 快速开始仍第 3/46 首 |
| 3 | 重来（当前节从 0 秒） | 过 | 第 3/10 项剩余 0:10 时点「重来」→ 0:29，仍在同一步；转场态按钮置灰 |
| 4 | 快速开始＝总开新场 | 过 | 存在未完成场时点快速开始，旧场归档、新场从第 1 个动作开始 |
| 5 | 单行音乐行不挤压（1.4.7） | 过 | 1080×2460 截图：上首｜N / 46｜下首｜减｜80%｜加 同一行，右侧余约 400px |

## 未验证 / 未复验（如实标注）

- OPPO PLG110：1.4.7(16) 按用户要求**静默推送**（仅 `adb install -r` + `dumpsys package` 回读 1.4.7/16），**未启动应用、未目视复验单行布局** → 目视复验 `NOT_RUN`。
- 1.4.7 单行音乐行仅用 Note 12T Pro 截图确认；OPPO 系统大字号下的实际显示效果未跑 → `NOT_RUN`。
- 1.4.4–1.4.6 的历史整机验证记录未单独落盘（本轮补记如上）。

## 版本与安装回读（2026-12-15 复核）

- APK：`android/app/build/outputs/apk/release/app-release.apk`，构建 2026-12-06 16:13:09，334,925,676 字节，SHA-256 前 16 位 `2955f0bd3140f809`。
- Redmi Note 12T Pro（无线 adb `192.168.31.105:5555`）：已装 `versionCode=16` / `versionName=1.4.7`，`lastUpdateTime=2026-12-06 16:13:34` → 已是最新，未重推。
- OPPO PLG110：已装 1.4.7 / 16。
- 其它在线设备（Redmi Note 11T Pro+ 1.2.0、Redmi Note 11 5G 1.4.1、Redmi Note 12 Pro 1.4.1）：本轮未推送。