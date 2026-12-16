# 雪中 Miku — Wallpaper Engine 动态壁纸

[English](README.en.md)

> **「雪中 Miku」** 是一张 4K 分辨率的 Wallpaper Engine 网页壁纸，以冬季雪景为背景，叠加 WebGPU 驱动的粒子雪花动画，营造静谧浪漫的冬日氛围。

[![Steam 创意工坊](https://img.shields.io/badge/Steam-创意工坊-1a1a2e?logo=steam)](https://steamcommunity.com/sharedfiles/filedetails/?id=3755473060)

---

## 🎨 预览

![预览图](preview.jpg)

## 🖼️ 原画信息

- **原画师**：千夜 QYS3（[Pixiv ID: 7210261](https://www.pixiv.net/users/7210261)）
- **授权状态**：已获得原画师授权使用

---

## ✨ 特性

- **WebGPU 粒子系统** — 基于 compute shader 的 GPU 加速雪花物理模拟，支持最多 1000 个粒子同时渲染
- **时间外推渲染** — 顶点着色器内对粒子位置进行时间外推，使动画与显示器刷新率解耦，告别帧率波动带来的卡顿感
- **可调节参数** — 通过 Wallpaper Engine 属性面板实时调整粒子数量、降落速度、颜色（白/粉）和壁纸显示方式
- **背景音乐** — 默认关闭，支持循环播放；音量与开关均在属性面板内可调。Wallpaper Engine 正常自动播放，普通浏览器预览若被策略拦截则静默退避重试，不弹提示打断观感
- **日期时间** — 以屏幕中心为基准，默认参数把组件放到右下角；显示语言优先跟随 Wallpaper Engine 界面语言（`applyGeneralProperties.language`，zh-* 中文、其余英文），普通浏览器预览没有引擎回调时回退到浏览器语言 / 中国时区启发式；12/24 小时制、显隐和 X/Y 位置均可从属性面板独立控制，按整秒边界刷新
- **CSS 图层叠加** — 背景图片由 CSS 层常驻渲染，WebGPU 透明 canvas 叠加粒子层，浏览器合成器高效合成
- **零闪烁切换** — 粒子缓冲区按最大容量预分配，调整数量时只改 uniform 与分发数量（不重建缓冲区），已有粒子保持动画状态不重置
- **4K 原生支持** — 针对高分辨率显示器优化，结合 `devicePixelRatio` 自适应画布分辨率

---

## 🎮 可调节属性

在 Wallpaper Engine 中右键壁纸 → **「壁纸」** → **「属性」** 即可调整：

| 属性         | 类型 | 范围 / 选项            | 默认值 | 说明                          |
|--------------|------|------------------------|--------|-------------------------------|
| 粒子数量     | 滑块 | 0 – 1000               | 500    | 控制粒子数量（活跃粒子总数，屏幕可见约为三成） |
| 粒子速度     | 滑块 | 500 – 3500             | 2000   | 数值越大雪花降落越慢          |
| 壁纸显示方式 | 下拉 | 填充 / 等比缩放 / 原始尺寸 | 填充   | 控制背景图片的缩放方式        |
| 使用粉色粒子 | 开关 | 开 / 关                | 关     | 开启后雪花变为粉色（#F5B3BC） |
| 播放背景音乐 | 开关 | 开 / 关                | 关     | 需要 `music/bgm.flac`；默认关闭，避免无音频时发起 404 请求 |
| 背景音乐音量 | 滑块 | 0 – 100                | 35     | 调整时音量平滑过渡，不会突跳  |
| 显示日期时间 | 开关 | 开 / 关                | 开     | 关闭后右下角隐藏，并停止刷新定时器 |
| 时间制式     | 下拉 | 24 小时 / 12 小时      | 24 小时 | 独立于中英文，切换 `HH:mm:ss` 或 `h:mm:ss AM/PM` |
| 水平偏移     | 滑块 | -100 – 100             | 100    | 0 = 屏幕中心，-100 = 左边缘，100 = 右边缘；默认贴右边缘 |
| 垂直偏移     | 滑块 | -100 – 100             | 90     | 0 = 屏幕中心，-100 = 上边缘，100 = 下边缘；默认靠近底部 |

> **背景音乐默认关闭；仓库不附带音频文件（仅支持 `.flac`）**：如果你的壁纸包
> 里没有 `music/bgm.flac`，把音频放进 `music/` 并改名成 `bgm.flac`，然后在
> 属性面板里打开音乐开关（若之前已经开着并加载失败，关掉再打开一次即可重新读取文件，不必切壁纸或重启）。完整步骤（含扩展名被隐藏、
> Workshop 更新覆盖等常见坑）见 **[`music/README.md`](music/README.md)**。
> mp3 / m4a / wav / ogg 不会播放，需先转成 flac（`ffmpeg -i 你的音乐.mp3 bgm.flac`）。
> 没有该文件时壁纸其余部分照常运行，控制台只提示一次加载失败。

---

## 🏗️ 技术架构

```
Miku/
├── index.html           # 入口 HTML — CSS 背景 + WebGPU canvas + 日期时间叠加
├── project.json         # Wallpaper Engine 壁纸元数据 & 属性定义
├── preview.jpg          # 创意工坊预览图
├── images/
│   └── bg.webp          # 4K 背景原画（无损 WebP）
├── music/
│   ├── README.md        # 「如何添加背景音乐」教程（中文）
│   ├── README.en.md     # 「如何添加背景音乐」教程（英文）
│   └── bgm.flac         # 背景音乐（需自备，不入库）
├── js/
│   ├── settings.js      # Wallpaper Engine 属性监听桥 — 引擎 ↔ JS 模块的桥梁
│   ├── particles.js     # WebGPU 粒子系统 — compute/render pipeline、缓冲区管理、帧循环
│   ├── audio.js         # 背景音乐 — 循环播放、淡入淡出、自动播放拦截的静默重试
│   ├── datetime.js      # 右下角日期时间 — 本地时间、整秒对齐刷新
│   └── background.js    # 背景显示模式 — CSS background-size 切换
├── types/
│   └── wallpaper-engine.d.ts   # 引擎注入的全局接口声明（供 IDE 类型检查）
└── CLAUDE.md            # 项目开发文档（面向 AI 辅助开发）
```

### 数据流

```
Wallpaper Engine 属性面板
        │
        ▼
window.wallpaperPropertyListener.applyUserProperties(props)
        │
        ├──→ particles.setCount(n)       → GPU uniform 更新
        ├──→ particles.setSpeed(s)       → GPU uniform 更新
        ├──→ particles.setPink(bool)     → GPU uniform 更新
        ├──→ audio.setVolume(level)      → <audio> volume 平滑过渡
        ├──→ audio.setMusicEnabled(bool) → 淡入播放 / 淡出暂停
        ├──→ datetime.setVisible(bool)   → 显示 / 隐藏日期时间
        ├──→ datetime.setTimeFormat(v)   → 12 / 24 小时制切换
        ├──→ datetime.setOffsetX(v)      → 水平偏移
        ├──→ datetime.setOffsetY(v)      → 垂直偏移
        └──→ background.setDisplayMode() → CSS background-size 更新
```

`datetime.js` 的日期语言优先跟随 Wallpaper Engine 通过 `applyGeneralProperties` 传入的界面语言（普通浏览器预览没有回调时回退到浏览器语言 / 时区启发式）；`settings.js` 启动时调用它的 `start()`，并把 `customtimeformat` / `customdatetime` / `customoffsetx` / `customoffsety` 分别转发给对应的 setter。

### WebGPU 粒子系统设计

```
Compute Pass（ping-pong，按固定步长 1/60s 循环）
├─ buf0 ──→ compute shader ──→ buf1    物理步进 + 边界环绕
├─ buf1 ──→ compute shader ──→ buf0    ping-pong 交替
│
Render Pass（每帧）
├─ 顶点着色器：实例化 billboard + 时间外推
├─ 片元着色器：径向渐变圆（smoothstep 衰减）
└─ 混合模式：premultiplied alpha
```

- **缓冲区策略**：两个存储缓冲区按 `MAX_COUNT = 1000` 预分配，ping-pong 交替读写；活跃粒子数由 uniform 控制，调整时无缓冲区重建
- **固定步长物理**：物理模拟以 60fps 固定步长推进，不受显示器刷新率影响
- **时间外推**：渲染时根据累加器余量外推粒子位置，消除物理步进与显示帧之间的时间差

### 背景音乐

音源是 `index.html` 里的 `<audio id="bgm" loop>`，`js/audio.js` 只负责播放策略：

- **自动播放容错**：Wallpaper Engine 正常放行；普通浏览器预览可能以自动播放策略为由让 `play()` 直接 reject。被拦时不弹提示、不抛异常，而是静默指数退避重试（1s → 30s 封顶），并在页面收到交互、窗口重新聚焦或重新可见时再试一次——桌面上不该出现「点击播放」的提示
- **淡入淡出**：开启 / 关闭时对 `volume` 做 1.2s 斜坡，避免「啪」地切入或切断。斜坡在**分贝域**等速推进（线性幅度斜坡听感是"前快后慢"，一半时间就冲到 -6 dB），且进度按真实时间计算——定时器漂移或被后台节流时只是台阶变粗，时长不变
- **音量跟手**：拖属性面板的音量滑块走 140ms 短斜坡（不是 1.2s），松手即到位；音量斜坡单独使用 6ms 步进（不是开关淡入的 16ms），避免一次大跳出现台阶声。斜坡基于 `setInterval` 而非 `rAF`（壁纸失焦时 `rAF` 会被停掉，音量会卡在半路）
- **无音乐时零请求**：`preload="none"` 加上开关默认关闭，没有 `bgm.flac` 时浏览器不会去抓这个文件，控制台保持干净；只有用户手动打开开关后才会首次 `play()`，届时文件缺失会提示一次并停止重试
- **文件缺失不致命**：`error` 事件触发后停止重试并提示一次，CSS 背景与粒子层不受影响
- **音源格式**：硬编码 `music/bgm.flac`，**面向用户只宣称支持 `.flac`**——路径写死，多格式等于让用户改代码。FLAC 是开放编解码器，Chromium / CEF 必定能解，不受嵌入浏览器授权裁剪的影响；代价是体积约为同长度 320 kbps mp3 的 5–10 倍（32-bit / float 编码的 FLAC 不被支持，需 16/24-bit）

---

## 🚀 开发

### 环境要求

- [pnpm](https://pnpm.io/) 包管理器

### 安装依赖

```bash
pnpm install
```

### 代码检查 & 格式化

```bash
pnpm lint          # 运行 oxlint + eslint（自动修复）
pnpm lint:oxlint   # 仅 oxlint（快速 Rust linter）
pnpm lint:eslint   # 仅 eslint
pnpm format        # oxfmt 代码格式化
```

### 开发流程

本项目为 **纯静态网页**（零构建步骤），所有代码均为浏览器原生 ES 模块，无需编译即可直接在 Wallpaper Engine 中加载：

1. 在 Wallpaper Engine 中创建一张 **「网页」** 类型壁纸
2. 将 `index.html` 的本地路径填入 Web URL
3. 修改 JS 文件后刷新壁纸即可看到效果

> **提示**：`jsconfig.json` 已配置 `@webgpu/types`，在 VS Code 等 IDE 中可获得 WebGPU API 的自动补全和类型提示。

---

## 📦 技术栈

| 技术            | 用途                                                           |
|-----------------|----------------------------------------------------------------|
| WebGPU (WGSL)   | GPU 计算与渲染 — compute shader 物理模拟 + instanced rendering |
| CSS Background  | 背景图片图层，浏览器原生合成                                   |
| ES Modules      | 模块化 JS（零打包、零转译）                                    |
| oxlint + eslint | 静态分析与代码规范                                             |
| oxfmt           | 代码格式化                                                     |

---

## 📄 许可

本项目的**源代码**采用 [MIT 许可证](LICENSE) 开源。

**第三方美术素材不在该许可范围内**：`images/bg.webp` 与 `preview.jpg` 是原画师 **千夜 QYS3**（Pixiv ID 7210261）的作品，已获授权在本壁纸项目中使用；它们不属于 MIT 许可所定义的 Software，不得单独提取、二次分发或用于其它项目。这一范围说明写在 [LICENSE](LICENSE) 正文之后的「License scope」一节。

**背景音乐同样不在 MIT 许可范围内**：`music/` 下的音频文件由使用者自行提供，仓库不附带音频，也不对其授权状况做任何担保——请确认拥有它的使用与分发权利。

---

## 🔗 相关链接

- [Steam 创意工坊](https://steamcommunity.com/sharedfiles/filedetails/?id=3755473060)
- [Wallpaper Engine](https://www.wallpaperengine.io/)
- [WebGPU 规范](https://www.w3.org/TR/webgpu/)
- [WGSL 规范](https://www.w3.org/TR/WGSL/)
