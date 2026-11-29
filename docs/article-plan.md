# 文章页实现方案 v1

> 给编码 agent 的施工说明。设计已和用户确认，**不要自行增删功能**。遇到文档没覆盖的问题，停下来说明情况并询问。

---

## 0. 工作规则（必读）

1. 与 `docs/welcome-plan.md` 第 0 节相同：Astro 7，`astro dev --background`，先查 https://docs.astro.build 再用 API，不要 commit，美式英文注释，第三人称单数文档注释。
2. 不改 hero 的 WebGL 代码。
3. 不要读取或引用 `picture/content/` 里的任何草稿，本版只用第 5 节的假文章。
4. 数值是起始值，可以微调，但汇报里要列出。

---

## 1. 设计概要

排版模仿 https://www.iankduncan.com/engineering/2026-08-07-getting-freaky-in-the-age-of-ai 。

- 路由：`/<column>/<slug>`，如 `/notes/typesetting-sample`。
- 全站中文只用思源黑体，**正文也用思源黑体**。
- 对外链接只有 GitHub：`https://github.com/draaaft`。不做 RSS、邮箱。
- 不标文章状态。

```
├ 2px 阅读进度条（视口顶端，高于顶栏）
│ ArticleHero：封面 + veil，min-height max(600px, 86svh)
│  (◉) 笔记                         ← 返回栏目页
│  [笔记]  2026.11.29  ·  6 分钟
│  大标题
│  一句话摘要（lede）
├──────────────────────────────────────────
│ 目录（吸顶）   │ 正文
│ 01 ……         │ 01 //////////
│ 02 ……         │ 小节标题
│                │ ……
│                │ 作者栏：ħ  Hilda  简介            + GitHub
│                │ 封面：Claude Monet, Water Lily Pond, 1900 …
├ 继续阅读（底色 --ground-2）
│ [继续阅读] ////////  全部文章
│ 两篇文章（列表行）
└ 页脚（全站）
```

---

## 2. 内容模型

- 用 Astro content collection（content layer，`src/content.config.ts` + glob loader，**先查 Astro 7 文档确认写法**）。
- 文件位置：`src/content/posts/<column>/<slug>.md`，column 取自所在文件夹（`blog` / `notes` / `essays`）。
- frontmatter（沿用用户草稿已有的字段名）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `title` | string | 必填 |
| `description` | string | 必填，用作列表摘要和文章 lede |
| `pubDate` | date | 必填，用户习惯写 `2026-6-3`，要能解析 |
| `update` | date | 可选 |
| `cover` | image | 可选，没有就用栏目封面 |
| `coverCredit` | string | 可选，没有就用栏目封面的署名 |

- `src/data/columns.ts` 给每个栏目加 `coverCredit`，三个栏目暂时都是：`Claude Monet, Water Lily Pond, 1900. Art Institute of Chicago, 公有领域。`
- 列表（首页、栏目页）的数据 = collection 里的文章 + `placeholder-posts.ts` 的占位条目，合并后按日期倒序。占位条目链接仍为 `#`，以后真实内容到位后删除占位文件即可。
- 阅读时长：中文字符数 / 400 + 英文单词数 / 200，向上取整，至少 1 分钟。显示为 `6 分钟`。

### Markdown 能力

用户的草稿大量使用表格和多级标题，也有公式、代码、图片、引用、脚注，所以都要支持：

- 公式：`remark-math` + `rehype-katex`，KaTeX 样式本地引入（npm，不走 CDN）。
- 表格、脚注：Astro 默认的 GFM 即可。
- 代码高亮：Astro 自带 Shiki，选一个暗色主题，背景用 `--ground-2` 覆盖。

---

## 3. 排版细节

新增 CSS 变量（`global.css`）：`--ground-2: #2a1c14`（比 `--ochre-deep` 稍亮的卡片底色）。

### 3.1 阅读进度条

`position: fixed; top: 0; left: 0; right: 0; height: 2px; z-index` 高于顶栏；`background: var(--cream); transform-origin: 0 50%; transform: scaleX(进度)`。进度按正文 `article` 的滚动范围计算。

### 3.2 ArticleHero（参考站 `.dhero`）

- 容器和封面、veil 与 `IndexHero` 相同，`min-height: max(600px, 86svh)`。
- **返回链接**：圆环 30px（`1px solid var(--line)`，中心 9px 实心圆点 `var(--cream)`）+ 栏目名，整体 `display:inline-flex; gap:14px; padding: 4px 12px 4px 4px; border-radius: 999px; background: rgb(var(--scrim) / .62); backdrop-filter: blur(6px)`，链到 `/<column>`。
- **meta**（`.lab`，`gap: 8px 26px; margin-top: clamp(28px,3.6vw,48px)`）：`.tagbox` 栏目名、日期 `2026.11.29`、阅读时长。有 `update` 时加 `更新于 2026.12.01`。非 tagbox 的项目带半透明底，同 IndexHero 的 tagrow 尾标签。
- **标题 h1**：`margin: auto 0 0; padding-top: 40px; font-size: clamp(2.1rem, 5vw, 5.2rem); font-weight: 300; line-height: 1.25; max-width: 20em`。
- **lede**：`margin: 22px 0 clamp(40px,5vw,72px); font-size: clamp(1.05rem, 1.45vw, 1.3rem); line-height: 1.7; max-width: 38em; opacity: .86`。

