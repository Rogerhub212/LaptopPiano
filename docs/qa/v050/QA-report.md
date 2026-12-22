# v0.5.0 独立端到端验收报告

验收日期：2026-12-22

验收分支：`feat/v0.5.0-cards`

验收范围：`PLAN-v050.md` 第 8 节 14 条，以及 `docs/task-v050-QA.md` 指定的真实运行检查。

## 总结

结论：**QA3-PASS**

新版 `node tools/check-album3d.mjs` 在同一张显卡上现画定稿网页并比对，中英文封底 `side by side` 均为 0，半度旋转反证均被检测到。其余端到端脚本、前端测试、Rust 测试、前端构建、Rust 构建、徽章 3D 检查和安装包大小核对均通过。真机帧率和音画观感仍未在本环境实测。

## 补查 1（历史）

按派单重新执行 `node tools/check-album3d.mjs`。脚本打印的渲染器原文如下。

`drawn by ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)`

本环境使用 Intel UHD Graphics 的 ANGLE Direct3D11 硬件 GPU 路径，不是软件渲染。中英文封底结果仍为失败。

- `FAIL en: back cover is the design's picture — {"max":23,"mean":0.3079,"off":0.001267}`
- `FAIL zh: back cover is the design's picture — {"max":23,"mean":0.2993,"off":0.001254}`

该次结果曾将第 7 条和总结论判为失败。新版脚本已改为在同一张显卡上现画定稿网页，以下补查 2 取代该次对照结论。

## 补查 2

按派单重新执行 `node tools/check-album3d.mjs`。本次脚本全项通过，以下三类输出按原文记录。

- `drawn by ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- `ok   en: back cover is the design's, drawn side by side — {"max":0,"mean":0,"off":0}`
- `ok   en: the back cover comparison notices half a degree — {"max":170,"mean":1.5599,"off":0.038074}`
- `ok   zh: back cover is the design's, drawn side by side — {"max":0,"mean":0,"off":0}`
- `ok   zh: the back cover comparison notices half a degree — {"max":170,"mean":1.4735,"off":0.034947}`

因此第 7 条改为通过，总结论改为 `QA3-PASS`。`side by side` 的门槛没有放宽，`half a degree` 的反证也通过。

## 逐项结果

| 编号 | 结果 | 实跑证据 |
|---|---|---|
| 1 | 通过 | `node tools/e2e-v050.mjs`。五种旧存档均启动无报错，35 张、全册、缺字段、空存档均保留，10 首零失误时星轨正确补发。 |
| 2 | 通过 | `node tools/e2e-v050.mjs`。端到端结果包含星轨解锁、全册计数和同卡不重复检查。单元测试也覆盖 `card_37` 需要十首长曲、重复运行不重复发卡。 |
| 3 | 通过 | `node tools/e2e-v050.mjs`。铜、银、金、幻彩按顺序弹出，角落卡自行离开，收集册和切歌流程没有丢卡。 |
| 4 | 通过 | `node tools/e2e-v050.mjs`。启动补发只出现 toast，弹奏中不弹卡。 |
| 5 | 通过 | `node tools/e2e-v050.mjs`。点击、`Escape`、`Enter`、空格和按住按键的收卡行为通过，弹窗期间按键没有传到页面，收完后结果页仍可用。 |
| 6 | 通过 | `node tools/e2e-v050.mjs`。幻彩演出可跳过，减弱动态效果下四档卡均直接定格并可收下。 |
| 7 | 通过 | `node tools/e2e-v050.mjs` 的中英文琴册、徽章背面数据、缺日期、签名缺失和替换测试图均通过。新版 `node tools/check-album3d.mjs` 在同一张显卡上现画定稿网页，英文和中文 `side by side` 均为 0，`half a degree` 反证均通过。`node tools/check-badge3d.mjs` 全部通过。 |
| 8 | 通过 | `node tools/e2e-v050.mjs`。坏文件有提示并生成原样备份，读不了有提示且不改原文件，保存失败后下一次成功保存会补写卡。`cargo.exe test` 在 `src-tauri` 中通过新增 `records::tests::read_only_file_is_kept_and_the_card_is_saved_later ... ok`。 |
| 9 | 通过 | `node tools/e2e-v050.mjs`。没有 WebGL、模型加载失败和上下文丢失都回退到平面卡，不黑屏。 |
| 10 | 通过 | `node tools/e2e-v050.mjs` 和 `node tools/check-album3d.mjs`、`node tools/check-badge3d.mjs`。弹窗、琴册、徽章重复开关均清理 WebGL 上下文和资源，内存没有持续增长。 |
| 11 | 通过 | `node tools/check-bundle.mjs` 通过，启动脚本没有 `three`，`three` 只有一个按需分包。已核对 `src-tauri/target/release/bundle/nsis/LaptopPiano_0.5.0_x64-setup.exe` 为 `59009674` 字节。相对 v0.4.0 的 `46415285` 字节，增加 `12594389` 字节。安装包未运行。 |
| 12 | 通过 | `pnpm.cmd --dir ui build` 通过。`node --test ui/tests/*.test.ts` 为 `290 passed, 0 failed`。`cargo.exe test` 在 `src-tauri` 为 `56 passed, 0 failed, 4 ignored`。`cargo.exe build` 通过。 |
| 13 | 通过 | `python tools/test_version.py` 返回 0。`Cargo.toml`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`ui/package.json` 均为 `0.5.0`。 |
| 14 | 未验证 | 真机帧率、核显是否达到 45 fps、真实音画观感按任务要求留给 Roger 走查。本轮只执行了无头浏览器，未开声音。 |

## 实跑命令

- `pnpm.cmd --dir ui build`
- `node tools/check-bundle.mjs`
- `node --test ui/tests/*.test.ts`
- `cargo.exe test`，工作目录为 `src-tauri`
- `cargo.exe build`，工作目录为 `src-tauri`
- `node tools/e2e-v050.mjs`
- `node tools/check-album3d.mjs`
- `node tools/check-badge3d.mjs`
- `python tools/test_version.py`
- `Get-ChildItem src-tauri/target/release/bundle/nsis`，仅核对文件大小，未运行安装包

## 环境与清理

- 浏览器检查使用无头 Chrome，启动了 `--mute-audio`，没有打开桌面窗口，也没有使用 `%APPDATA%\\LaptopPiano2`。
- `e2e-v050.mjs` 自己启动并关闭 Vite 临时服务，临时缓存已由脚本清理。
- 测试产生的 `tools/__pycache__` 已清理。
- 本轮没有修改业务源码、测试源码或配置。验收脚本按任务说明重拍的 `docs/qa/v050` 截图保留作为证据。

QA3-PASS
