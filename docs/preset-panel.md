# 写法面板与屏幕预览

2026-12-03，v1.17.0。记录写法分栏的最终排版、交互和屏幕播放的 Canvas 预览边界，避免后续把面板改回「一族长胶囊」或把 Canvas 过程当成终态。

## 1. 目标

- 25 种写法按七族归拢后仍然数量多，用户要能先按类缩小范围，再在族里选具体写法。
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
│   └── #presetCats（全部 / 墨色 / 笔触 / 光影 / 质感 / 版面 / 趣味 / 印样）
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
- 分类 chip 的计数来自 `PRESET_GROUPS`：全部 25、墨色 3、笔触 3、光影 3、质感 3、版面 3、趣味 7、印样 3。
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
| 1440 桌面（右栏 404） | 单行 8 等分 | 一列 | 三列 |
| 1024 短横屏（右栏 348） | 4×2 等分 | 一列 | 三列（小样 27×22） |
| 820 平板 | 单行，内容宽 | 两列族 | 三列 |
| 390 手机 | 4×2 等分 | 一列 | 三列 |
| 340 窄屏 | 4×2 等分，字号 9.5 | 一列 | 两列 |

- 961–1180px 右栏被挤窄、560px 以下手机放不下 8 个可读 chip 时，筛选条改 4×2；561–960px 用内容宽，1440 桌面单行等分，避免出现「7 + 1」的孤行。
- `360px` 以下卡片改两列，`7` 种族的最后一张不再居中（两列时居中会留下半个空列）。
- 1440 桌面分类 chip 用 `flex: 1 1 0` 等分；561–960px 平板宽度够，改回内容宽，不把 8 个 chip 拉成 96px 的大块；≤560px 改 `grid-template-columns: repeat(4, 1fr)`，让手机两行读完。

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
- [ ] 箭头在「全部」中按 25 种顺序循环；在筛选族内只在该族循环。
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
