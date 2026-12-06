# 架构与构建事实（architecture facts）

> 只放长期有效的事实，不放进展与待办。HANDOFF 只留指针。

## 1. 两套产物（同一产品，两条链）

| 产物 | 位置 | 说明 |
|---|---|---|
| 原生 APK | `android/app/build/outputs/apk/release/app-release.apk` | Expo SDK 57 + RN 0.86.3 + TS + 本地 SQLite + TTS；包名 `com.stretchroutine.v1`；当前 1.4.7(16)（2026-12-06） |
| PWA | `web/`（原生 ES Modules，无构建） | 部署到 GitHub Pages `wanghoufan/p025-stretch-cues-pwa`，线上 `https://wanghoufan.github.io/p025-stretch-cues-pwa/` |

- **两条链互不包含**：改 `web/` 不会进入 APK；改 `src/` 不会进入 PWA。判断「最新版」必须先确定说的是哪一条。
- `web/` 目前**未纳入 git 跟踪**（`?? web/`），PWA 改动只存在于工作区。

## 2. 原生 APK 构建链

- 本地真链 `~/android-toolchain/`（JDK 17 + Android SDK，android-36 / build-tools 35+36 / NDK 27.1.12297006）；出包前设 `JAVA_HOME`、`ANDROID_HOME`。
- **出包前必须 `npx expo prebuild --platform android` 再 gradle**：`android/` 已存在时 `expo run:android` 不重跑 prebuild，否则按旧 versionCode 打包，表现为「修复没生效」。
- `versionCode` 真源是 `app.json`；手改 `android/app/build.gradle` 会被 prebuild 覆盖。**不 prebuild 时**必须同时改 `app.json` 与 `android/app/build.gradle`，出包后用 `dumpsys package` 回读版本；本轮 1.4.1 即两处同改后直接 gradle 出包，版本正确。
- 产物按惯例拷成 `releases/stretch-routine-vX.Y.Z-local.apk`（`releases/` 被 git 忽略）。

## 3. 数据层（原生）

- SQLite 迁移 v4/v5：`training_types`、`session_history` / `session_history_steps` / `stats_anomaly_notice`。
- 归档算法内嵌状态机转移，`sum(明细) == 总计` 是构造保证；原子事务 + 幂等 + 封闭枚举分流。
- 统计口径 = 实际动作时间（不含暂停/转场），完成页与统计页同源。
- 流程级分类（一场混合流程整场算一类）。
- 首页分组真源 = `training_types` 表（表驱动），不再按 `category` 标签猜。

## 4. 过渡/休息规则（2026-11-10 按原版建模，PWA 已落地）

原版依据：`src/domain/routine/runnerTransitions.ts`、`runnerTime.ts`、`runnerMachine.ts`、`seeds.ts`。

- 非最后一步才有过渡；默认 5 秒；核心三步 45/30/20 秒。
- 过渡期用 TTS 播一次「下一个，X」（英文 `Next, X`），可跳过；+10 秒提示只在动作阶段触发。
- 统计不含过渡；总时长 = Σ动作 + Σ过渡（最后一步不加）。
- PWA 落点：`seed.js` 的 `restSec`（9 条流程 5/5/5/5/5/5/45/30/20，合计 3415s，与原版逐条差值 0）、`app.js` 的 `phase === 'rest'` 状态、`voice.js` 的 `step.clip` 覆盖；语音片段 `next-<clip>` 共 384 条。

## 5. PWA 结构

