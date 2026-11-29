# 欢迎区与栏目页实现方案 v1

> 本文档是给编码 agent 的施工说明。设计已和用户确认，**不要自行增删功能**。遇到文档没覆盖的问题，或某个效果调不好，停下来说明情况并询问，不要擅自改设计。

---

## 0. 工作规则（必读）

1. Astro 7 静态站点，Node 22。开发服务器用 `astro dev --background`，用 `astro dev stop / status / logs` 管理。用到 Astro API 先查 https://docs.astro.build ，不要凭记忆猜。
2. **不要 commit**。每完成一个里程碑（第 7 节）就停下汇报。
3. 不要读取或引用 `picture/content/physics/左撇子…宇称史话.md`，那篇不是用户的文章。
4. 代码注释用美式英文，函数文档注释用第三人称单数（"Returns ...", "Builds ..."）。
5. 不引入 React 等 UI 框架。不改 hero 的 WebGL 效果（`renderer.ts`、`shaders.ts`、`camera.ts`），本文档只要求把顶栏从 hero 里拆出来。
6. 第 4 节的数值是**起始值**，允许微调，但要在汇报里列出改了什么。

---

## 1. 设计概要

排版模仿 https://www.iankduncan.com/essays （栏目页）。全站三个栏目，名字都用中文：

| 栏目 | 路由 | 说明（占位） |
|---|---|---|
| 博客 | `/blog` | 成篇的长文。 |
| 笔记 | `/notes` | 课程与自学的笔记。 |
| 随笔 | `/essays` | 生活里的片段和想法。 |

- 全站中文为主，可以自然混用英文。**不做中英双语标签**（不要写成 `博客 BLOG`）。
- 全部署名 Hilda。
- 文章**不标成熟度状态**，只显示栏目和日期。
- 每个栏目页顶部有自己的封面画。画还没选，**暂时全部用日本桥**（`src/assets/hero/water-lily-pond.jpg`），但代码里每个栏目的封面要能单独配置。

### 页面结构

```
首页 /
  ├ Hero（现有，150svh，不动）
  ├ IndexHero#welcome：标题"你好"，自我介绍（占位）
  ├ CategoryTabs：全部(当前) 博客 笔记 随笔
  └ PostList：全部文章，按年份分组

栏目页 /blog  /notes  /essays（同一个动态路由）
  ├ IndexHero：标题是栏目名，栏目简介（占位）
  ├ CategoryTabs：当前栏目高亮
  └ PostList：该栏目文章
```

- tab 都是普通链接，切换就是跳转页面（本版不做 View Transitions）。
- "全部"指向 `/#welcome`，回到首页时直接落在欢迎区，跳过 hero。

---

## 2. 组件拆分

| 文件 | 内容 |
|---|---|
| `src/components/SiteHeader.astro` | 从 `Hero.astro` 拆出来的顶栏，全站共用，`position: fixed` |
| `src/components/IndexHero.astro` | props：`cover`（ImageMetadata）、`tag`、`title`、`statement`、`body`、`count`、`updated` |
| `src/components/CategoryTabs.astro` | props：`current: 'all' \| 'blog' \| 'notes' \| 'essays'` |
| `src/components/PostList.astro` | props：`posts`，内部按年份分组 |
| `src/data/columns.ts` | 三个栏目的 slug、中文名、简介、封面 |
| `src/data/placeholder-posts.ts` | 占位文章数据（第 5 节） |
| `src/pages/[column].astro` | 栏目页，`getStaticPaths` 生成三个路由 |

本版**不建 content collection**，等做文章页时再定 frontmatter。

---

## 3. 顶栏（SiteHeader）

把 `Hero.astro` 里的 `<header class="topbar">` 及其样式搬到 `SiteHeader.astro`，放进 `BaseLayout`，改为 `position: fixed; top: 0; z-index` 高于所有内容。hero 上的视觉效果必须和现在**完全一致**（拆完后截图对比）。

两种状态，参考站对应 `.top` 和 `.top.solid`：

