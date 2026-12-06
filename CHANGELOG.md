# CHANGELOG

## 2026-12-06 ｜ 1.4.7 运行页音乐行回到单行（上首 / 7 / 46 / 下首 · 减 / % / 加）

- 改了什么
  - `RunnerMusicControls` 的六个控件回到**同一行**：`上首`｜`7 / 46`｜`下首`｜`减`｜`70%`｜`加`。
  - 缩短文案并压尺寸：`runner.musicPrevious` 上一首→`上首`、`runner.musicNext` 下一首→`下首`、`runner.musicPosition` 「第 {index} / {count} 首」→「{index} / {count}」；按钮内边距 12→8px、音量键 44→38px、百分比最小宽 40→34。
  - 撤回 1.4.6(15) 的两行版（上一行切歌、下一行音量），该版当日即被本版取代。
- 为什么：OPPO PLG110（1080×2354、系统大字号）上六个控件挤一行时「下一首」压住「减」；两行版虽不挤但改动形态、被判丑。拥挤的成因是单件宽度之和超出可用宽度，压文案与尺寸即可单行解决（总宽 ~950→~430px，可用 ~992px）。
- 影响谁：运行页背景音乐区域；文案在中文/英文两套 i18n 同步（英文 `Previous`/`Next` 保留）。
- 怎么验：`npx tsc --noEmit` 通过；`npx jest` 63 套件 / 497 用例全绿（`runnerMusicUi.test.tsx` 断言随新文案更新）；真机 Note 12T Pro 截图核对单行不重叠、右侧余约 400px；Note 12T Pro 与 OPPO 均静默 `install -r`，`dumpsys package` 回读 `1.4.7` / `16`。

## 2026-12-06 ｜ 1.4.5 运行页控制行：删「+10 秒」、加「重来」、「跳过」改「下一个」

- 改了什么
  - `RunnerControls` 四键一排：`暂停 / 继续`、`上一个`、`重来`、`下一个`；原来占位的「+10 秒」删除（加时能力仍在状态机内部，只是不再暴露按钮）。
  - 「跳过」改名「下一个」，行为不变（立刻结束本动作进入下一节）。
  - 新增 `RESTART_STEP` 控制（`runnerMachine.applyRestartStep`）：「重来」把**当前这一节**从 0 秒重新计时、按该动作原时长重来，不换动作、不跳步、不改存档时长；已跑过的那段先结算进统计账本（对账口径同「上一个」）。转场阶段按钮置灰。
- 为什么：`上一个` 与 `+10 秒` 相邻时，用户会误判成两个"换动作"的键；接电话错过半节时需要一键重做当前动作。
- 影响谁：运行页控制行与训练计时。
- 怎么验：`npx tsc --noEmit`、`npx jest`（63 套件 / 497 用例全绿，新增重来两条用例）；真机 Redmi Note 12T Pro：第 3 个动作剩余 0:10 时点「重来」→ 回到 0:29（从 0 起算，仍在第 3 个动作）。

本文件为项目变更说明正典：每次改动并交付后追加一条（改了什么 / 为什么 / 影响谁 / 怎么验）。

## 2026-12-06 ｜ 1.4.4 内置 46 首离线曲库 + 全局记住「上次听到哪首」+ 首页/运行页紧凑化

- 改了什么
  - 背景音乐改用 `expo-audio` 原生播放列表（`createAudioPlaylist(loop:'all')`，ExoPlayer REPEAT_MODE_ALL）：一首播完自动下一首、末首自动回到第一首；新增《上一首》《下一首》两个按钮，点一下立即换歌（UI 立刻更新，不再等原生回调）。
  - 内置曲库：`scripts/audio/add-music-folder.mjs` 把 46 首（212MB）打进 `android/app/src/main/res/raw`，运行完全离线（飞行模式可用），以后加歌复用同一脚本。
  - 全局记忆：`app_settings.musicLastTrackId` 记住「上次听到哪首」，下次任何训练从该首开头续播；首次装载不写记忆，避免冷启动把记忆覆盖成第 1 首。
  - 首页紧凑化：去掉「我的流程」大标题，顶部一行四个小按钮（新建流程/历史统计/动作库/设置）；流程卡横排「图标 + 名称 + N 个动作 · 时长 + 开始/详情」；运行页四个小控制键同一排、「结束流程」收窄居中。
- 为什么：用户要求「播完不停、能切歌、下次接着听」，并要在离线状态可用；首页按钮太大、一屏看不到内容。
- 影响谁：所有用户的首页、运行页与背景音乐。
- 怎么验：`npx tsc --noEmit`、`npx jest`（63 套件 / 495 用例全绿）；真机 Redmi Note 12T Pro 实测：下一首/上一首切换正常、第 1 首点上一首 → 第 46 首、第 46 首点下一首 → 第 1 首（列表循环）、冷启动后快速开始仍从第 3 首起播（全局记忆）。

## 2026-11-30 ｜ 1.4.1 快速输入「全身 / 单侧」+ 拉伸页内音乐控制 + 列表循环修复

