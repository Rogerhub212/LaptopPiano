# v0.4.0 追加：6 键默认 —— 报告

- 分支 `feat/v0.4.0-core`，未 push、未开 PR、未升版本号（0.3.1）。依据：brief `LaptopPiano-v0.4.0-6键-2026-12-21.md`，契约见 `PLAN.md` 第 7 节。
- 结果：顺手模式默认改为 6 键 `A S D | J K L`（试弹后由 `S D F` 改来，见文末），8 键保留为可选；同一首歌每次排出的键位一样；排键时避开同一根手指连续快按和两手来回跳；纪录 6/8 键共用；老用户的设置不受影响。

## 提交
| 提交 | 内容 |
|---|---|
| c6e5ba4 / 53ebf1a / ef9aa65 | PLAN 第 7 节（契约、规则、指标、白名单、验收清单）、任务单 D/E、E 白名单加入 Sidebar |
| dec5402、358b75e → 合并 627e617 | E 界面：6/8 键切换、键位按 6/8 分开存、键位提示、瀑布流道数、侧栏说明、中英文案 |
| bdf9fc0、c23254e → 合并 98f3213 | D 排键：`KeyLayout::Flow6`，二阶 Viterbi，K1–K8 单测，长曲性能有上限 |
| 本提交 | QA 证据 + 本报告 |

## 过程
- Gemini 独立给了一份排键规则作第二意见，Lead 合成后写进 PLAN 7.3，取舍记在 7.7。
- D 先交给 codex-impl，两轮都没交完（第 2 轮把验收测试删了）。触发熔断后上报 Master，Roger 选了改交 claude-dev。
- 审阅：E 由 codex-review 审，通过。D 由 codex-review 审，打回 1 次，原因是没有长曲性能的实测，补测后 Lead 亲自复测通过。

## 跑过的命令（feat HEAD 98f3213，Lead 实跑）
| 命令 | 结果 |
|---|---|
| `cargo fmt --all --check` | 通过 |
| `cargo clippy -p laptoppiano-mapper -p laptoppiano-transcribe --all-targets -- -D warnings` | 无告警 |
| `cargo test -p laptoppiano-mapper -p laptoppiano-transcribe` | 47 + 23 + 1 通过 |
| `cargo check --manifest-path src-tauri/Cargo.toml` | 通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 45 通过，4 忽略 |
| `node --test ui/tests/*.test.ts` | 157/157 |
| `pnpm --dir ui build` | 通过 |
| `cargo test --release -p laptoppiano-mapper`（性能） | 5006 个音的长曲：Flow6 56ms，Flow8 41ms；最坏情况 74ms（上限 300ms） |

## 自动指标（内置曲，`keep_original_key=true`；false 时同样通过）
| 曲 | K4 来回跳（≤2%） | K5 方向（≥75%） | K6 单键最高 / S+L（≤35%） |
|---|---|---|---|
| 月光 | 0% | 100% | 35.0%（压线，同音占 12/20）/ 10.0% |
| 小步舞曲 | 0% | 100% | 28.1% / 9.4% |
| 卡农 | 0% | 100% | 27.3% / 15.2% |
| 致爱丽丝 | 0% | 100% | 28.6% / 28.6% |
| 小星星 | 0% | 100% | 23.8% / 23.8% |
| 5006 音合成长曲 | 0% | 100% | 33.3% / 15.6% |

K4 检测器另有自测：故意构造来回跳的序列，检测器算出 30%，与预期一致，说明检测器能抓到来回跳。内置曲之所以都是 0%，是因为来回跳的罚分远大于其他代价，而一只手有 3 个键就能排开，不需要来回换手。K8 验证 Flow8 的排键结果与改动前逐个相同。

## QA（`docs/qa/qa-v0.4.0-6key.md`，截图在 `docs/qa/six/` 和 `docs/qa/e/`）
- S1、S1b、S2、S3、S3b、S4、S5、S7：通过。
- S6（6/8 键共用纪录）：QA 在网页的假数据下做不了。Lead 从代码确认：合入 core 之后，纪录、分段、计分、结算相关文件（`records.ts`、`segments.ts`、`scoring.ts`、`runCollector.ts`、`records.rs`、`ResultCard.tsx`）改动为 0。6/8 键在这些逻辑里都是 `layout='flow'`，纪录按曲目 id 存，所以按设计就是共用同一份纪录。桌面上的实际表现待 Roger 试弹时顺带确认。

## 未验证（留给 Roger 真机）
1. S8 手感：快音、同音连打（H3：间隔小于 180ms 时换键，否则同键）、和弦、到边折回在瀑布流上看起来是否像音往下掉。
2. 桌面 Tauri 下 6 键真实排键的观感（网页模式只有假数据），以及 S6 的实际表现。
3. 超过 1000 组的长曲，均衡轮数会减少，单键占比可能偏高（合成长曲实测 33.3%，长曲没有设断言）。

## 后续建议
- 月光的 K6 压在 35% 线上；如果真机试弹觉得某个键太忙，可以调 `flow6.rs` 里的均衡权重。
- `.worktrees/task-A` 的空残留目录仍需手动删除。

## 试弹后小改（2026-12-21）
- 6 键默认键位 `S D F | J K L` → `A S D | J K L`；Flow6 算法和 8 键不动。
- 去掉所有左手 / 右手提示：键帽下的「左手/右手」字、左右两半的不同颜色（键盘和瀑布流）、侧栏的「左手：/右手：」（改为一行「键位：A S D · J K L」）。
- 存过旧默认 `s d f j k l` 的老用户读出来是新默认；改过的自定义原样保留。
- 截图：`docs/qa/e/e-6key-asd-nohands.png`（网页预览，6 键 A S D · J K L，无左右手提示）。`docs/qa/` 下更早的截图是改动前的样子。

| 命令 | 结果 |
|---|---|
| `node --test ui/tests/*.test.ts` | 160/160 |
| `pnpm --dir ui build`（含 tsc） | 通过 |
| `cargo fmt --check` / `cargo clippy --workspace --all-targets -- -D warnings` | 通过 / 无问题 |
| `cargo test -p laptoppiano-mapper` | 47 通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 45 通过，4 忽略 |
| 8 键逐字节对比（5 首内置曲 Flow8 输出 JSON，76b0490 对比本次） | sha256 相同 `02531ba0…` |
