# 首页封面（Hero）实现方案 v1
n> **v2 已部分取代本文档**，见 `hero-cover-plan-v2.md`。本文第 3 节（排版）和第 6 节（标题）仍然有效。

> 本文档是给编码 agent 的完整施工说明。设计已经和用户确认，**不要自行增删功能**。遇到文档没覆盖的问题，或者某个参数调不出好效果，停下来向用户说明情况并询问，不要擅自改设计。

---

## 0. 工作规则（必读）

1. 项目是 Astro 7 静态站点，Node 22。开发服务器用 `astro dev --background` 启动，用 `astro dev stop / status / logs` 管理（见 `AGENTS.md`）。用到 Astro API 时先查 https://docs.astro.build ，不要凭记忆猜。
2. **不要 commit**，除非用户明确要求。每完成一个里程碑（第 9 节），向用户汇报并等待确认再继续。
3. **不要碰 `src/content/`**，git status 里那些删除是用户自己的改动。
4. 代码注释和日志用美式英文，函数文档注释用第三人称单数（"Returns ...", "Builds ..."）。
5. 不引入 React、three.js、OGL 或其他渲染库。只用原生 WebGL2 + TypeScript。
6. 第 5、6 节里的数值都是**起始值**，允许为了效果微调，但调整后要在汇报里列出改了什么。
7. 本版本**不做**：风、开场动画、鼠标涟漪、陀螺仪、对焦/景深模糊、清晰度变化、斜射光。不要"顺手"加上。

---

## 1. 设计概要

- 背景：莫奈《Water Lily Pond》（1900，芝加哥艺术博物馆 1933.441，CC0），铺满整个首屏。
- 鼠标移动时，画面按深度图做视差，模拟视角平移：远处（树、垂柳、倒影）移动慢，近处（前景睡莲、左侧灌木）移动快。
- 鼠标静止 2 秒或离开窗口后，视角沿一条缓慢的利萨如曲线"呼吸漂移"。触屏设备始终处于漂移模式。
- 水面微动：倒影区域做横向行波晃动，睡莲做极轻的整体漂浮。
- 底部有固定的"阅读层"（模糊 + 深赭色渐变），上面放标题 "Hilda"。副标题 "an enthusiast of this awesome world" 放在顶栏品牌区的第二行。
- 排版参考 iankduncan.com 的骨架：左上 logo + 名字，顶部等宽字体编号导航，细分隔线，左侧 `+` 刻度，底部超大名字完整贴着屏幕下沿。配色全部取自画面。
- 标题有两个方案：**A（默认）**实心奶油色字；**B** 字母区域是"擦干净的窗"，透出清晰原色的画面。先完成 A，再完成 B，通过 URL 参数切换对比。
- 往下滚动就是正常文档流的正文，封面没有滚动特效。

---

## 2. 文件结构

```
docs/hero-cover-plan.md            本文档
scripts/hero/build_assets.py       离线资源生成脚本（uv 运行，不进入构建）
scripts/hero/regions.json          深度修正与水面区域的多边形定义
scripts/hero/.cache/               模型输出缓存（加入 .gitignore）
scripts/hero/debug/                调试叠加图（加入 .gitignore）
src/assets/hero/water-lily-pond.jpg   原画，从 picture/1933.441 - Water Lily Pond.jpg 复制并改名
public/hero/depth.png              深度图，1024w，8-bit 灰度，白=近
public/hero/masks.png              水面遮罩，1024w，RGB（无 alpha）：R=倒影水面，G=睡莲，B=保留（全 0）
public/hero/painting-soft.webp     800w 模糊版，用于底部阅读层
src/layouts/BaseLayout.astro       html/head/body，全局字体与 CSS 变量
src/styles/global.css              全局样式
src/components/hero/Hero.astro     封面组件（DOM + 静态图 + canvas）
src/components/hero/renderer.ts    WebGL2 渲染器
src/components/hero/shaders.ts     顶点/片元着色器源码（导出字符串）
src/components/hero/input.ts       指针输入、空闲检测、漂移、平滑
src/components/hero/crop.ts        裁切计算（canvas 与静态图共用同一套参数）
src/components/hero/titleMask.ts   方案 B 的文字遮罩绘制
src/pages/index.astro              首页：Hero + 正文占位
```

