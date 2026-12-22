# PLAN-next — v0.4.0 第二段 随心弹 + 第三段 成就卡

- 分支 `feat/v0.4.0-next`（worktree `.worktrees/v040-next`），基于 `feat/v0.4.0-core` 7f18311。
- 依据：brief `MasterSession/briefs/LaptopPiano-v0.4.0-第二三段-2026-12-21.md`；方案正本 `docs/plan-v0.4.0.md` 第 2、3、4 节；卡面设计正本 `design/achievement-cards` 分支 24ca52a 的 `docs/design/achievement-cards/`（只读，快照接入）。
- 第一段契约 `PLAN.md` §1–§7 继续有效，本文件只追加；冲突时以本文件为准。
- 不 push、不开 PR、不打 tag；两段完成后单独一个提交升版本号到 0.4.0 + CHANGELOG。
- Roger 不在，取舍由 Lead 定，统一列在 §9「我替 Roger 定的」，报告里照抄。

## 1. 目标（做到什么算完）

1. **随心弹**：顶栏切到「随心弹 / Freestyle」→ 干净的弹奏界面（无谱、无打分、无连击、无结算）；键盘照常发声，上方一块安静的「音迹」区显示刚弹的音慢慢上浮淡出。
2. **录制 → 我的作品**：主界面一个录音键（●）；停止后自动存成「我的作品」，不弹窗、不打断；可改名、回放、导出 MIDI、删除、「拿来练」（转成练习曲：在练习模式打开，走拿星流程）。作品和内置/导入/扒谱曲一视同仁进纪录。
3. **侧边抽屉**：默认收起；常用 = 音色档、混响、移调、节拍器开关/速度、录音（倒数在进阶）；进阶 = 左右手不同音色、八度平移、力度、踏板按住/切换、录音前倒数。
4. **成就卡收集册**：36 张（铜 14 / 银 11 / 金 8 / 幻彩 3），按编号 4×9 排，未得的格子是凹槽，只压编号和获得条件；顶部 `NN / 36` 与四档数量；点已得的卡放大、可拖转。
5. **结算页解锁**：本局新得的卡，在结算 A 卡下方展示（从背面慢翻 1.2s + 一次柔光扫过），多张时一张一张来；减少动效 = 0.4s 淡入。不弹窗。
6. **补发**：启动时按现有纪录判定一次，已满足的卡静默补上（不翻卡），toast 一次「补发了 N 张成就卡」。
7. 中英文案齐全。

## 2. 数据契约（冻结；改动只能改这里 + 对应类型文件，类型文件只有 Lead 改）

### 2.1 类型改动（Lead 在契约提交里改好）
- `ui/src/types/music.ts`：`SongSummary.source_type` 增加 `'work'`。
- `ui/src/types/records.ts`：`RunReport.source_type` 增加 `'work'`；`SongRecord` 增加 `first_score?: number | null`（第一次 full 局的分，只记一次，后端取已有非空值）；新增 `RecordsMeta`、`AchievementEntry`。
- 新增 `ui/src/types/freestyle.ts`（录音）、`ui/src/types/cards.ts`（卡片）。
- Rust `src-tauri/src/records.rs` 镜像：`SongRecord.first_score: Option<u32>`；守卫合并「已有非空就保留已有」。

### 2.2 录音（`ui/src/types/freestyle.ts`）
```ts
export interface TakeNote { start_ms: number; end_ms: number; pitch: number; velocity: number; channel: number; program: number }
export interface TakePedal { time_ms: number; down: boolean }
export interface RecordedTake { notes: TakeNote[]; pedals: TakePedal[]; bpm: number; beats_per_bar: number; duration_ms: number }
```
- 时间从「开始录音」那一刻（有倒数时 = 倒数结束）起算，单位 ms，整数。
- `pitch` 是**实际发声音高**（已含移调、八度平移），`channel` 0 = 右手/同音色，1 = 左手不同音色；`program` = GM 音色号（钢琴 0）。
- `bpm`：节拍器开着用节拍器速度，否则 120；`beats_per_bar` 固定 4。不做量化。

