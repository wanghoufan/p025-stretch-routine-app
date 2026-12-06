# HANDOFF｜拉伸语音播报 App（暂停/恢复用，先读我）

> 历史全文（2026-09-19–2026-11-11）已归档：`docs/archive/HANDOFF-历史正文-2026-09-19至2026-11-11.md`。

## §0 常驻指针

- Captured at：2026-12-06 16:25
- PROJECT_PHASE：**DEVELOP**
- PLAN_VERSION：以 `docs/pm/PRODUCT_PLAN_V1.3.md` 为需求真源（V1.3，READINESS **91**，GATE **APPROVED**，DEV_BASELINE **V1.3**）
- CHANGE_REQUEST：**NONE**
- Stage ID：`stretch-app-v147-runner-music-row`
- 剩 P0：P0-5 native R004-R006 / R022-R034（FGS / Doze / Android 版本矩阵）待排期
- 架构与构建事实：`docs/architecture-facts.md`（§11 内置曲库与播放列表）
- 风险：`docs/risks.md`
- 踩坑真源：根 `经验一句话.md`（本项目惯例，等价于 agent.md）
- 断链提醒：根 `USER_MODEL_OVERRIDE.md` 是指向 000 治理仓库旧路径的软链，当前已断；读盘读不到时按缺失处理并提醒用户修链。
- 本轮实现落点：`src/features/runner/components/RunnerMusicControls.tsx`、`src/shared/i18n.ts`

### 恢复读盘（全体系唯一顺序）

1. `AGENTS.md`；2. `docs/roles/` 角色卡；3. 根 `USER_MODEL_OVERRIDE.md`；4. 本 HANDOFF；5. 根 `经验一句话.md`；6. 任务目标放最后。冲突才扩大读。

## §1 当前进展

- **原生 App 1.4.7(16)** 已覆盖安装 Note 12T Pro 与 OPPO（PLG110）；`dumpsys package` 回读两台均 `versionName=1.4.7` / `versionCode=16`。OPPO 全程只 `install -r`、未 `am start`、未占前台。
- **1.4.6 → 1.4.7 本轮改动**：运行页音乐行改回**一行**——靠短文案（`上首` / `下首`、`7 / 46`）＋内边距 8px、按键 38px，把 6 个控件总宽压到约 430px（可用 ~992px），OPPO 系统大字号也不再与「减」相撞。文案改在 `src/shared/i18n.ts`。
- **1.4.4–1.4.5 已交付**：46 首离线内置曲库（飞行模式可播）、原生播放列表 `loop:'all'`（播完自动下一首、末首回绕）、上一首/下一首、全局记忆 `musicLastTrackId`、首页与运行页紧凑化、控制行 `暂停/继续·上一个·重来·下一个`（转场置灰）、快速开始总开新场。
- **验证**：`npx tsc --noEmit` 通过；`npx jest` 63 套件 / **497 用例全绿**；真机 Note 12T Pro 截图核对单行音乐控件不重叠、右侧余约 400px。
- **PWA 未动**：仍为 2026-11-11 线上 HEAD `22f5dbc`、SW `stretch-pwa-v7`。

## §2 下一步

1. 数据迁移闭环：改用 SAF（`Directory.pickDirectoryAsync` + `createFile`）把备份写到「下载」，`adb pull` 取回后导入 OPPO；再回读 OPPO 流程数。
2. 版本登记：用户说「软件登记」时把 1.4.7(16) 登进 009 版本台账并重生成 `VERSION.md`，顺带补 1.4.2–1.4.6。
3. PWA 对齐 APK 新增（音乐、单侧添加、数据备份迁移）。
4. P0-5 native hardening 排期；治理门禁存量红清理。

## §3 未完成

- `VERSION.md` 仍停 1.4.1(10)（真值 1.4.7(16)），1.4.2–1.4.7 均未入 009 台账，生成器要求走「软件登记」口令，**待确认**。
- **数据迁移未闭环**：应用外部目录写入被判 `canWrite=false`，需改 SAF 导出后重打包。
- PWA 未对齐 APK 新增能力。
- P0-5 未开工；治理存量红未处理（两账 result 漂移 8 处、`docs/qa/产品验收追踪矩阵.md` 缺失、`PRODUCT_PLAN_V1.3` 缺「APP 基础能力声明」）。
- 内置曲库本体（`android/`）在 `.gitignore` 内不入库；重新 prebuild 会丢，靠源目录复原（见 `docs/risks.md` R11）。

## §4 红线

1. 所有 adb 命令必须带 `-s <serial>`；多台在线，不带会打错机器。
2. 功能验收只用用户当次点名的设备；OPPO/PLG110 默认只做静默推送。
3. 覆盖安装只用 `adb install -r`，禁 `uninstall` / `pm clear` / `-d` 降级。
4. commit / push 必须用户明确指令。
5. 出包必须让 `app.json` 与 `android/app/build.gradle` 两处 versionCode 一致（或先 prebuild），出包后 `dumpsys package` 回读版本。
6. 运行页新增常驻控件必须核对底部系统导航栏安全区，并用 `uiautomator` bounds 验收按钮可点。
7. 排查「没声音」顺：`tts_default_synth` → 录屏/投屏进程 → USB 线。
8. 设备序列号不进报告正文，用「设备序号 + 型号」指代。
9. 数据迁移只做增量合并：「导入备份」不得删除或覆盖本机已有流程/动作/示例。
10. 界面拥挤先压文案与尺寸，不要先改布局形态（拆行/拆页）——须先出图让用户确认。

## §5 三日流水

- **2026-12-06（1.4.7）**：音乐行回到单行，`上首/下首`＋`7 / 46`＋小尺寸，OPPO 大字号不再挤压；tsc + jest 497 全绿；静默推 Note 12T Pro 与 OPPO，两台回读 1.4.7/16。
- **2026-12-06（1.4.6）**：先做两行版修挤压，被判「丑、没让你分行」；当日被 1.4.7 取代。
- **2026-12-06（1.4.5）**：控制行 `暂停/继续·上一个·重来·下一个`，新增 `RESTART_STEP`（当前节从 0 秒重来、转场置灰）；真机验证重来 0:10→0:29。
- **2026-12-06（1.4.4）**：内置 46 首离线曲库、原生播放列表循环 + 上一首/下一首、全局记忆、首页与运行页紧凑化。
- **2026-12-03**：1.4.2 数据备份/迁移开发装机；导出成功但对外落地受阻，迁移未闭环。

## §6 接续提示词

先读本文件 §0–§6 与 `docs/architecture-facts.md` §11；下一步优先做数据迁移闭环（SAF 导出 → OPPO 导入），版本登记与 commit 等用户口令。