`picture/` 目录里的原文件不要移动或修改。

---

## 3. 排版与样式

### 3.1 配色（CSS 变量，定义在 global.css 的 `:root`）

| 变量 | 值 | 用途 |
|---|---|---|
| `--cream` | `#EFE6D8` | 主文字、线条（取自睡莲高光） |
| `--ochre-deep` | `#1F140E` | 页面背景、阅读层着色（取自倒影暗部） |
| `--line` | `rgb(239 230 216 / 0.2)` | 分隔线 |
| `--muted` | `rgb(239 230 216 / 0.6)` | 导航编号等次要文字 |

着色器里的 `TINT` 颜色必须与 `--ochre-deep` 一致。

### 3.2 字体（自托管，npm 安装）

```
npm i @fontsource-variable/inter-tight @fontsource-variable/jetbrains-mono
```

- 无衬线（标题、名字、正文）：`"Inter Tight Variable"`
- 等宽（导航、编号）：`"JetBrains Mono Variable"`

在 `BaseLayout.astro` 的 frontmatter 里 `import` 这两个包。安装后到 `node_modules/@fontsource-variable/*/` 下确认实际的 font-family 名称，以实际为准。

### 3.3 布局（Hero 高度 `100svh`，`position: relative; overflow: hidden`）

层级从下到上：静态 `<img>` → `<canvas>` → 文字与装饰层。

```
┌──────────────────────────────────────────────────────────────────────┐
│ (H) Hilda           │ 01 SCIENCE   │ 03 CS       │            Index [+] │  ← 顶栏，高 72px
│     an enthusiast of this awesome world │ 02 MATH │ 04 DAILY │        │
├──────────────────────────────────────────────────────────────────────┤  ← 1px var(--line)
│ ■                                                                    │
│ +                                                                    │
│ +                                                                    │
│ +   H i l d a      （超大字号，字形底部抵着屏幕下沿）          │
└──────────────────────────────────────────────────────────────────────┘
```

**顶栏**（`position: absolute; top:0; left:0; right:0; height:72px; border-bottom:1px solid var(--line)`；左右内边距 `clamp(20px, 3vw, 48px)`）

- 左侧品牌：36px 圆形，`1px solid var(--cream)` 描边，中间一个 "H"（Inter Tight，16px，500）。右边两行文字：`Hilda`（15px，500）和 `an enthusiast of this awesome world`（15px，400，`--muted`）。
- 中部导航：4 个栏目分两列，每列两行，列之间用 1px `var(--line)` 竖线分隔，竖线贯穿顶栏全高（参考站就是这样）。文字用 JetBrains Mono，12px，大写，`letter-spacing: 0.08em`；编号 `01`～`04` 用 `--muted`，后面空一格接栏目名。
  - 栏目（临时占位）：`01 SCIENCE`、`02 MATH`、`03 CS`、`04 DAILY`。`href` 暂时都写 `#`。
- 右侧：`Index` 文字（Inter Tight 15px）加一个 16px 的方框加号图标（1px 描边方框，内部一个 `+`），用内联 SVG。`href="#"`。
- 窄屏（`max-width: 720px`）：隐藏中部导航和品牌的第二行，只保留 logo、名字和 Index。

**左侧刻度**（`position:absolute; left: clamp(20px, 3vw, 48px)`）

- 从顶栏下方开始：一个 6px 实心小方块（`top: 150px`），之后在 `top: 300px / 450px / 600px` 各放一个 `+`（12px，1px 线宽的 SVG，颜色 `var(--cream)`，不透明度 0.7）。超出 hero 高度的不显示（父元素 overflow hidden 即可）。
- 纯装饰，`aria-hidden="true"`。

**标题区**（`position:absolute; left: clamp(20px, 4.5vw, 72px); bottom: 0`）

- `h1` "Hilda"：Inter Tight，`font-size: clamp(6.5rem, 22vw, 26rem)`，`font-weight: 400`，`line-height: 0.8`，`letter-spacing: -0.035em`，颜色 `var(--cream)`。用 `margin-bottom: -0.02em` 让字形底部贴着屏幕下沿，并保持字形完整。
- 文字层 `pointer-events: none`（链接除外），不影响鼠标跟踪。

**正文占位**（Hero 之后）

```html
<main id="content"> <section> 正文内容（待定）</section> </main>
```

