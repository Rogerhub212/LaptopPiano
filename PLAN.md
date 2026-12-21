# PLAN — v0.4.0 第一段：手感 + 星级/最高分/分段 + 结算页

- 分支 `feat/v0.4.0-core`（worktree `.worktrees/v040-core`），基于 main 227ea9c。
- 方案正本：`docs/plan-v0.4.0.md`（Roger 已定）。本段做方案第 1、2 节（成就卡除外）和第 3 节（成就卡展示除外）。
- 不 push、不开 PR、不升版本号；不做「明确不做」清单里的任何东西；成就卡收集册不做。
- 数据方案经双盲：Lead 草案 + gemini-advisor 独立方案，合成结论见 §6。

## 1. 目标（做到什么算完）

1. 弹奏手感：按准时琴键边缘一道细光 0.2s 淡出（亮度固定，不随连击变）；按错不亮、不出字、不加额外提示音（琴键照常发声）；连击在角落安静显示，50/100/150… 整数关口轻轻放大一下；开踏板时被延长的音尾有淡余晖。
2. 成就数据：每首曲子（内置/导入/扒谱，同一套）有 1–3 星和最高分，只升不降；等待模式或降速也能拿星，标「慢速通过」；每首切 4–6 段，各段点亮状态持久化。
3. 结算页：弹完整首或单练一段后出现 A 卡（曲名、星级、分段亮灯条、一句进步话 + 最高分变化；按钮 再弹一次 / 只练第 N 段 / 看细节）；「看细节」展开 B（星级、最高分、最长连击、48 格三色时间轴可点、一句温和建议）。里程碑只在结算页一行短句，不弹窗。
4. 中英文案齐全。

## 2. 数据契约（冻结；改动只能改这里 + `ui/src/types/records.ts`）

类型正本：`ui/src/types/records.ts`。Rust 镜像：`src-tauri/src/records.rs`，JSON 全 snake_case。

### 2.1 计分单位
- 参与计分的音 = 本局「需要玩家弹」的音：非鼓；`autoAccomp` 开时只算 melody。由 C 在局内收集成 `NoteResult[]`。
- 计分以「和弦节点」为单位：按时间排序，节点首音（锚点）之后 ≤ 55ms 的音并入该节点（锚定合并，不链式传递，快速琶音不会粘成一团）；节点分 = 其中各音分的平均。避免和弦多的曲子权重失衡。
- 节点按锚点时间归属唯一一段；先按段边界把音分到段，再在段内合并，节点不跨段。

### 2.2 单音得分（不罚错：多按、按错键都不扣分，只看目标音本身）
- follow：`hit && offset_ms ≤ 150` → 1.0；`hit` 其余 → 0.75；没弹到 → 0。（电脑键盘与音频延迟偏大，比界面 PERFECT 的 120ms 宽一点）
- wait：`assisted`（宽容模式代填）→ 0.6；`hit` 时按 `wait_ms` 算：`≤ t1 = max(600, 1.2×beat_ms)` → 1.0；`≤ t2 = max(1500, 2.2×beat_ms)` → 0.8；更久 → 0.6（保底，挂机不拉垮；两档都随拍长走，慢曲不倒挂）；没弹到 → 0。
- `hold_short` → 该音分 × 0.9。
- 本局分 = round(节点分平均 × 100)，范围内无节点时 = 0。

### 2.3 星级与慢速
- 只有 `scope = full` 的局给星：≥60 → 1，≥80 → 2，≥92 → 3，否则 0。
- `slow = mode === 'wait' || min_speed < 1.0`。`min_speed` 只在有音被判定时取样（开弹前调速不算）。
- `best_stars` 取历史最大；`best_full_speed_stars` 只由 `!slow` 的局更新。`slow_badge = best_stars > best_full_speed_stars`（原速追平后自动消失）。
- `best_score`、`play_count`、`recent_runs` 只由 full 局更新；`best_combo` 任何 scope 都更新。

