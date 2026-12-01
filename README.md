# 一笔签 · YIBISIGN

**输入一个名字，看它一笔一画地写完。**

一个跑在浏览器里的创意签名生成器。汉字按**真实笔顺**逐笔书写，西文按字宽节奏连续揭示；六种笔触风格，可导出 PNG、SVG 与书写视频。

> 在线体验：<https://wang-stares.github.io/yibisign/>

---

## 它是什么

输入 12 个字以内的文字，选一种笔触，画布上会出现一支笔，从第一笔开始写，写到最后一笔收锋。写完之后可以带走：

| 交付物 | 用途 |
| --- | --- |
| **PNG**（2800px 宽） | 名片、邮件签名、头像 |
| **SVG**（矢量） | 印刷、无限放大、二次排版 |
| **WebM 视频** | 社交分享、作品集 |

所有渲染都在浏览器本地完成，文字不上传、不落库，关掉页面即无痕。

## 六种笔触

|  |  |  |
| --- | --- | --- |
| **墨韵** 宣纸 · 浓墨 | **鎏金** 夜色 · 流金 | **霓虹** 深空 · 电光 |
| **极光** 极夜 · 流光 | **粉雾** 暖白 · 玫瑰 | **素白** 纯白 · 细笔 |

每种笔触同时决定纸张底色、墨色渐变、辉光强度与毛边程度，西文还会切换书写体（Great Vibes / Caveat）。

## 怎么写出来的

**汉字走真实笔顺，不是遮罩擦除。**

笔画数据来自 [Make Me a Hanzi](https://github.com/skishore/makemeahanzi)，每个字包含两部分：

- `strokes` —— 每一笔的**轮廓路径**，决定墨的形状；
- `medians` —— 每一笔的**笔骨**（中心线），决定笔尖怎么走。

渲染时把轮廓当作墨，把笔骨当作遮罩的「笔尖」：笔骨用极粗的圆头描边画出来，只露出一小段，这一小段随进度变长，墨就沿着真实运笔方向从起笔长到收笔。收笔瞬间把遮罩宽度拉满，保证笔画的边缘一丝不缺。

**西文走整段排版 + 软边渐变遮罩。** 整段文字一次排版，保留连笔与字距；遮罩是一条会移动的软边渐变，节奏按每个字母的宽度分配，所以宽字母走得慢、窄字母走得快，像真的在连写。

两套绘制共用一条时间轴，中英混排也是一个字一个字接着写。

**毛边与辉光**用 SVG 滤镜完成：`feTurbulence` 生成噪声，`feDisplacementMap` 把墨迹边缘推歪，得到宣纸上的洇墨感；深色风格再叠两层高斯模糊做辉光。

**视频导出**不走 SVG 光栅化（一帧要几百毫秒），而是用同一份几何在 Canvas 上重画：已完成的笔画合并成一个 `Path2D` 一次填完，正在写的这一笔用离屏画布 + `destination-in` 做同样的遮罩。单帧 3–6ms，30fps 实时录制。

## 本地运行

纯静态站点，没有构建步骤，没有 npm 依赖。

```bash
# 任选一种
python3 -m http.server 8000
npx serve .
```

然后打开 <http://localhost:8000>。

> 页面用 ES Module 加载脚本，需要经由 HTTP 访问；直接双击 `index.html`（`file://`）会因为模块跨域限制打不开。

## 部署

仓库已开启 GitHub Pages，`main` 分支根目录即发布内容。推送到 `main` 后自动更新，无需构建。

## 项目结构

```
.
├── index.html            # 唯一页面
├── css/style.css         # 全部样式
├── js/
│   ├── app.js            # UI 与状态
│   ├── engine.js         # 排版、笔画建模、SVG 构建、时间轴
│   ├── render.js         # Canvas 逐帧渲染器（视频导出用）
│   ├── exporter.js       # PNG / SVG / WebM 导出
│   ├── hanzi.js          # 汉字笔画数据加载与缓存
│   └── presets.js        # 六种笔触预设
├── assets/               # 图标与分享图
├── docs/research.md      # 开工前的调研记录
├── VERSION               # 版本唯一事实来源
└── CHANGELOG.md          # 更新公告
```

## 兼容性

Chrome / Edge / Safari 16+ / Firefox 均通过。视频导出依赖 `MediaRecorder` 与 `canvas.captureStream`，Safari 上导出格式为 MP4，其他浏览器为 WebM。

## 版本

当前版本 **1.0.0**（见 `VERSION`）。完整公告见 [CHANGELOG.md](./CHANGELOG.md)。

- **v1.0.0** — 首个版本：真实笔顺书写、六种笔触、PNG/SVG/视频导出、响应式界面。

## 许可

代码以 [MIT](./LICENSE) 授权。

- 笔画数据：Make Me a Hanzi / [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data)，字形来自 Arphic 字体，遵循 Arphic Public License。
- 书写体：Great Vibes、Caveat、Noto Serif SC / Noto Sans SC，SIL Open Font License。

详见 [THIRD-PARTY.md](./THIRD-PARTY.md)。