`min-height: 100vh`，背景 `var(--ochre-deep)`，文字 `var(--cream)`，内边距与顶栏一致。只是为了能滚动，不做设计。

### 3.4 静态图与 canvas

- 静态图用 `astro:assets` 的 `<Picture>`（先查文档确认 Astro 7 的用法），`formats={['avif','webp']}`，`widths={[1600, 2400, 3000]}`，`sizes="106vw"`，`loading="eager"`，`fetchpriority="high"`。
  - alt：`Claude Monet, Water Lily Pond, 1900`
  - 样式：`position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position: var(--hero-pos); transform: scale(1.06)`（`transform-origin` 默认 center）。
- `--hero-pos` 定义为 `55% 43%`。**canvas 的裁切必须和静态图像素级一致**（第 5.2 节），这样 canvas 淡入时画面不会跳。
- canvas：`position:absolute; inset:0; width:100%; height:100%; opacity:0; transition: opacity 600ms ease`，`aria-hidden="true"`。渲染出第一帧后把 opacity 设为 1。

---

## 4. 离线资源生成（`scripts/hero/build_assets.py`）

### 4.1 运行方式

本机没有全局 python，用 uv。脚本头部写 PEP 723 内联依赖：

```python
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "opencv-python-headless", "torch", "transformers"]
# ///
```

运行：`uv run scripts/hero/build_assets.py [--reuse-depth]`

- 深度模型：`depth-anything/Depth-Anything-V2-Base-hf`，用 `transformers` 的 `pipeline("depth-estimation")`，CPU 即可。
- 用户在中国大陆，如果 Hugging Face 下载失败，设置 `HF_ENDPOINT=https://hf-mirror.com` 重试。仍然失败就用 `--no-model` 模式：深度完全由 regions.json 生成（见 4.3），并告知用户。
- 模型原始输出缓存到 `scripts/hero/.cache/depth_raw.png`（16-bit）。`--reuse-depth` 时直接读缓存，方便反复调区域参数。
- 把 `scripts/hero/.cache/` 和 `scripts/hero/debug/` 加入 `.gitignore`。

### 4.2 坐标约定

`regions.json` 里所有坐标都是**归一化坐标** `[x, y]`，原点在原画左上角，x 向右、y 向下，范围 0～1。原画尺寸 3000×2668。

### 4.3 深度图

约定：**值越大越近**，0 = 最远，1 = 最近。

步骤：

1. 跑模型得到相对深度（Depth Anything 输出本身就是"越大越近"），按 2%～98% 分位数归一化到 0～1。
2. 按 `regions.json` 的 `depth` 区域修正。每个区域是一个多边形 + 目标值，目标值可以是常数，也可以是沿 y 的线性渐变 `{"y0":..,"v0":..,"y1":..,"v1":..}`。多边形边缘羽化（高斯，σ = 图宽的 1.5%）。混合：`d = mix(d_model, target, 0.8 * regionWeight)`，保留 20% 模型细节。`--no-model` 时不存在 d_model，直接用目标值，区域外填 0.3。
3. 倒影覆盖：`d = mix(d, REFLECT_DEPTH, 0.8 * maskR)`，`REFLECT_DEPTH = 0.30`（起始值）。原理：倒影的视深等于被倒映物体（远处垂柳）的距离，所以倒影要像远处一样移动慢，睡莲浮在上面移动快。
4. 缩放到 1024w，高斯模糊 σ = 6px（1024w 下），8-bit 灰度 PNG 输出到 `public/hero/depth.png`。

**区域起始值**（多边形是我看画估的，必须用调试叠加图校正）：

| 区域 | 大致范围（归一化） | 目标深度 |
|---|---|---|
| 远处树丛（右上） | x 0.55～1.0，y 0～0.30 | 0.12 |
| 垂柳幕（桥后） | x 0.20～0.60，y 0～0.48 | 0.18 |
| 拱桥 | 从左端 (0.22, 0.42) 弧形延伸到右边缘；桥面上沿 y≈0.18～0.22（中右段），下沿 y≈0.36（中段）～0.45（左端），右边缘处约 0.40 | 0.45 |
| 桥下右侧芦苇 | x 0.62～1.0，y 0.38～0.56 | 0.35 |
| 远处粉色睡莲带 | x 0.28～1.0，y 0.49～0.63 | 渐变 y0.49→0.40，y0.63→0.55 |
| 前景青绿睡莲 | x 0～1.0，y 0.68～1.0（不含灌木） | 渐变 y0.68→0.60，y1.0→1.0 |
| 左侧灌木 | 多边形约 (0,0.22) (0.12,0.21) (0.25,0.30) (0.30,0.45) (0.30,0.60) (0.25,0.75) (0.15,0.85) (0,0.87) | 0.75 |