### 2.3 录音纯逻辑（`ui/src/utils/recording.ts`）
- `class TakeRecorder { constructor(startPerfMs: number); noteOn(pitch, velocity, channel, program, perfMs); noteOff(pitch, channel, perfMs); pedal(down, perfMs); finish(perfMs, bpm, beats_per_bar): RecordedTake | null }`
  - 同一 (pitch, channel) 重复 noteOn 未 off → 先在该时刻结束旧音再开新音。
  - `finish`：仍按着的音在 finish 时刻结束；结束时还踩着的踏板补一个 up；每个音 `end_ms ≥ start_ms + 30`；按 `start_ms` 排序（同时刻按 pitch）。
  - 修剪：去掉第一个音之前的空白（所有时间整体前移，前留 200ms；不够 200ms 不动）；`duration_ms` = 最后一个音/踏板事件 + 500ms。
  - 少于 3 个音 → 返回 `null`（误触不存；Gemini 建议，见 §8.1）。
  - 上限 30 分钟：`noteOn` 超过 `MAX_TAKE_MS = 30*60*1000` 后忽略并让 `isFull()` 返回 true（界面自动停）。
- `takeTitle(date: Date, locale: 'zh'|'en'): string` → `作品 12-21 14:30` / `Take 12-21 14:30`。

### 2.4 MIDI 写出（`ui/src/utils/midiWrite.ts`）
- `takeToMidi(take: RecordedTake): Uint8Array`：SMF format 0，480 tpq，tempo = `take.bpm`，拍号 4/4；每个用到的 channel 在 t=0 写 program change；踏板写 CC64（127/0）到 channel 0 和 1（若用到）；note on/off 按时间排，同 tick 先 off 后 on。
- `parseTakeMidiForTest(bytes)` 只给测试用的最小解析（验证往返：音高、起止 tick 换算误差 ≤ 1 tick、program、CC64）。
- `takeToTimelineNotes(take): { notes: TimelineNote[]; total_ms; bpm; pedal_events }` 供网页预览模式（无 Rust）直接把作品当曲子加载；`flow_lane` 网页里按音高排名粗分即可（只要在 0..=5 内）。

### 2.5 后端与前端 API（`src-tauri/src/lib.rs` + `ui/src/api/backend.ts`）
Tauri 命令：
- `save_work(title: String, bytes: Vec<u8>) -> Result<SongSummary, String>`：走 `register_midi_bytes(bytes, title, "work", Some("作品"))`。
- `rename_song(id: String, title: String) -> Result<SongSummary, String>`：只允许 `work:` 开头；标题去首尾空白、1–40 字符，非法返回错误。
- `export_song_midi(id: String, default_name: String) -> Result<Option<String>, String>`：rfd 保存对话框（过滤 .mid），把该曲的 MIDI 原文件复制过去；用户取消 → `Ok(None)`；内置曲也可导出（读内置 bytes）。
- `get_records_meta() -> RecordsMeta`、`save_records_meta(meta: RecordsMeta) -> Result<RecordsMeta, String>`：守卫合并——`global` 每个数值键取大；`achievements` 取并集，同一键 `unlocked_at` 取早、其他字段保留已有；返回合并后的值；写 records.json 原子写、读失败时同 `save_song_record` 禁写规则。
前端 `backend`：`saveWork(title, bytes: Uint8Array)`、`renameSong(id, title)`、`exportSongMidi(id, defaultName)`、`getRecordsMeta()`、`saveRecordsMeta(meta)`。
网页预览：作品存 localStorage `laptoppiano_works_v1`（`{id,title,created_at,take}[]`，id = `work:web-<时间戳>`），`listSongs` 合并进去，`loadSong` 用 `takeToTimelineNotes`；导出 = Blob 下载 `takeToMidi` 的字节；meta 存在 `laptoppiano_records_v1` 的 `global/achievements` 里（不做守卫）。

```ts
// ui/src/types/records.ts 追加
export interface AchievementEntry { unlocked_at: number; song_id?: string; tier?: string; backfilled?: boolean }
export interface RecordsMeta { global: Record<string, number>; achievements: Record<string, AchievementEntry> }
```
`achievements` 键 = `card_01` … `card_36`。