### 3.3 正文区 `.read`

- `.wrap` 内 `display:grid; grid-template-columns: minmax(0,15rem) minmax(0,1fr); gap: clamp(32px,6vw,96px); padding-block: clamp(56px,7vw,96px) clamp(64px,8vw,110px)`。
- 文章没有可用标题时不显示目录，改为单列，正文 `max-width: 68ch; margin: 0 auto`。

**目录 `.toc`**：`position: sticky; top: 88px; align-self: start`。

- 小标题 `目录`（`.lab`）。
- **目录层级 = 文章里实际出现的最高标题层级**（文章里有 `##` 就列 `##`；没有 `##` 只有 `###` 就列 `###`）。只列这一层。
- `ol`：`list-style:none; margin: 14px 0 0; padding: 0; border-top: 1px solid var(--line)`。
- 每项：`display:grid; grid-template-columns: 2.2em minmax(0,1fr); gap: 8px; padding: 9px 0; border-bottom: 1px solid var(--line); font-size: .88rem; line-height: 1.45; color: var(--muted)`。编号用等宽小字 `01`。
- 当前所在小节 `aria-current="true"`，颜色 `var(--cream)`。用 IntersectionObserver 判断。
- 窄屏（`max-width: 900px`）：单列，目录不吸顶，放在正文前面。

**正文 `.prose`**：`max-width: 68ch; font-size: 1.08rem; line-height: 1.85; overflow-wrap: break-word`。

| 元素 | 样式 |
|---|---|
| 段落 | `margin: 0 0 1.2em` |
| 目录层级的标题 | 上方加编号行：等宽小字 `01`，后接一段 `.hatch` 斜线（`max-width: 220px`），间距 14px。用 CSS counter 实现，不要写 rehype 插件。标题本身 `margin: 2.6em 0 .9em; font-size: clamp(1.35rem, 2.1vw, 1.85rem); font-weight: 300; line-height: 1.35; scroll-margin-top: 90px` |
| 更低一级标题 | `margin: 2em 0 .7em; font-weight: 500; line-height: 1.4; scroll-margin-top: 90px`，字号依次递减 |
| 链接 | `color: var(--cream); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--muted)` |
| 引用 | `margin: 1.6em 0; padding-left: 24px; border-left: 2px solid var(--cream); font-size: 1.1em; line-height: 1.7; opacity: .9` |
| 行内代码 | 等宽 `.85em`，`background: var(--ground-2); border: 1px solid var(--line); padding: .08em .38em; border-radius: 3px` |
| 代码块 | 等宽 `.84rem; line-height: 1.6; background: var(--ground-2); border-top: 1px solid var(--cream); padding: 20px 22px; overflow-x: auto; margin: 0 0 1.6em` |
| 表格 | 外层可横向滚动；`border-collapse: collapse; width: 100%; font-size: .94rem`；表头 `.lab` 风格、底部 1px `var(--cream)`；单元格 `padding: 10px 14px 10px 0; border-bottom: 1px solid var(--line); vertical-align: top` |
| 图片 | `max-width: 100%; height: auto; margin-block: 1.6em` |
| 公式 | 块级公式可横向滚动，不撑破布局 |
| 列表 | `padding-left: 1.4em`，项间距 `.4em` |
| 分隔线 | 1px `var(--line)` |
| 脚注 | 正文末尾的脚注区上方 1px `var(--line)`，字号 `.9rem`，颜色 `--muted` |

### 3.4 作者栏与封面署名

- **作者栏**：`display:grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 20px 28px; align-items: center; max-width: 68ch; margin-top: 3.4em; padding: 26px 0; border-top: 1px solid var(--cream); border-bottom: 1px solid var(--line)`。
  - 左：54px 圆，`1.5px solid` 描边，中间斜体 ħ（与顶栏 monogram 同字体，约 26px）。
  - 中：`Hilda`（加粗）+ 一句简介（占位："一句话的作者简介（占位）。"，`--muted`，`.95rem`）。
  - 右：`.lab` 链接 `+ GitHub`，链到 `https://github.com/draaaft`。
- **封面署名**：作者栏下方 `.lab`，`margin-top: 18px; color: var(--muted)`，内容为 `封面：` + coverCredit。

### 3.5 继续阅读