区域有重叠时，按 JSON 数组顺序后者覆盖前者。把灌木放在最后。

### 4.4 水面遮罩

1. 在 `regions.json` 里定义 `water` 多边形：大致是 y > 0.49 的部分，减去左侧灌木多边形。
2. 在 water 内用 HSV（OpenCV：H 0～180，S/V 0～255，下面按 0～360° 和 0～1 描述，写代码时换算）逐像素分类：
   - **倒影 R**：色相在 0°～35° 或 > 330°，且 S > 0.25、V < 0.60（红褐色倒影）；或者 V < 0.28（暗部）。
   - **睡莲 G**：色相在 80°～200° 且 V > 0.35（青绿叶片）；或者 V > 0.70 且 S < 0.35（粉白花朵）。
   - 两者都不满足的像素：都为 0。
3. `regions.json` 里可以定义 `reflectionOnly` 多边形，强制该区域内都算倒影。起始放一个：画面中下部黄绿色的垂柳倒影，约 x 0.42～0.56，y 0.62～0.80。
4. 后处理：形态学开运算 + 闭运算（3px 核，1024w 下）去噪点；然后高斯模糊 σ = 2px 让边缘变软。保证 R + G ≤ 1。
5. 遮罩权重量化为 32 级以控制文件体积，保持 R + G ≤ 1。输出 1024w RGB PNG 到 `public/hero/masks.png`，**不要 alpha 通道**（浏览器解码带 alpha 的 PNG 时可能预乘，把 RGB 清零）。B 通道全 0，留给下个版本的"风"。

### 4.5 底部阅读层用的模糊图

原画缩放到 800w，高斯模糊 σ = 4px，输出 `public/hero/painting-soft.webp`（quality 80）。

### 4.6 调试输出（必须生成，供用户审阅）

写到 `scripts/hero/debug/`：

- `depth_overlay.jpg`：原画 50% + 深度伪彩（如 turbo 色图）50%，并画出所有 depth 多边形的轮廓和名字。
- `masks_overlay.jpg`：原画上叠加，R 区域染红、G 区域染绿，各 50%，并画出 water 和 reflectionOnly 的轮廓。
- `depth.png`、`masks.png` 的原样副本。

每次调完参数，用 Read 工具查看这两张叠加图，自己检查多边形是否贴合画面内容，再交给用户审阅。

---

## 5. WebGL 渲染器

### 5.1 总体

- 一个全屏三角形，一个片元着色器完成全部效果：裁切映射 → 视差 → 水面位移 → 采样 → 阅读层 → 标题遮罩（B）。
- 纹理加载设置：
  - 所有纹理：`UNPACK_FLIP_Y_WEBGL = false`。着色器里统一用 y 向下的 uv（第 5.3 节会翻转 gl_FragCoord）。
  - 深度图和遮罩（数据纹理）：`UNPACK_COLORSPACE_CONVERSION_WEBGL = NONE`，`UNPACK_PREMULTIPLY_ALPHA_WEBGL = false`，`LINEAR` 过滤，`CLAMP_TO_EDGE`。
  - 原画：直接用页面上 `<img>` 的 `currentSrc`（等它 `decode()` 完成后上传），不要再下载一次。开启 mipmap（`generateMipmap`，`LINEAR_MIPMAP_LINEAR`）。
- canvas 尺寸：`clientWidth/Height × min(devicePixelRatio, 1.5)`。用 `ResizeObserver` 监听，变化时重算尺寸和裁切 uniform。
- 渲染循环：`requestAnimationFrame`。Hero 不在视口内（`IntersectionObserver`）或标签页隐藏（`visibilitychange`）时停止循环，回来时恢复。恢复时 dt 要截断（最多 50ms），避免漂移跳变。
- `webglcontextlost`：停止循环，把 canvas 设回 opacity 0，露出静态图，不再尝试恢复。

