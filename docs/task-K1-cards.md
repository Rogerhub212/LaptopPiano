# 任务 K1：成就卡判定与补发（纯逻辑）

执行：codex-impl，工作区 `.worktrees/task-K1`（分支 `task/v040-K1`）。审：claude-review。
契约：`PLAN-next.md` §2.6–§2.8（36 张卡表为准，中英 name/how 文案逐字照抄表里）。

## 只许改
- `ui/src/utils/cards.ts`（新）
- `ui/tests/cards.test.ts`（新）

类型在 `ui/src/types/cards.ts`、`ui/src/types/records.ts`，不要改。motif 照 §2.8 卡序与下列顺序：
note, star, quill, bar, loop, chain10, three, moon, sun, tempo, arrow, seed, split, metro, stars3, lamps, chain100, ten, rise, quills, rings, hour, stars3x, steps, sprout, zero, crown, chain300, book, clock, grid, tree, hundred, heart, infinity, seal。

## 要做
1. `CARD_DEFS`（36 条，id `card_01`…`card_36`，档位 铜1–14 / 银15–25 / 金26–33 / 幻彩34–36）。
2. 辅助函数（导出，便于测试）：`parseNodeCount(fingerprint)`（`v1:<N>:<节点数>`，解析不了返回 null）、`isLongEnough(record)`（节点 ≥ 30 或解析不了 → true）、`maxCombo(ctx)`、`localHourOf(unixSeconds)`。
3. `evaluateCards(ctx)`：返回当前满足的全部卡 id（按编号排）；36 号看「1–35 是否都在 `meta.achievements` ∪ 本次满足」。
   - 8/9 夜曲/晨曲：`ctx.run` 存在且 scope=full 时用 `run.finished_at_local_hour`；另外扫描各曲 `recent_runs`（只看 full）的 `at`。`ctx.localHour` 可选：测试注入时用它代替系统时区换算（写清楚优先级）。
   - 10 慢下来：`run.slow` 或 `recent_runs` 有 slow 或 `best_stars > best_full_speed_stars`。
   - 11/19 新纪录/进步十分：按表；`first_score` 为空时的回退按表。
   - 14 稳住节奏：只看 `ctx.run?.in_time_segment`。
4. `newlyUnlocked(ctx, owned)` = evaluate 结果去掉 owned。
5. `backfillGlobal(meta, songs, library)`：`works_saved` = max(已有, library 中 work 数)；`best_combo_any` = max(已有, 各曲 best_combo)；其余键原样；只升不降；不改入参。
6. 测试：每张卡至少一个「刚好够」和一个「差一点」的用例；够长门槛（29 vs 30 节点、解析不了）；只升（evaluate 不会因纪录缺字段抛错，空 ctx 返回 []）；全册；确定性（同输入同输出）；中英文案无空串。

## 验收（报告里贴命令和结果）
- `node --test ui/tests/*.test.ts` 全过
- `pnpm --dir ui exec tsc --noEmit` 无错

不做对外动作（不 push、不发消息）。不 git commit（Lead 复跑后代提交）。完成后输出改了哪些文件、测试条数。
