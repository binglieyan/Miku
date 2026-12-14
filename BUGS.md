# Miku 壁纸 Bug 排查清单

- 基线：`5ab6fa2`（2026-12-14 排查）
- 方式：只读代码审查 + 真实 Chrome 158（启用 WebGPU）/ CDP 复现；初始排查未改业务代码，后续按决定修复 BUG-01、BUG-03、BUG-04、BUG-05、BUG-06、BUG-07、BUG-09、BUG-10、BUG-11、BUG-12、BUG-13、BUG-16
- 修复进度：**BUG-01、BUG-03、BUG-04、BUG-05、BUG-06、BUG-07、BUG-09、BUG-10、BUG-11、BUG-12、BUG-13、BUG-16 已修复**（2026-12-14，涉及 `js/audio.js`、`js/particles.js`、`js/datetime.js`、`js/settings.js`、`types/`、`project.json`、`music/README*.md`、`README*.md`、`CLAUDE.md`）；其余待定
- 排序：按「影响 × 发生概率 × 可信度」从高到低；回复编号即可，例如「修 BUG-01、BUG-02、BUG-08」

## 总览

| 编号 | 优先级 | 状态 | 问题 | 建议 |
|---|---|---|---|---|
| BUG-01 | 中 | ✅ 已修复 | 音乐加载中调音量会绕过淡入，关闭后还可能短暂出声 | 已修（2026-12-14） |
| BUG-02 | 中 | 已确认 | 日期时间默认位置在部分常见分辨率下被任务栏遮挡 | 建议修；先确认设计取舍 |
| BUG-03 | 中低 | ✅ 已修复 | 最快速度下 z 环绕 + 近距渐隐不足，雪花在镜头前突现 | 已修（2026-12-14） |
| BUG-04 | 低 | ✅ 已修复 | GPU 恢复后首帧补 12 步物理，粒子瞬移 | 已修（2026-12-14） |
| BUG-05 | 低 | ✅ 已修复 | 设备丢失重试可能被 `_shutdown()` 抢先执行而跳过 | 已修（2026-12-14） |
| BUG-06 | 低 | ✅ 已修复 | 首次初始化拿到设备后失败不重试，粒子永久消失 | 已修（2026-12-14） |
| BUG-07 | 低 | ✅ 已修复 | 自动播放被拦截且缺音频时无限重试、不报错 | 已修（2026-12-14） |
| BUG-08 | 低 | 已确认 | `zh-cht` 属性翻译实际是简体中文 | 建议顺手修 |
| BUG-09 | 低 | ✅ 已修复 | 不读取 Wallpaper Engine 的 `applyGeneralProperties.language` | 已修（2026-12-14） |
| BUG-10 | 极低 | ✅ 已修复 | 语言兜底：navigator 语言为空时可能把非中文 Intl 误判成中文 | 已修（2026-12-14） |
| BUG-11 | 文档 | ✅ 已修复 | 添加音乐后「必须重载」等提示/文档已过时；CLAUDE 图片信息过期 | 已修（2026-12-14） |
| BUG-12 | 极低 | ✅ 已修复 | 横竖屏大幅切换时，旧边界外粒子一次归位可能跳到屏内 | 已修（2026-12-14） |
| BUG-13 | 极低 | ✅ 已修复 | 初始化完成前 150ms 内 resize，可能先按旧宽高比播种 | 已修（2026-12-14） |
| BUG-14 | 极低 | 理论风险 | 画布尺寸未按 `maxTextureDimension2D` 限制（8K/超高 DPR） | 暂缓 |
| BUG-15 | 极低 | 理论风险 | `setSpeed` 极小正数可令 speedFactor 溢出为 Infinity（UI 范围不可达） | 不建议修 |
| BUG-16 | 极低 | ✅ 已修复 | `_shutdown()` 未 destroy 设备/反配置上下文，仅内存回收延迟 | 已修（2026-12-14） |

> 备注：总览中的 BUG-14～15 属低概率/理论边界，下面只给简表，避免干扰决策。
> 另有发布注意事项，见文末「非代码注意」。

---

## 一、建议优先处理

### BUG-01　音乐加载期间调音量会绕过淡入，关闭后还可能短暂出声

