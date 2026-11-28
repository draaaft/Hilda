# 首页封面（Hero）实现方案 v2：分层纸片 + 真实相机

> 本文档取代 `hero-cover-plan.md`（v1）的第 1、2、4、5、7、8、9 节。v1 的**第 3 节（排版）和第 6 节（标题方案 A/B）继续有效**，除非本文明确改动。
>
> 执行方式：Claude 负责规划、审图、验收和 commit；编码 agent（gpt-6.2-sol，经 opencode）按 Claude 分派的里程碑任务写代码。**编码 agent 不要 commit**，也不要自行进入下一个里程碑。遇到文档没覆盖的问题，在最终回复里写明，不要擅自改设计。

---

## 0. 工作规则

1. 仍然适用 v1 第 0 节的第 1、3、4、5 条：Astro 7 + Node 22，dev server 用 `astro dev --background`；不碰 `src/content/`；注释用美式英文、函数文档注释用第三人称单数；不引入渲染库，只用原生 WebGL2 + TypeScript。
2. 本版本**不做**：风、开场动画、鼠标涟漪、陀螺仪、对焦/景深模糊、清晰度变化、斜射光、模型生成的画面扩展（outpainting）。
3. 数值都是起始值，可以微调，但要在最终回复里列出改了什么、为什么。
4. 每个里程碑结束时，最终回复必须包含：改动文件列表、验收清单逐项结果、未解决的问题。

---

## 1. 为什么改（v1 的问题）

- 连续深度图让每个像素位移都不同，画面被拉扯，看起来像橡皮泥。
- 被遮挡的区域没有内容，只能拉伸邻近像素填充。
- 画框固定在桥上，视角移动时视野不变。
- 原画 3000×2668（约 1.12:1），16:9 屏幕上约 37% 的高度看不到，空间感被压扁。

## 2. 新模型概述

1. 把画拆成 7 层**刚性纸片**，每层只做整体平移（倾斜的睡莲平面做线性的整体变换），层内像素之间没有相对位移。
2. 每层在被更近的层遮住的地方，事先**离线补绘**一圈（LaMa），视差露出来的是颜料，不是拉伸。
3. 相机有两个分量：
   - **look（视线）**：整个画框在原画上平移。鼠标往上，视线往上，上方露出更多。
   - **parallax（视差）**：相机平移带来的层间相对位移，近的层动得多，远的层动得少。
4. **滚动凝视（C）**：Hero 变成一段较长的滚动区，画面钉在屏幕上；往下滚时视线从桥和垂柳慢慢低下来看向池塘，滚完后正文接上。
5. 底部阅读层改为对**合成后的画面**取模糊（FBO + mipmap），与视差、水波自然一致，不再需要 `painting-soft.webp`。

---

## 3. 分层定义（`scripts/hero/layers.json`）

坐标全部是原画的归一化坐标 `[x, y]`，原点左上，y 向下。

| id | 内容 | 深度 z（相对距离，桥 = 4） | 分割方式 |
|---|---|---|---|
| `L0_far` | 远处树丛与顶部背景，**兜底层，覆盖全图、不透明** | 9 | 全图（不需要抠） |
| `L1_willow` | 桥后整片左上方垂柳，含从画面左缘开始的深色柳枝；右缘沿约 x=0.60～0.64 处与亮色远树的自然交界 | 6.5 | SAM 2 点和框提示，边界跟随画面内容 |
| `L2_bridge` | 拱桥（桥面 + 栏杆），在灌木后沿拱向延展 | 4（pivot，不动） | SAM 2 + 沿拱拉直、克隆和映回 |
| `L3a_bank_back` | 远岸棕色地带、左侧草丛和两丛之间的暗隙 | 4.6，接水参考行 y=0.50 | SAM 2 + 描线至红色标注的水线；在前草丛下补绘暗隙 |
| `L3b_bank_front` | 右侧较大的草丛及其下方地面，止于自身水线 | 3.4；接水参考行 y=0.551 的平面深度约 3.799，前移 0.399 | SAM 2 + 独立水线 |
| `L4_reflect` | 倒影水面，在岸和睡莲下补绘 | 6.5（与垂柳同深：倒影的视深等于被倒映物体的距离） | 水线引导 + 羽化 |
| `L5_lilies` | 远处粉色睡莲带与前景睡莲，共用同一刚性倾斜水面 | 远岸水线 y=0.50 处 z=4.6，y=1.0 处 z=1.5，按 y 线性插值 1/z | 远处粉色分类；前景 HSV 分类 + 形态学 |
| `L6_shrub` | 左侧灌木 | 1.819，取接水参考行 y=0.87 的平面深度 | SAM 2，保留自然轮廓 |