### 2.4 分段切法（`cutSegments`，纯函数、确定性）
- 输入：曲子全部非鼓 melody 音的 `time_ms`（与 autoAccomp 无关，保证同一首每次切法一样）、`total_ms`、可选 `beat_events`。
- 按 55ms 合成节点。段数 N：时长 < 35s 或节点 < 48 → 4；时长 > 90s 或节点 > 140 → 6；其余 5。节点 < 8 时 N = max(1, floor(节点数/2))；节点 < 2 → 1 段（豁免 ≥2 约束）；节点为 0 时无分段。
- 切点：先按节点数等分取 N−1 个理想点，在理想点前后 ±15% 节点窗口内选「相邻节点间隔最大」处切；有 `beat_events` 时间隔相近（差 ≤ 10%）优先落在小节首拍。切点只落在节点之间，不劈和弦；找切点时硬约束切点两侧每段 ≥ 2 个节点。
- 段边界：第 0 段从 0 开始，最后一段到 `total_ms`，中间边界 = 切点后第一个节点的 `time_ms`。
- 每段另给 `first_note_ms` / `last_note_ms`（段内首/末节点锚点）。
- `fingerprint = v1:<N>:<节点数>`（不含精确毫秒，扒谱微调时间不会重置）。存档的 fingerprint 与当前不同 → 分段记录重置（星级/最高分/各 `*_at` 时间戳保留，`all_lit_at` 不回退）。

### 2.5 分段点亮与三色
- 段被本局覆盖 = `[first_note_ms, last_note_ms]` 落在 `[range_start_ms − 50, range_end_ms + 50]` 内（不用 0 / total_ms 判，尾奏静音不影响）。未覆盖的段不更新。
- 段分 = 段内节点分平均 ×100。点亮 = 段分 ≥ 85，且「没弹到或被代填的节点数」≤ floor(段内节点数 / 20)（长段允许偶尔漏一个，短段要全对）。点亮后永久保持。
- 段记录：`best_score` 取最大；`recent_scores` 追加保留最近 5 个；`attempts`+1；首次点亮记 `first_lit_at`。
- 段 tone 按顺序判：未覆盖 → empty；本次新点亮 → improved；段分 ≥ 85 → stable；本局前 `attempts > 0` 且段分 ≥ 本局前 `best_score` + 8 → improved；否则 unsteady。
- 时间轴：全曲按时间等分 48 格；每格取格中心所在段的 tone，格内无节点时沿用所在段 tone（全曲无节点 → empty）。

### 2.6 一句话（里程碑，按优先级取第一条）
`first_three_stars`（首次 3 星）> `all_segments_lit`（首次全段点亮）> `first_star`（首次拿到星）> `segment_first_lit`（本次首次点亮的最小段号）> `best_score_up`（from→to，仅 full 且之前有过分）> `combo_100`（本局连击 ≥100 且之前 best_combo < 100）> `first_play`（第一次弹完）。都没有 → 空数组，UI 显示温和兜底句。A 卡小字：full 局显示「最高分 a → b」（有提升时）或「最高分 b」；segment / from_position 局显示所练段的「本段最高 a → b」或「本段最高 b」（`SegmentRunResult.best_before/after`）。
- 首次达成时记时间戳：`first_star_at`、`first_three_stars_at`、`all_lit_at`、`first_combo_100_at`、`first_zero_miss_at`（full 局全部音 hit 且无 assisted；按错键不算）。每次保存同步 `title_snapshot`、`source_type`。

### 2.7 建议（`suggestion`）
取本局覆盖、本局后仍未点亮（`!lit_now`）、段分 < 85、段分最低的段 k（并列取靠前）；若没有这样的段，但本局有覆盖段段分 < 85，则取其中段分最低者（全亮后弹砸了也给练习建议，不说「继续保持」）：
- 有 k 且 `!slow` 且段分 < 75 → `slow_down {segment:k, speed_pct:80}`；
- 有 k → `practice_segment {segment:k}`；
- 没有 k（覆盖段全亮）且 slow → `try_full_speed`；否则 `keep_going`。

