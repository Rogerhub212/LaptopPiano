# 任务 A：分段 / 打分 / 成绩合并（纯 TypeScript）

先读 `PLAN.md` §2（数据契约，冻结）和 `ui/src/types/records.ts`（类型正本，不许改）。

## 要写
1. `ui/src/utils/segments.ts`：`cutSegments(input: { note_times_ms: number[]; total_ms: number; beat_events?: TimelineBeatEvent[] }): SegmentPlan`，严格按 PLAN §2.4。
2. `ui/src/utils/scoring.ts`：`scoreNote`、`groupNodes`（55ms 合并节点）、`scoreRange(notes, mode, beat_ms, start_ms, end_ms): number | null`（范围内无节点 → null）、`starsFor(score)`，按 §2.1–2.3。导出常量 `NODE_EPS_MS = 55`、`STAR_THRESHOLDS = [60, 80, 92]`、`TIMELINE_BUCKETS = 48`。
3. `ui/src/utils/records.ts`：`emptySongRecord(plan, now)`、`applyRun(before, run, plan, total_ms, now): ApplyRunResult`，按 §2.3、§2.5–2.7。`before` 为 null 或 fingerprint 不同 → 分段从 emptySongRecord 开始（星级/最高分照旧保留）。纪录任何字段都不许下降。`recent_runs` 只保留最近 20 条，`recent_scores` 最近 5 条。
4. 测试 `ui/tests/segments.test.ts`、`ui/tests/scoring.test.ts`、`ui/tests/records.test.ts`（风格照 `ui/tests/progressTracker.test.ts`，`node:test` + `node:assert/strict`，从 `../src/...ts` 引入）。至少覆盖：
   - 段数 4/5/6 的三个分界、节点 <8 降级、0 节点；和弦不被劈开；每段 ≥2 节点；同输入两次结果一致；fingerprint 格式。
   - follow/wait 各档分值、assisted、hold_short、和弦节点平均、无节点返回 null。
   - 星阈值边界 59/60/79/80/91/92；segment / from_position 局不给星、不改 best_score/play_count；低分局不降任何纪录；慢速通过标记出现与消失；fingerprint 变了分段重置但星级保留；新点亮、improved 判定、48 格时间轴；里程碑优先级与兜底空数组；四种建议各一例。

## 白名单（只能改这些）
`ui/src/utils/segments.ts` `ui/src/utils/scoring.ts` `ui/src/utils/records.ts` `ui/tests/segments.test.ts` `ui/tests/scoring.test.ts` `ui/tests/records.test.ts`

## 自检
- `node --test ui/tests/segments.test.ts ui/tests/scoring.test.ts ui/tests/records.test.ts`
- `node --test ui/tests/*.test.ts`（全部不回归）
- `pnpm --dir ui exec tsc --noEmit`

不做对外动作，不 push。契约有矛盾或做不通 → 停下，把证据写在回复里，不要自己改契约。