| | 透明态（默认） | 实心态 `.solid` |
|---|---|---|
| 触发 | 页面顶部 | 滚动超过 hero（首页）或超过 IndexHero 顶部 80px（栏目页） |
| 高度 | 72px（现状） | 56px |
| 背景 | 透明（现状） | `var(--ochre-deep)`，底部 1px `var(--line)` |
| 中部 | 栏目导航 | 面包屑 |

- **栏目导航**：改成三格，每格一个链接，格间 1px 竖线贯穿全高（沿用现有竖线样式）：`01 博客`、`02 笔记`、`03 随笔`，分别链到 `/blog`、`/notes`、`/essays`。
- **面包屑**：两格，每格左边 1px 竖线，`min-width: 220px`，内容横排：小字标签（.56rem，`--muted`）+ 值。
  - `页面` + 当前页名（首页显示 `首页`，栏目页显示栏目名）
  - `区块` + 当前区块：IndexHero 在视口内时显示 `介绍`，滚到列表后显示 `文章`。用 IntersectionObserver，不要在 scroll 事件里算。
- 两种状态之间 `height` 和背景做 200ms 过渡。
- 品牌和右侧 `Index [+]` 不变，`Index` 仍是 `href="#"`。

---

## 4. 排版细节

### 4.0 公共

- 内容容器 `.wrap`：`max-width: 1320px; margin: 0 auto; padding: 0 clamp(20px, 5vw, 80px)`。顶栏仍用现有的 `--page-gutter`。
- **小标签 `.lab`**（等宽、小号）：`font-family: var(--font-mono), <中文字体>; font-size: .68rem; letter-spacing: .06em; line-height: 1.5`。英文部分大写。JetBrains Mono 没有中文字形，所以 font-family 必须带中文后备字体。
- **中文字体（W1 已定）**：全站中文只用思源黑体 `"Noto Sans SC Variable"`（`@fontsource-variable/noto-sans-sc`）。在 `global.css` 定义 `--font-cjk: 'Noto Sans SC Variable', 'PingFang SC', 'Microsoft YaHei', sans-serif`，并把它接到 `--font-sans` 和 `--font-mono` 的后面，这样英文仍走 Inter Tight / JetBrains Mono，中文自动落到思源黑体。超大标题用字重 200，statement 用 300，其余界面文字 400。
- 中文行高比参考站放宽：大字 `line-height` 不低于 1.25，正文不低于 1.7。
- 日期格式统一为 `2026.11.29`。
- 数字计数补零到两位：`04`。

### 4.1 IndexHero（参考站 `.ihero`）

```
┌────────────────────────────────────────────────────────────────────┐
│ [封面画 + veil]                                                     │
│                                                                    │
│ [介绍] ////////////////  Hilda               ← tagrow               │
│                                                                    │
│ 你好                                          ← 超大标题             │
│ ────────────────────────────────────────────────────────────────── │
│ 我是 Hilda。（占位）一句话的            │ 补充说明（占位），        │
│ 自我介绍，两到三行                       │ 小字，最多 52 个字宽      │
│ ────────────────────────────────────────────────────────────────── │
│ 共 18 篇                                         最近更新 2026.11.29 │
└────────────────────────────────────────────────────────────────────┘
```

- 容器：`position: relative; min-height: max(600px, 82svh); overflow: hidden; isolation: isolate; display: flex`。
- 封面：`<Picture>` 绝对定位铺满，`object-fit: cover`。暂时都用日本桥，`object-position` 与 hero 的 `--hero-pos` 相同。
- veil（参考站原值，`--scrim` 即 `--ochre-deep` 的 RGB）：
  ```css
  background:
    linear-gradient(to bottom, rgb(var(--scrim) / .62) 0, rgb(var(--scrim) / 0) 22%),
    linear-gradient(to top, rgb(var(--scrim) / .96), rgb(var(--scrim) / .6) 26%, rgb(var(--scrim) / 0) 55%);
  ```