### 2.8 存储（B）
- 新文件 `<data_dir>/records.json`（与 `library.json` 分开，弹完写它不会碰曲库）。原子写（复用 `storage::write_atomic`）；读失败/解析失败 → 本次运行禁止覆盖（同 library.json 规则），前端仍可弹，只是不存纪录并 toast 一次。
- 结构 = `RecordsFile`：`schema_version: 1`、`songs`、`global`（预留）、`achievements`（预留）；未知字段读写往返不丢（serde flatten）。
- 解析失败（JSON 坏了）：把坏文件原样复制成 `records.corrupt.<unix秒>.json` 备份，然后当空记录继续，可以正常写；读失败（权限/IO）才禁止覆盖；备份本身写不出去时也按读失败处理（禁写，不动原文件）。两种都 toast 一次。`applyRun` 的 `now` 一律取整秒（后端字段是 u64）。
- 后端保存时再做一次只升不降的守卫合并：`best_score / best_stars / best_full_speed_stars / best_combo / play_count` 取大；各 `*_at` 取最早非空；`title_snapshot / source_type` 取传入；fingerprint 相同时各段 `lit` 取或、`best_score` 取大、`first_lit_at` 取早、`attempts` 取大；fingerprint 不同以新的为准；`recent_*` 取传入值；`first_played_at` 取早（0 视为无）。返回合并后的记录。
- 删除导入曲时不删纪录（以后成就卡可能引用）。旧 `library.json` 的 `progress` 百分比不动、不迁移。

### 2.9 接口
Tauri 命令（B）：
- `get_song_records() -> HashMap<String, SongRecord>`
- `save_song_record(id: String, record: SongRecord) -> Result<SongRecord, String>`（返回守卫合并后的结果）

前端（B，`ui/src/api/backend.ts`）：`backend.getSongRecords(): Promise<Record<string, SongRecord>>`、`backend.saveSongRecord(id, record): Promise<SongRecord>`。网页预览模式用 localStorage `laptoppiano_records_v1` 存 `RecordsFile`（不做守卫）。

纯逻辑（A）：
- `ui/src/utils/segments.ts`：`cutSegments(input: { note_times_ms: number[]; total_ms: number; beat_events?: TimelineBeatEvent[] }): SegmentPlan`
- `ui/src/utils/scoring.ts`：`scoreNote(n: NoteResult, mode, beat_ms): number`、`groupNodes(...)`、`scoreRange(notes, mode, beat_ms, start_ms, end_ms): number | null`、`starsFor(score): number`
- `ui/src/utils/records.ts`：`emptySongRecord(plan: SegmentPlan, now: number): SongRecord`、`applyRun(before: SongRecord | null, run: RunReport, plan: SegmentPlan, total_ms: number, now: number): ApplyRunResult`

## 3. 任务与文件白名单

| 任务 | 执行 | 审 | 允许改的文件 | 依赖 |
|---|---|---|---|---|
| A 纯逻辑：分段/打分/合并 | codex-impl（worktree `task-A`） | claude-review | `ui/src/utils/segments.ts` `ui/src/utils/scoring.ts` `ui/src/utils/records.ts` `ui/tests/segments.test.ts` `ui/tests/scoring.test.ts` `ui/tests/records.test.ts` | 契约 |
| B 存储：records.json + 命令 + 前端 API | codex-impl（worktree `task-B`） | claude-review | `src-tauri/src/records.rs`（新） `src-tauri/src/lib.rs` `src-tauri/src/storage.rs`（只可把需要的函数改成 `pub(crate)`） `ui/src/api/backend.ts` | 契约 |
| C1 手感层 | claude-dev（worktree `task-C`） | codex-review | `ui/src/App.tsx` `ui/src/components/WaterfallStage.tsx` `ui/src/components/PianoDeck.tsx` `ui/src/utils/waterfallRenderer.ts` `ui/src/styles/studio.css` `ui/src/i18n/index.ts` `ui/src/types/music.ts`（只加字段） | 无 |
| C2 局内收集 + 结算页 | claude-dev（同 C 会话，A/B 合入后） | codex-review | C1 全部 + `ui/src/components/ResultCard.tsx`（新） `ui/src/utils/runCollector.ts`（新） `ui/tests/runCollector.test.ts`（新） | A、B |
| QA | codex-qa | — | 只写 `docs/qa/` | 全部 |

A、B、C1 白名单不重叠，可并行；各在自己 worktree（`.worktrees/task-A|B|C`，分支 `task/v040-A|B|C`，基于本分支契约提交），由 Lead 复跑验证后合并回 `feat/v0.4.0-core`。`ui/src/types/records.ts` 只有 Lead 能改。

## 4. 共用验收清单（执行、审查、QA 都用这一份）

