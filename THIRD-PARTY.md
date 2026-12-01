# 第三方资源

本项目自身代码以 MIT 授权。以下资源由第三方提供，遵循各自的许可。

## 汉字笔画数据

- 来源：[Make Me a Hanzi](https://github.com/skishore/makemeahanzi)（Shaunak Kishore）
- 分发：[hanzi-writer-data](https://github.com/chanind/hanzi-writer-data)（David Chanin）
- 许可：字形来自 Arphic 字体（文鼎科技），遵循 **Arphic Public License**（见 hanzi-writer-data 包内的 `ARPHICPL.TXT`）

本项目在运行时按需从 jsDelivr / unpkg 拉取单个汉字的数据文件，不在仓库内重新分发字形数据。

Arphic Public License 要求：使用或再分发该字形数据时，须保留其许可声明，且不得以「Arphic」名义为衍生产品背书。本项目仅将其用于笔顺演示与个人签名生成。

## 字体

| 字体 | 用途 | 许可 |
| --- | --- | --- |
| Great Vibes | 西文书写体（墨韵 / 鎏金 / 粉雾 / 素白） | SIL Open Font License 1.1 |
| Caveat | 西文书写体（霓虹 / 极光） | SIL Open Font License 1.1 |
| Noto Serif SC | 标题、汉字回退 | SIL Open Font License 1.1 |
| Noto Sans SC | 界面正文 | SIL Open Font License 1.1 |

字体经 `miaoda.feishu.cn` 的 Google Fonts 镜像加载，以适配中国大陆网络环境；字体栈均配有系统回退，加载失败时页面仍然可用。

## 无第三方运行时依赖

页面不使用任何 JS 框架或打包器，全部为原生 ES Module。