- 每个像素有且只有一个"归属层"（ownership），越近的层优先。**相机在原位时，合成结果必须等于原画**（误差只来自软边）。
- 软边：alpha 用 guided filter（以原画为引导，r=4px@1500w）细化，过渡 2～4px。
- 如果 `L5_lilies` 抠出来像碎纸屑（大量孤立小点、边缘发抖），退回方案：L4 和 L5 合并为一张不透明的倾斜"池塘平面"`L45_pond`。是否退回由 Claude 看预览后决定。

## 4. 离线管线（`scripts/hero/build_layers.py`）

用 uv 运行，PEP 723 内联依赖（numpy、pillow、opencv-contrib-python-headless、torch、transformers、simple-lama-inpainting 或等价的 LaMa 实现）。

```
uv run scripts/hero/build_layers.py [--stage masks|backfill|export|preview|all] [--reuse]
```

- 工作分辨率 1500w（原画缩放 0.5）。输出纹理 2250w 基准（缩放 0.75），每层按包围盒裁切。
- 模型下载失败先设 `HF_ENDPOINT=https://hf-mirror.com`。SAM 2 用 `facebook/sam2.1-hiera-large`（transformers 的 Sam2 接口，先查实际 API，不要猜）。LaMa 权重下载失败时报告，不要静默换成 OpenCV inpaint。
- 中间结果缓存到 `scripts/hero/.cache/`，`--reuse` 跳过已有阶段。

**步骤**

1. **masks**：按 layers.json 生成各层原始 mask，计算 ownership（近者优先），细化软边。
2. **backfill**：对每层（除 L6），把被更近层遮住、且在遮挡物边缘外扩 `B = 0.06 × 图宽` 范围内的区域，用 LaMa 补绘，结果并入该层（alpha = 1）。LaMa 在 ≥1024 的大图上效果差：按遮挡区域切 1024×1024 的块分别补，块之间重叠 128px 并羽化拼接。
   - `L4_reflect`：整个 water 区域内，睡莲（L5 归属）都要补掉，范围是全部而不只是边缘一圈。
   - `L0_far`：本身是兜底层，被遮住的地方整片补（可以质量低一些，几乎不会露出来）。
3. **export**：每层输出 `public/hero/layers/<id>.webp`（RGBA，quality 86，按包围盒裁切），以及 `public/hero/layers/manifest.json`：

   ```json
   { "image": [3000, 2668], "pivotZ": 4,
     "layers": [ { "id": "L0_far", "file": "L0_far.webp", "bbox": [x0, y0, x1, y1],
                   "z": 9 }, 
                 { "id": "L5_lilies", "file": "...", "bbox": [...],
                   "plane": { "y0": 0.55, "z0": 3.4, "y1": 1.0, "z1": 1.5 } } ] }
   ```
   bbox 是归一化坐标。全部图层合计目标 ≤ 2.5MB；超出就降 quality 或尺寸并报告。
4. **preview**（Claude 审图用，必须生成，写到 `scripts/hero/debug/`）：
   - `layers_sheet.jpg`：所有层平铺，每层放在棋盘格背景上，标上 id。
   - `ownership.jpg`：原画上用不同颜色标出每个像素的归属层，50% 叠加。
   - `backfill.jpg`：原画上把所有补绘区域染成洋红色 40%，显示补了哪里。
   - `rest_diff.jpg`：相机原位时的 CPU 合成结果与原画的差值（放大 4 倍），应该几乎全黑。
   - `parallax_<name>.jpg`：用 numpy 实现与第 5 节**同一套公式**的 CPU 合成，输出 view = (-1,0)、(1,0)、(0,-1)、(0,1) 四张，加 look 和 parallax 都开满。还要输出 `parallax.gif`：view 沿一个圆转一圈，24 帧，宽 900px。

## 5. 相机与合成公式

记号：屏幕 uv `s ∈ [0,1]²`（y 向下）。v1 的 `crop.ts` 给出原位时的裁切 `[ox, oy, sx, sy]` 和缩放 `zoom`。

