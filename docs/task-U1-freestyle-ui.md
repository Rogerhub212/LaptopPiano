# 任务 U1：随心弹界面 + 作品流程

执行：claude-dev，工作区 `.worktrees/task-U`（分支 `task/v040-U`，从合入 F1、K1、B2 后的 `feat/v0.4.0-next` 切出）。审：codex-review。
契约：`PLAN-next.md`（§1 目标、§2.2–§2.6、§5 FS1–FS6 / E5–E9 / R4 / R6、§8.1 抽屉与文案、§9 决定）。方案正本 `docs/plan-v0.4.0.md` §4。

## 只许改
`ui/src/App.tsx` `ui/src/components/FreestyleView.tsx`（新）`ui/src/components/FreestyleDrawer.tsx`（新）`ui/src/components/TopBar.tsx` `ui/src/components/Sidebar.tsx` `ui/src/components/PianoDeck.tsx` `ui/src/i18n/index.ts` `ui/src/styles/studio.css` `ui/src/utils/freestyleSettings.ts`（新）`ui/tests/freestyleSettings.test.ts`（新）
已合入可直接用：`ui/src/utils/recording.ts`、`midiWrite.ts`、`cards.ts`、`backend.ts` 新方法。这些文件不许改；发现 bug 写进报告，Lead 处理。

## 要做（一条能从头走到尾的流程优先）
1. 顶栏加「练习 / 随心弹」切换。随心弹：不显示瀑布谱、分数、连击、结算；键位用 36 键布局（抽屉「常用」可切 21/36，不影响练习模式的布局设置）；按键即发声。
2. 「音迹」：一块安静区域，按下的音从对应位置慢慢上浮淡出（CSS transform/opacity，requestAnimationFrame 或 CSS 动画都行），不刺眼、不发光爆闪；减少动效时只淡出不上浮。
3. 录音：主界面（顶栏右侧，不进抽屉）● 键 → 录制中显示红点 + 计时 → ■ 停止。停止即 `TakeRecorder.finish` → `takeToMidi` → `backend.saveWork(title, bytes, take)` → toast「已存为 作品 MM-DD HH:mm」带「改名」「拿来练」（约 4s 淡出，继续弹时不挡键）；少于 3 个音 toast「没有录到音」；满 30 分钟自动停并保存（界面自己计时触发，不能只靠 `TakeRecorder.isFull()`——它只在超时后再有按键才变 true）。录音前倒数（设置开时按节拍器 BPM 数 1 小节，倒数期间按键不进录音）。
4. 「我的作品」：侧栏曲库多一个「我的作品」分组（source_type = work）；每条可回放（demo 模式播放）、拿来练（切到练习模式打开它）、改名（行内编辑，1–40 字，非法提示）、导出 MIDI、删除（轻确认）。随心弹里的「我的作品」入口与设置抽屉共用右侧槽位、互斥。
5. 抽屉（`FreestyleDrawer`，右侧、默认收起、Esc/点外面收起、不挤压琴键）：常用（默认展开）：音色档（复用现有 Plus/Pro/Ultra 选择）、混响（复用现有音频设置）、移调 −12…+12、节拍器开关 + 40–200 BPM（默认关 / 90）、21/36 键位；进阶（默认折叠）：左右手分音色（开关 + 左手 GM 音色：电钢 4 / 弦乐 48 / 原声贝斯 32 / 风琴 19 + 切分点默认 60，±1 半音）、八度 −2…+2、力度风格（柔和 68 / 均衡 92 默认 / 明亮 112，三档 ±4 随机起伏；自动呼吸：同时按住的键越多越轻、高音区略轻、快速连奏略轻，范围 50–118）、踏板（Space：按住 / 切换）、录音前倒数（关 / 1 小节）。左手音色走 `backend.noteOn(pitch, vel, true, 1, program)`。
6. `freestyleSettings.ts`：设置默认值、`load/save`（localStorage `laptoppiano_freestyle_v1`，坏数据回默认、越界夹住）、`touchVelocity(style, ctx)` 纯函数；单测覆盖默认值、坏数据、夹值、力度四档。
7. 累计弹奏时长 `play_ms`（PLAN §2.6）：练习播放中且非 demo 计时；随心弹距上一次按键 ≤ 10s 计时；每 60s、结算、离开随心弹时 `saveRecordsMeta` 取大合并。`works_saved` 在 `saveWork` 成功后 +1；`segment_runs`、`best_combo_any` 在结算处更新。
8. 文案中英都加（§8.1 采纳的那组），不写死中文。

## 验收（报告里贴命令和结果）
- `node --test ui/tests/*.test.ts`、`pnpm --dir ui build`
- 网页预览（`pnpm --dir ui dev`）实际走一遍 FS1–FS6、E5、E8、R4、R6，附 2–4 张窗口截图到 `docs/qa/u1/`（无头浏览器截图即可，不要操作 Roger 打开的窗口）。

不做对外动作（不 push、不发消息）。完成后 `git commit` 到 `task/v040-U`，然后 `hc send <汇报地址>` 发 3–5 行摘要（改动文件、实跑命令与结果、偏离契约之处）。