### 5.2 裁切（`crop.ts`）

完全复刻 CSS 的 `object-fit: cover` + `object-position: px py` + `scale(1.06)`：

```ts
// imgAR = 3000/2668, viewAR = width/height (CSS pixels)
// p = {x: 0.55, y: 0.43}  (must match --hero-pos)
const sx = Math.min(1, viewAR / imgAR); // visible width as a fraction of the image
const sy = Math.min(1, imgAR / viewAR); // visible height as a fraction of the image
const ox = p.x * (1 - sx);
const oy = p.y * (1 - sy);
// uniform uCrop = [ox, oy, sx, sy], uniform uZoom = 1.06
```

`p` 和 `--hero-pos` 只能定义一处：在 `crop.ts` 里导出常量，`Hero.astro` 用它生成内联的 `style="--hero-pos: 55% 43%"`。

验证方法：开发时加一个 `?debug=crop` 模式，canvas 只画原画、不加任何效果，opacity 设为 0.5，和静态图重叠时应该看不出重影。

### 5.3 片元着色器（参考实现）

下面是参考实现，可以直接用，也可以在不改变效果的前提下整理。

```glsl
#version 300 es
precision highp float;

uniform sampler2D uPaint;   // full painting, sRGB as-is
uniform sampler2D uSoft;    // blurred painting for the reading layer
uniform sampler2D uDepth;   // r: depth, 1 = near
uniform sampler2D uMask;    // r: reflection water, g: lily pads
uniform sampler2D uTitle;   // r: title glyph coverage in screen space (mode B)
uniform vec2  uRes;         // canvas size in device pixels
uniform vec4  uCrop;        // ox, oy, sx, sy in image uv (y down)
uniform float uZoom;        // 1.06
uniform vec2  uView;        // smoothed view offset, each axis in [-1, 1]
uniform float uTime;        // seconds
uniform float uWater;       // water motion strength, 0..1 (0 when reduced)
uniform int   uTitleMode;   // 0 = A, 1 = B
uniform int   uDebug;       // 0 off, 1 depth, 2 masks, 3 crop

out vec4 outColor;

const float PIVOT = 0.45;                 // depth that stays still (the bridge)
const vec2  PARALLAX = vec2(0.030, 0.020);// screen fraction per unit depth difference
const vec3  TINT = vec3(0.1216, 0.0784, 0.0549); // #1F140E

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void main() {
  vec2 s = gl_FragCoord.xy / uRes;
  s.y = 1.0 - s.y;                                  // screen uv, y down
  vec2 base = uCrop.xy + (0.5 + (s - 0.5) / uZoom) * uCrop.zw;

  if (uDebug == 3) { outColor = vec4(texture(uPaint, base).rgb, 1.0); return; }

  // Parallax: fixed-point search so the sampled depth matches the displaced point.
  vec2 shift = uView * PARALLAX * uCrop.zw / uZoom;
  vec2 uv = base;
  for (int i = 0; i < 5; i++) {
    float d = texture(uDepth, uv).r;
    uv = clamp(base + shift * (d - PIVOT), 0.0, 1.0);
  }

  float d = texture(uDepth, uv).r;
  vec3 m = texture(uMask, uv).rgb;

  // Water: row-wise horizontal wobble on reflections, denser rows in the distance.
  float freq = mix(260.0, 70.0, d);
  float phase = uv.y * freq + uTime * 1.3
              + noise(vec2(uv.x * 3.0, uv.y * 25.0) + uTime * 0.08) * 4.0;
  float dx = m.r * 0.0016 * mix(0.5, 1.0, d) * sin(phase);
  // Lily pads: tiny coherent drift, no shape distortion.
  vec2 drift = m.g * 0.0005 * (vec2(noise(uv * 5.0 + uTime * 0.12),
                                    noise(uv * 5.0 + vec2(17.3, 4.1) + uTime * 0.12)) - 0.5) * 2.0;
  uv = clamp(uv + (vec2(dx, 0.0) + drift) * uWater, 0.0, 1.0);

  if (uDebug == 1) { outColor = vec4(vec3(d), 1.0); return; }
  if (uDebug == 2) { outColor = vec4(mix(texture(uPaint, uv).rgb, m, 0.5), 1.0); return; }

  vec3 col  = texture(uPaint, uv).rgb;
  vec3 soft = texture(uSoft, uv).rgb;

  float title = (uTitleMode == 1) ? texture(uTitle, s).r : 0.0;
  float bottom = smoothstep(0.62, 1.0, s.y);        // bottom ~38% of the screen
  float w = bottom * (1.0 - title);
  col = mix(col, soft, w * 0.85);
  col = mix(col, TINT, w * 0.45);
  col = mix(col, TINT, smoothstep(0.14, 0.0, s.y) * 0.30); // soft top band for the header
  col *= 1.0 + 0.06 * title;                       // mode B: windows read slightly brighter

  outColor = vec4(col, 1.0);
}
```