- `web/index.html` + `js/{app,seed,i18n,voice}.js` + `styles.css` + `sw.js` + `audio/` + `voice-samples/`。
- 存储：IndexedDB（routines / history / settings / meta）。
- Service Worker 预缓存：当前 `stretch-pwa-v7`；新增静态资源必须同步进 ASSETS 并升 cache 版本。
- 线上 PWA HEAD（2026-11-11）：`22f5dbc`。
- 语音：8 音色（zh: xiaoxiao/xiaoyi/yunxi/yunjian；en: aria/jenny/guy/andrew），由 `.local/gen_audio_edge.py` 用 edge-tts 生成。
- manifest 本地化：`manifest.webmanifest`（中文 `拉伸播报·pwa`）+ `manifest.en.webmanifest`（英文 `Stretch Cues`）；`index.html` 的 `link#manifest-link` 由 `app.js` 按界面语言切换，同时改 `apple-mobile-web-app-title` 与 `document.title`。

## 6. 部署

- 部署仓 `/tmp/p025-pwa` → GitHub Pages；rsync `web/` 时**必须 `--exclude '.git'`**。
- 线上核对：`manifest.en.webmanifest` HTTP 200、`sw.js` 版本号、`index.html` 含 `id="manifest-link"`。

## 7. 语音与 TTS 现状

- 12 Pro 上系统只有小米 mibrain 一个 TTS 引擎，合成**走网络**；联网时正常。
- 出厂 `tts_default_synth` 可能为空 → `expo-speech` 静默无声。排查任何「没声音」：先查 `tts_default_synth`，再杀录屏/投屏进程，再查 USB 线。
- 历史「Sherpa xiao_ya 初听通过」**不可商用**（BZNSYP Non-commercial）。
- 真离线需自带引擎（约 +55MB）且 AISHELL-3 授权有矛盾，用户已决定暂不处理。

## 8. 设备口径

- 2026-11-30 用户改口径：本轮真机验收用 **Redmi Note 12T Pro**（无线 adb，端口 5555）。
- 其余在线设备：Redmi Note 12 Pro、Redmi Note 11 5G；未点名不做功能验收。
- 所有 adb 命令必须带 `-s`（多设备在线）。
- HyperOS 装机：USB 安装确认框等倒计时走完再点「继续安装」。

## 9. 背景音乐与音量（2026-11-30）

- 内置歌曲：`assets/music/*.mp3`（5 首，约 18.5MB），由 `scripts/audio/generate-music-registry.mjs` 生成静态表 `src/services/music/builtinTracks.ts`（Metro 只认静态 require）。
- 播放：`MusicService` 按 `RunnerState` 起停；列表循环；单曲失败自动跳下一首；`expoAudioMusicPlayer` 用「`didJustFinish` + 每秒 currentTime/duration 看门狗」双判尾，下一首在 `setTimeout(0)` 启动，换源后 600ms 内忽略旧结束状态。
- 闪避：`TtsService.subscribeSpeaking` 在播报开始把音乐音量乘 0.25，结束恢复。
- 导入：`expo-document-picker` 选音频 → `expo-file-system` 复制到沙盒 `documents/music/` → 索引 `library.json`；不申请存储权限。
- 音量与开关：设置页「背景音乐」小节 + 运行页 `RunnerMusicControls` 一行内联控制；两者都写同一份全局设置。
- 优先级：背景音乐开启时「倒计时背景音」不播放（避免两层循环叠音）。
- 运行页：为容纳音乐控制行改为可滚动，主卡片留白收紧；新增常驻控件必须核对系统导航栏安全区。

## 10. 数据备份 / 迁移与 1.4.2 构建事实（2026-12-03）