常用流程
- [ ] V1 内置曲 follow 100% 弹完整首 → 出 A 卡：曲名、星级、分段亮灯条、一句话、最高分；三个按钮可用。
- [ ] V2 点「看细节」→ B：星级/最高分/最长连击、48 格三色时间轴、建议句；点时间轴任意位置 → 关闭结算页并从该处开始练。
- [ ] V3 点「只练第 N 段」→ 从该段开头（含预备）开始，到段尾自动停并出结算（scope=segment），只更新该段，不给星、不改最高分。
- [ ] V4 点「再弹一次」→ 从头开始，结算页关闭。
- [ ] V5 wait 模式弹完 → 能拿星，A 卡和 B 显示「慢速通过」；之后 follow 100% 拿到同等星级 → 标记消失。
- [ ] V6 导入 MIDI 和扒谱曲走同一流程，结果一样。

手感
- [ ] F1 按对：琴键边缘细光约 0.2s 淡出，连击多少都一样亮；按错：不亮、不出「请按 X / 应按 X」字、无额外声音。
- [ ] F2 连击数字在角落，安静；到 50/100/150… 轻放大一下回原样；按错或漏音归零但不提示。
- [ ] F3 踏板踩下时，松开的音在瀑布区留淡余晖，松踏板后消失；不刺眼、不越弹越亮。

出错与边界
- [ ] E1 records.json 内容损坏 → 坏文件备份成 records.corrupt.<ts>.json，能正常弹和存，toast 一次；读不了（权限）→ 能弹、不存、toast 一次、不覆盖。
- [ ] E2 中途拖进度条（往前或往后）→ 收集器从拖到的位置重开（scope=from_position，之前的音不计、不重复），不给星；弹奏中降速 → 本局算慢速；开弹前调速不算。
- [ ] E3 demo 模式、没有可弹音的曲子 → 不出结算页、不写纪录。
- [ ] E4 只有 1–7 个音的短曲 → 段数按 §2.4 降级，不崩。

重开与重复
- [ ] R1 关掉重开应用 → 星级、最高分、分段点亮还在；分数低的局不让任何纪录下降。
- [ ] R2 同一首连弹两次 → 第二次的「这次进步」「最高分 a → b」基于第一次存下的值。
- [ ] R3 中英切换后结算页文案全部跟着变，无漏翻。

工程
- [ ] T1 `node --test ui/tests/*.test.ts` 全过；`pnpm --dir ui build`（含 tsc）过。
- [ ] T2 `cargo test --manifest-path src-tauri/Cargo.toml`、`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`、`cargo fmt --all --check` 过。
- [ ] T3 `cargo test -p laptoppiano-mapper -p laptoppiano-transcribe` 不回归。

桌面弹窗/置顶类实测本段不跑，留给 Master 安排；QA 用网页预览模式（`pnpm --dir ui dev` + 无头 playwright）走 V/F/E/R。

## 5. 不做
补签、签到、每日练习、连续天数、解锁路线、体力、排行榜/社交、错音提示与红叉；成就卡收集册与卡片展示；随心弹；版本号与发版。

## 6. 双盲合成记录（数据与打分）
- 一致：分开存新文件；只升不降；`best_stars` + `best_full_speed_stars` 两个字段决定「慢速通过」；单练不碰整首成绩；分段要有指纹防错位；拖进度条/中途降速要算进去；原子写。
- 采纳 Gemini：等待模式按「犹豫时长」打分（保底 0.6，真正不罚错）、以和弦节点为计分单位、星阈值 60/80/92、段内存 `recent_scores` 作进步基线、切点找最大间隔不劈和弦、预留 `global` / `achievements`。
- 未采纳：follow 三档窗口（80/160/280ms）→ 用现有判定的 120ms 分界 + 300ms 命中窗，避免与界面上 PERFECT/GOOD 不一致；首次启动迁移旧 `progress` → 不需要，旧字段是练习进度百分比，与星级无关（已核对 `storage.rs`/`lib.rs`）；`globalStats` 本段只预留不计算。
- 第二意见（Gemini 审契约 14 条）：采纳 1–6、7（改为 `first_zero_miss_at` 时间戳）、8、9、10、11（坏文件备份后继续）、12、14；未采纳 13（`global` 累计练习时长/天数——天数类统计贴近「连续天数」禁区，本段只预留；随心弹作品下一段单独存）。
- 拍板分歧：无。另报：gemini-advisor 窗格因 pi 关卡不认 `alma-live.ts` 扩展，所有工具被拦（读不了源码、发不了 hc send），本次方案靠 hc read 回收。
