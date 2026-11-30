# CHANGELOG

本文件为项目变更说明正典：每次改动并交付后追加一条（改了什么 / 为什么 / 影响谁 / 怎么验）。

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
