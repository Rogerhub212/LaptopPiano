# 封底字体

只含感谢文字用到的字，5 个文件共约 21 KB，运行时不连外网。文字改了要重跑 `subset.py`（用法见文件开头）。

| 文件 | 原字体 | 用在哪 |
|---|---|---|
| `noto-serif-sc-200.woff2` | Noto Serif SC 200 | 中文标题 |
| `noto-serif-sc-300.woff2` | Noto Serif SC 300 | 中文正文、标点 |
| `cormorant-300.woff2` | Cormorant Garamond 300 | 中文正文里的 LaptopPiano |
| `cormorant-300i.woff2` | Cormorant Garamond 300 斜体 | 英文标题 |
| `cormorant-400i.woff2` | Cormorant Garamond 400 斜体 | 英文正文 |

来源：<https://github.com/google/fonts> 的 `ofl/notoserifsc` 和 `ofl/cormorantgaramond`，2026-12-22 下载，取固定字重并裁字，没有改字形。
许可证：SIL OFL 1.1，见 `ui/public/licenses/` 里的 `OFL-NotoSerifSC.txt`、`OFL-CormorantGaramond.txt`，构建时跟着进 `ui/dist/licenses/`，不要删。
