# 任务 C：手感层（C1）+ 局内收集与结算页（C2）

先读 `PLAN.md`（§1 目标、§2 契约、§4 验收清单）和 `docs/plan-v0.4.0.md`。风格：简洁克制、慢顺；不越弹越亮、不刺眼；不加「明确不做」里的任何东西。中英文案都要有（`ui/src/i18n/index.ts`）。

## C1 手感层（现在就做）
白名单：`ui/src/App.tsx` `ui/src/components/WaterfallStage.tsx` `ui/src/components/PianoDeck.tsx` `ui/src/utils/waterfallRenderer.ts` `ui/src/styles/studio.css` `ui/src/i18n/index.ts` `ui/src/types/music.ts`（只加字段）

1. 按准细光：只有按中目标音（wait 匹配 / follow 命中）才在对应琴键（含 8 键 flow 键）边缘出一道细光，0.2s 淡出，亮度固定。现在 `spawnBeam` / `spawnFlowBeam` 不论对错都会出整列光柱——改成只在命中时出，且样式换成克制的细光（不随 combo 变化）。自由弹（没有目标音）时按键维持现有 `pressed` 样式即可，不出命中光。
2. 按错：不亮、不出字、不加额外提示音（琴键本身照常发声）。删掉 wait 模式按错时的 `judgePress` / `judgeTry` 提示（i18n 里对应字串一并移除），宽容模式代填照旧但不提示。
3. 连击：角落安静数字（沿用 `WaterfallStage` 的 metric.combo，降低存在感）；数到 50 的整数倍时轻放大一下（约 1.15 倍、≈300ms 回原样，`prefers-reduced-motion` 时不动）。漏音/按错归零但不提示。
4. 踏板余晖：踏板踩着时，玩家已松开但仍在延音的音，在瀑布区判定线附近留一道很淡的余晖，随时间缓慢变淡，松踏板后 ~0.4s 淡掉。
5. 自检：`pnpm --dir ui build`、`node --test ui/tests/*.test.ts`；网页预览模式（`pnpm --dir ui dev`）里用无头 playwright 截图看光效/连击/余晖（截图放 `docs/qa/c1/`，不入库也行）。不跑 Tauri 桌面窗口。
完成后单独 commit（提交信息英文，结尾带 Co-Authored-By 行），回报 Lead，等 Lead 发 C2 开始指令。

## C2 局内收集 + 结算页（等 Lead 通知 A/B 已合入后再做）
加白名单：`ui/src/components/ResultCard.tsx`（新）`ui/src/utils/runCollector.ts`（新）`ui/tests/runCollector.test.ts`（新）

1. `runCollector.ts`：一局开始（播放从某位置开始）时建收集器；记录每个可弹音的 `NoteResult`（契约 §2.1–2.2 的字段含义）、`min_speed`、`max_combo`、`scope` 与覆盖范围；拖进度条 → 从新位置重开收集（scope=from_position，若从 0 开始且一路弹完才是 full）；wait 模式的 `wait_ms` 只在播放进行中计时；demo 模式不收集。纯逻辑部分写单测。
2. 歌曲载入时用 A 的 `cutSegments` 算 `SegmentPlan`（用全部非鼓 melody 音的 `time_ms`）。
3. 局结束（到曲尾，或单练到段尾）→ `applyRun(before, run, plan, total_ms, now)` → `backend.saveSongRecord` → 用返回值更新内存纪录 → 打开结算页。保存失败：结算页照样显示，toast 一次「成绩暂时存不了」。启动时 `backend.getSongRecords()` 载入。
4. `ResultCard.tsx`：A 卡 + 「看细节」展开 B，照 `PLAN.md` §1.3 与预览（Lead 会给预览截图/要点）。按钮：再弹一次 / 只练第 N 段（N = 建议段，没有就第一段未亮段，全亮则隐藏）/ 看细节。B 的时间轴 48 格可点：点第 i 格 → 关结算页，从该格起点开始练（from_position）。慢速通过显示一个小标。里程碑一句短句（`milestones[0]`，没有就温和兜底句），小字「最高分 a → b」。三色叫「弹得稳 / 这次进步 / 还没稳」（英文 Steady / Improved this time / Still settling），不出现「错误」字样。Esc 或再弹一次关闭。
5. 「只练第 N 段」：从段起点（加预备）播放，到段 `end_ms` 自动停 → scope=segment 结算。
6. 文案初稿写完后告诉 Lead，Lead 会派文案顾问审一遍再定稿。
7. 自检同 C1，外加网页预览里实际走一遍 V1–V5（截图）。

不做对外动作，不 push。契约有矛盾 → 停下报 Lead，不改 `ui/src/types/records.ts`。
