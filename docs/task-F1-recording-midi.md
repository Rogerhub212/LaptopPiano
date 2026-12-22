# 任务 F1：录音与 MIDI 写出（纯逻辑）

执行：codex-impl，工作区 `.worktrees/task-F1`（分支 `task/v040-F1`）。审：claude-review。
契约：`PLAN-next.md` §2.2–§2.4（以它为准；看不懂或做不通就在报告里写明，不自行改契约）。

## 只许改
- `ui/src/utils/recording.ts`（新）
- `ui/src/utils/midiWrite.ts`（新）
- `ui/tests/recording.test.ts`（新）
- `ui/tests/midiWrite.test.ts`（新）

类型在 `ui/src/types/freestyle.ts`，不要改；`TimelineNote` 等现有类型见 `ui/src/types/music.ts`，`takeToTimelineNotes` 的返回形状照 `ui/src/api/mockSongs.ts` 里网页曲子加载用到的字段对齐。

## 要做
1. `TakeRecorder` + `takeTitle`（§2.3）：少于 3 个音返回 null；重复 noteOn、未松开的音、未抬的踏板、30ms 最短、前置空白修剪（留 200ms）、`duration_ms`、30 分钟上限 `isFull()`。
2. `takeToMidi`（§2.4）：SMF format 0、480 tpq、tempo meta、4/4、每 channel program change、CC64、同 tick 先 off 后 on、End of Track；变长数值编码正确。
3. `parseTakeMidiForTest` + 往返测试：音高、起止误差 ≤ 1 tick、program、CC64、bpm 不同（90 / 120 / 200）时毫秒↔tick 换算。
4. `takeToTimelineNotes`：网页预览把作品当曲子加载；`flow_lane` 在 0..=5。
5. 测试至少覆盖上面每一条 + 空录音、2 个音（null）、3 个音（非 null）、左手 channel 1 program 33。

## 验收（报告里贴命令和结果）
- `node --test ui/tests/*.test.ts` 全过
- `pnpm --dir ui exec tsc --noEmit` 无错

不做对外动作（不 push、不发消息）。不 git commit（Lead 复跑后代提交）。完成后在终端输出改了哪些文件、测试条数。