### 2.6 全局计数（`RecordsMeta.global`，只升不降）
| 键 | 含义 | 何时加 |
|---|---|---|
| `play_ms` | 累计弹奏毫秒 | 练习：播放中且非 demo 的真实时长；随心弹：距上一次按键 ≤ 10s 的时长。每 60s、结算、离开随心弹时写一次 |
| `works_saved` | 存过的作品数 | 每次 `save_work` 成功 +1；补发 = max(已有, 当前曲库 work 数) |
| `segment_runs` | 完成的「只练某段」次数 | segment 局结算 +1 |
| `best_combo_any` | 任意一局最长连击 | 结算取大；补发 = 各曲 best_combo 最大 |

扒谱类卡（3/20/29）不用计数，直接数 `songs` 里 `source_type = 'transcribed'` 且 `play_count ≥ 1` 的曲子（SongRecord 自带 `source_type`，删了曲也算）。

### 2.7 成就卡定义与判定（`ui/src/types/cards.ts` + `ui/src/utils/cards.ts`）
```ts
export type CardTier = 'bronze' | 'silver' | 'gold' | 'prism';
export interface CardDef { no: number; id: string /* card_01 */; tier: CardTier; motif: string; name: { zh: string; en: string }; how: { zh: string; en: string } }
/** 本局才知道、纪录里推不出来的事实 */
export interface RunFacts { scope: RunScope; mode: 'wait'|'follow'; slow: boolean; finished_at_local_hour: number; in_time_segment: boolean /* follow 且 min_speed ≥ 1：本局覆盖的某一段每个音都 hit 且 |offset| ≤ 150ms；由 U2 在结算处算 */ }
export interface CardContext { songs: Record<string, SongRecord>; meta: RecordsMeta; library: { id: string; source_type: SongSummary['source_type'] }[]; run?: RunFacts }
```
- `CARD_DEFS: CardDef[]`（36 条，见 §2.8）、`evaluateCards(ctx): string[]`（返回**当前满足**的卡 id，按编号排）、`newlyUnlocked(ctx, owned: Set<string>): string[]`、`backfillGlobal(meta, songs, library): RecordsMeta`（按 §2.6 补发规则算计数，只升）。
- 纯函数、确定性；卡一旦写入 `achievements` 永不收回。
- 判定所用「整首弹完」= `play_count ≥ 1`；「不同曲子」按曲 id；纪录里的曲子即使已从曲库删除也算。
- 时间类（夜曲/晨曲）用本地时间：本局 `RunFacts.finished_at_local_hour`；补发时用各曲 `recent_runs[].at` 换算本地小时。

### 2.8 36 张卡（名字、英文名、徽记沿用设计稿 `cards.js`；条件 Lead 定，Gemini 第二意见合成见 §8）

术语（判定用，写进 `cards.ts` 的辅助函数并单测）：
- **弹完** = 该曲 `play_count ≥ 1`。**不同曲子** 按曲 id 计，已删除曲子的纪录也算。
- **够长的曲子**（防止 3 个音的作品秒拿高档卡）= `segment_fingerprint` 形如 `v1:<N>:<节点数>` 且节点数 ≥ 30；解析不了的按「够长」算（宁宽勿严）。只用于标 ★ 的条件。
- **原速零失误** = `first_zero_miss_at != null`（PLAN-next 起 applyRun 只在 follow 且 min_speed ≥ 1 的整首局写它）。
- **最长连击** = `max(meta.global.best_combo_any, 各曲 best_combo)`。
- 本地小时：本局用 `RunFacts.finished_at_local_hour`；补发用各曲 `recent_runs[].at` → `localHour`（只看 full 局）。

