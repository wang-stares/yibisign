# 写法面板与屏幕预览

2026-12-03，v1.21.0。记录写法分栏的最终排版、交互和屏幕播放的 Canvas 预览边界，避免后续把面板改回「一族长胶囊」或把 Canvas 过程当成终态。

## 1. 目标

- 28 种写法按八族归拢后仍然数量多，用户要能先按类缩小范围，再在族里选具体写法。
- 当前写法要一直在视线里；左右箭头可以按顺序试写法，不用每次回面板找。
- 同一族内的卡片同宽、同高、同结构；不同写法只在小样、名称和短标签上不同。
- 页面在 1440、1024 短横屏、820、390、340 宽度下都不横向溢出，分类和卡片不被压扁。

## 2. 结构

```text
#panePresets
├── .preset-tools
│   ├── .preset-now
│   │   ├── .now-label「当前写法」
│   │   ├── #presetNowName（写法名）
│   │   ├── #presetNowTag（短标签，超出省略）
│   │   └── .preset-step（#presetPrev / #presetNext）
│   └── #presetCats（全部 / 墨色 / 笔触 / 光影 / 质感 / 痕迹 / 版面 / 趣味 / 印样）
├── #presets.families
│   └── .family[data-group][data-count]
│       ├── .family-head（.fam-name + .fam-count）
│       └── .variants
│           └── button.variant[data-id]（.vswatch + .vtext > .vname + .vtag）
└── .pane-note
```

- 卡片固定为「小样 30×24 + 名称 + 短标签」，不再使用宽度随文字变化的胶囊。
- 每族 `.variants` 三列等宽；`趣味` 有 7 张，最后一张用 `grid-column: 2` 居中，不孤零零挂左边。
- 族标题与第一行卡片顶端对齐；族卡片的 `.family-head` 不参与垂直居中，否则 7 张的族标题会掉到第二行。
- `.family[hidden]` 必须显式 `display:none`，因为 `.family` 自己设了 `display:grid`。

## 3. 分类与切换

- `familyFilter` 只控制 `.family[hidden]`，不重建卡片；切换分类后把 `.panel-body` 滚回顶部。
- 分类 chip 的计数来自 `PRESET_GROUPS`：全部 28、墨色 3、笔触 3、光影 3、质感 3、痕迹 3、版面 3、趣味 7、印样 3。
- `stepPreset(dir)` 的候选池：
  - `familyFilter === 'all'`：按 `PRESETS` 顺序循环；
  - 已筛选：只在当前族的写法里循环；
  - 当前写法不在筛选族内：向前取该族第一张，向后取最后一张。
- `syncPresetSelection(reveal)` 负责更新 `aria-pressed`、当前写法名与短标签；`reveal` 时把当前卡片滚进 `.panel-body` 可视区，必要时先切到它所属的族。
- 点击分类只筛选，不改变当前写法；当前写法被筛掉时，顶部「当前写法」仍然显示它，点箭头会从该族第一张开始。
- hashchange 重建面板后执行 `syncPresetSelection(true)`，分享链接里的 `s=` 仍能直接定位到对应写法。

## 4. 响应式

| 宽度 | 分类 chips | 族布局 | 族内卡片 |
| --- | --- | --- | --- |
| 1440 桌面（右栏 404） | 5×2 等分 | 一列 | 三列 |
| 1024 短横屏（右栏 348） | 5×2 等分 | 一列 | 三列（小样 27×22） |
| 820 平板 | 5×2，内容宽 | 两列族 | 三列 |
| 390 手机 | 3×3 等分 | 一列 | 三列 |
| 340 窄屏 | 3×3 等分，字号 9.5 | 一列 | 两列 |