- 快照格式：`format: stretch-routine-backup`、`version: 1`；内容 = 流程（含步骤快照）+ 动作 + `training_types` + `app_settings`；不导出 `session_history`（统计不参与迁移）。
- 导入语义：**只增不删**；先按 id `INSERT OR IGNORE`，再按名称去重（两台设备各自发过 `nextId`，示例流程名字相同但 id 不同，只按 id 会翻倍）；重复导入 0 新增。核心在 `src/services/backup/backupSnapshot.ts`（不依赖原生，可在 Node/Jest 直测）。
- 落盘：`documentDirectory/backups/stretch-backup-<时间戳>.json`，并把最新导出 uri 交给 `expo-sharing`（57.0.27）分享。
- **外部目录写入不可用**：`Android/data/<pkg>/files/backups` 用 `new File(external, name).create()` 会抛 `InvalidPermissionException`——expo-file-system 的 `FilePermissionService` 对非内部路径用 `File.canWrite()` 判定，文件尚不存在时恒为 false。要落地到「下载」必须走 SAF（`Directory.pickDirectoryAsync` + `createFile`，content:// 路径直接放行）。
- 迁移链路（可复用）：源机导出 → SAF/分享取回 JSON → `adb push` 到目标机 `/sdcard/Download/` → 目标机「设置 → 数据备份与迁移 → 导入备份 → 从文件中选择…」；`/sdcard/Android/data/<pkg>` 的 adb pull/push 可用（已在两台验证）。
- 分享面板实测可用目标：LocalSend（两台手机与 Mac 均已装）、闪电藤、百度网盘；LocalSend 在手机开 VPN 时发现不到 Mac。
- 构建：`android/gradle/wrapper` 指向 **gradle-9.3.1**（首次需联网下载，曾把构建卡死）；本机固定用 `~/android-toolchain/gradle-8.14.3/bin/gradle assembleRelease`。冷缓存约 28 分钟（先编 Gradle 插件 Kotlin，再打 1356 个资源）；旧 daemon 持锁会报 `buildLogic.lock` 超时，先 `gradle --stop` 再杀残留 daemon。
- 版本：1.4.2(11)，已覆盖安装 Note 12T Pro 与 OPPO（PLG110）。

## 11. 内置曲库、播放列表与运行页音乐行（1.4.4–1.4.7，2026-12-06）

- 曲库：`android/app/src/main/res/raw/music_track_000..045.mp3`（46 首，约 212MB，`noCompress+=['mp3']` Stored 不压缩）+ `assets/music/catalog.json`；`src/services/music/builtinTracks.ts` 由 `scripts/audio/add-music-folder.mjs` 自动生成，`uri='android.resource://com.stretchroutine.v1/raw/music_track_NNN'`，运行期不联网、飞行模式可播。
- 加歌：先按 AGENTS.md「踩坑｜内置歌曲先体检再导入」筛掉坏文件，再跑 `node scripts/audio/add-music-folder.mjs "<目录>"`（复制到 res/raw、写 catalog、重生成 registry），最后 `./gradlew clean assembleRelease`。APK 约 335MB，`clean` 全量约 2 分钟。
- 播放：`expo-audio@57.0.5` 的 `createAudioPlaylist({loop:'all', updateInterval:500})` → ExoPlayer REPEAT_MODE_ALL 负责自动下一首与末首回绕；`next()/previous()` 走原生队列。索引双通道（`trackChanged` + `playlistStatusUpdate.currentIndex`），但**不能只依赖事件**：`MusicService.skip()` 先本地推进索引并 emit（乐观更新），原生回调只作校正。
- 记忆：`app_settings.musicLastTrackId` 记「上次听到哪首」；`MusicService` 的 `persistReady` 保证首次 start（含冷启动自动恢复会话的 sync）只定位不写记忆，只有真实换歌才落库。
- 音乐行（1.4.7）：`RunnerMusicControls` 六件固定**单行**——`上首`｜`7 / 46`｜`下首`｜`减`｜`70%`｜`加`。宽度靠「短文案（i18n `runner.musicPrevious/Next/Position`）+ 内边距 8px + 音量键 38px」压到约 430px；OPPO（1080×2354、系统大字号）实测余量约 400px。**不要为挤而拆行**：拆行只改形态、不解决宽度。
- 状态机：运行页「重来」＝`RESTART_STEP`（`applyRestartStep`：先 `settleCurrentPhase` 结算已跑部分，再 `startStepPhase` 同索引重开），只在 `RUNNING_STEP/PAUSED_STEP` 生效，转场置灰；「快速开始」走 `replaceWith`（旧未完成场先归档再新建）。
