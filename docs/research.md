# 开工调研

2026-12-01，v1.0.0 动工前。按全局规范第 8 节执行。

## 1. 同类项目与开源社区

| 对象 | 看什么 | 结论 |
| --- | --- | --- |
| [Hanzi Writer](https://hanziwriter.org/)（chanind） | 汉字笔顺动画的通用做法、数据格式、已知坑 | **跟**：`strokes`（轮廓）+ `medians`（笔骨）的双层数据模型；用极粗圆头描边做遮罩、以 dashoffset 让笔骨「生长」的手法。**不跟**：不直接用它的库，因为需要自定义纸张、渐变、辉光、毛边与导出，自己控制 DOM 更省事；库本体仅 36KB，但抽象层会挡住样式控制。 |
| [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) | 数据来源、许可、覆盖率 | 9000+ 简繁汉字，覆盖日常姓名绰绰有余；许可为 Arphic Public License，需在仓库内明确署名（见 THIRD-PARTY.md）。 |
| [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) | 单字 JSON 体积、CDN 可用性 | 单字 2–3KB，适合按需请求；jsDelivr 在本机与目标网络均可达，配三路镜像（jsdelivr / fastly / unpkg）+ localStorage 缓存。 |
| SVG `stroke-dasharray` 描边动画的常见写法（Vivus 等） | 能否直接用在文字上 | **不跟**：`<text>` 的 dash 动画描的是字形外轮廓，看起来是「勾边」而不是「写字」，与真实运笔不一致，只作为缺少笔画数据时的降级方案。 |

## 2. 权威文档与规范

- **SVG 遮罩语义**（MDN / SVG 1.1）：`mask` 默认 `maskUnits="objectBoundingBox"`，做逐笔遮罩必须显式改成 `userSpaceOnUse` 并给出覆盖画布的 `x/y/width/height`，否则描边超出部分会被裁掉。
- **`stroke-dasharray` 的偏移方向**：`dasharray="L L"` 配 `dashoffset=L` 可实现「从零可见到全长可见」的单向生长，比用 `pathLength` 归一更稳。
- **Canvas 合成**：`globalCompositeOperation = 'destination-in'` 配合虚线描边，可以在 Canvas 上复现同一套遮罩逻辑，且不需要逐帧序列化 DOM——这是视频导出能跑到 30fps 的关键。
- **`MediaRecorder` + `canvas.captureStream`**：帧的时间戳按墙钟计算，所以离线快进渲染会得到「被压缩」的视频，必须实时录制。

## 3. 实测才敢定的三件事

1. **SVG 逐帧光栅化能否撑起视频导出？** 实测：1280px 宽、含 `feTurbulence + feDisplacementMap + 两层高斯模糊`的签名，单帧约 550ms，录出来只有 1.8fps。**结论：不能，改用 Canvas 重绘同一份几何**，单帧 3–6ms。
2. **PNG 导出要多大？** 实测：6416px 宽需 13.6s，2800px 宽约 2.7s。**结论：上限 2800px**，对名片与邮件签名足够。
3. **笔锋能否双向调节？** 实测：汉字墨形是字形轮廓本身，负向描边只会让笔画破洞。**结论：只向「粗」叠加**，最细即原始字形。

## 4. 对方案的影响

- 渲染主路径定为 **SVG**（要滤镜带来的毛边与辉光），视频导出走 **Canvas 复刻**；两者共享 `engine.js` 产出的几何模型，避免两套数据漂移。
- 汉字与西文共用一条时间轴，但揭示方式不同（笔骨遮罩 vs 软边渐变），以保证中英混排时节奏一致。
- 全站零依赖、零构建，直接以静态文件部署到 GitHub Pages。