方向检查（必须做）：鼠标向右移动时，前景睡莲和左侧灌木应向**左**移动，远处树丛轻微向**右**移动，拱桥基本不动。如果方向反了，把 `shift` 取反。

### 5.4 输入、空闲漂移与平滑（`input.ts`）

- 监听 `window` 的 `pointermove`，只处理 `pointerType === 'mouse'`（或 `'pen'`）。把位置归一化到 `[-1, 1]`（视口中心为 0）作为 `mouse`。
- `document` 的 `pointerleave`（或 `mouseout` 且 `relatedTarget === null`）时立即进入空闲。
- 空闲判定：距上次鼠标移动 ≥ 2s，或指针已离开窗口，或设备没有精确指针（`matchMedia('(hover: hover) and (pointer: fine)')` 不匹配时始终空闲）。
- 漂移目标（利萨如曲线）：

  ```ts
  const T = 23; // seconds
  drift = {
    x: 0.35 * Math.sin((2 * Math.PI * t) / T),
    y: 0.35 * Math.sin((2 * Math.PI * t * 1.37) / T + 1.1),
  };
  ```

- 混合权重 `idleW`：空闲时用 1.5s 线性升到 1，鼠标一动就用 0.4s 降到 0。`target = lerp(mouse, drift, smoothstep(idleW))`。
- 平滑：`view += (target - view) * (1 - Math.exp(-dt * 4))`，dt 单位为秒。把 `view` 传给 `uView`。
- 进入页面时 `view` 从 `(0, 0)` 开始。

### 5.5 降级与无障碍

- `prefers-reduced-motion: reduce`：**不初始化 WebGL**，只显示静态图。标题自动使用方案 A。监听该媒体查询的变化不是必须的，刷新页面生效即可。
- 拿不到 WebGL2 上下文、或任一纹理加载失败：保持静态图，标题用方案 A，在控制台 `console.warn` 一条英文说明。
- canvas `aria-hidden="true"`。h1 始终是真实 DOM 文字（方案 B 里也是），可选中、可被读屏读到。

### 5.6 调试参数

通过 URL 查询参数读取，仅用于开发和对比，不需要在界面上暴露：

- `?debug=depth` / `?debug=masks` / `?debug=crop`
- `?title=a`（默认）/ `?title=b`
- `?debug=title`：方案 B 下把 h1 设为半透明红色，用来检查文字遮罩和 DOM 文字是否对齐

---

## 6. 标题方案

### 6.1 方案 A（默认，先做）

- h1 是实心 `var(--cream)` 文字，固定在屏幕平面，不参与视差，画面在它后面移动。
- 着色器里 `uTitleMode = 0`，底部阅读层整片生效。

### 6.2 方案 B（A 完成并经用户确认后再做）

效果：底部仍有阅读层的模糊和暗色，但 "Hilda" 五个字母的区域内阅读层不生效，透出清晰、原色、正在视差和水波中流动的画面，像擦干净的窗。

实现（`titleMask.ts`）：

