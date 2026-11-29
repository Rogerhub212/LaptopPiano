# LaptopPiano 通宵优化 PLAN（2026-11-29）

依据：`MasterSession/briefs/Repos-优化-2026-11-28.md`。Lead 只做规划、派工、审查回收、合并。

## 目标

1. **代码降熵**：单一权威来源、一种标准实现、删重复和死代码、把规范写成测试。
2. **小幅 UI 优化**（egui 原生界面）：按 `ui-design-ref` 审美——中性灰底 + 一种强调色、跟随系统亮暗、浅底深色浮动工具、按键按下微缩、出错左右抖动、减少动态效果时降级。

**不变的东西（硬约束）**：

- 行为：键位默认 Q–U / A–J / Z–M，`Backspace` 退一步、`F5` 重新开始、拖放导入、扒谱流程、Esc 取消改键。
- 数据格式：`%APPDATA%\LaptopPiano\state.json` 的字段名和取值（`mode` 仍是 `"melody"`/`"chords"`，`source.kind` 仍是 `builtin`/`midi`，`keymap` 为 egui 键名数组）、`songs/<fnv1a16>.mid` 命名。
- 命令行：`laptoppiano <文件>`、`--render-wav <out.wav>`。
- 不加网络、不改安装器、不改 CI。

## 环境（实测）

- 默认工具链 `1.98.0-x86_64-pc-windows-gnu` 缺 `dlltool.exe`，`cargo build` 失败。一律用 **`cargo +1.98.0-x86_64-pc-windows-msvc ...`**。
- 共用编译缓存：`CARGO_TARGET_DIR=C:/Users/Administrator/Documents/ChatGPT/LaptopPiano/target`（串行执行，不会互锁）。
- 运行 GUI 截图时必须把 `APPDATA` 指到临时目录，不能写 Roger 的真实曲库。

## 共享契约（task-1 定，task-2 照用）

| 名称 | 位置 | 说明 |
|---|---|---|
| `Mode::as_str(self) -> &'static str` / `Mode::from_name(&str) -> Mode` | `crates/mapper/src/lib.rs` | `"melody"`/`"chords"`，未知值回落 Melody；替换 app 里的 `mode_name`/`mode_from_name` 和散落的 `"melody"` 字面量 |
| `Row::name(self) -> &'static str` | `crates/mapper/src/keys.rs` | 「高音/中音/低音」，替换 app 里两处重复 match |
| `Entry::new(id, title, source) -> Entry` | `crates/app/src/storage.rs` | mode=melody、position/total=0、last_played=now()，替换两处手写构造 |
| `view.rs` | `crates/app/src/view.rs` | 从 `app.rs` 拆出的纯绘制：提示区、键盘图、简谱数字 |
| `theme.rs` | `crates/app/src/theme.rs` | 颜色/尺寸令牌唯一来源（task-1 先把现有常量原样搬进来，task-2 再改值和加亮暗） |

## 任务与文件白名单（串行，不并行）

| 编号 | 内容 | 执行 | 审查 | 白名单 |
|---|---|---|---|---|
| task-1 | 代码降熵 | claude-dev | codex-review | `crates/**`（不改 `Cargo.toml` 依赖）、`docs/task-1-*.md`、`docs/PENDING.md` |
| task-2 | UI 小幅优化 + 前后截图 | claude-dev | codex-review | `crates/app/**`（可在 `crates/app/Cargo.toml` 加已在 `Cargo.lock` 里的依赖/feature）、`tools/screenshot.ps1`、`docs/ui-shots/**`、`docs/task-2-*.md`、`docs/PENDING.md` |

task-2 在 task-1 合回 main 之后从 main 新开 worktree `.worktrees/task-2`。

## 共用验收清单（执行和审查都照这一份）

**基线（2026-11-29，main @ de26431，msvc 工具链）**：见 `docs/optimize-2026-11-29.md`「基线」一节。

1. `cargo +1.98.0-x86_64-pc-windows-msvc fmt --all --check` 通过。
2. `cargo +1.98.0-x86_64-pc-windows-msvc clippy --workspace --all-targets -- -D warnings` 通过。
3. `cargo +1.98.0-x86_64-pc-windows-msvc test --workspace` 全过，测试数 ≥ 基线。
4. `cargo +1.98.0-x86_64-pc-windows-msvc build --workspace` 通过。
5. `laptoppiano --render-wav x.wav` 产出与改前同长度的 wav（行为不变的冒烟）。
6. 数据格式：有一条测试把一份固定的旧版 `state.json` 读进来再写出，字段与取值不变。
7. 最常做的事：打开程序 → 选内置曲 → 按提示键前进 → Backspace 退一步 → F5 重来 → 关掉再开接着弹。task-2 用临时 `APPDATA` 实跑并截图。
8. 出错时用的人知道下一步：坏 MIDI、扒谱失败的提示文字仍在且可读（亮/暗两种主题对比度 ≥ 4.5:1）。
9. 重复操作：改键后恢复默认、重复导入同一文件不重复入库（现有测试/行为保持）。
10. 每批单独 commit，commit 说明不含人名、客户名、密钥。

## 不做

- Dissolve 组件：只有 React / React Native / Web 版，本项目是 egui 原生窗口，用不上；只借参数（按压 0.97、120/240ms、抖动关键帧）。
- 推送、发布、改 CI、改安装器。

## 基线实测（main @ de26431，msvc）

- `fmt --all --check`：通过；`clippy --workspace --all-targets -D warnings`：通过。
- `test --workspace`：27 个全过（app 7 / mapper 17 / transcribe 2 / end_to_end 1）。
- `--render-wav`：1,866,356 字节。