- 961–1180px 右栏被挤窄、560px 以下手机放不下 9 个可读 chip 时，筛选条 1024 用 5×2、手机用 3×3；561–960px 用内容宽，1440 桌面用 5×2 等分，9 个分类自然排成两行。
- `360px` 以下卡片改两列，`8` 个族的最后一张不再居中（两列时居中会留下半个空列）。
- 1440 桌面分类 chip 用 `grid-template-columns: repeat(5, minmax(0, 1fr))` 等分；561–960px 平板宽度够，改回内容宽，不把 9 个 chip 拉成 96px 的大块；≤560px 改 `grid-template-columns: repeat(3, 1fr)`，让手机三行读完。

## 5. 屏幕预览与终态

- 屏幕播放默认走 Canvas：`js/app.js` 的 `ensurePreviewCanvas / fitPreviewCanvas / beginPreview / framePreview / endPreview`，Canvas 类名 `.paper-canvas`。
- 播放时 `.paper` 加 `is-writing`，隐藏 `#sign`，Canvas 透明度到 1；`onEnd` 移除类，SVG 立即接管终态。
- `SCREEN_OPTS = { background:false, pen:true, fx:true, fast:true }`，`SCREEN_DPR_CAP = 1.25`；`fast` 只用于过程，不用于导出。
- 浅纸的写法纸色放在 `--paper-bg` CSS 变量里；`.paper.is-writing` 用 `var(--paper-bg), url(纸纹)` 两层背景。不要改回内联 `background`，否则会盖掉书写时的纸纹。
- `?screen=svg` 强制走原 SVG 动画，用于对比诊断。
- 终态仍是原 SVG；Canvas 只负责书写过程，PNG、SVG 与视频导出路径不变。

## 6. 验收清单

- [ ] 1440 / 1024×600 / 820 / 390 / 340 均无横向滚动。
- [ ] 分类「全部」到「印样」都能只显示对应族；分类计数与写法数一致。
- [ ] 箭头在「全部」中按 28 种顺序循环；在筛选族内只在该族循环。
- [ ] 当前写法卡片有朱红 active 描边，顶部名称/标签同步。
- [ ] 7 种族的最后一张在 390 及更宽时居中，360 以下两列不出现半空列。
- [ ] 书写中 `.paper.is-writing` 为 true、`#sign` 不显示、Canvas 可见；结束后类移除、SVG 可见。
- [ ] 浅纸 / 深纸 / 黑板 / 素白四种纸在书写中都有正确的底色和纸纹，结束后纸纹 `::after` 恢复。

## 7. 字形面板（v1.17.0）

- 字形从 8 种扩到 12 种，按书写阶段排成三排：基础 `pen / link / silk / wire / bead` 五列，艺术 `art / streamer / coil / loop` 四列，收锋 `under / ring / slant` 三列；`#formBtn` 的 `.chips-5` 只给基础排用，艺术与收锋继续用 `.chips-4` / `.chips-3`。
- 字形 Tab 徽标从 8 改为 12；所有 `[data-form]` 仍由 `FORM_MAP` 统一校验和同步，分享链接的 `f=` 参数保持兼容。
- 新增四种形态的收笔：`silk` 是细线尾丝，`streamer` 是上下起伏的长带，`coil` 是一圈半螺旋，`loop` 是双环起笔加小回环；四者都只改 `engine.js` 的骨架 / `artFlourish` 几何，最终仍输出 `model.ribbon`，所以 Canvas 屏幕预览、SVG 终态、PNG / SVG / 视频导出共用一套路径。
- 艺术收笔会伸到字外：`silk` 扩右边与上下，`streamer` 再向右、向上扩，`coil / loop` 扩右下；不扩 `box` 就会在导出时被切。`streamer / coil / loop / silk` 的朱印改到右上，避开收笔。
- 移动端 390 / 340 下基础五列每枚约 51–61px，两字标签仍可读；实测无横向溢出。


## 8. 字形面板（v1.18.0 · 19 种）