1. 等 `document.fonts.ready` 后再绘制。
2. 建一个离屏 `<canvas>`，尺寸等于 WebGL canvas 的像素尺寸。
3. 用 `getComputedStyle(h1)` 拿到 font-weight、font-size、letter-spacing，乘以同样的像素比后设置 `ctx.font` 和 `ctx.letterSpacing`。
4. 定位：对 h1 的文本节点建一个 `Range`，用 `range.getBoundingClientRect()` 拿到文字框，减去 canvas 的 `getBoundingClientRect()` 偏移。`ctx.textBaseline = 'alphabetic'`，基线 y = `rect.top + measureText(text).fontBoundingBoxAscent`（都乘像素比）。用白色 `fillText`。
5. 上传为 `uTitle` 纹理（`R8` 或 `RGBA` 都行，着色器只读 `.r`），`FLIP_Y = false`，与 `s`（y 向下）直接对应。
6. resize、字体加载完成时重新绘制并上传。
7. DOM 上的 h1：`color: transparent`，加一圈很淡的描边 `-webkit-text-stroke: 1px rgb(239 230 216 / 0.35)`，保证在画面较暗的位置仍能读出字形。
8. 用 `?debug=title` 检查对齐：红色 DOM 文字和"窗口"应完全重合。偏差超过 1 个 CSS 像素就要修。

如果 `ctx.letterSpacing` 在某浏览器不可用，退化为逐字符绘制（用 `measureText` 累加宽度 + letter-spacing）。

---

## 7. 性能目标

- 桌面集显、1080p 下稳定 60fps。
- 首屏：静态图立即可见（LCP 元素就是它），canvas 加载完成后淡入，不阻塞首屏。
- `depth.png` + `masks.png` + `painting-soft.webp` 合计应在 300KB 以内。超出就降低尺寸或压缩，并汇报。
- 渲染脚本用 Astro 组件里的普通 `<script>` 引入（Astro 会打包成模块），不需要 client island 框架。

---

## 8. 验收清单

每个里程碑结束时逐项自查，在汇报中列出结果：

- [ ] `npm run build` 通过，无 TypeScript 错误。
- [ ] 无 WebGL 时（可以临时强制返回 null 来测）、reduced motion 时，页面显示静态图和方案 A，布局完整。
- [ ] `?debug=crop` 下 canvas 和静态图无重影；canvas 淡入时画面不跳。
- [ ] 视差方向正确（见 5.3），任何鼠标位置都不露出画面边缘。
- [ ] 鼠标静止 2s 后开始漂移，再动鼠标时平滑交还，全程无跳变。
- [ ] 水面：倒影有横向波动，睡莲只轻微漂浮、不变形；岸上的树、桥、灌木完全不动（只有视差）。
- [ ] 滚出 hero 后渲染循环停止（可用 `console.debug` 临时验证，完成后删掉）。
- [ ] 窄屏（375px 宽）下布局不破，标题不溢出到不可读。
- [ ] 顶栏、刻度、标题与参考截图 `picture/Screenshot 2026-11-27 193729.png` 的骨架一致（只比较排版，不比较配色和特效）。

如果可以，用 Playwright 截图辅助检查（`npx playwright` 需要下载浏览器，先问用户是否同意）。截图建议：默认、鼠标在最左、鼠标在最右、`?debug=depth`、`?debug=masks`、`?title=b`。

---

## 9. 里程碑（按顺序，每步完成后汇报并等待确认）

**M1 静态排版**
复制原画到 `src/assets/hero/`，安装字体，建 BaseLayout、global.css、Hero.astro（只有静态图和文字层）、index.astro、正文占位。完成第 3 节全部内容。

**M2 离线资源**
写 `build_assets.py` 和 `regions.json`，生成深度图、遮罩、模糊图和调试叠加图。自己先看叠加图修正多边形，然后**把两张叠加图的路径交给用户审阅**，这一步用户确认后才能进入 M3。

**M3 渲染器：裁切 + 视差 + 漂移 + 阅读层**
renderer.ts、shaders.ts（先令 `uWater = 0`）、input.ts、crop.ts，以及降级、暂停、调试参数。

**M4 水面微动**
打开 `uWater = 1`，调波动参数。如果倒影和睡莲交错处出现明显撕裂，优先加大遮罩的模糊，其次把 `REFLECT_DEPTH` 往局部深度靠，调整后重新生成资源，并汇报。

**M5 方案 B**
实现第 6.2 节，通过 `?title=b` 切换。向用户说明如何对比 A 和 B，由用户决定最终用哪个。

---

## 10. 待办（下一迭代，本版不做）

- **风**：用一个低频噪声表示风，同时驱动水波强弱和垂柳摆动（柳条顶部固定，越往下摆幅越大）。遮罩 B 通道预留给垂柳。
- 顶部导航的正式栏目和链接（目前是占位）。
- 画作出处署名的位置与样式。