| No | 档 | 卡名 | EN | 条件（how，中文 / English） | 判定 |
|---|---|---|---|---|---|
| 1 | 铜 | 初响 | FIRST NOTE | 弹完第一首曲子 / Finish your first song | 任一曲弹完 |
| 2 | 铜 | 第一颗星 | FIRST STAR | 第一次拿到星 / Earn your first star | 任一曲 best_stars ≥ 1 |
| 3 | 铜 | 自己的歌 | MY OWN SONG | 弹完一首自己扒的曲子 / Finish a song you transcribed | source=transcribed 的曲弹完 |
| 4 | 铜 | 一段全对 | CLEAN BAR | 第一次点亮一段 / Light up a part for the first time | 任一曲任一段 lit |
| 5 | 铜 | 再来一次 | ONCE MORE | 同一首弹完第二遍 / Finish the same song twice | 任一曲 play_count ≥ 2 |
| 6 | 铜 | 十连 | TEN IN A ROW | 连续弹对 10 个音 / Hit 10 notes in a row | 最长连击 ≥ 10 |
| 7 | 铜 | 三首 | THREE SONGS | 弹完 3 首不同的曲子 / Finish 3 different songs | 弹完的不同曲 ≥ 3 |
| 8 | 铜 | 夜曲 | NOCTURNE | 晚上十点后弹完一首 / Finish a song after 10 pm | 整首局结束于本地 22:00–03:59 |
| 9 | 铜 | 晨曲 | AUBADE | 早上八点前弹完一首 / Finish a song before 8 am | 整首局结束于本地 05:00–07:59 |
| 10 | 铜 | 慢下来 | SLOW DOWN | 用等待模式或慢速练完一次 / Finish a run in wait mode or slowed down | 本局 slow（full 或 segment）；补发：任一 recent_runs.slow 或 best_stars > best_full_speed_stars |
| 11 | 铜 | 新纪录 | NEW RECORD | 第一次刷新自己的最高分 / Beat your own best score | 任一曲 best_score > first_score（first_score 为空时：recent_runs 里有一次分数高于它之前所有次） |
| 12 | 铜 | 第一首原创 | FIRST WORK | 录下并存好第一首作品 / Save your first Freestyle take | works_saved ≥ 1 |
| 13 | 铜 | 拆开练 | TAKE IT APART | 用「只练这一段」练完一次 / Finish a single-part practice | segment_runs ≥ 1 |
| 14 | 铜 | 稳住节奏 | IN TIME | 原速跟弹，一整段每个音都在拍上 / At full speed, hit every note of a part on time | 本局 RunFacts.in_time_segment（只在结算判定，不补发） |
| 15 | 银 | 满星 | FULL STARS | 一首曲子拿到三颗星 / Earn three stars on a song | ★ 任一够长的曲 best_stars = 3 |
| 16 | 银 | 全段点亮 | ALL LIT | 一首曲子每一段都点亮 / Light up every part of a song | ★ 任一够长的曲 all_lit_at |
| 17 | 银 | 百连 | HUNDRED RUN | 连续弹对 100 个音 / Hit 100 notes in a row | 最长连击 ≥ 100 |
| 18 | 银 | 十首 | TEN SONGS | 弹完 10 首不同的曲子 / Finish 10 different songs | 弹完的不同曲 ≥ 10 |
| 19 | 银 | 进步十分 | PLUS TEN | 一首曲子的最高分比第一次高 10 分 / Raise a song's best by 10 over your first try | best_score − first_score ≥ 10（first_score 为空用 recent_runs 最早一条） |
| 20 | 银 | 五首自扒 | FIVE TRANSCRIBED | 弹完 5 首自己扒的曲子 / Finish 5 songs you transcribed | transcribed 弹完 ≥ 5 |
| 21 | 银 | 二十遍 | TWENTY TIMES | 同一首弹完 20 遍 / Finish the same song 20 times | 任一曲 play_count ≥ 20 |
| 22 | 银 | 一小时 | ONE HOUR | 累计弹满 1 小时 / Play for an hour in total | play_ms ≥ 3 600 000 |
| 23 | 银 | 三首满星 | THREE FULL | 3 首曲子拿到三颗星 / Three stars on 3 songs | ★ 够长且 best_stars = 3 的曲 ≥ 3 |
| 24 | 银 | 三连稳 | STEADY THREE | 同一首有 3 次拿到两星以上 / Two stars or more on the same song 3 times | 任一曲 recent_runs 中 stars ≥ 2 的条数 ≥ 3（不要求连续） |
| 25 | 银 | 三首原创 | THREE WORKS | 存好 3 首作品 / Save 3 Freestyle takes | works_saved ≥ 3 |
| 26 | 金 | 零失误 | FLAWLESS | 原速整首每个音都弹到 / At full speed, hit every note of a song | ★ 任一够长的曲 first_zero_miss_at |
| 27 | 金 | 十首满星 | TEN FULL | 10 首曲子拿到三颗星 / Three stars on 10 songs | ★ 够长且 3 星的曲 ≥ 10 |
| 28 | 金 | 三百连 | THREE HUNDRED | 连续弹对 300 个音 / Hit 300 notes in a row | 最长连击 ≥ 300 |
| 29 | 金 | 十首自扒 | TEN TRANSCRIBED | 弹完 10 首自己扒的曲子 / Finish 10 songs you transcribed | transcribed 弹完 ≥ 10 |
| 30 | 金 | 十小时 | TEN HOURS | 累计弹满 10 小时 / Play for ten hours in total | play_ms ≥ 36 000 000 |
| 31 | 金 | 十曲全亮 | TEN ALL LIT | 10 首曲子每一段都点亮 / Light up every part of 10 songs | ★ 够长且 all_lit_at 的曲 ≥ 10 |
| 32 | 金 | 十首原创 | TEN WORKS | 存好 10 首作品 / Save 10 Freestyle takes | works_saved ≥ 10 |
| 33 | 金 | 百遍 | HUNDRED PLAYS | 一共弹完 100 遍 / Finish songs 100 times in total | Σ play_count ≥ 100 |
| 34 | 幻彩 | 心曲 | HEART SONG | 一首自己扒的或原创的曲子满星且原速零失误 / Three stars and a flawless full-speed run on a song of your own | ★ source ∈ {transcribed, work}，够长，best_stars = 3 且 first_zero_miss_at |
| 35 | 幻彩 | 千连 | THOUSAND RUN | 各首最长连击加起来到 1000 / Your best streaks add up to 1000 | Σ 各曲 best_combo ≥ 1000 |
| 36 | 幻彩 | 全册 | COMPLETE | 集齐前 35 张 / Collect the other 35 | 1–35 全部已得（含本次新得） |