**原位映射**（与 CSS 静态图一致）：
`base(s) = (ox, oy) + (0.5 + (s - 0.5) / zoom) * (sx, sy)`，结果是原画 uv。

**look**：整个画框在原画上平移 `L = (Lx, Ly)`（原画 uv 单位），所有层相同。

**parallax**：第 i 层（深度 z）的屏幕位移，换算到原画 uv：
`P_i = V * K * (1 - pivotZ / z)`，其中 `V` 是视角向量 `[-1,1]²`，`K = (0.022, 0.015) * (sx, sy) / zoom`（起始值；N1 预览中 0.045 太强，最近层位移过大、补绘区域露得太多）。远层（z > 4）与 V 同号移动，近层反号，桥不动。方向检查：鼠标往右，灌木和前景睡莲往左，远树轻微往右。

**采样**：第 i 层在屏幕点 s 处采样原画 uv `u = base(s) + L - P_i`。倾斜平面 L5 的 z 依赖 u.y，用两次定点迭代求解（线性函数，收敛快，不会出现拉扯）。

**合成**：按 z 从远到近排序（z 相同按 id），做预乘 alpha 的 over 混合。倾斜平面 L5 按其最远端 z 参与排序。注意这意味着 L4_reflect（z=6.5）画在 L2、L3 之前，L4 需要正常地在 L2、L3 边缘下补绘。layers 的 alpha 在纹理中是直通 alpha，上传时 `UNPACK_PREMULTIPLY_ALPHA_WEBGL = true`。

**base zoom 与边界**：`zoom` 从 1.06 提高到 1.10（`crop.ts` 唯一定义，CSS 同步）。每帧根据当前 crop 计算可用余量：
- 水平余量 `mx = ox_max - |L.x| - max_i |P_i.x|` 必须 ≥ 0；垂直同理。
- 实现方式：先算出 parallax 用掉的最大量，剩下的余量全部给 look 的范围 `Lmax = (lx, ly)`。宽屏时 ly 大（可以上下探索被裁掉的 37%），竖屏手机时 lx 大。

**视角输入 → L 与 V**：沿用 v1 的 `input.ts`（鼠标、空闲漂移、平滑），得到 `view ∈ [-1,1]²`。
- `V = view`
- `L = gaze + view * Lmax * 0.45`，再把 L 夹在 `[-Lmax, Lmax]` 内。
- 鼠标往上（view.y < 0）时 L.y < 0，画框往原画上方移，对应"往上看，上面露出更多"。

## 6. 滚动凝视（C）

- 结构：`<section class="hero">` 高度 `150svh`，里面一个 `position: sticky; top: 0; height: 100svh` 的 stage，原有的静态图、canvas、顶栏、刻度、标题都放进 stage。正文在 section 之后。
- 滚动进度 `p = clamp(scrollY / (hero.offsetHeight - innerHeight), 0, 1)`，用 `smoothstep` 缓动。
- `gaze.y = mix(-0.55, +0.85, p) * Lmax.y`：起始时略往上看（桥和垂柳在画面中上部），滚到底时视线落到池塘和前景睡莲。`gaze.x = 0`。数值由 Claude 看截图后定。
- 视差也随滚动微动：`V.y += 0.25 * (p - 0.5)`，模拟视线下移时身体略微前倾，可选，默认开。
- 标题、顶栏、刻度不随 p 变化，始终在 stage 上。
- 降级：`prefers-reduced-motion` 或没有 WebGL 时，hero 恢复 `100svh`，没有 sticky（用一个 `data-` 属性或类名切换，不要用 JS 改高度造成跳动：默认 CSS 就是 100svh，渲染器启动成功后才加上 `.hero--scroll`，加上时如果 scrollY > 0 不做调整）。
- canvas 在 stage 整个 sticky 期间可见，IntersectionObserver 观察 stage 所在的 section。

## 7. 渲染器结构

