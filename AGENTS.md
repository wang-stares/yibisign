# 项目入口

**动手前先读全局规范：`GLOBAL_RULES.md`（位于 Skill `global-project-rules/references/`）。**
本文件只写本项目的差异，不重复全局条款。

## 项目差异

- **形态：** 纯前端静态站点，无后端、无数据库、无构建步骤、无 npm 依赖。因此不存在「私有仓库 / 公开仓库」分离：全部源码就是全部产品，公开范围即全部。
- **仓库：** `wang-stares/yibisign`（公开）。
- **公开入口：** `https://wang-stares.github.io/yibisign/`
- **产物：** 无安装包。发布产物 = GitHub Pages 上的静态站点，因此不设 Release 资产、增量更新与签名链条；版本号与公告仍然按全局第 3、4 节维护（`VERSION` + `CHANGELOG.md`）。
- **分支：** 只有 `main`，直接提交，不建 PR。
- **部署：** GitHub Pages 从 `main` 分支根目录发布，推上去即上线，没有 CI 流水线。
- **截图：** 仓库内不放二进制截图（当前提交流程只接受文本文件），界面以线上站点为准。

## 技术约定

- **引擎 v3 模块：** `js/engine/` 是底层，不要把这些实现塞回 `engine.js`。
  - `dom.js`：`NS / XLINK / el / useEl / round / rng`；确定性随机统一从这里出。
  - `schema.js`：`PRESET_SCHEMA = 3`、`DEFAULTS`、`compilePreset(raw)`、`deriveCaps(p)`。`buildScene()` 第一步必须 `compilePreset()`，后面只读编译后的字段与 `preset.caps`；新增预设字段先补 `DEFAULTS` 与 `deriveCaps`，不要在主流程里写 `if (preset.xxx)` 猜默认值。
  - `material.js`：`materialFor(preset)` 与 `buildFiberPattern()`；纸墨参数只在这里定，SVG 与 Canvas 共用。
  - `filters.js`：SVG 墨层滤镜有序注册表 `FILTER_EFFECTS`，每项 `{ id, when, apply }`；新增滤镜用 `registerFilterEffect()`，`buildFilter(preset, material)` 只负责建 `<filter>` 与按顺序执行。
  - `canvas-fx.js`：Canvas 整层后处理注册表 `CANVAS_POST_EFFECTS`，分 `under / over`；新增视频特效用 `registerCanvasPost()`，`render.js` 只调 `runCanvasPost(stage, env)`。
- 渲染分三层，共享同一份几何（`engine.js` 产出的 `model`）：
  - `engine.js` → SVG，负责终态显示（滤镜毛边、渐变、辉光）；
  - `render.js` → Canvas，负责视频导出、屏幕播放时的书写过程（`fast` 模式，写完即停），以及高清 / 透明 PNG 的大图渲染；
  - 高清 / 透明 PNG 不得再走 SVG 光栅化：3840px 会把整层滤镜重算到四五十秒，改用 `saveRenderedPng()` 的 Canvas 渲染器，普通 PNG 仍走 `savePng()`。
  - `add ?screen=svg` 可强制屏幕也走原 SVG 动画，仅作诊断，不参与分享链接。