- 内容 `.wrap`：`display:flex; flex-direction:column; padding-top: clamp(108px, 11vw, 150px)`，下面的 `.rules` 用 `margin-top: auto` 贴底，`padding: clamp(40px,6vw,80px) 0 clamp(40px,5vw,72px)`。
- **tagrow**（`.lab`，横排，间距 12px）：
  - 方框标签 `.tagbox`：`border: 1px solid currentColor; padding: 2px 12px 1px; background: rgb(var(--scrim) / .55)`。首页写 `介绍`，栏目页写 `栏目`。
  - 斜线条 `.hatch`：`height: 10px; flex: 1; max-width: 280px; background: repeating-linear-gradient(-62deg, currentColor 0 1px, transparent 1px 5px); opacity: .85`。
  - 尾标签：`background: rgb(var(--scrim) / .6); padding: 2px 8px 1px; backdrop-filter: blur(6px)`。首页写 `Hilda`，栏目页写 `第 01 栏` 这样的编号。
- **超大标题**：字体待 W1 确定，`font-size: clamp(3.2rem, 11.5vw, 12rem)`，细字重，`line-height: .95`，`margin: clamp(24px,3.4vw,48px) 0 0 -.04em`，`white-space: nowrap`。
- **pair**：`display:grid; grid-template-columns: minmax(0,1.3fr) minmax(0,1fr); gap: 24px 64px; padding: 30px 0; border-top/bottom: 1px solid var(--cream)`。
  - 左 statement：`font-size: clamp(1.5rem, 2.6vw, 2.4rem); font-weight: 300`，颜色 `var(--cream)`。
  - 右 body：`max-width: 52ch; opacity: .86`，正文字号。
- **foot-note**（`.lab`）：`display:flex; justify-content:space-between; padding-top:16px`。左 `共 NN 篇`，右 `最近更新 YYYY.MM.DD`（取该页文章的最新日期）。
- 窄屏（`max-width: 720px`）：pair 改单列。

首页的欢迎区紧接在 hero 之后，**不放封面也不放 veil，直接用 `--ochre-deep` 深色底**（用户 2026-11-29 决定，hero 本身就是首页的封面，避免日本桥连续出现两次）。只有栏目页有封面。

### 4.2 CategoryTabs（参考站 `.cats`）

```
全部 18     博客 04     笔记 09     随笔 05
‾‾‾‾‾‾‾
```

- 放在 `.wrap` 里，`display:flex; flex-wrap:wrap; border-bottom: 1px solid var(--line)`。不吸顶。
- 每个链接：`display:flex; align-items:baseline; gap:12px; padding: 20px 28px 18px 0; margin-right: 28px; border-bottom: 2px solid transparent; margin-bottom: -1px`。
- 名字用中文字体正文字号，计数用 `.lab` 样式，颜色 `--muted`。
- 当前页 `aria-current="page"`，下划线 `var(--cream)`。hover 时文字变 `--muted` 以外的亮色即可，本版不引入强调色。

### 4.3 PostList（参考站 `.list` / `.year` / `.row`）

```
──────────────────────────────────────────────────────────────────────
2026     [缩略图]  标题                                         笔记
         [ 4:3  ]  两行摘要，muted                         2026.11.20
         ───────────────────────────────────────────────────────────
         [缩略图]  标题 ……
```

- `.list`：`padding-block: clamp(48px,6vw,88px) clamp(96px,11vw,150px)`。
- `.year`：`display:grid; grid-template-columns: minmax(0,10rem) minmax(0,1fr); gap: 0 clamp(24px,4vw,64px); border-top: 1px solid var(--cream); padding-top: 18px; margin-top: clamp(48px,6vw,80px)`（第一组 `margin-top: 0`）。
  - 年份 `h2`：等宽字体，细字重，约 `clamp(2.6rem, 4.4vw, 4rem)`，`line-height: 1`。
- `.row`（整行是一个 `<a>`）：`display:grid; grid-template-columns: 9rem minmax(0,1fr) auto; gap: 8px clamp(20px,2.6vw,40px); padding: 22px 0 26px; border-bottom: 1px solid var(--line)`。
  - 缩略图：`aspect-ratio: 4/3; overflow:hidden`。暂时都用日本桥，每篇根据 slug 哈希取不同的 `object-position`，让缩略图看起来各不相同。叠一层颗粒 `.grain`（SVG feTurbulence 噪声，`mix-blend-mode: overlay; opacity: .45`）。
  - 标题：`font-size: clamp(1.2rem, 1.7vw, 1.5rem); font-weight: 450; line-height: 1.35`。
  - 摘要：`margin-top: 8px; color: var(--muted); max-width: 68ch; line-height: 1.7`。
  - 右侧 meta（`.lab`，右对齐竖排，间距 6px，`--muted`）：栏目名（`--cream`）+ 日期。栏目页里也保留栏目名，和参考站一致。
  - hover：标题加下划线 `text-decoration-thickness: 1px; text-underline-offset: 5px`。
  - 链接先指向 `#`（文章页还没做）。
