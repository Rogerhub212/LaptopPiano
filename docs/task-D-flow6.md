# 任务 D：6 键排键算法（mapper）

契约与规则以 `PLAN.md` 第 7.2、7.3、7.4 节为准，本页只说怎么做。

- 白名单：`crates/mapper/src/lib.rs`（只改 `KeyLayout` 加 `Flow6`，以及 flow 分配调用处按布局分流）、`crates/mapper/src/flow6.rs`（新文件）、mapper 的测试。其他文件一律不动。
- **第一步先做 K8 基线**：改代码前，把每首内置曲（`songs.rs` 的 `SONGS`）在 `Flow8` 下的 `flow_lane` 序列存成测试期望值，然后才动代码。
- `Flow6`：实现 `assign_flow6_lanes`，走 7.3 的确定性 DP / Viterbi，权重写成具名常量；`flow_lane` 取值 0..=5。
- `Flow8`：沿用原来的 `assign_flow_lanes`，行为不变。
- 测试：K1–K8 全部写成 Rust 单测。数据用全部内置曲，再加合成曲：快速音阶、同音快打、2/3/4 音和弦、大跳、左右交替旋律。每项指标在测试失败信息里打印实际数值。
- 自测命令：`cargo fmt --all --check`；`cargo clippy -p laptoppiano-mapper --all-targets -- -D warnings`；`cargo test -p laptoppiano-mapper`；`cargo check --manifest-path src-tauri/Cargo.toml`。
- 最后在回复里列出 K4/K5/K6 在每首内置曲上的实测数值。