- 字形从 12 种扩到 19 种，按书写阶段排成五排：基础 `pen / link / silk / wire / bead` 五列，艺术 `art / streamer / coil / loop` 四列，笔势 `square / tremor / echo / wave` 四列，破格 `reverse / splay / flying` 三列，收锋 `under / ring / slant` 三列。`#formBtn` 的 `.chips-5` 只给基础排用，艺术与笔势用 `.chips-4`，破格与收锋用 `.chips-3`。
- 字形 Tab 徽标从 12 改为 19；所有 `[data-form]` 仍由 `FORM_MAP` 校验，`f=` 深链与旧字形保持兼容。
- `square` 方折先把 `ribbonSamples` 的圆滑骨架用 RDP 压成少量折点，再走 `polylinePath`；`ribbonOutline(..., sharp=true)` 用直线封边，`mask` 与 Canvas 的 `lineCap` 用 `butt`，折角才不被二次曲线磨圆。
- `tremor` 颤笔与 `wave` 波磔都是在骨架采样之后加确定性位移：前者按点序叠两组正弦细颤，后者沿横向叠一组低频水波；两者不引入随机数，Canvas 与 SVG 的每一帧才能重合。
- `echo` 双影不是把主笔加粗：主笔之外再生成一份 `w * 0.58` 的淡墨路径，`model.ribbon` 额外带 `echoFill / echoDx / echoDy / echoOpacity / maskWidth / cap`。SVG 先落影再落正笔；Canvas 在 `ribbonItem` 的同一进度里再走一遍，`dst.globalAlpha` 才是第二层的透明度，不能设在离屏 `octx` 上。
- 双影向右下错开，边界扩 `bx1 += 210`、`by1 += 150`，否则 PNG / SVG 导出的第二层会被裁；`wave` 上下各扩 30，`tremor` 四周各扩 12，`splay` 三股墨四周各扩 55。朱印仍走默认落款位置，双影的淡影不会盖住印。
- `reverse` 反写：在骨架采样完成后把每个点变成 `[totalW - x, y, h]`，整幅左右镜像，笔路和字序一起反；不改 `dLine` 的生成方式，也不额外扩边界。
- `splay` 散锋：`offsetSamples(sp, ±22)` 沿每段法线推开骨架，中间股 `0.62w`、两边股 `0.4w`，三段轮廓用空格拼成一份复合 `fillD`；`maskWidth` 取 `w * 1.2 + 80`，保证三股都在进度遮罩里。
- `flying` 飞白：`splitSamples(sp, 190, 18)` 按弧长切段，段末留 18 单位空档，再逐段 `ribbonOutline` 合成复合 `fillD`；`dLine` 仍保留整条连续笔骨，遮罩按原笔顺推进，所以飞白不会打乱书写顺序。
- 移动端 390 / 340 下基础五列每枚约 51–61px，笔势四列每枚约 65–78px，破格三列每枚约 96–112px；五排实测无横向溢出。

## 9. 痕迹写法与错落 / 扇面（v1.21.0）

- 新增「痕 · 迹」族三种写法：`rubbing` 碑拓（深色纸、`dry + chalk`，白字像从石面擦出）、`deboss` 压痕（浅色纸、`bevel + specular`，字色接近纸色，只留斜面明暗）、`engrave` 阴刻（深色纸、`mode: hollow`，只留白色双钩线）。
- 写法总数 25 → 28，族数 7 → 8；Tab 与分类计数同步为 28，分类新增「痕迹」，桌面 5×2、手机 3×3。
- 排版新增 `stagger` 错落与 `arc` 扇面：只改 `laid` 的 `item.y`，`stagger` 隔字 +30 / -24，`arc` 按字心位置算 `(t² - 0.5) * 86`；两者都重算 `top / bottom`，并让西文 `text.y` 与 `latinRuns.y` 跟随 `item.y`。
- `lay=stagger / arc` 进入分享链接契约；旧 `flow / swash / vertical` 与未带 `lay` 的链接保持原行为。
- 验收：28 种写法 × 5 种排版、3 种痕迹写法 × 19 种字形，共 197 组组合无 console error；1440 / 1024 / 820 / 390 / 360 / 340 六个宽度无横向溢出。