- `section`，`background: var(--ground-2); padding: clamp(56px,7vw,96px) 0 clamp(96px,11vw,150px)`。
- tagrow：`.tagbox` `继续阅读` + `.hatch` + 尾标签链接 `全部文章`（链到 `/#welcome`）。`margin-bottom: clamp(24px,3vw,40px)`。
- 两篇：同栏目里日期最近的其他文章，不够就用其他栏目的补足。**只从 collection 里选，不选占位条目**；不足两篇时有几篇显示几篇，一篇都没有就不显示整个区块。
- 行的样式复用 `PostList` 的 `.row`：把行抽成 `PostRow.astro`，`PostList` 和这里共用。

### 3.6 页脚（全站，放进 BaseLayout）

```
──────────────────────────────────────────────────────────────
栏目          链接                                        Hilda
博客          + GitHub
笔记
随笔
──────────────────────────────────────────────────────────────
© 2026 Hilda                                    Built with Astro
```

- `.foot`：`padding: clamp(72px,9vw,120px) 0 36px; border-top: 1px solid var(--line)`。
- `.foot-grid`：`grid-template-columns: repeat(2, minmax(0,1fr)) minmax(0,2fr); gap: 36px 32px`。列标题 `.lab` `--muted`，`margin-bottom: 16px`；列表项 `padding: 4px 0`。
- 右侧大字 `Hilda`：Inter Tight，`font-size: clamp(2rem, 3.4vw, 3.2rem); font-weight: 300; letter-spacing: -.04em; justify-self: end`。
- `.fine`（`.lab`）：`display:flex; justify-content:space-between; margin-top: clamp(56px,7vw,96px); padding-top: 18px; border-top: 1px solid var(--line); color: var(--muted)`。
- 窄屏：`.foot-grid` 两列，大字 Hilda 占满一行。

### 3.7 顶栏面包屑

- 文章页：`页面` = 栏目名；`区块` = 封面在视口内时显示 `介绍`，进入正文后显示**当前小节标题**（就是目录里高亮的那一项），超过 14 个字截断加 `…`。
- 需要扩展 `SiteHeader` 现有的 `[data-section]` 机制，保持首页和栏目页的行为不变。

### 3.8 顺带修正

首页现在有两个 `h1`（hero 的 Hilda 和欢迎区的"你好"）。给 `IndexHero` 加一个控制标题层级的 prop，首页用 `h2`，栏目页仍是 `h1`，视觉不变。

---

## 4. 组件

| 文件 | 内容 |
|---|---|
| `src/content.config.ts` | posts collection |
| `src/pages/[column]/[slug].astro` | 文章页 |
| `src/components/article/ArticleHero.astro` | 3.2 |
| `src/components/article/Toc.astro` | 目录 |
| `src/components/article/Author.astro` | 3.4 |
| `src/components/article/MoreReading.astro` | 3.5 |
| `src/components/PostRow.astro` | 从 PostList 抽出的行 |
| `src/components/SiteFooter.astro` | 3.6 |
| `src/styles/prose.css` | 3.3 正文样式 |
| `src/lib/posts.ts` | 读取 collection、合并占位条目、阅读时长 |

---

## 5. 假文章

`src/content/posts/notes/typesetting-sample.md`，标题 `排版样稿：一篇用来测试文章页的笔记`，`pubDate: 2026-11-29`，description 一句话。不设 `cover`（测试回退到栏目封面）。正文约 2500 字，中文为主、自然混用英文，**覆盖以下全部元素**：

- 4 个 `##` 小节，其中至少两个下面有 `###`，一个 `###` 下面有 `####`
- 一个很长的 `##` 标题（测试目录换行）
- 粗体、斜体、行内代码、外链
- 无序列表（含嵌套）、有序列表
- 引用（两段）
- 两个代码块（Python、Java）
- 两张表格，其中一张列很多，在窄屏上必须横向滚动
- 行内公式和块级公式（例如薛定谔方程、浮点数的表示）
- 一张图片：在文章旁边放一张从 `src/assets/hero/water-lily-pond.jpg` 复制的图，用相对路径引用
- 两个脚注
- 一条分隔线

---

## 6. 验收

- `npx astro build` 通过，`astro check` 无错误。
- Playwright 截图放 `scripts/hero/.agent/shots/`，用 `waitUntil: 'networkidle'` 并等 `document.fonts.ready`：
  - `a-top.png`：文章页 1440×900 顶部
  - `a-body.png`：滚到第二个小节，1440×900（要能看到吸顶目录的高亮、进度条、顶栏面包屑）
  - `a-table.png`：宽表格和公式所在位置
  - `a-end.png`：作者栏、继续阅读、页脚
  - `a-390-top.png`、`a-390-body.png`：390×844
  - `home-list.png`：首页列表里能看到样稿文章并链到文章页

---

## 7. 里程碑

| 编号 | 内容 |
|---|---|
| A1 | 内容模型、假文章、文章页路由、ArticleHero、正文样式、目录、进度条、列表合并 |
| A2 | 作者栏、封面署名、继续阅读（含 PostRow 抽取）、页脚、面包屑、首页 h1 修正 |
