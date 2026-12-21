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
  - 没有音 → 返回 `null`（空录音不存）。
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
| `transcribed_added` | 扒谱入库数 | 每次扒谱完成入库 +1；补发 = max(已有, 曲库 transcribed 数 ∪ 纪录里 source=transcribed 的曲数) |
| `segment_runs` | 完成的「只练某段」次数 | segment 局结算 +1 |
| `best_combo_any` | 任意一局最长连击 | 结算取大；补发 = 各曲 best_combo 最大 |

### 2.7 成就卡定义与判定（`ui/src/types/cards.ts` + `ui/src/utils/cards.ts`）
```ts
export type CardTier = 'bronze' | 'silver' | 'gold' | 'prism';
export interface CardDef { no: number; id: string /* card_01 */; tier: CardTier; motif: string; name: { zh: string; en: string }; how: { zh: string; en: string } }
/** 本局才知道、纪录里推不出来的事实 */
export interface RunFacts { scope: RunScope; mode: 'wait'|'follow'; slow: boolean; finished_at_local_hour: number; in_time_segment: boolean /* follow 原速：某个被覆盖段每个音都 hit 且 offset ≤150ms */ }
export interface CardContext { songs: Record<string, SongRecord>; meta: RecordsMeta; library: { id: string; source_type: SongSummary['source_type'] }[]; run?: RunFacts }
```
- `CARD_DEFS: CardDef[]`（36 条，见 §2.8）、`evaluateCards(ctx): string[]`（返回**当前满足**的卡 id，按编号排）、`newlyUnlocked(ctx, owned: Set<string>): string[]`、`backfillGlobal(meta, songs, library): RecordsMeta`（按 §2.6 补发规则算计数，只升）。
- 纯函数、确定性；卡一旦写入 `achievements` 永不收回。
- 判定所用「整首弹完」= `play_count ≥ 1`；「不同曲子」按曲 id；纪录里的曲子即使已从曲库删除也算。
- 时间类（夜曲/晨曲）用本地时间：本局 `RunFacts.finished_at_local_hour`；补发时用各曲 `recent_runs[].at` 换算本地小时。

### 2.8 36 张卡（名字与英文名沿用设计稿 `cards.js`，条件 Lead 定，Gemini 第二意见合成见 §8）
见 §2.8 表（合成后定稿，写入 `ui/src/utils/cards.ts`，中英 how 文案与此表一致）。

## 3. 卡面接入
- 快照来源：`design/achievement-cards` 24ca52a。复制 `cards.js`、`cards.css` 和 `emb/01-m.png…36-m.png`、`emb/p34.jpg p35.jpg p36.jpg` 到 `ui/public/cards/`（`p34-depth.jpg`、`p34-hd.jpg`、`gem.html`、`relief.html`、`emb/src/` 不要）。
- 写 `tools/sync-cards.mjs <设计目录>`：重复上面的复制，并记录来源 commit 到 `ui/public/cards/SOURCE.txt`；以后设计稿更新跑一次即可。
- 运行时：动态加载 `/cards/cards.js`（它挂 `window.renderCard / attachTilt / flipCard / CARDS`），加载前用 `CARD_DEFS` 覆盖 `window.CARDS` 的 name/how（按当前语言），图片路径基于 `/cards/`。封装在 `ui/src/components/cards/cardRuntime.ts`，React 组件只通过它调用。
- 遵守 SPEC「不要」：不加圆形跟随光晕、粒子、越来越亮；收藏册格子内只倾斜，点开放大才可拖。

## 4. 任务与文件白名单

| 任务 | 执行 | 审 | 允许改的文件 | 依赖 |
|---|---|---|---|---|
| L 契约 | Lead | — | `PLAN-next.md` `ui/src/types/*.ts` `src-tauri/src/records.rs`（只加 `first_score` + 守卫）`docs/task-*.md` | — |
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
- [ ] FS4 抽屉默认收起；常用里的音色档、混响、移调、节拍器开关/速度立即生效；进阶里左右手不同音色、八度平移、力度、踏板按住/切换、录音前倒数立即生效；设置刷新后保留。
- [ ] FS5 录音带倒数：点 ● 后节拍器数 1 小节再开始，倒数期间按键不进录音。
- [ ] FS6 录音时开了节拍器：导出的 MIDI 速度 = 节拍器速度；没开 = 120。

成就卡（常用流程）
- [ ] C1 新存档第一次弹完整首 → 结算 A 卡下方翻出「初响」（以及同时满足的卡，一张一张来），动效慢、克制；再次弹完不会重复出同一张。
- [ ] C2 侧栏/顶栏进入收集册：4×9 按编号，已得的显示卡面（悬停微倾斜，点开放大可拖转、单击翻面），未得的是凹槽只写编号和条件；顶部 `NN / 36` 和四档数量对。
- [ ] C3 存第一首作品 → 下一次结算或进收集册时「第一首原创」已得（作品保存时也判定一次，toast 一行「得到成就卡：第一首原创」，不弹窗）。
- [ ] C4 补发：用一份已有纪录（比如某曲 3 星、全段点亮）启动 → 对应的卡自动补上，toast 一次「补发了 N 张成就卡」，不翻卡。
- [ ] C5 系统「减少动效」开启 → 不倾斜不翻转，0.4s 淡入。

出错与边界
- [ ] E5 空录音（没按键就停）→ 不存，toast「没有录到音」。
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
（Lead 每步更新）

## 8. 双盲合成记录
（gemini-advisor 回收后补）

## 9. 我替 Roger 定的
（合成后补）