- 屏幕播放时 Canvas 只负责过程，终态必须回到 SVG：`.paper.is-writing` 隐藏 `#sign`、显示 `.paper-canvas`；`endPreview()` 移除类后 SVG 接管。改书写效果时 SVG 终态、Canvas 屏幕过程、Canvas 视频三处都要同步，否则「看到的」和「导出的」会不一致。
- 骨架字形（连笔 / 游丝 / 线框 / 珠链 / 艺术签族 / 笔势族 / 破格族）没有逐笔 `strokes`，笔尖坐标只在 `skelNode` 分支里算；算完必须写回 `state.point / state.index`，粒子层与笔尖都读它，只设 `activePoint` 不够。
- 粒子（星尘 / 泼墨）只有一份物理：`particles.js` 的 `ParticleField`，`app.js` 画成 SVG `<circle>`、`render.js` 画到 Canvas，不要各写一套。
- 一种写法 = 一组效果字段（`mode / bevel / specular / dry / chalk / trail / particles / splash / mirror / frame / sketch / comic / registers / extrude / glitch / fill / sticker / tilt / band / confetti / trace / gradient / ornamentSet`），在 `presets.js` 里声明；`compilePreset()` 会补默认值并派生 `caps`，engine 与 render 都按字段 / `caps` 决定怎么画，**不按 id 写分支**。要加新写法，先想清楚它能不能拆成这些字段的组合；需要新墨层或新整层特效时，分别去 `filters.js` / `canvas-fx.js` 注册，不要改 `buildScene()` 主干。
  - `fill: {type:'dots'|'hatch', size, r, gap, width, angle}` —— 把墨色从渐变换成图案，SVG 走 `pattern`，Canvas 走 `makeFillPaint()`（4 倍分辨率 + `setTransform` 补偿），两边疏密必须一致。
  - `sticker: 1` —— 同一批笔画再画一层白色加粗描边垫在下面，再整体投影。
  - `chalk: 1` —— 墨层再乘一层细颗粒噪声，擦出白垩的干涩；Canvas 用 `chalkTile` 做同样的擦除。
  - `materialFor(preset)` —— 纸墨层，不写进预设：按纸色 / 图案 / 浮雕 / 枯笔 / `clean` 算出 `grain / bleed / fiber / relief / edge / inkLoad`，SVG 与 Canvas 共用。浅纸默认 `grain .16 / bleed .2 / fiber .065`，深色纸 `fiber .045`；深色纸、图案填充、浮雕 / 水影、枯笔 / 粉笔把墨粒和渗边归零，只留纸纤维，别为了「统一」把发光、网点与飞白打碎。
  - `clean: 1` —— 素白专用：纸面不铺纤维，字不吃聚边、落影和逐笔压，保住纯白细笔的干净；要加新的「干净」写法先看是否也该走这个开关，不要按 id 写分支。
  - `paper: 'board'` —— 深绿黑板纸，CSS 在 `.paper[data-paper="board"]` 铺底纹；`materialFor` 把它当深色纸，只留一点纸纤维，别把粉笔颗粒冲掉。
  - 逐笔压：`inkLoad: 1` 时 engine 给每一笔算 `load`、`loadAlpha = .62 + load * .38`、`loadBold = max(0, (load - .62) * 4.4)`；SVG 写进 `fill-opacity / stroke-opacity / stroke-width`，Canvas 读同一组 `loadAlpha / loadBold`，不要自己另算一套。
  - 聚边与落影：`edge: 1` 对应 SVG 的 `feMorphology + feComposite` 墨环与 Canvas 字下轮廓；`relief: 1` 对应 SVG `feDropShadow` 与 Canvas 落影。两边都补，别只做屏幕。
  - `trace: 1` —— 在墨层之上补一条虚线笔骨（`traceGroup` / Canvas 的 median 虚线），并铺一层淡红字帖格线；屏幕与导出共用。
  - `band: { color, opacity, cover, tilt }` —— 高亮：字后垫一条荧光笔色条，`buildScene()` 按幅面与 `cover` 算矩形，屏幕按书写进度拉长，Canvas 画同一条圆角矩形；`band` 预设不参与逐笔压（`caps.loadable` 为 false）。
  - `tilt: -2.6` —— 整幅绕画布中心旋转的度数，`box` 要预留 `tiltPad`，否则四角会被切。
  - `ornamentSet: 'heart'|'star'|'smile'` —— 装饰方案名，数据在 `js/ornaments.js`，写法只声明用哪一套。
