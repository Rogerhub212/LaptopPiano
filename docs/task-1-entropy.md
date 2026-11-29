# task-1 代码降熵

工作目录：`C:/Users/Administrator/Documents/ChatGPT/LaptopPiano/.worktrees/task-1`（分支 `task-1-entropy`）。先读 `docs/PLAN.md`（契约、白名单、验收清单、工具链）。

## 要做

1. `crates/mapper`：加 `Mode::as_str` / `Mode::from_name`、`Row::name`（契约见 PLAN）。带单测（往返、未知值回落）。
2. `crates/mapper/src/midi.rs`：未关闭音符队列 `Vec` + `remove(0)` 换成 `VecDeque::pop_front`，行为不变（现有 round_trip 测试 + 补一条"同键重叠两次按下按先进先出配对"的测试）。
3. `crates/app/src/storage.rs`：加 `Entry::new`；加一条"固定旧版 state.json 读入→写出字段取值不变"的测试（用当前代码先生成一份 JSON 字符串写死进测试）。
4. `crates/app/src/app.rs`：
   - 用上面的 `Mode`/`Row`/`Entry::new`，删 `mode_name`/`mode_from_name`、两处 Row match、两处 Entry 手写构造。
   - 两处 `file_stem → title` 合成一个小函数。
   - 把 `prompt`、`keyboard`、`draw_degree` 这些纯绘制挪到新文件 `view.rs`（参数显式传入，不借 `&PianoApp` 全体也可以，按清晰为准）；颜色常量原样挪到新文件 `theme.rs`。**值不改**，task-2 才改外观。
5. 全仓库再扫一遍：未使用的 pub 函数、重复逻辑、过时注释；有就删/合，没有就别硬改。
6. 不改 `Cargo.toml` 依赖、不改 CI、不改安装器、不碰行为/快捷键/数据格式。

## 验收

照 `docs/PLAN.md` 验收清单 1–6、10，命令一次一条，全用 `cargo +1.98.0-x86_64-pc-windows-msvc`，设 `CARGO_TARGET_DIR=C:/Users/Administrator/Documents/ChatGPT/LaptopPiano/target`。

## 交付

- 按逻辑分 2–4 个 commit（例：mapper 契约 / storage / app 拆分），commit 末尾带 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。
- 在本文件末尾追加「结果」：每个 commit 的 hash 与一句话、每条验收命令与结果（测试数）。
- 有拿不准的写进 `docs/PENDING.md`，继续做，不提问。
- 不推送、不 merge、不派子会话、不做对外动作。命令一次只跑一条，不用分号串。
- 做完在最后一条输出写 5 行内摘要。

## 结果（2026-11-29）

| commit | 内容 |
|---|---|
| `0710bae` | mapper：`Mode::as_str`/`Mode::from_name`、`Row::name`；未关闭音符队列改 `VecDeque::pop_front`（+3 测试：模式名往返/回落、行名、同键重叠按先进先出配对） |
| `fafc7df` | app：`Entry::new`、删 `mode_name`/`mode_from_name`、两处 Row match、两处 Entry 手写构造，`file_stem→title` 合成 `title_from_path`；+2 测试（固定旧版 state.json 读入→写出逐字节相同、`Entry::new` 默认值） |
| `61345c0` | app：`prompt`/`keyboard`/`draw_degree` 挪到 `view.rs`（显式传 `Practice`/`Keymap`/`held`），颜色常量原样挪到 `theme.rs`（含原内联的错误红 `ERROR`、目标键上的黑字 `ON_TARGET`），值不变；`app.rs` 894→642 行 |
| `b2643e4` | 扫尾：`fnv1a` 改私有；修两处过时注释（`write_midi` 实为单轨 format 0、由扒谱使用；`Entry.mode` 指向 `Mode::as_str`） |

验收（msvc 工具链，`CARGO_TARGET_DIR` 指共用 target，逐条单独跑）：

1. `fmt --all --check`：通过（exit 0）。
2. `clippy --workspace --all-targets -- -D warnings`：通过（exit 0）。
3. `test --workspace`：32 个全过（app 9 / mapper 20 / transcribe 2 / end_to_end 1），基线 27。
4. `build --workspace`：通过。
5. `target/debug/laptoppiano.exe --render-wav <临时目录>/lp-task1.wav`：1,866,356 字节，与基线相同。
6. `storage::tests::legacy_state_file_reads_and_writes_back_unchanged`：固定 0.1 版 state.json（builtin + midi 两条、chords、track=1、keymap）读入再写出逐字节相同。
10. 4 个 commit，说明不含人名、客户名、密钥。

未做：GUI 实跑（7–9 属 task-2）；全仓扫过 pub 函数，除 `fnv1a` 外都有调用方（`Practice::finished` 只被测试用，属库 API，保留）。