档位数：铜 1–14（14）/ 银 15–25（11）/ 金 26–33（8）/ 幻彩 34–36（3）。
`evaluateCards` 中 36 号在同一次判定里看「已得 ∪ 本次满足」。

## 3. 卡面接入
- 快照来源：`design/achievement-cards` 24ca52a。复制 `cards.js`、`cards.css` 和 `emb/01-m.png…36-m.png`、`emb/p34.jpg p35.jpg p36.jpg` 到 `ui/public/cards/`（`p34-depth.jpg`、`p34-hd.jpg`、`gem.html`、`relief.html`、`emb/src/` 不要）。
- 写 `tools/sync-cards.mjs <设计目录>`：重复上面的复制，并记录来源 commit 到 `ui/public/cards/SOURCE.txt`；以后设计稿更新跑一次即可。
- 运行时：动态加载 `/cards/cards.js`（它挂 `window.renderCard / attachTilt / flipCard / CARDS`），加载前用 `CARD_DEFS` 覆盖 `window.CARDS` 的 name/how（按当前语言），图片路径基于 `/cards/`。封装在 `ui/src/components/cards/cardRuntime.ts`，React 组件只通过它调用。
- 遵守 SPEC「不要」：不加圆形跟随光晕、粒子、越来越亮；收藏册格子内只倾斜，点开放大才可拖。

## 4. 任务与文件白名单