- **字形与排版是两条独立于写法的轴**（`presets.js` 的 `FORMS`：`pen / link / silk / wire / bead / art / streamer / coil / loop / square / tremor / echo / wave / reverse / splay / flying / under / ring / slant`；`LAYOUTS`：`flow / swash / vertical / stagger / arc`），分别由 `buildScene({ form, layout })` 收进来，**不要**把它们做成预设卡片。画幅、题款与朱印也走 `buildScene({ aspect, inscription, sealShape, sealText, sealSize })`；`fitBoxAspect()` 在内容边界算完后把 `box` 居中扩到 `ASPECT_RATIOS`，题款用 `buildInscriptionSpec()` 算边界，朱印用 `buildSealSpec(text, enabled, shape, sealText, sealSize)` 把 `shape / glyphs / size` 写进 `model.seal`，两端都要同步 SVG 与 Canvas。
  - 字形换的是「字怎么长出来」，所有骨架形态共用同一批笔骨：`skeletonStrokes` 收集每一笔 median，`joinSkeleton()` 接成一串（笔间插一段二次贝塞尔弧当牵丝，牵丝点第 3 位 `hair=0.22`），`smoothSkeleton()` 再过几遍滑动平均。`ribbonSamples` / `ribbonOutline` 必须保留并插值这个 `hair`，否则牵丝会跟笔画一样粗。
  - `link` —— 连笔：`ribbonOutline` 生成带宽度的丝带，`#ribbon-mask` 虚线遮罩按长度显露，末尾加一条收笔横；丝带用写法的 `inkPaint` 并 push 进 `layerShapes`，贴纸刀模 / 长影 / 套色才带得上它。
  - `silk` —— 游丝：与 `link` 共用同一条 ribbon，但线宽从 36 收到 18，并在 `ribbonSamples` 之后接一缕逐渐变细的尾线；Canvas 仍只读 `model.ribbon`，不需要新几何。
  - `wire` —— 线框：同一根粗线先糊实心，再用 `#wire-hole` 遮罩挖掉内腔（**不要**用「外描墨 + 内描纸色」，自交处管壁会被挖断），外层再套 `#wire-mask` 做进度；双钩叠线框时管壁按 `hollow` 收细。
  - `bead` —— 珠链：`stroke-dasharray="0 gap"` 的圆头虚线当珠子，`#bead-mask` 做进度；`strokeCount` 骨架形态都按 1 笔算。
  - `art / streamer / coil / loop / under / ring / slant` —— 七种艺术签收法，共用一套骨架（`ART_TUNE` 定字号节奏，`artFlourish` 按 `artKind` 分叉起笔与收笔，`artTransform` 做整体压拢/斜挑）；`streamer` 是起伏长带、`coil` 是一圈半螺旋、`loop` 是双环起笔加小回环，新增收笔都要同步扩 `box`。
  - `square / tremor / echo / wave` —— 笔势四种：`square` 在 `ribbonSamples` 后用 RDP 压点，走 `polylinePath` 与 `ribbonOutline(..., sharp)`，Canvas 的 `lineCap` 取 `butt`；`tremor / wave` 只在采样后加确定性正弦位移，不引入随机数；`echo` 另存一份 `w * 0.58` 的 `echoFill`，SVG 先落影再落正笔，Canvas 在 `ribbonItem` 的同进度里重走第二层，透明度设在 `dst.globalAlpha`，不能设在离屏 `octx`。四种都走 `model.ribbon`，新增字段要同步 `engine.js` 的 `model.ribbon` 与 `render.js` 的 `ribbonItem`，否则屏幕有、视频空。
  - `reverse / splay / flying` —— 破格三种：`reverse` 在采样后把整幅 x 镜像成 `totalW - x`，笔路与顺序一起反；`splay` 用 `offsetSamples()` 沿法线把骨架推开三股，分别以 `0.4 / 0.62 / 0.4` 的线宽合成复合 `fillD`，边界四周扩 55；`flying` 用 `splitSamples()` 按弧长把笔骨切成短段，段间留 18 单位纸色，再逐段 `ribbonOutline` 合成复合 `fillD`。三者都继续走 `model.ribbon`，Canvas 的 `paintRibbon` 直接吃同一份 `d / fillD / maskWidth`，不要为它们另写 Canvas 分支。
  - `art` —— 艺术签：在 `link` 那条丝带的基础上多两步——收集笔骨时按字做大小与重心错落（`hanziItems` 里第几个决定缩放），成形后用 `artFlourish()` 在两端补「起笔回环」与「收锋长尾」（`crSamples()` 是 Catmull-Rom 取点）。两端伸到字外，`box` 在 `art` 时会额外让出 `bx0 -430 / by1 +330 / bx1 +760`，删了就会被切边；朱印在 `art` 时改挂框内右下沿；`streamer / coil / loop` 收笔占右下，印改到右上，`silk` 也把印让到右上。
  - `render.js` 的 `wireItem / beadItem` 与 SVG 同源：线框走离屏 `destination-out` 挖空 + `destination-in` 进度，珠链走 `source-in` 换色 + 圆头虚线。
  - `swash` —— 长横：先画一道贯通全幅的长弧（挂在墨层之前、位于字下面），`swashLead` 把这 0.56 秒加到所有笔画的起点上。
  - `vertical` —— 竖幅：版心改纵列，字按 `item.w * 1.04` 依次下移，`totalW` 收成一个字宽；全为汉字时才竖排，含西文自动回到横排；`app.js` 按 `next.aspect` 与 `box` 的长宽比切纸：`auto` 保留「只有竖幅且真的竖起来才换竖纸」的旧判断，`1:1` 用 `data-ratio="fit"` 按高度撑满，`4:5 / 9:16` 用 `portrait`，`16:9` 用 `landscape`。
  - `stagger / arc` —— 错落与扇面：只改 `laid` 里每个字的 `item.y`，不改字宽、字形与笔顺；`stagger` 隔字 +30 / -24，`arc` 按字心在 `totalW` 的位置算 `(t² - 0.5) * 86`，中间高、两端低。两者都要把 `top / bottom` 重新算进 `box`，并把西文 `text` 与 `latinRuns.y` 跟着 `item.y` 走，否则导出会被裁或西文掉回基线。
