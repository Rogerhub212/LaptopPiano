# v0.4.0 第一段 进度报告（中途交接稿，Lead 额度用尽时写）

分支 feat/v0.4.0-core：565d72c 方案/契约/任务单 → bbe5faf 契约按 Gemini 第二意见收紧 → 95986ee 结算页文案底稿。

| 任务 | 状态 |
|---|---|
| A 纯逻辑 | 已提交 eec7b95，已合入 feat（9505527）。Lead 复跑 node 112/112、tsc 通过。**审阅未做**（claude-review 待额度恢复） |
| B 存储 | 已提交 4bc376f（含 take_records_notice），已合入 feat（c76cd82）。Lead 复跑 cargo test 45 过、fmt 过、clippy 本次改动 0 新告警（lib.rs:57 是旧告警）、build 过、node 95 过。**审阅未做** |
| C1 手感 | 4677cdb。Lead 复跑 node 95/95、build 过。codex-review 窗格无输出退出，**审阅未做** |
| C2 结算页 | 半成品已保存 ab32a2a，已接上真实 A/B（5343c81），tsc 干净，node 128/128。还差：坏文件提示 toast（takeRecordsNotice）接线、文案按 docs/copy-v0.4.0.md 核对、截图、顾问复审。lp-task-c（t107）撞了 5 小时额度，停在中途 |
| QA | 未开始 |

C2 的桩（backend.ts、utils/records.ts、utils/segments.ts）已删，换成 A/B 的真实现；backend.ts 归属仍是 B，PLAN 白名单不改。
决定：src-tauri 的 clippy 基线（rustc 1.98）本来就有 5 条旧告警，CI 也不跑这项；T2 改为「本次改动的文件 0 新告警」。
停因：Claude 子会话 5 小时额度用完，Codex 三个窗格（A/B/审阅）无输出退出（exit 512，疑似也是额度）。
剩余（额度恢复后）：C2 收尾 → claude-review 审 A/B → codex-review 审 C1+C2 → codex-qa 按 §4 实跑 → 终版报告 → 清理窗格和 worktree。桌面实测留给 Master。