- 改了什么
  - `BatchActionInput` 由单个「添加到流程」改成两个按钮：`全身` 与 `单侧（左 + 右）`；输入名后点哪个就按哪种方式加入。
  - 新增 `buildDraftsForAdd` / `stripSideSuffix`（`parseBatchActions.ts`）：单侧把一个名字展开成 `（左）`+`（右）` 两步，共用 `pairGroupId`，时长/过渡各取流程默认值，朗读自动为「左侧…」「右侧…」。
  - 已手打 `（左）/(右)/左侧/右侧` 后缀时自动去重，不会出现「肩部拉伸（左）（左）」；`左腿拉伸` 这类名字保持原样。
  - 多行粘贴时每一行都按所选方式展开；`batch-add` 仍是全身按钮，新增 `batch-add-sided` 单侧按钮。
  - 拉伸运行页新增「背景音乐」控制行（`RunnerMusicControls`）：可直接开关音乐、用 减/加 调音量，不必退出当前流程；改动写入全局设置。
  - 运行页改为可滚动并把主卡片上下留白收紧，避免在小屏（Note 12T Pro + 三键导航）上「结束流程」被系统栏盖住。
  - 修复背景音乐只放一首就停：播放器改为「`didJustFinish` + 每秒 currentTime/duration 看门狗」双重判尾，并在 `setTimeout(0)` 中启动下一首，避免在原生回调里重入换源；同时对换源瞬间的旧状态加了 600ms 防误判。
- 为什么
  - 以前分左右的动作要在快速输入里手打「左边 / 右边」；音乐音量只能去设置页调；歌曲自然结束时存在漏事件导致列表不继续。
- 影响谁
  - 新建/编辑流程的快速输入区、拉伸运行页；动作库添加逻辑不变（仍按动作自身的单侧/左右配对设置）。
- 怎么验
  - `npx tsc --noEmit`、`npx jest`（60 套件 / 481 用例全绿，新增分侧与去重用例）。
  - 真机：新建流程 → 输入「肩部拉伸」→ 点「单侧（左 + 右）」→ 列表出现两步，朗读分别显示左侧/右侧；保存后重新打开仍是两步且配对。
  - 真机：拉伸中直接开关音乐、调音量立即生效；一首歌自然结束后自动切到下一首（媒体会话 position 归零后继续递增）。

## 2026-11-30 ｜ 1.4.0 背景音乐（列表循环 + 播报闪避 + 音量/导入）

- 改了什么
  - 内置 5 首 mp3（`assets/music/`，约 18.5 MB）：`BBoom BBoom`、`Flowers`、`Peeping Tom`、`Time x After Hour`、`Toxic`；由 `scripts/audio/generate-music-registry.mjs` 生成静态表 `src/services/music/builtinTracks.ts`（Metro 只能解析静态 require）。
  - 新增 `src/services/music/`：`MusicService`（按 RunnerState 起停、列表循环、单曲失败自动跳过）、`expoAudioMusicPlayer`（expo-audio 适配）、`musicLibraryRepository`（导入歌曲复制到应用沙盒 `documents/music/` 并写 `library.json` 索引）。
  - 语音闪避：`TtsService` 新增 `subscribeSpeaking`，播报开始把音乐音量乘 0.25，播报结束立即恢复。
  - 设置新增：背景音乐开关（默认开）、音乐音量（默认 50%，0–100%）、播报音量（0–100%）；语音与音乐音量都作用到离线 mp3 与系统 TTS。
  - 设置新增「导入音乐」：系统文件选择器多选 mp3，导入后永久内置、可单曲删除；开启背景音乐时「倒计时背景音」自动不播放，避免两层循环叠音。
  - 新增依赖 `expo-file-system`、`expo-document-picker`；版本 1.3.4(8) → 1.4.0(9)。
- 为什么
  - 用户要求在拉伸过程中播放手机里的 mp3，播报时压低音乐、播报结束恢复，并支持后续继续导入。
- 影响谁
  - 所有 Android 装机用户；设置页新增一节，原有倒计时背景音在音乐开启时静默。
- 怎么验
  - `npx tsc --noEmit`、`npx jest`（60 套件 / 475 用例全绿，含新增 `musicService.test.ts`）。
  - 真机 Redmi Note 12T Pro（192.168.31.105:5555）：启动流程后 `MediaSessionService` 显示 `ExpoAudioBasicMediaSession` PLAYING 且 position 递增；暂停 → PAUSED，继续 → PLAYING；结束流程 → 停止。
  - 真机导入一次 mp3：设置页显示「已导入 1 首音乐」与新条目，删除后恢复 5 首。

## 2026-10-27 ｜ 修复蒲公英列表字母占位图（ICON_ABSENT）

- 改了什么
  - `android/app/src/main/res/mipmap-{m,h,xh,xxh,xxxh}dpi/` 新增 `ic_launcher.png` 与 `ic_launcher_round.png`（48 / 72 / 96 / 144 / 192），由 `assets/motion-core-icon.png` 缩放生成。
  - 删除同目录 `ic_launcher.webp` 与 `ic_launcher_round.webp`，避免同名 png + webp 触发重复资源编译失败。
  - `android/gradle.properties` 追加 `android.enableResourceOptimizations=false`，关闭 AGP 的 `--shorten-resource-paths`。
  - 保留 `ic_launcher_foreground / background / monochrome` 与 `mipmap-anydpi-v26/*.xml` 不变。
  - 未执行 `expo prebuild`；`app.json` 的 version(1.2.0) / versionCode(3) 未改。
- 为什么
  - 蒲公英只识别 APK 内的 `res/mipmap-*/ic_launcher.png` 位图。此前只有 webp，列表显示字母占位图（ICON_ABSENT）。
  - AGP 9 在 release 默认缩短资源路径（`res/-A.png` 形式），会让预检同样判为 ICON_ABSENT，故一并关闭。
- 影响谁
  - 仅 Android 打包产物与分发页图标展示；无 JS/业务逻辑改动。
- 怎么验
  - `unzip -l app-release.apk | grep -E "mipmap-.*ic_launcher\.png"` 命中 5 个密度。
  - 蒲公英 `iconCheck.code = OK`，落地页 `https://www.pgyer.com/lashenyuyinbobao` 图标正常。
  - 注：`android/` 按项目治理被 `.gitignore` 排除，上述原生资源改动只存在于本机构建副本，未随本次提交入库。