- 需要「整层墨再画一遍」的效果（套色 `registers`、贴纸描边）走同一条路：`engine.js` 里 `layerShapes` 收集笔画几何，`makeLayer()` 复制一份挂不同滤镜，副本与主笔**共用同一批 mask**，所以写到哪副本跟到哪；`render.js` 里则是先全画进 `ink` 离屏，再 `blitTint()` 染色偏移。不要在滤镜里重复算遮罩。
- 装饰层（签格框、结构辅助线、集中线、扫描线）必须在 `exportSvgNode()` 里推到终态：框用 `data-reveal` + `data-op`，辅助层用 `data-overlay`；题款用 `data-inscription`，导出时 opacity 推到 1、去掉淡入位移；笔尖组用 `class="pen"` 才能被剔除。加新装饰层时别只改屏幕。
- 笔画数据在运行时按需拉取，仓库内不落地字形文件。
- 屏幕 Canvas 预览：`SCREEN_DPR_CAP = 1.25`，`SCREEN_OPTS = { background:false, pen:true, fx:true, fast:true }`；浅纸用 `--paper-bg` CSS 变量承载写法纸色，`.paper.is-writing` 再叠纸纹，避免内联 `background` 盖掉纹理。不要把 Canvas 过程预览当选终态，也不要把纸纹重新塞回 Canvas 每帧。
- 装饰（爱心 / 星星 / 笑脸）是一套独立的路径数据（`js/ornaments.js` 的 `ORNAMENT_PARTS` / `ORNAMENT_SETS`），SVG 与 Canvas 共用同一份 `d`。摆放靠锚点（`top-center / top-left / top-right / over-end / seal-top / right / left / bottom-center`）在 `placeOrnament()` 里算，**画布边界必须把装饰的实际外沿（含 `float` 浮动幅度）算进去**，否则导出会被切边；每帧只改 `opacity` 与 `transform`，不要重建节点。
- 写法面板按「族」渲染：`renderPresets()` 遍历 `PRESET_GROUPS`，每族一个 `.family`（左侧族名 + 数量，右侧 `.variants` 三列等宽卡片）；族名用 `FAMILY_META` 映射成墨色 / 笔触 / 光影 / 质感 / 痕迹 / 版面 / 趣味 / 印样，别直接显示数据里的「墨 · 纸」。族是 `grid auto-fit minmax(300px,1fr)`（桌面一列、平板两列），卡片统一为「小样 + 名称 + 短标签」，由 `swatchSvg()` / `swatchVariant()` 出小样；新增写法要补一种小样，否则卡片里看不出差别。
- 写法面板顶部是 `.preset-tools`：`#presetNowName / #presetNowTag` 显示当前写法，`#presetPrev / #presetNext` 按 `PRESETS`（或当前 `familyFilter` 内的子集）循环切换，`#presetCats` 生成分类 chips；`familyFilter` 只控制 `.family[hidden]`，不重建卡片。点击分类、点击卡片、箭头切换、hashchange 都要保持当前卡片可见；筛选条在 961–1180px 的窄右栏和 561–960px 用 5 列多行，≤560px 手机用 3×3；1440 桌面也用 5×2 等分，9 个分类不会挤成一行。
- 构图类开关（长横 / 竖幅 / 错落 / 扇面）动的是**版式**，字形（连笔 / 游丝 / 线框 / 珠链 / 艺术签族 / 笔势族 / 破格族）动的是**笔骨怎么变成墨**，都不是滤镜：改它们要同时看 `engine.js` 的骨架段与排版段、`render.js` 的 `ribbonItem / wireItem / beadItem / swashItem / underItem` 与 `app.js` 的 `syncPaper()`，三边不同步就会出现「屏幕上有、视频里空」或「纸面被撑变形」。
- 导出在右栏「导出」分栏：`#pngBtn / #pngHdBtn / #pngAlphaBtn / #svgBtn / #videoBtn / #copyBtn / #linkBtn` 是六张 `.export-card` 加一条虚线链接按钮，`withBusy()` 统一禁用这一组；`flash()` 只改卡里的 `<b>` 文案再还原，别整块换 DOM。复制图片走 `renderCanvas({background:false})` 取透明底，别再存一份导出逻辑；顶栏 `#goExportBtn` 调 `activateTab('export')` 切栏。`savePng()` 以最长边 2800px 为上限，`saveRenderedPng()` 以最长边 3840 / 3000px 为上限，`recordVideo()` 以最长边 1280 为基准（9:16 出 720×1280）。`#saveSignBtn` 与 `#libraryList` 管理本机签库，键为 `yibisign.library.v1`，最多 12 条，存参数与 240px JPEG 缩略图，不存原图。
- 页面是「工作台」版式：`.topbar`（品牌 / 原理 / GitHub / 导出）→ `.app`（左 `.stage-col` / 右 `.panel` 404px）。`body{overflow:hidden}`，`.app` 高度 `calc(100dvh - var(--bar-h))`，两边各自滚动：画案居中、纸 `aspect-ratio:16/9`；`data-ratio="portrait"` 与 `data-ratio="fit"` 都切 `height:100%;width:auto;aspect-ratio:var(--ratio)`，其中 `fit` 只给 1:1 方画幅，`portrait` 给竖幅 / 4:5 / 9:16。右栏是四行 grid（compose / tabs / `.panel-body` 滚动 / foot）。`.stage-piece` 必须同时包住 `.paper` 与 `.stage-caption`。加栏位要同时改 `index.html` 的 `#tabs`、`data-pane` 与 `activateTab()`。
- 三段 Tab 在所有宽度都是同一套 pane 切换（`.pane[data-pane]` + `hidden`，`activateTab(name)`）；注意 CSS 里补了 `[hidden]{display:none}`，否则自定义 `display` 会盖掉 `hidden`，写法族也要单独补 `.family[hidden]`。断点分四层：① `max-width:960px` 与 ② `961–1024px 竖屏` 走单列 `.app`（`auto / 1fr`），画案按纸面高度自适应，`--stage-vh` 控制纸高（手机 34dvh、平板 38dvh），操作栏在下、边框改上边框；③ `561–960px` 与 1024 竖屏把写法族排成两列、纸面放宽到 760–880、字形控件限宽 640；④ `max-height:520px` 横屏改左右两栏、藏样例与脚注。`420px` 以下隐藏英文品牌名、写卡片压紧；`360px` 以下写法卡片改两列，导出仅在 `340px` 以下才单列。
- 新增写法的时长可能改变场景总长：签格画完才盖印，`frameStart` 之后的时间要算进 `duration`，`writeEnd` 只表示「字写完」。
- 分享链接的 hash 参数是契约（`t` 文字、`s` 预设 id、`lay` 排版含 `flow / swash / vertical / stagger / arc`、`f` 字形、`v` 笔速、`w` 笔锋、`st` 落款开关、`or` 装饰、`ss` 印形、`ins` 题款、`ar` 画幅、`stx` 印文、`sz` 印面大小），改参数名属于破坏性变更；删预设 id 要保留回落。快捷键只占两个：空格（重放）与 `⌘/Ctrl+S`（收藏），`#replayBtn` / `#saveSignBtn` 用 `aria-keyshortcuts` 暴露，面板底部有可见提示；不要加单字母快捷键。