| 任务 | 执行 | 审 | 允许改的文件 | 依赖 |
|---|---|---|---|---|
| L 契约 | Lead | — | `PLAN-next.md` `ui/src/types/*.ts` `src-tauri/src/records.rs`（只加 `first_score` + 守卫）`ui/src/utils/records.ts` `ui/tests/records.test.ts`（applyRun：`first_zero_miss_at` 改为只在 follow 且 min_speed ≥ 1 的整首局写——**修改第一段 PLAN.md §2.6**；首个 full 局写 `first_score`）`docs/task-*.md` | — |
| F1 录音与 MIDI 纯逻辑 | codex-impl（`.worktrees/task-F1`） | claude-review | `ui/src/utils/recording.ts` `ui/src/utils/midiWrite.ts` `ui/tests/recording.test.ts` `ui/tests/midiWrite.test.ts` | L |
| K1 卡片判定 | codex-impl（`.worktrees/task-K1`） | claude-review | `ui/src/utils/cards.ts` `ui/tests/cards.test.ts` | L |
| B2 后端命令 + 前端 API | codex-impl（`.worktrees/task-B2`） | claude-review | `src-tauri/src/lib.rs` `src-tauri/src/records.rs`（meta 读写与守卫） `src-tauri/src/storage.rs`（只读辅助） `ui/src/api/backend.ts` `ui/src/api/mockSongs.ts` | L（网页作品加载用 F1 的 `takeToTimelineNotes`，B2 先按签名 import，F1 合入后再合 B2） |
| U1 随心弹界面 | claude-dev（`.worktrees/task-U`） | codex-review | `ui/src/App.tsx` `ui/src/components/FreestyleView.tsx`（新） `ui/src/components/FreestyleDrawer.tsx`（新） `ui/src/components/TopBar.tsx` `ui/src/components/Sidebar.tsx` `ui/src/components/PianoDeck.tsx` `ui/src/i18n/index.ts` `ui/src/styles/studio.css` `ui/src/utils/freestyleSettings.ts`（新，设置读写） `ui/tests/freestyleSettings.test.ts`（新） | F1、B2 |
| U2 收集册 + 结算展示 + 补发 | claude-dev（同 U 会话，U1 后） | codex-review | U1 全部 + `ui/src/components/ResultCard.tsx` `ui/src/components/cards/*`（新） `ui/public/cards/**`（新） `tools/sync-cards.mjs`（新） | K1、U1 |
| QA | codex-qa | — | 只写 `docs/qa/` | 全部 |

F1、K1、B2 白名单不重叠，并行。U1/U2 前后端联调强耦合，交 claude-dev。

## 5. 共用验收清单（执行、审查、QA 都用这一份）

随心弹（常用流程）
- [ ] FS1 顶栏切到「随心弹」：没有瀑布谱、没有分数/连击/结算；按键发声，音迹区有音慢慢上浮淡出，不刺眼；切回练习一切照旧。
- [ ] FS2 点 ● 开始录音（显示计时），弹一段，点 ■ 停止 → 不弹窗，toast「已存为 作品 12-21 14:30」带「改名 / 拿来练」；侧栏曲库出现「我的作品」分组和这一条。
- [ ] FS3 作品可：回放（示范播放）、导出 MIDI（保存对话框；网页版下载）、改名、删除、拿来练（切到练习模式打开它，弹完出结算、拿星、进纪录，与导入曲一样）。
- [ ] FS4 抽屉默认收起；常用里的音色档、混响、移调、节拍器开关/速度立即生效；进阶里左右手分音色（左手音色 + 切分点，默认 C4）、八度平移 −2…+2、力度风格（柔和/均衡/明亮/自动呼吸，默认均衡）、踏板按住/切换、录音前倒数（关/1 小节）立即生效；移调 −12…+12；节拍器默认 90、40–200；设置刷新后保留。
- [ ] FS5 录音带倒数：点 ● 后节拍器数 1 小节再开始，倒数期间按键不进录音。
- [ ] FS6 录音时开了节拍器：导出的 MIDI 速度 = 节拍器速度；没开 = 120。