- **优先级**：中
- **状态**：✅ 已修复（原为已复现：真实 Chrome 158 + 800ms 延迟的本地 `bgm.flac` 响应）
- **位置**：[js/audio.js:242-301](js/audio.js#L242-L301)、[js/audio.js:386-427](js/audio.js#L386-L427)、[js/audio.js:441-455](js/audio.js#L441-L455)
- **触发条件**：
  1. 开启音乐，`play()` 已调用但 Promise 还在等待加载；
  2. 加载完成前收到 `customvolume`（拖动音量滑块）；
  3. 或在这段窗口内关闭音乐开关。
- **原因（修复前）**：`play()` 在 [js/audio.js:260-263](js/audio.js#L260-L263) 把 `audio.volume` 置 0 后调用 `audio.play()`。Chromium 会**同步把 `audio.paused` 置为 `false`**，即使 Promise 尚未 resolve。于是原 `setVolume` 的 `_enabled && !audio.paused` 误判为「正在播放」，立即启动 140ms 的 `rampTo`；`play()` 成功后再次 `rampTo(_volume, FADE_MS)` 时音量已经到目标，`fromDb === toDb` 直接短路，1.2s 淡入被跳过。若在 pending 期间关闭音乐，`rampTo(0)` 也不再走 0→0 的立即暂停捷径，而是先淡出 1.2s；`play()` 在期间 resolve 时已经 `_enabled === false`，成功回调不会暂停，结果声音先播出来，直到淡出结束才 pause。
- **实测现象**：
  - 延迟 800ms 的 FLAC：开启后 100ms 把音量设到 100 → 首次 `playing` 时 `volume = 1.0`（没有淡入，直接满音量）。
  - 同一延迟下，开启 → 调大音量 → 约 160ms 后关闭 → 首次 `playing` 仍以 `volume ≈ 0.036` 开始，约 0.6s 后（1.2s 淡出结束）才暂停。
  - 另一组 1s 延迟测试：关闭后首次 `playing` 音量约 0.173，约 0.9s 后才停。
- **建议修法**：不要用 `!audio.paused` 判断「正在播放」。增加一个 `_started`/`_playing` 标记：`play()` 开始时置 false，成功回调里置 true 再 `rampTo`，pause/error/重新 play 时清掉；`setVolume` 的斜坡判断和 `setMusicEnabled(true)` 的 else 分支都改为检查它。加载期间保持 `audio.volume = 0`，这样 pending 期间关闭会走 0→0 捷径立即 pause。
- **改动范围 / 风险**：只改 `audio.js` 状态判断，约 20 行内；需要补测「加载中调音量 / 加载中关闭 / 加载中重复 enable / 正常播放」。
- **修复记录（2026-12-14）**：已在 [js/audio.js](js/audio.js) 增加 `_started`：`play()` 发起时置 false，成功回调（且 `_enabled`、未 `_unavailable`、`audio.paused === false`）才置 true；淡出结束 pause 与 `error` 时清零。`setVolume` 的斜坡判断和 `setMusicEnabled(true)` 的 else 分支改为检查 `_started`，加载期间只更新 `_volume`、保持音量 0。`play()` 返回非 Promise 的旧式分支也同步置 true，不影响旧宿主。
- **回归结果**：7 个场景全部通过：① 加载中调音量→从 0 完整淡入（首次 `playing` 音量 0，不再 1.0）；② 加载中关闭→全程无 `playing`、保持暂停；③ 正常淡入；④ 播放中调音量→140ms 跟到目标；⑤ 播放中关闭→淡出后暂停；⑥ 加载中重复 enable→仍从 0 淡入；⑦ 加载中关→开→正常播放。另复测缺文件 error/恢复、快速反切、autoplay 被拦→点击恢复均通过；oxlint/eslint 0 报错。

### BUG-02　日期时间默认位置在部分常见分辨率下会被 Windows 任务栏遮挡

- **优先级**：中
- **状态**：已确认布局（Chrome 实测 + 几何计算）；是否接受取决于设计意图
- **位置**：[index.html:46-51](index.html#L46-L51)、[index.html:57-61](index.html#L57-L61)、[js/datetime.js:287-297](js/datetime.js#L287-L297)、[js/datetime.js:116-120](js/datetime.js#L116-L120)、[project.json:135-143](project.json#L135-L143)
- **背景**：提交 `e4d2dc1` 把定位层从 `inset: 2.2vmin 2.2vmin 56px`（底部预留 56px 任务栏安全区）改成四边统一 `inset: 1.5vmin`，同时默认垂直偏移改为 90（CSS 初始 top 95% / translate -95%，与 90 的映射一致，这部分没问题）。
- **实测底部留白**（默认值、`deviceScaleFactor=1` 的 CSS 像素）：

  | 视口 CSS 尺寸 | 日期时间框底边距屏幕底 | 结果（Win11 任务栏约 48 CSS px） |
  |---|---|---|
  | 1280×720（1080p @150%） | 43.5px | 日期行底部约 4.5px 被挡 |
  | 1366×768 @100% | 46.6px | 日期行底部约 1.4px 被挡 |
  | 1097×617 @175% | 37.0px | 被挡约 11px |
  | 960×540 @200% | 32.1px | 被挡约 16px |
  | 1920×1080 @100% | 66.1px | 安全 |
  | 3840×2160 @100% | 133.0px | 安全 |

  把垂直偏移拉到 100 时，文字底边只距屏幕底 `1.5vmin`（1080p 为 16.2px），在常见桌面上几乎整行/整个时钟都会落在任务栏后面。
- **建议修法**：恢复底部安全区，例如 `#datetime-layer { inset: 1.5vmin 1.5vmin max(1.5vmin, 56px); }`（或至少 48px+ 余量）；上/左/右继续 1.5vmin。若希望保持现在的「贴近底部」观感，可只调整默认 Y 或把安全区做成动态/更小的值——需要你拍板。
- **改动范围 / 风险**：CSS 1 行 + 各分辨率复测；注意默认位置会因此上移约 30–40px（1920×1080 @100% 从 66px 变为约 96px 留白），需要确认观感。

### BUG-03　最快速度（`aSpeed=500`）时，z 环绕 / 近距渐隐不足，雪花会在镜头前突现

- **优先级**：中低（默认 `aSpeed=2000` 下几乎不可见；只在最快档明显）
- **状态**：✅ 已修复（原为已确认：真实 WebGPU compute 读回 + CPU/蒙特卡洛模拟）
- **位置**：[js/particles.js:55](js/particles.js#L55)、[js/particles.js:351-377](js/particles.js#L351-L377)、[js/particles.js:630-641](js/particles.js#L630-L641)、[js/particles.js:952-956](js/particles.js#L952-L956)、[js/particles.js:986-1009](js/particles.js#L986-L1009)、[js/particles.js:1809-1816](js/particles.js#L1809-L1816)
- **原因（修复前）**：`_zMax = CAMERA_Z + 1` 只留了 1 个世界单位的「相机后方」余量，隐含假设单步 z 位移小于 1。但 `aSpeed=500` 时 `speedFactor = 1500/500 = 3`，初始 `|velZ|` 最大 `5.333 × sin45° ≈ 3.771`，乘 3 得约 11.3，再加风场 Δz 约 0.19，**单步 z 位移最大约 11.5 世界单位**。粒子从远端 `zMin` 越过边界后，`wrapRange` 会落到 `zMax − δ = 1001 − δ`；δ > 1 时落点已经位于相机前方（dist = 1000 − z，最大约 10），而 `NEAR_DIST = 35` 的近距渐隐此时只到约 0.18，alpha 约 0.14–0.25，于是粒子在镜头前以明显透明度出现、随后快速变亮。
- **GPU 读回证据（修复前）**（16:9：`worldHalf=3002`、`yHalf=1787`、`zMin=-1116.36`、`zMax=1001`、`cameraZ=1000`）：
  - `speedFactor=3`，粒子 `(0, 0, zMin+0.5)`、`velZ=-3.771` → 输出 `posZ ≈ 990.345` → `dist ≈ 9.655` → 近距 fade ≈ 0.186 → alpha ≈ 0.14，且在屏幕中心附近（`px≈-0.49, py≈-0.38`）。
  - 同粒子 `speedFactor=0.75`（默认 2000）→ `posZ≈998.830`、`dist≈1.17`、alpha≈0.25%，所以默认观感掩盖了问题。
  - 反向（相机后方→远侧）越界落点会落在远 fade 带内，16:9 下残留 alpha ≤约 2%；宽高比≈1.19 时 fade 带最窄（约 73.5 世界），最坏约 5%。
  - 模拟：16:9、1000 粒子、500s、`speedFactor=3` → 28,198 次远端→近端环绕，其中约 17 帧首次可见时 alpha 已 >10%（约 2 次/分钟）；默认速度同条件 0 次。
- **修复方案（2026-12-14 已落地）**：
  1. 新增 `Z_WRAP_MARGIN = 16`（大于最快档单步最大 z 位移约 11.6）：`_zMin = CAMERA_Z − farFadeEnd − 16`、`_zMax = CAMERA_Z + 16`；顶点侧 `farFadeEnd = cameraZ − zMin − 16`。这样从远端越界的落点仍在 fade 终点之外（完全透明），从近端越界的落点在相机后方 4.4～16 单位处（被 `physDist <= 0` 门控隐藏）。
  2. 近距渐隐改为 render uniform 的 `nearDist = max(35, 32 × speedFactor)`：默认 2000 时仍为 35（默认观感不变），1000 时 48、750 时 64、最快 500 时 96。单步 11.6 世界单位跨过相机时，首次可见 alpha 从约 0.14 降到约 0.008（0.8%），之后按近距曲线平滑淡入。render uniform 从 12 f32（48 B）扩为 13 f32（52 B），`nearDist` 位于 byte 48；`setSpeed` 现在同时刷新 compute 与 render uniform。
  3. 同步更新 [CLAUDE.md](CLAUDE.md) 的 render uniform 布局（52 B）、`nearDist`、z 范围与设计不变量 5。
- **修复后验证（真实 Chrome 158 WebGPU / 确定性 rAF + GPU 读回）**：
  - `aSpeed=500`：粒子 `(0,0,zMin+0.5)`、`velZ=-3.771236` → 1 步后 `posZ = 1005.366`（在相机后；修复前 990.345 在相机前）；下一步首次可见 `z = 994.115`、`dist = 5.885`、near fade `0.0108`、alpha `0.0081`。
  - `camera→far`：粒子 `(0,0,zMax-0.5)`、`velZ=+3.771236` → 1 步后 `z = -1121.480`，fade 终点 `-1116.357`，落点完全透明。
  - uniform 读回：16:9 `zMin=-1132.356 / zMax=1016`；竖屏 `zMin=-2016 / zMax=1016`；`nearDist` 在速度 2000/1000/750/500 时分别为 35/48/64/96；页面无 console/GPU 错误，resize/粉色/变速正常。
  - `oxlint`、`eslint` 0 报错，`oxfmt --check` 通过；`render` buffer 52 B / `compute` 28 B 的绑定与写入合法。
- **改动范围 / 风险**：render uniform 布局从 12→13 个 f32（含一处新增字段，必须与 WGSL 同步）；`nearDist` 随速度变化；默认速度下近距观感不变，z 两端各多 16 单位不可见预算（约 1.5%）。若以后修改速度滑杆范围或 `speedFactor` 公式，需按 CLAUDE 不变量 5 重新核对 `Z_WRAP_MARGIN` 与 `NEAR_DIST_PER_SPEED`。

---

## 二、低风险 / 边界问题

### BUG-04　GPU 设备恢复后首帧补 12 步物理，粒子瞬移

- **优先级**：低
- **状态**：✅ 已修复（原为已复现：真实 Chrome 设备 `destroy()` → 2s 重试 → 首帧 `dispatchWorkgroups` 12 次）
- **位置**：[js/particles.js:1493-1500](js/particles.js#L1493-L1500)、[js/particles.js:1738-1747](js/particles.js#L1738-L1747)、[js/particles.js:1450-1459](js/particles.js#L1450-L1459)；对比 [js/particles.js:1790-1794](js/particles.js#L1790-L1794)
- **原因**：`_shutdown()` 取消了 rAF，但没有清 `_lastTime` / `_accum`；2s 后重试成功，`start()` 请求的新首帧拿到 `timestamp - _lastTime ≈ 2s`，`elapsed = Math.min(..., 200)` 取上限 200ms，一次补约 12 个固定步（`_accum` 还可能带旧余量）。`setCount` 从 0 恢复时专门清过这两个值，恢复路径漏了。
- **现象**：恢复首帧最多推进 200ms；默认速度约 48 世界单位，`aSpeed=500` 约 190 世界单位（近处约可对应几十像素到百像素），是一次可见跳变。
- **建议修法**：在 `start()` 成功请求新 rAF 时，或 `_initGPUResources` 成功调用 `start()` 前清零 `_lastTime`、`_accum`（注意不要影响正常 `start()` 幂等调用）。补测：设备丢失重试、`setCount(0)` 恢复。
- **改动范围 / 风险**：几行；低风险。
- **修复记录（2026-12-14）**：在 [js/particles.js:1738-1747](js/particles.js#L1738-L1747) 的 `start()` 实际进入启动分支（`_rafId === null && _device && _count > 0`）时清零 `_lastTime` / `_accum`；`_rafId !== null` 的幂等调用直接返回，不会打断正在运行的计时。`setCount` 从 0 恢复的独立重置分支保持原样；`_shutdown()` 不需要额外改动——所有重新开始渲染的路径都会经过 `start()`。同步更新 `start()` JSDoc 与 [CLAUDE.md](CLAUDE.md) 的 failure handling 说明。
- **修复后验证（真实 Chrome 158 + WebGPU）**：设备 `destroy()` → 约 2s 重试建立新 device → 首个恢复帧 `dispatchWorkgroups = 0`，其后按正常节奏 0/1 步推进（偶发 2 步来自 headless 帧间隔抖动）；修复前该帧固定为 12 步（约 200ms）。共记录恢复后前 10 个 submit，未见集中补帧。`setCount(0)` 清屏与恢复、初始启动、正常渲染均正常；`oxlint`/`eslint` 0 报错，`oxfmt --check` 通过。

### BUG-05　设备丢失重试可能被抢先执行的 `_shutdown()` 跳过（竞态）

- **优先级**：低（竞态）
- **状态**：✅ 已修复（原为代码路径确认；用合成事件 + 真实 `device.destroy()` 复现了该路径）
- **位置**：[js/particles.js:464-480](js/particles.js#L464-L480)、[js/particles.js:1236](js/particles.js#L1236)、[js/particles.js:1255-1287](js/particles.js#L1255-L1287)、[js/particles.js:1420-1421](js/particles.js#L1420-L1421)、[js/particles.js:1549-1553](js/particles.js#L1549-L1553)、[js/particles.js:1598-1602](js/particles.js#L1598-L1602)
- **场景（修复前）**：设备正在失效时，`getCurrentTexture()`/encoder 同步抛错，或 `uncapturederror` 先触发，`handleFrame`/`_clearParticles`/错误监听调用 `_shutdown()` 把 `_device` 置空；随后 `device.lost` Promise 回调运行到 `if (_device !== device) return;`，直接返回——不调用 `_recordLossAndShouldStop()`，也不 `_scheduleRetry()`。结果是雪花停在冻结帧，永不再试。
- **为什么是 bug**：该守卫意图忽略「旧设备的迟到事件」，但分不清「旧设备」和「当前设备已因同一故障被本模块 shutdown」。
- **修复方案（2026-12-14 已落地）**：
  1. 新增单调递增的 `_deviceEpoch`（[js/particles.js:464-480](js/particles.js#L464-L480)），在 `_acquireDevice()` 成功取得新设备时递增（[js/particles.js:1236](js/particles.js#L1236)）；`_wireDeviceListeners(device, _deviceEpoch)` 捕获创建时的 epoch（[js/particles.js:1420-1421](js/particles.js#L1420-L1421)）。
  2. `device.lost` 回调改为只要 `epoch === _deviceEpoch` 就处理，不再要求 `_device === device`：若 `_device === device` 就打印日志并 `_shutdown()`；若 `_device` 已被帧内错误/`uncapturederror` 置空，则跳过 shutdown，但仍执行 `_recordLossAndShouldStop()` + `_scheduleRetry()`。旧设备迟到事件因 epoch 已被新设备递增而忽略。
  3. 从未取得设备（`_everAcquiredDevice === false`，如 adapter 为 null）仍不重试；拿到 device 后的 `configure` 失败按 BUG-06 的预算重试；`uncapturederror` 监听同时校验 epoch 与 `_device === device`，不影响「确定性校验错误不重试」。
- **修复后验证（真实 Chrome 158 + WebGPU，4 类场景）**：
  - A：模拟帧内 `getCurrentTexture()` 抛错（先 `_shutdown()`）→ 真实 `device.destroy()` → 2s 后自动重试：`adapterCalls 1→2`、`devices 1→2`、submits `193→361`（恢复后继续渲染），lost 记录 1 次。
  - A2：恢复后向旧设备派发 `uncapturederror` → 被 epoch 忽略，`devices` 仍为 2，submits 继续增长（`361→515`），不会误伤新设备。
  - B：先触发 `uncapturederror` 路径 `_shutdown()` → 再 `device.destroy()` → 同样恢复（`adapterCalls 2`，submits `190→357`）。**注：BUG-16 后该场景已调整为「立即清理、确定性不重试」，见下。**
  - C：正常 `device.destroy()` → 重试恢复不受影响（submits `201→368`）。
  - D：`adapterNull=1`（从未取得设备）→ 不重试（`adapterCalls` 保持 1、devices 0、submits 0）。注：初始 `configure` 失败现在会按 BUG-06 重试，不再作为「不重试」用例。
  - `oxlint`/`eslint` 0 报错，`oxfmt --check` 通过。
- **风险**：低到中，涉及设备生命周期状态机；`_deviceEpoch` 只在成功取得新设备时递增、`_shutdown()` 不清零，因此旧设备迟到事件与当前设备故障后迟到的 lost 可以区分。
- **BUG-16 后的语义调整（2026-12-14）**：`_shutdown()` 现在主动 `context.unconfigure()` + `device.destroy()`，并把设备记入 `_selfDestroyedDevices`；`destroy()` 产生的合成 `lost` 被忽略。帧内/清空异常改为 `_shutdown()` 后显式调用 `_scheduleGpuFailureRetry()`（不再等外部 `lost`）；`uncapturederror` 立即清理且按确定性错误不重试（原 B 用例改为验证无重试）；真实设备丢失仍由 `.lost` 回调按丢失限流重试。详见 BUG-16。

### BUG-06　首次初始化在拿到设备后失败不重试，粒子永久消失

- **优先级**：低
- **状态**：✅ 已修复（原为代码路径确认 / mock 验证）
- **位置**：[js/particles.js:719-727](js/particles.js#L719-L727)、[js/particles.js:905-917](js/particles.js#L905-L917)、[js/particles.js:1235](js/particles.js#L1235)、[js/particles.js:1266-1272](js/particles.js#L1266-L1272)、[js/particles.js:1450-1459](js/particles.js#L1450-L1459)
- **场景（修复前）**：`requestAdapter()` / `requestDevice()` 已成功，但后续 `getContext('webgpu')`、`configure`、pipeline 或 buffer 创建一次性抛错（或设备在初始化期间丢失）。原来的 `_everReady` 只在全部资源建好后设为 true；catch 走 `_abortInit()` 时它仍是 false，于是不安排任何重试。只打一条 `GPU 初始化失败` 警告，之后永久无粒子。
- **与设计的差别**：文档说「从未初始化成功的机器（根本没有 WebGPU）重试必然复现，所以不重试」，但这里已经拿到 device，失败可能是瞬时的。
- **修复方案（2026-12-14 已落地）**：
  1. 用 `_everAcquiredDevice` 取代原来的 `_everReady` 作为重试门控（[js/particles.js:719-727](js/particles.js#L719-L727)）：在 `_acquireDevice()` 成功拿到 device 时置 true（[js/particles.js:1235](js/particles.js#L1235)），此后不再复位。
  2. `_abortInit()` 只要 `_everAcquiredDevice` 为 true 就调用 `_scheduleRetry()`（[js/particles.js:905-917](js/particles.js#L905-L917)）；从未拿到 device（无 WebGPU / adapter 为 null / `requestDevice()` 失败）仍是 false，不重试。`device.lost` 回调的 `_everAcquiredDevice` 门控（[js/particles.js:1266-1272](js/particles.js#L1266-L1272)）也同步更新，因此「拿到 device 后、尚未完成初始化时丢失」同样走有上限重试。`_wireDeviceListeners()` 也移入初始化 `try` 块，挂监听阶段的异常同样走 `_abortInit()`。
  3. 复用现有 `MAX_INIT_ATTEMPTS` 预算（初始化尝试本身计入 `_initAttempts`，成功后清零）：最多 3 次尝试，每次间隔 2s；用尽后输出 `粒子初始化重试 3 次仍未恢复…` 并停手，避免对确定性初始化错误无限重试。`uncapturederror` 仍不重试。
  4. 同步更新 `_scheduleRetry` / `_abortInit` / `_initGPUResources` 的 JSDoc、日志文案与 [CLAUDE.md](CLAUDE.md)。
- **修复后验证（真实 Chrome 158 + WebGPU）**：
  - 1：模拟 `configure` 首次抛错、第二次成功 → 2s 后自动重试成功：`adapterCalls 1→2`、`devices 1→2`、submits `0→287`；此后设备丢失仍能重试（`adapterCalls 2→3`、submits `287→348`），说明成功后会清零预算。
  - 2：`configure` 连续 3 次都抛错 → 恰好 3 次尝试（`adapterCalls=3, devices=3`）、3 条 `GPU 初始化失败`、1 条 `粒子初始化重试 3 次仍未恢复`，submits 0；再等 2.6s 无新尝试，确认封顶。
  - 3：`requestAdapter` 返回 null（从未拿到设备）→ `adapterCalls` 保持 1、devices 0、submits 0，无重试。
  - 4：`requestDevice` 拒绝 → `adapterCalls=1`、`deviceAttempts=1`、devices 0、submits 0，无重试。
  - 5：正常初始化不受影响（`adapterCalls=1, devices=1, submits>5`）。
  - 复测 BUG-05 race A/B/C 与 no-device D、BUG-04 恢复首帧、BUG-03 GPU 读回、BUG-01 音频回归全部通过；`oxlint`/`eslint` 0 报错，`oxfmt --check` 通过。
- **风险**：低。拿到 device 后若资源错误是确定性的（例如着色器/管线创建异常），会多尝试最多 2 次（约 4s 后停止），之后与原来一样回退纯 CSS；不会无限重试。

### BUG-07　普通浏览器预览：自动播放被拦截且缺少音频时无限重试、不输出错误提示

- **优先级**：低（只影响纯浏览器预览；Wallpaper Engine 正常路径不受影响）
- **状态**：✅ 已修复（原为已复现：Chrome 158，autoplay 阻止 + 无 `bgm.flac`）
- **位置**：[js/audio.js:282-299](js/audio.js#L282-L299)、[js/audio.js:328-361](js/audio.js#L328-L361)
- **场景（修复前）**：默认 Chrome 策略打开 `index.html?bgm=on`，仓库默认不带 `bgm.flac`。`play()` 被 `NotAllowedError` 立即拒绝，**还没有开始加载资源**，所以 `error` 事件不会触发；`_unavailable` 永远为 false，`console.info` 提示不会打印，重试阶梯会一直跑到 30s 上限并无限继续。
- **对比文档**：[js/audio.js:15-17](js/audio.js#L15-L17)、[README.md:131](README.md#L131)、[CLAUDE.md:99](CLAUDE.md#L99) 承诺缺文件会「提示一次并停止重试」——在自动播放被允许时确实如此，仅在 blocked 预览路径不成立。
- **修复方案（2026-12-14 已落地）**：在 `play()` 的 Promise rejection 处理里，如果元素仍处于「从未加载过」的空闲状态——`_enabled && !_unavailable && !audio.error && audio.readyState === 0 && audio.networkState === 1`（`HAVE_NOTHING` / `NETWORK_IDLE`）——先 `audio.load()` 一次，再 `scheduleRetry()`。`load()` 会让浏览器真正发起加载：缺文件/解码失败触发 `error`，由现有错误处理器置 `_unavailable`、清掉重试定时器并打印一次提示；文件正常但仍被策略拦截时，加载在后台完成，重试阶梯与用户手势恢复照常工作。`readyState` / `networkState` 条件保证同一次加载过程中不会反复 `load()`；音乐关闭时不会走到这里，保持「关着不请求」。
- **修复后验证（真实 Chrome 158，缺文件 404 / 有效 `bgm.flac` 各场景）**：
  - A：`?bgm=on` + autoplay blocked + 缺文件 → 1 次 `bgm` 请求、1 条 `[audio] 音频加载失败（MediaError 4…）`、`audio.error=4`、paused；再等 3s 无新增请求/日志，无限重试停止。
  - B：无 `?bgm` 时先确认 0 请求；用 `applyUserProperties({custommusic:{value:true}})` 开启（autoplay blocked + 缺文件）→ 同样 1 请求、1 日志、停止重试。
  - C：autoplay blocked + 有效文件 → 后台加载成功（`readyState=4`、无 error、无日志）；真实鼠标点击后正常播放，音量淡入到 `0.35`、`currentTime>0.5`。
  - D：默认（无 `?bgm=on`、无引擎回调）→ 0 次 `bgm` 请求、无日志，保持「音乐关闭时不请求」。
  - E：autoplay allowed + 缺文件 → 仍是一条日志、停止重试，无回归。
  - 复测 BUG-01 的 7 项音频回归、`oxlint`/`eslint` 0 报错、`oxfmt --check` 通过。
- **改动范围 / 风险**：小；只影响 autoplay 被拒后的缺文件诊断。行为变化：`?bgm=on` 但被浏览器拦截时，只要音乐开关是开的，现在会先把音频文件在后台加载一次（必要时产生一次请求），以便缺文件能报错；关着时仍不请求。

### BUG-08　`zh-cht` 属性翻译实际是简体中文

- **优先级**：低（本地化质量）
- **状态**：已确认
- **位置**：[project.json:45-62](project.json#L45-L62)（对照 [project.json:27-44](project.json#L27-L44)）
- **现象**：`zh-cht` 的 15 条字符串（如「粒子数量」「显示日期时间」「背景音乐」「等比缩放」）与 `zh-chs` 完全相同，繁体中文用户会看到简体字。提交 `c714022` 的说明也写明是「复用 zh-chs 的 15 条配置」。
- **建议修法**：补一套真正的繁体（例如 12 小時制、24 小時制、播放背景音樂、壁紙顯示方式、粒子數量、顯示日期時間、水平偏移、垂直偏移、等比縮放、原始尺寸、使用粉色粒子、時間制式 等）。
- **风险**：只改文案，无需逻辑变更。

### BUG-09　不读取 Wallpaper Engine 的 `applyGeneralProperties.language`（兼容性缺口）

- **优先级**：低（设计选择/兼容性；不是代码崩溃）
- **状态**：✅ 已修复（原为已确认：代码中完全没有 `applyGeneralProperties`）
- **位置**：[js/datetime.js:370-394](js/datetime.js#L370-L394)、[js/settings.js:48-60](js/settings.js#L48-L60)、[js/settings.js:149-153](js/settings.js#L149-L153)、[types/wallpaper-engine.d.ts:12-16](types/wallpaper-engine.d.ts#L12-L16)
- **修复前**：语言完全由 `Intl`/`navigator` 推导，CEF 固定英文时再用中国时区兜底。官方 `wallpaperPropertyListener.applyGeneralProperties` 会给出用户在 Wallpaper Engine 里选择的语言（`properties.language`，如 `zh-chs`），并在用户改语言时回调；当时完全没有接。可能的不一致：
  - 中国时区、但 WE 界面语言选英文 → 时钟仍显示中文；
  - 非中国时区、WE 选中文 → 时钟显示英文；
  - 在 WE 里切换语言不会实时更新，需要重载；
  - 与官方文档建议的「用 `applyGeneralProperties` + `data-text` 更新」不一致。
- **修复方案（2026-12-14 已落地）**：
  1. [js/datetime.js:370-394](js/datetime.js#L370-L394) 新增 `setLanguage(language)`：引擎语言代码按 `isZhTag` 判断，`zh-*`（zh-chs / zh-cht / zh-CN / zh-hans / zh-hant 等）用中文，其余一律英文；空值/非字符串直接忽略；若时钟已启动且显示，立即 `render(new Date())`，隐藏时等重新显示再刷新。
  2. [js/settings.js:149-153](js/settings.js#L149-L153) 增加 `applyGeneralProperties(props)`，仅把 `props.language` 转发给 `datetime.setLanguage`；新增 `WPGeneralProperties` typedef 并把 `applyGeneralProperties` 加进 `WPPropertyListener`（[js/settings.js:48-60](js/settings.js#L48-L60)），[types/wallpaper-engine.d.ts](types/wallpaper-engine.d.ts) 的全局接口自动获得该成员。
  3. 语言优先级：**WE 界面语言 > 浏览器语言 / 时区启发式**。没有引擎回调的普通浏览器预览继续走 `detectLocale()`；只有 `language` 缺失/为空时忽略，不清除已设置的引擎语言。12/24 小时制仍由 `customtimeformat` 独立控制。
  4. 同步更新了 [README.md](README.md)、[README.en.md](README.en.md) 与 [CLAUDE.md](CLAUDE.md) 的语言说明（原来说「语言由浏览器决定」）。
- **修复后验证（真实 Chrome 158）**：
  - 初始无引擎回调：Asia/Shanghai + `navigator.language=zh-CN` → 中文日期时间（浏览器启发式保持）；`applyGeneralProperties` 与 `applyUserProperties` 都存在。
  - 调用 `applyGeneralProperties({language:'en-us'})`（时区仍 Asia/Shanghai）→ 立即变为 `Monday Dec 14 2026`、24h 英文时间；1.1s 后仍保持英文（日期缓存同步更新）。
  - 运行时 `en-us → zh-chs` → 立即变回中文；`zh-cht` / `zh-hant` / `zh-CN` → 中文；`de-de` / `ja-jp`（无对应文案）→ 英文。
  - 12h 制下切换语言：中文 `下午 9:36:38` ↔ 英文 `9:36:19 PM`，时间制式不被语言覆盖。
  - `applyGeneralProperties(null)` / `{}` / `{language:''}` → 不抛异常、不改当前语言。
  - 隐藏状态下切到中文再显示 → 显示时已是中文。
  - 无 console 报错/异常；`oxlint`、`eslint` 0 报错，`oxfmt --check` 通过。
- **官方参考**：<https://docs.wallpaperengine.io/en/web/api/propertylistener.html#applygeneralproperties>

### BUG-10　语言兜底边界：navigator 语言为空且 Intl 非英文时，可能被中国时区误判为中文

- **优先级**：极低
- **状态**：✅ 已修复（原为代码路径确认）
- **位置**：[js/datetime.js:253-257](js/datetime.js#L253-L257)
- **原因（修复前）**：`const englishOnly = isEnTag(navTag || intlTag) || !navTag;`
  当 `navigator.languages` / `navigator.language` 都为空、而 `Intl` 返回非英文（如 `ja-JP`）且时区属于中国时区时，`!navTag` 为 true → `englishOnly` 误为 true → 返回 `zh`，与注释「其他非英文语言不会因时区被判成中文」矛盾。
- **修复方案（2026-12-14 已落地）**：把条件改为 `const englishOnly = isEnTag(navTag || intlTag) || (!navTag && !intlTag);`（[js/datetime.js:253-257](js/datetime.js#L253-L257)）：只有「可确认是英文」或「navigator 与 Intl 都拿不到语言信息」时才用中国时区兜底；`navTag` 为空但 `intlTag` 为 `ja-JP` / `fr-FR` 等非英文时返回英文，不再误判中文。`isZhTag` 优先与 navigator 英文时区兜底的既有行为保持不变。
- **修复后验证（真实 Chrome 158 + 注入的 navigator/Intl 空值与伪造时区）**：
  - `nav=空 + Intl=ja-JP + Asia/Shanghai` → 英文（修复前为中文，原 bug）。
  - `nav=空 + Intl=fr-FR + Asia/Shanghai` → 英文。
  - `nav=空 + Intl=en-US + Asia/Shanghai` → 中文（英文 + 中国时区兜底保持）。
  - `nav=空 + Intl=空 + Asia/Shanghai` → 中文（完全没有语言信息时保留时区兜底）。
  - `nav=ja-JP` / `nav=en-US` / `nav=zh-CN` 的既有行为不变；`Intl=zh-CN` 仍直接中文；非中国时区仍英文。
  - BUG-09 的引擎语言覆盖在该边界下仍生效（先英文，调用 `zh-chs` 变中文，再 `en-us` 变英文）；无 console 异常，`oxlint`/`eslint`/`oxfmt` 通过。
- **风险**：极低；只收窄时区兜底触发条件，不改变有明确语言信息或引擎语言覆盖的路径。

### BUG-11　文档/提示有几处已过时

- **优先级**：文档（不影响运行）
- **状态**：✅ 已修复
- **位置**：[music/README.md:67-82](music/README.md#L67-L82)、[music/README.md:131](music/README.md#L131)、[music/README.en.md:71-88](music/README.en.md#L71-L88)、[music/README.en.md:138](music/README.en.md#L138)、[README.md:52-58](README.md#L52-L58)、[README.en.md:53-61](README.en.md#L53-L61)、[project.json:3](project.json#L3)、[js/audio.js:357](js/audio.js#L357)、[CLAUDE.md:118](CLAUDE.md#L118)
- **原问题**：
  - 添加音乐后「必须重载壁纸」：`error` 后重新打开开关会 `audio.load()` 并重试播放（[js/audio.js:397-413](js/audio.js#L397-L413)），实测放文件后关→开即可恢复，无需重载；文档与错误提示会让用户多做一步。
  - `CLAUDE.md` 的图片信息仍写 `images/bg.png` 为 15.32 → 9.18 MB、像素完全一致；当前文件是 **6,285,815 字节**（提交 `7234daa` 之后），尺寸仍 3840×2160，但压缩历史与像素一致性已过期。
- **修复记录（2026-12-14）**：
  - 中英文音乐教程第 4 步改为「打开音乐开关（必要时关掉再打开）」：删掉「必须重载 / 重启」说法，说明默认关闭时直接打开即可、已开着并加载失败时关→开即可重新读取、仍无声再切壁纸/重启兜底；「没声音」排查表的对应行同步更新。
  - 根 README 中英文说明同步为「打开音乐开关；如已开着并加载失败，关→开重新读取，不必切壁纸或重启」。
  - `project.json` 的 `description` 改为：第 3 步打开音乐开关，第 4 步说明已开着并加载失败时关→开重新读取（无需重启）；JSON 校验通过。
  - [js/audio.js:357](js/audio.js#L357) 的错误提示改为「在属性面板里把音乐开关关掉再打开一次（或重新加载壁纸）」。
  - [CLAUDE.md:118](CLAUDE.md#L118) 更新为当前事实：当前 `images/bg.png` 为 6,285,815 字节（`7234daa`）；与此前 `0d90cbc` 的 15.32 → 9.18 MB 像素一致重压版及原图都不同（Pillow 像素比较：8,209,433 像素不同，PSNR ≈34.2 dB），不再声称像素完全一致；原始字节仍在 git 历史 `a5d2f6d`。
  - 顺手修正 [music/README.md:179](music/README.md#L179) 的 `.gitignore` 说明：应删 3 条规则而非 2 条。
- **验证**：`audio-error-probe` 复测「缺文件 → 放入文件 → 关→开开关 → 自动加载并播放到 0.35」仍通过；`audio-bug07-probe` 6 项通过；`project.json` 可解析；`oxlint`/`eslint` 0 报错，`oxfmt --check` 通过。
- **风险**：纯文档/提示文案修改，无逻辑变更。

### BUG-12　横竖屏 / 宽高比大幅变化时，旧边界外粒子可能跳到屏内

- **优先级**：极低（原为模拟 / 待确认）
- **状态**：✅ 已修复
- **位置**：[js/particles.js:243-245](js/particles.js#L243-L245)、[js/particles.js:332-334](js/particles.js#L332-L334)、[js/particles.js:929-960](js/particles.js#L929-L960)、[js/particles.js:1627-1667](js/particles.js#L1627-L1667)
- **原问题**：当世界边界因宽高比变化而收缩时，旧粒子坐标落在新边界外，shader 的 `wrapRange` 会按模把它折回新盒内；部分落点进入可见区（9:16→16:9 模拟约 0.6–0.75% 全部粒子可见跳变 >25% 屏），造成一次明显传送。旧注释把这种「一次归位」当作可接受取舍。
- **修复方案（2026-12-14 已落地）**：
  1. `_applyCanvasSize()` 在调用 `_updateWorldSize()` 前保存旧边界 `_worldHalf` / `_yHalf` / `_zMin` / `_zMax`；更新后检测任一边界是否缩小（`_worldHalf < prevWorldHalf`、`_yHalf < prevYHalf`、`_zMin > prevZMin`、`_zMax < prevZMax`）。
  2. 若边界缩小且 GPU 资源已就绪，调用 `_uploadFreshParticleData()` 按新边界重新播种两个 ping-pong 缓冲区（并把 `_currentSrc` 重置为 0），同时重置 `_lastTime = 0`、`_accum = 0`。canvas backing store 在 `_applyCanvasSize()` 前段已重建并清空旧帧，因此看到的是新的随机粒子场，而不是旧坐标折叠到屏内。
  3. 同宽高比 resize、DPR 变化、以及边界只扩大的 resize 不清零、不重播，继续保留原有粒子状态；初始化成功路径本来就会重新播种，不受影响。
- **修复后验证（真实 Chrome 158 + WebGPU，确定性 rAF + 双缓冲 1000 粒子坐标/哈希读回）**：
  - 初始 1080×1920：`worldHalf=2000, yHalf=2533, zMin=-2016, zMax=1016`，两缓冲哈希一致、越界粒子 0。
  - 缩到 1920×1080（9:16→16:9，y/z 边界缩小）：坐标为 `3002 / 1787 / -1132.356 / 1016`；哈希改变且两缓冲一致，全部 1000 粒子在新边界内（越界 0）→ 已重播。
  - 再缩到同宽高比 1280×720：bounds 不变，两缓冲哈希与上一步完全相同 → 状态保留。
  - 改到 1440×1080（16:9→4:3，x/y/z 缩小）：哈希改变、越界 0 → 已重播。
  - 回到 1920×1080（边界只扩大）：哈希保持不变、越界 0 → 状态保留。
  - 960×540 @DPR2（同宽高比、仅 DPR 变化）：哈希不变、越界 0 → 状态保留。
  - 真实 rAF 下做 1920×1080→1080×1920 resize 并截图：粒子正常渲染，无 console/GPU 错误；`oxlint`/`eslint`/`oxfmt` 通过。
- **取舍 / 风险**：宽高比变化导致任一边界缩小时，整个粒子场会重置一次（而非只重播越界粒子）；重置发生在 canvas 清空之后，视觉上是新雪场开始，不会让旧粒子在屏内跳点。同宽高比缩放、边界扩大不受影响。
- **2026-12-14 复审修正（同宽高比浮点误判）**：原实现直接比较旧/新边界。同宽高比换分辨率时 double 计算的 `farFadeEnd` 会有 1e-13 级尾差（例如 1920×1080→1440×810 使 `_zMin` 增加 4.55e-13，而 GPU 的 f32 uniform 完全没变），会被严格比较误判为「边界缩小」→ 整场重播（32KB 粒子 buffer 写入 2→4 次、hash 改变），违反「同宽高比保留状态」。修复：`_applyCanvasSize()` 先记录旧宽高比，仅在宽高比确实变化时才启用 shrink 判定（[js/particles.js:1635](js/particles.js#L1635)、[js/particles.js:1652-1661](js/particles.js#L1652-L1661)）。扩展 `bug12-resize-probe`：1920×1080→1440×810 及再→1280×720 的 bounds / 两缓冲 hash 均保持不变；随后 16:9→4:3 仍重播（hash 改变）、4:3→16:9 仍保留、DPR 变化仍保留，全部通过且无异常。

### BUG-13　初始化完成前 150ms 内 resize，可能按旧宽高比播种粒子

- **优先级**：极低
- **状态**：✅ 已修复
- **位置**：[js/particles.js:1420-1426](js/particles.js#L1420-L1426)、[js/particles.js:1443-1448](js/particles.js#L1443-L1448)、[js/particles.js:1639-1644](js/particles.js#L1639-L1644)、[js/particles.js:1674-1683](js/particles.js#L1674-L1683)
- **原问题**：初始化 await 设备期间发生 resize，事件进入 150ms 防抖窗口；`_initGPUResources` 恢复后读取 `canvas.width/height`（仍是旧尺寸）并据此计算世界、播种粒子，随后防抖才把世界改成新宽高比。边界缩小的情形可由 BUG-12 的重播兜底，但边界只扩大时（如 4:3→16:9）会保留旧 4:3 范围播种的粒子，新露出的区域密度偏低，且初始 canvas / 世界用的仍是旧宽高比。
- **修复方案（2026-12-14 已落地）**：
  1. `_initGPUResources()` 在拿到设备、创建 GPU 资源之前调用 `_applyCanvasSize()`（[js/particles.js:1420-1426](js/particles.js#L1420-L1426)），按当前 `window.innerWidth/Height × dpr` 立即对齐 canvas、焦距和世界尺寸；即使 resize 事件还停在 150ms 防抖窗口里，初次播种也直接使用当前宽高比。
  2. `_applyCanvasSize()` 仅在目标物理尺寸与 `canvas.width/height` 不同时重写这两个属性（[js/particles.js:1639-1644](js/particles.js#L1639-L1644)；重写会清空 backing store）。初始化对齐后，稍后触发的旧防抖回调不会再次清屏/重播；`_updateWorldSize()` 仍会执行，但同宽高比下边界不变，不会触发 BUG-12 重播。
  3. 若防抖先于初始化触发，init 恢复时读到的已是新尺寸；两种时序都使用当前窗口尺寸。
- **修复后验证（真实 Chrome 158 + WebGPU：gated `requestAdapter` + 冻结 150ms 防抖 + 手动 rAF + 双缓冲坐标读回）**：
  - 初始 1440×1080；init 等待 adapter 期间 resize 到 1920×1080，防抖尚未触发（canvas 仍 1440×1080，`innerWidth=1920`），随后放行 init。
  - 修复后 init 完成的瞬间：canvas 已是 1920×1080；compute uniform 是 16:9 bounds `3002 / 1787 / -1132.356 / 1016`；种子写入 2 次；1000 粒子越界 0；`maxAbsX=3001.4`，251 颗粒子 `|x|` 超出旧 4:3 边界 2251（旧逻辑播种范围最大只到 2251），另有 17 颗 `|y|>1763`、21 颗 `z<-1103.77` → 已按新宽高比播种。
  - 随后放行原防抖回调：canvas、bounds、两缓冲哈希完全不变，seed 仍为 2 次（没有重复清屏/播种）。
  - 无 console/异常；BUG-12 的 6 项 resize 状态测试与真实 rAF resize 截图复测仍通过；`oxlint`/`eslint`/`oxfmt` 通过。
- **风险**：只调整初始化时机并避免尺寸未变时重写 canvas；无新增状态，不动 shader/uniform。

### BUG-16　`_shutdown()` 未释放 GPU 设备与画布上下文

- **优先级**：极低（原为代码路径确认）
- **状态**：✅ 已修复
- **位置**：[js/particles.js:464-480](js/particles.js#L464-L480)、[js/particles.js:789-837](js/particles.js#L789-L837)、[js/particles.js:885-903](js/particles.js#L885-L903)、[js/particles.js:1255-1287](js/particles.js#L1255-L1287)、[js/particles.js:1549-1553](js/particles.js#L1549-L1553)、[js/particles.js:1598-1602](js/particles.js#L1598-L1602)
- **原问题**：`_shutdown()` 只把模块里的 GPU 引用设为 null，没有调用 `context.unconfigure()` / `device.destroy()`。`canvas.getContext('webgpu')` 会返回同一个上下文对象，它仍持有已配置设备的引用；失效设备及内部资源只能等 GC，`uncapturederror` 永久停住后尤其可能长期可达。注释里「释放所有设备引用」的说法不完全字面成立。
- **修复方案（2026-12-14 已落地）**：
  1. `_shutdown()` 先捕获当前 `device` / `context`，置空所有模块 GPU 引用并取消 rAF 后，调用 `context.unconfigure()` 与 `device.destroy()`（各自 try/catch，清理失败不阻断后续重试）。**仍不清画布**：`unconfigure()` / `destroy()` 不会抹掉屏幕上最后呈现的一帧（实测连续两张截图逐像素相同），冻结雪景因而保留。
  2. 新增 `_selfDestroyedDevices`（WeakSet）：`_shutdown()` 在 `destroy()` 前登记设备。`device.lost` 回调看到该设备在集合中就直接忽略——`destroy()` 会让 `.lost` 以 reason `"destroyed"` 兑现，但那是清理自身产生的合成事件，不能当成真实设备丢失。
  3. 重试职责显式化：真实 `.lost` 回调继续走 `_scheduleGpuFailureRetry()`；帧内/清空画布异常在 `_shutdown()` 后同样调用 `_scheduleGpuFailureRetry()`（与丢失共用 `MAX_LOSSES_PER_WINDOW` 限流与 `MAX_INIT_ATTEMPTS` 预算）；`_abortInit()` 维持 BUG-06 的 `_scheduleRetry()`；`uncapturederror` 维持确定性不重试。
  4. 语义变化：BUG-05 中「先 `uncapturederror` shutdown、再外部 `device.destroy()` 触发重试」的场景不再成立——设备已被立即销毁、合成 `lost` 被忽略、不重试（与「确定性校验错误不重试」一致）。帧内错误现在在 `_shutdown()` 后直接进入限流重试，仍能恢复。
- **修复后验证（真实 Chrome 158 + WebGPU，包装 `destroy` / `unconfigure` / `configure` / `submit` 计数）**：
  - **A `uncapturederror`**：`destroyCalls=1`、`unconfigureCalls=1`、lost reason=`destroyed`，清理无异常；2.5s 后 `adapterCalls` 仍 1、devices 1、submits 冻结（75→75）；日志只有「未捕获的 GPU 错误」，没有「WebGPU 设备丢失」，也没有重试。
  - **B 帧内 `getCurrentTexture()` 抛错**：立即 `destroyCalls=1` / `unconfigureCalls=1`、lost reason=`destroyed`；约 2s 后 `adapterCalls 2`、devices 2、`configureCalls 2`、submits 71→152，旧设备的 lost 没有作为第二次事件重复处理；日志只有「帧渲染失败」。
  - **C 初始 `configure` 失败**：首次设备被 `destroy` / `unconfigure`；`_abortInit` 的 2s 重试成功（`adapterCalls2`、devices 2、`configureCalls2`、submits 0→146），只重试一次。
  - **D 真实外部 `device.destroy()`**：lost 回调清理上下文（`unconfigureCalls=1`，`destroyCalls` 共 2 次：外部调用 + shutdown），2s 后重试恢复（`adapterCalls 2`、devices 2、submits 76→143）。
  - **冻结帧**：触发 `uncapturederror` 后连续两张截图 changed pixels = 0，确认 `unconfigure`+`destroy` 保留最后画面。
  - **回归**：BUG-05 更新后的 5 项（A/A2、B 新语义、C、D）通过；BUG-06 6 项、BUG-12 6 项、BUG-13 3 项通过；`oxlint`、`eslint` 0 报错，`oxfmt --check` 通过。
- **风险**：涉及设备生命周期；已用 WeakSet 区分主动销毁与真实丢失，各路径显式安排或抑制重试。`uncapturederror` 之后不再可能因后续外部 `destroy` 触发重试（符合确定性错误不重试）；帧内错误比此前更早进入重试（不再等待 lost 事件），仍受同一限流与重试上限约束。

---

## 三、极低概率 / 理论边界（暂不建议优先处理）

| 编号 | 问题 | 位置 | 说明 / 建议 |
|---|---|---|---|
| BUG-14 | 画布 backing size 未按 `device.limits.maxTextureDimension2D` 限制 | [js/particles.js:1627-1667](js/particles.js#L1627-L1667)、[js/particles.js:1428-1438](js/particles.js#L1428-L1438) | 最小保证限制 8192；如 5K2K@200% 得 10240×4320、8K@150% 也会超，可能 `getCurrentTexture()` 触发 validation error → 永久 shutdown。普通显示器/4K 不会遇到。 |
| BUG-15 | `setSpeed` 极小正数可令 `1500 / x` 溢出为 `Infinity` | [js/particles.js:1809-1816](js/particles.js#L1809-L1816) | 如 `x=1e-320` → speedFactor Infinity → 位置 NaN。UI 滑杆范围 500–3500，实际不可达；若追求可防御，可要求 `Number.isFinite(SPEED_REF / x)`。 |

---

## 四、非代码注意

- **本地存在未跟踪的 `music/bgm.flac`**（36,325,697 字节，被 `.gitignore` 忽略，已确认不是 git 跟踪文件）。README / `project.json` 描述仍写「本作品未附带 music/bgm.flac」。如果直接从当前目录打包发布，这个文件会被上传；需要确认版权与描述一致性。
- 除 BUG-01、BUG-03、BUG-04、BUG-05、BUG-06、BUG-07、BUG-09、BUG-10、BUG-11、BUG-12、BUG-13、BUG-16 已在 2026-12-14 修复外，其余问题均在 commit `5ab6fa2` 上确认；本轮改了 `js/audio.js`、`js/particles.js`、`js/datetime.js`、`js/settings.js`、`types/wallpaper-engine.d.ts`、`project.json`、`music/README.md`、`music/README.en.md`、`README.md`、`README.en.md`、`CLAUDE.md` 与这份报告。

---

## 五、本次已验证通过（无需修）

- **静态**：oxlint 0 warning / 0 error（88 rules）；eslint 0 报错；`project.json` 是合法 UTF-8 JSON；10 个属性索引/order/默认值一致；15 个 token 在 3 种语言中都存在。
- **WebGPU / 渲染**（Chrome 158 真实 GPU，非 mock）：
  - WGSL 编译、compute/render pipeline 创建无报错，无 `uncapturederror`；横屏、竖屏、resize 下渲染正常；
  - uniform 布局（compute 7 字段 / 28 B，render 13 f32 / 52 B，offset 24 的 extrap 写入、byte 48 的 `nearDist`）与 GPU 读回一致；
  - 风场 `TIME_WRAP=200π` 是全部频率的公共周期，1 phase = 1 秒；共享 `windDelta`/`wrapRange` 与 compute/vertex 累加顺序一致；
  - `farFadeEnd > MAX_DIST` 在高宽比 1e-4～1e4 内恒成立（最小约 2073.6），x/y 环绕面在可见深度外，z 两端各有 16 单位透明缓冲；
  - `setCount(0)` 确实停止 rAF 并清空 canvas；count 1/300/500/1000、粉色、speed、0→1 恢复均正常。
- **音频**：正常播放/淡入淡出、快速反切、音量 0/100 斜坡、缺失文件 error 提示与停止重试、允许自动播放的完整路径、自动播放被拦截后的真实点击恢复均通过；默认关闭时不会发起 `bgm.flac` 请求。
- **日期时间**：12/24 小时制中文/英文边界、周/月数组、整秒对齐、visibility 恢复、显隐停表、偏移端点映射（-100→0%、0→50%、100→100%）、CSS 初始位置与 JS 默认值（X=100，Y=90→top 95%）都正确。
- **设备生命周期**：真实 `device.destroy()` → 2 秒后新 device 恢复、3 次重试预算、6 次/10 分钟丢失限流逻辑均通过；BUG-04 的恢复首帧补帧、BUG-05 的 lost 竞态与 BUG-06 的初始化重试均已单独修复并验证。
- **最新提交 `5ab6fa2`**：默认 `_speedFactor=0.75` 与 `aSpeed=2000` 一致；`ui_`→`user_` 迁移符合官方 localization 文档（新 token 必须 `user_`；旧 `ui_` 由编辑器兼容），没有引入回归。

---

## 六、建议决策

- **BUG-01、BUG-03、BUG-04、BUG-05、BUG-06、BUG-07、BUG-09、BUG-10、BUG-11、BUG-12、BUG-13、BUG-16 已修**；剩下如果只修最值得的 1 项：BUG-02（先确认你想让时钟离任务栏多远）。
- **想低成本清理**：BUG-08（繁体文案）。
- 其余（BUG-08、14～15）建议先记录，按实际遇到频率再处理。

回复要修的编号即可（如「修 01 02 08 11」），我会按上面的建议逐项改并补对应回归测试。