- 窄屏（`max-width: 720px`）：`.year` 改单列，年份在上；`.row` 缩略图缩小为 6rem，meta 移到标题下方横排。

---

## 5. 占位数据

`src/data/placeholder-posts.ts`，每条：`{ slug, title, column, date, blurb }`。标题取自用户草稿，**正文不要复制**，摘要用一句话概括或写"（摘要占位）"。日期是假的，要覆盖 2025 和 2026 两个年份，用来检验年份分组。

| 栏目 | 标题 |
|---|---|
| 博客 | 2025 物理诺贝尔奖：隧穿效应、约瑟夫森结与量子计算 |
| 博客 | 网站首页设计 |
| 博客 | 线条的应用 |
| 博客 | Engineer with agent |
| 笔记 | CS2680 · 课程概览 |
| 笔记 | CS2680 · Agent Use（一） |
| 笔记 | CS2680 · Agent Use（二） |
| 笔记 | CS2680 · Agent Design（一） |
| 笔记 | API 与 SDK |
| 笔记 | LLM 的输入处理 |
| 笔记 | Python 项目初始化与版本管理 |
| 笔记 | 精度：整数与浮点数的编码 |
| 笔记 | deque 与 list |
| 随笔 | 9.24 夜游北大 |
| 随笔 | 此时！此地！ |
| 随笔 | 我对 AI 以及 AI4S 的态度 |
| 随笔 | 论"吃苦精神" |

栏目简介和首页自我介绍都写成明显的占位句（如"我是 Hilda。这里是一句话的自我介绍（占位）。"），由用户之后替换。

---

## 6. 验收

- `astro build` 通过，无类型错误。
- 首页 hero 在拆出顶栏后与拆之前截图一致。
- 用 Playwright 截图：首页欢迎区、首页列表、`/notes` 顶部、`/notes` 列表、窄屏（390px）首页欢迎区和列表。截图放 `scripts/hero/.agent/shots/`。

---

## 7. 里程碑

| 编号 | 内容 | 产出 |
|---|---|---|
| W1 | 中文字体对比页 `/dev/type` | 用户选定标题和正文字体 |
| W2 | SiteHeader 拆分 + 两种状态 | 首页 hero 外观不变 |
| W3 | IndexHero + CategoryTabs + PostList + 栏目页 + 占位数据 | 第 6 节截图 |

### W1 字体对比页

`src/pages/dev/type.astro`，深色底（`--ochre-deep`），背景放一块日本桥加 veil，模拟真实环境。候选：

| 编号 | 字体 | 备注 |
|---|---|---|
| A | 系统字体（PingFang SC / Microsoft YaHei） | 基线 |
| B | 思源黑体 Noto Sans SC | 字重 200 / 300 / 400 |
| C | 思源宋体 Noto Serif SC | 字重 300 / 400 |
| D | 霞鹜文楷 LXGW WenKai | Light / Regular |

- 用 npm 安装 webfont 包，优先 Fontsource（按 unicode-range 分片，不用自己做子集）。安装前先在 npm 上确认包名存在，确认实际 font-family 名称。
- 每个候选一个区块，左上角标编号，依次展示：
  1. 超大标题"你好"，以及"博客 笔记 随笔"，用 4.1 的标题字号；
  2. statement 一句（"我是 Hilda。这里是一句话的自我介绍，大概两到三行那么长。"）；
  3. 一段约 120 字的正文，中英混排（含 "Agent"、"CS2680"、数字）；
  4. 一行列表标题加摘要，用 4.3 的样式。
- 这个页面只用于挑字体，之后会删掉，代码不必讲究复用。