- 文件：`renderer.ts`（上下文、纹理、循环、降级）、`shaders.ts`、`input.ts`、`crop.ts`、`camera.ts`（新：由 crop、view、scroll 计算 L、V、Lmax，纯函数，便于和 Python 预览对账）、`scroll.ts`（新）。
- 加载 `manifest.json` 和各层 webp（`fetch` + `createImageBitmap` 或 `Image.decode()`），全部就绪后才开始渲染并淡入 canvas。任何一层失败都走降级。原画 `<img>` 不再上传为纹理。
- Pass 1：画到一个与 canvas 同尺寸、带 mipmap 的 RGBA8 FBO。每层一个 draw call（全屏三角形 + 该层的 uniform：bbox、z 或 plane、纹理），预乘 alpha 混合 `gl.blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`。L0 先画且不透明。
- Pass 2：`generateMipmap`，全屏输出到屏幕：底部阅读层 `mix(col, textureLod(scene, s, 3.0), w*0.85)` 再叠 TINT，顶部暗带同 v1。标题方案 B 的 `uTitle` 遮罩也在这一步。
- **删除** v1 的 `uDepth / uMask / uSoft` 及对应的 `public/hero/depth.png`、`masks.png`、`painting-soft.webp`、`build_assets.py`、`regions.json`（改动全部完成、确认后再删）。同时删掉 Hero.astro 里 CSS 阅读层与 canvas 重复的部分：静态图仍需要 CSS 阅读层（降级时使用），canvas 显示时 CSS 的 `::after` 要隐藏，避免双重变暗。
- 调试参数：`?debug=layers`（每层染上固定色相，30% 叠加）、`?debug=crop`（只画原位合成，canvas 半透明）、`?view=x,y`（固定视角，关闭输入和漂移）、`?scroll=p`（固定滚动进度）、`?title=b`、`?debug=title`。`?view` 和 `?scroll` 用于截图，必须是确定性的。

## 8. 水面（在分层和相机都通过后再做）

- 只作用在 `L4_reflect`：沿用 v1 的横向行波（频率随深度、噪声扰动相位），强度起始 0.0016。
- `L5_lilies`：整层极轻的漂移（≤ 0.0005），各睡莲之间不相对移动。可以按大块（把 L5 切成 3～4 个水平带）给不同的相位，像水面不同位置的小幅起伏。
- 风仍然在待办里。

## 9. 截图验收（Claude 执行）

`scripts/hero/shoot.mjs`（Playwright，Chromium，1440×900 和 390×844 两种视口）：对 dev server 依次截图：
默认、`?view=-1,0`、`?view=1,0`、`?view=0,-1`、`?view=0,1`、`?scroll=0.5`、`?scroll=1`、`?debug=layers`、`?debug=crop`，输出到 `scripts/hero/debug/shots/`。截图前等待 canvas 的 `data-rendering="active"` 并多等 800ms。

## 10. 验收清单

- [ ] `npm run build` 通过，无 TypeScript 错误。
- [ ] 原位（`?view=0,0&scroll=0`）时 canvas 与静态图无可见差别，淡入不跳。
- [ ] 任何 view、任何 scroll 下都不露出画面边缘或纹理外的空白。
- [ ] 每层都整体移动，没有层内拉扯；遮挡边缘露出的是补绘颜料，没有拉丝。
- [ ] 鼠标往上看到更多上方内容，往下看到更多下方内容，左右同理。
- [ ] 滚动凝视平滑，没有跳动；滚完后正文正常接上；回滚时可逆。
- [ ] reduced motion 和无 WebGL 时：100svh 静态图 + 方案 A，布局完整，没有 sticky。
- [ ] 滚出 hero 后渲染循环停止。
- [ ] 1080p 集显 60fps（7 个 draw call + 1 次 mipmap，预算足够）。
- [ ] 375px 宽时布局不破。

## 11. 里程碑

| 编号 | 内容 | 门禁 |
|---|---|---|
| N1 | `build_layers.py` + `layers.json`，生成全部图层与第 4 节的预览 | Claude 审图迭代，然后用户确认分层和 gif |
| N2 | 渲染器重写：分层合成 + 相机 + FBO 阅读层 + 调试参数 + `shoot.mjs` | Claude 截图审核，然后用户在浏览器里试 |
| N3 | 滚动凝视 C | 用户确认手感 |
| N4 | 水面 | 用户确认 |
| N5 | 标题方案 B，清理 v1 遗留资源 | 用户选 A 或 B |

## 12. 待办（下一迭代）

- 风：低频噪声驱动水波强弱和垂柳摆动（柳条作为 L1 的子层，顶端固定）。
- 纸片极淡投影（开关，默认关），给用户对比。
- 顶部导航正式栏目、画作署名。
