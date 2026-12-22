# v0.4.0 第一段（核心）终版报告

- 分支：`feat/v0.4.0-core`（worktree `.worktrees/v040-core`），基于 main 227ea9c（v0.3.1）
- 未 push、未开 PR、未升版本号（`python tools/version.py check` → 0.3.1）
- 契约：`PLAN.md`、`ui/src/types/records.ts`；文案：`docs/copy-v0.4.0.md`；任务单：`docs/task-A/B/C-*.md`

## 做了什么

| 任务 | 内容 | 最终提交 | 审阅 |
|---|---|---|---|
| A 计分/分段/纪录更新 | 节点合并、follow/wait 计分、星级、4–6 段切分与点亮、只升不降、里程碑、温和建议 | f6e68d9 | claude-review 打回 1 次 → 返工后复跑通过 |
| B 纪录存储 | `records.json`（Tauri）/ localStorage（网页）、保留未知字段、坏文件备份、读失败禁写、提示一次 | 4bc376f | claude-review 通过 |
| C 手感层 + 结算页 | C1 命中光/按错不亮不出字/连击/踏板余晖；C2 A 卡 + 看细节 B（三色 48 格时间轴、点哪从哪练、只练某段、温和建议）、中英文案 | 8bdf826 | codex-review 打回 1 次 → 返工后复审通过 |

没加：补签、签到、每日练习、连续天数、解锁路线、体力、排行、刺耳错音、大红叉；里程碑不弹窗。

## 提交列表（main..HEAD，不含合并提交）

565d72c 计划/契约/任务单 · bbe5faf 契约按第二意见收紧 · 95986ee 文案底稿 · 4677cdb C1 · ec94f4c 中途报告 · 4bc376f B · eec7b95 A · ab32a2a C2 WIP · fa6bbbf 状态 · 68cf90c C2 接真实 A/B · 25f2fae 契约澄清 · f6e68d9 A 返工 · d34a75f 文档：按错仍发琴声 · 8bdf826 C 返工 · 本报告提交

## 跑过的命令（feat HEAD 46e7ef4，Lead 本会话实跑）

| 命令 | 结果 |
|---|---|
| `node --test ui/tests/*.test.ts` | 137 / 137 通过 |
| `pnpm --dir ui build`（tsc + vite） | 通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 45 passed / 0 failed / 4 ignored |
| `cargo fmt --all --check` | 通过 |
| `cargo clippy -p laptoppiano-mapper -p laptoppiano-transcribe --all-targets -- -D warnings` | 无告警 |
| `cargo test -p laptoppiano-mapper -p laptoppiano-transcribe` | 57 通过 / 0 失败 |
| `cargo check --manifest-path src-tauri/Cargo.toml` | 通过 |
| src-tauri clippy | 本次改动文件 0 新告警（基线 5 条旧告警不变，CI 不跑） |

## 端到端验收（网页预览）

证据目录：`docs/qa/`。QA 报告 `docs/qa/qa-v0.4.0-core.md`（codex-qa 两轮）。

| 项 | 结论 | 证据 |
|---|---|---|
| V1 整首 → A 卡 | 通过 | QA `final2/v1-result.png`；写手自测 `c2/v1-a-card.png`（1 星 + 慢速通过 + 最高 60） |
| V2 看细节 48 格 | 通过 | `final2/v2-details-48-buckets.png`、`c2/v2-b-details.png` |
| V3 只练某段 / V4 再弹一次 | 写手自测通过，QA 未独立复现 | `c2/v4-*.png` |
| V5 点哪从哪练（from_position） | 写手自测通过 | `c2/v5-from-position-savefail.png` |
| F1–F3 手感 | 写手自测通过 | `c1/*.png` |
| E1 坏纪录 | 通过（Lead 用 playwright 复测：生成 `_corrupt_<ts>` 备份、主键清空、提示出现一次） | QA 第二轮同结论 |
| R3 中英切换 | 通过（Lead 复测 + `final2/r3-en.png`） | — |
| T1 单测 | 通过 | 137/137 |

QA 第一轮把 E1、R3 判成不通过，Lead 复测后确认是 QA 自己测错了，第二轮已改判通过。QA 第二轮 V1 截图写着「最高 0」，原因是脚本没按中目标音：整首全漏，结果就是 0 星。这和规格一致，不是缺陷。

## 未验证（留给 Master 桌面实测）

1. **Tauri 桌面**：`records.json` 实际落盘、坏文件备份成 `records.corrupt.<ts>.json`、读失败禁写和保存失败提示（只跑了 Rust 单测）。
2. **导入 MIDI 的曲子拿星和分段（V6）、3 个音的短曲能结算（E4）**：网页模式不能导入 MIDI，只能在桌面端测。
3. 由 QA 独立复现（不靠写手自测）：只练某段、再弹一次后 play_count 增加、跟随 + 降速得到「慢速通过」、中途拖进度、原曲试听不出结算、两遍后显示「最高 a → b」、连击 50、踏板余晖。
4. 真人手感：光效强弱、按错时安静不安静，需要人来弹。

## 后续建议（不阻断）

- `ui/src/utils/playbackState.ts:166/276`：applySeekNoteStates / restartPlayback 也应把 `missed` 复位，并补测试（codex-review 留的建议）。
- 网页预览有 2 个 404 静态资源（第一轮 QA 发现），v0.3.1 就有，不属于本段。
- gemini-advisor 的工具被 pi 关卡拦，读不了文件，本段都是把内容贴进 prompt 交给它的。
- `.worktrees/task-A` 已从 git 注销，但留下了一个空的 `ui/` 残留目录（删除时报 Invalid argument，可能被占用），可以手动删掉。
- `src-tauri/gen/schemas/*.json` 是构建时重写的换行，内容无差异，没有提交。