成就卡（常用流程）
- [ ] C1 新存档第一次弹完整首 → 结算 A 卡下方翻出「初响」（以及同时满足的卡，一张一张来），动效慢、克制；再次弹完不会重复出同一张。
- [ ] C2 侧栏/顶栏进入收集册：4×9 按编号，已得的显示卡面（悬停微倾斜，点开放大可拖转、单击翻面），未得的是凹槽只写编号和条件；顶部 `NN / 36` 和四档数量对。
- [ ] C3 存第一首作品 → 下一次结算或进收集册时「第一首原创」已得（作品保存时也判定一次，toast 一行「得到成就卡：第一首原创」，不弹窗）。
- [ ] C4 补发：用一份已有纪录（比如某曲 3 星、全段点亮）启动 → 对应的卡自动补上，toast 一次「补发了 N 张成就卡」，不翻卡。
- [ ] C5 系统「减少动效」开启 → 不倾斜不翻转，0.4s 淡入。

出错与边界
- [ ] E5 少于 3 个音就停 → 不存，toast「没有录到音」。
- [ ] E6 录满 30 分钟自动停并保存。
- [ ] E7 records.json 读不了（禁写）→ 随心弹照常、作品照常存（作品在曲库里），卡不写，toast 一次。
- [ ] E8 改名为空或超 40 字 → 提示，不改。
- [ ] E9 删除作品后，它的纪录和已得的卡都还在。

重开与重复
- [ ] R4 重开应用：作品、作品的星级、已得的卡、抽屉设置都在；卡只增不减。
- [ ] R5 同一张卡不会在结算页出现第二次。
- [ ] R6 中英切换：随心弹、抽屉、收集册、卡名与条件、toast 全部跟着变。

不回退
- [ ] N1 第一段清单（PLAN.md §4、§7.6）不回退；8 键/6 键排键输出不变（Flow8 逐字节对比）。
- [ ] N2 「明确不做」里的东西一样都没有（签到、连续天数、排行榜…）。

