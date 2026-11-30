# HANDOFF｜拉伸语音播报 App（暂停/恢复用，先读我）

> 历史全文（2026-09-19–2026-11-11）已归档：`docs/archive/HANDOFF-历史正文-2026-09-19至2026-11-11.md`。

## §0 常驻指针

- Captured at：2026-11-30 20:20
- PROJECT_PHASE：**DEVELOP**
- PLAN_VERSION：以 `docs/pm/PRODUCT_PLAN_V1.3.md` 为需求真源（V1.3，READINESS **91**，GATE **APPROVED**，DEV_BASELINE **V1.3**）
- CHANGE_REQUEST：**NONE**
- Stage ID：`stretch-app-v14-audio-sides`
- 剩 P0：P0-5 native R004-R006 / R022-R034（FGS / Doze / Android 版本矩阵）待排期
- 架构与构建事实：`docs/architecture-facts.md`
- 风险：`docs/risks.md`
- 踩坑真源：根 `经验一句话.md`（本项目惯例，等价于 agent.md）
- 断链提醒：根 `USER_MODEL_OVERRIDE.md` 是指向 000 治理仓库旧路径的软链，当前已断；恢复读盘读不到时按缺失处理并提醒用户修链。
- 本轮复盘结论：`docs/retrospective/2026-11-30-阶段复盘-1.4.1-背景音乐与分侧添加.md` + `经验一句话.md` 的 2026-11-30 条目 + `docs/risks.md` R1/R3/R4/R10

### 恢复读盘（全体系唯一顺序）

1. `AGENTS.md`；2. `docs/roles/` 角色卡；3. 根 `USER_MODEL_OVERRIDE.md`；4. 本 HANDOFF；5. 根 `经验一句话.md`；6. 任务目标放最后。冲突才扩大读。

## §1 当前进展

- **原生 App 1.4.1(10)** 已覆盖安装 Redmi Note 12T Pro（无线 adb），启动与流程运行正常；1.4.0 背景音乐与 1.4.1 分侧添加/运行页音乐控制/循环修复都在包内。
- **背景音乐**：内置 5 首 mp3（`assets/music/`），列表循环；播报时音量自动 ×0.25，结束恢复；音量 0–100%；运行页内可直接开关与调音量；支持导入 mp3 到沙盒并单曲删除；开启音乐时「倒计时背景音」不播放。
- **快速输入分侧**：`全身` / `单侧（左 + 右）` 两个添加按钮，单侧自动生成（左）（右）两步并配对，已带左右后缀不重复，多行按同一方式展开。
- **回归**：`npx tsc --noEmit` 通过；`npx jest` 60 套件 / 481 用例全绿；真机验证列表切歌（BBoom → Flowers）、暂停/继续、开关与音量、运行页底部按钮不被系统栏遮挡。
- **源码已入仓**：`1bffea3` 已推 main（含 1.3.4 阶段源码、离线语音资产、1.4.x 与阶段复盘）。
- **PWA 未动**：仍为 2026-11-11 线上 HEAD `22f5dbc`、SW `stretch-pwa-v7`。

## §2 下一步

1. 用户说「软件登记」时，把 1.4.1(10) 登记进版本台账，并纠正 `VERSION.md` 的旧路径。
2. 等用户明确指令后再 commit / push（本轮全部改动仍在工作区）。
3. PWA 是否对齐 APK 本轮新增（音乐、分侧添加）等用户拍板。
4. 「运行页可滚动」改动尚未在 Note 11 5G 小屏回归，需要时补一轮。

## §3 未完成

- 1.4.1 未登记版本台账；`VERSION.md` 仍为 1.3.4(8)、包路径仍是迁移前旧路径（该文件本轮未提交，保持现状等登记时一并纠正）。
- 已提交并推 main：`1bffea3`（2026-11-30，含 1.3.4 阶段源码、离线语音资产与 1.4.x）；仅 `.trae-html-share-packages/` 仍未跟踪（工具产物）。
- TASK-017 背景音试听按钮仍挂起；现有背景音乐上线后是否还需要，由用户定。
- P0-5 native hardening（R004 起）未开工，建议单开 Wave。
- 治理门禁存量红未处理（两账 result 漂移 8 处、`docs/qa/产品验收追踪矩阵.md` 缺失、`PRODUCT_PLAN_V1.3` 缺「APP 基础能力声明」），`node scripts/model/check-ledger.mjs docs/model` 可复现。

## §4 红线

1. 所有 adb 命令必须带 `-s <serial>`；多台在线，不带会打错机器。
2. 功能验收只用用户当次点名的设备；2026-11-30 起为 Redmi Note 12T Pro（无线），不再默认 Note 12 Pro。
3. 覆盖安装只用 `adb install -r`，禁 `uninstall` / `pm clear` / `-d` 降级。
4. commit / push 必须用户明确指令。
5. 出包必须让 `app.json` 与 `android/app/build.gradle` 两处 versionCode 一致（或先 prebuild），出包后 `dumpsys package` 回读版本。
6. 运行页新增常驻控件必须核对底部系统导航栏安全区，并用 `uiautomator` bounds 验收按钮可点。
7. 排查「没声音」顺：`tts_default_synth` → 录屏/投屏进程 → USB 线。
8. 设备序列号不进报告正文，用「设备序号 + 型号」指代。

## §5 三日流水

- **2026-11-30**：1.4.0 背景音乐（内置 5 首、列表循环、播报闪避、导入）→ 1.4.1（运行页音乐控制行、循环漏事件修复、快速输入全身/单侧）；真机（Note 12T Pro 无线）验证；阶段复盘。

## §6 接续提示词

先读本文件 §0–§6 与 `docs/architecture-facts.md`、`docs/risks.md`；1.4.1 已装机但未提交、未登记台账，按 §2 等我拍板。