工程
- [ ] T1 `node --test ui/tests/*.test.ts` 全过；`pnpm --dir ui build` 过。
- [ ] T2 `cargo fmt --all --check`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test -p laptoppiano-mapper -p laptoppiano-transcribe`、`cargo test --manifest-path src-tauri/Cargo.toml` 过。

QA 用网页预览（`pnpm --dir ui dev` + 无头 playwright）走 FS/C/E/R；桌面专有项（保存对话框、真实音色切换、records.json 权限）由 Lead 从代码与 Rust 单测确认，标「待真机」。

## 6. 不做
多轨叠录、效果器链；签到/每日/连续天数/排行榜/社交/体力/解锁路线；卡片 3D 宝石/浮雕（gem.html、relief.html）；版本发布与 tag。

## 7. 进度
- L 契约：834fc47 / 后续提交（types、Rust first_score、applyRun 零失误限原速 + first_score）
- F1/K1/B2 派 codex-impl（低推理档）：代码压成一行、测试很薄。F1 被 Lead 与 claude-review 各打回 1 次、K1 被 Lead 打回后测试仍缺 → 按「第 2 次打回就停」改派 claude-dev 修正与补测，审查换 codex-review。教训：纯逻辑任务单要写死「测试清单 + 多行格式」，并由 Lead 先看测试行数再送审。
- B2：codex-impl 第 2 轮改坏 lib.rs 编码后自行回退 → 改派 claude-dev 重做，codex-review 通过（2636adf）。
- U1（4420aa6）、U2（a1cbaff）claude-dev 完成，codex-review 通过；顶栏 1280 宽溢出回归另修并加 tools/check-topbar.mjs（938e08b）。
- codex-qa 两轮：E9 删除确认 3 秒失效 → 修复 + tools/e2e-next.mjs 27 项；R6 曲名中英并列为原有设计。
- 版本 0.4.0 单独提交 3145ca6；最终合并 ebff79c，全套验证通过。报告：docs/report-v0.4.0-next.md。

## 8. 双盲合成记录（gemini-advisor 只拿到 Roger 原话 + 方案正本，没看 Lead 草稿）

### 8.1 随心弹抽屉与文案
- 一致：录音键放主界面不放抽屉（一键录）；停止即自动保存、不弹命名框、默认名带日期时间、toast 带「改名」；抽屉在右侧、默认收起、Esc/点外面收起；「常用」默认展开、「进阶」默认折叠；踏板「按住/切换」两档；倒数「关/1 小节」。
- 采纳 Gemini：
  - 「力度曲线」落地为 **力度风格（Touch）4 档**：柔和 68 / 均衡 92（默认）/ 明亮 112 / 自动呼吸（按同时按下的键数压低和弦力度、高音区略轻、快速连奏略轻），前三档带 ±4 微起伏避免机械。
  - 左右手分音色带「切分点」，默认 C4（60），步进 ±1 半音。
  - 移调范围 −12…+12（Lead 草案是 ±6）；八度 −2…+2；节拍器默认 90 BPM、范围 40–200。
  - 少于 3 个音的录音不存（Lead 草案是 0 个），toast「没有录到音」。
  - 「我的作品」在随心弹里作为右侧面板（与设置抽屉同一槽位，互斥），同时作品也出现在练习曲库「我的作品」分组（两边都能找到）。
- 未采纳：默认名「随心弹 MM-DD」→ 用「作品 MM-DD HH:mm」，因为它出现在「我的作品」列表里，叫作品更直白；混响「吸附点」→ 混响沿用现有设置滑块，随心弹与练习共用一份音频设置，不另做。

### 8.2 36 张卡条件
- 一致：铜=初体验、银=坚持一阵、金=很难、幻彩=长期里程碑；全部只升不降；没有每日/连续天数；连击、满星、全段点亮、零失误、扒谱、原创都按数量分档。
- 采纳 Gemini：
  - 「够长的曲子」门槛（节点 ≥ 30）用于满星/全亮/零失误类，防止 3 个音的作品秒拿高档卡。
  - 零失误只认原速跟弹（等待模式天然不会漏音）——落实为 applyRun 只在非慢速整首局写 `first_zero_miss_at`。
  - 「三连稳」改为不要求连续（同一首 3 次两星以上），避免一次失手清零，更贴「不打击人」。
  - 「千连」原稿「连续 1000 个」多数曲子根本没有 1000 个音，改为各曲最长连击相加 ≥ 1000。
  - 「自己的歌 / 五首自扒 / 十首自扒」从「导入」改为「弹完」，奖励真正去弹而不是只入库。
- 未采纳：Gemini 的卡名与英文名（卡名、徽记已随设计稿 `cards.js` 定稿，按编号绑死）；「满分 100」「90 分」类卡（追满分有压力，与「不打击人」冲突）；「导入 MIDI 专卡」「三源俱全」（设计稿 36 个徽记已满）。
- 拍板分歧：无（都在 Lead 可定范围内，列入 §9）。

## 9. 我替 Roger 定的（报告照抄）
1. 36 张卡的达成条件（§2.8）：卡名/徽记照设计稿，条件 Lead 定；夜曲 = 22:00–03:59、晨曲 = 05:00–07:59。
2. 卡面视觉用设计分支 24ca52a 的快照（v6：铜银金凹版雕刻图、幻彩彩窗），3D 宝石/浮雕不接；设计稿再改时跑 `tools/sync-cards.mjs` 同步。
3. 零失误只认原速跟弹；高档卡要求曲子 ≥ 30 个节点。
4. 作品 = 曲库里 `source_type = work` 的 MIDI 曲；「拿来练」= 在练习模式打开它（不另做转换步骤、不量化）。
5. 录音不量化、最长 30 分钟、少于 3 个音不存；默认名「作品 MM-DD HH:mm」。
6. 「力度曲线」改为「力度风格」4 档（笔记本键盘没有力度）。
7. 随心弹键位用 36 键布局（不用顺手 6/8 键，顺手键是按曲子排的，自由弹没有曲子）；抽屉「常用」里可切 21/36。
8. 左手音色用 GM 音色（电钢/弦乐/贝斯/风琴），走伴奏通道；网页预览只有钢琴声。
9. 累计弹奏时长只用于「一小时 / 十小时」两张卡，不显示、不做天数统计。
10. 补发只补纪录里推得出来的卡；「稳住节奏」只在结算当局判定。
