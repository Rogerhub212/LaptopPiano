# 任务 U2：收集册 + 结算翻卡 + 补发

执行：claude-dev（与 U1 同一会话、同一工作区 `.worktrees/task-U`，U1 审过后开始）。审：codex-review。
契约：`PLAN-next.md` §2.7–§2.8、§3 卡面接入、§5 C1–C5 / E7 / E9 / R4–R6；设计稿 SPEC（只读）：成就卡设计资料 `docs/design/achievement-cards/SPEC.md`（在 `design/achievement-cards` 分支的工作区）。**那个工作区属于别的会话，只读，不切分支、不改、不 commit。**

## 只许改
U1 全部文件 + `ui/src/components/ResultCard.tsx` `ui/src/components/cards/*`（新）`ui/public/cards/**`（新）`tools/sync-cards.mjs`（新）

## 要做
1. `tools/sync-cards.mjs <设计目录>`：按 PLAN §3 复制 `cards.js`、`cards.css`、`emb/NN-m.png`（01–36 里有的）、`emb/p34.jpg p35.jpg p36.jpg` 到 `ui/public/cards/`，写 `SOURCE.txt`（源目录的 git commit，用 `git -C <dir> rev-parse HEAD` 读，只读操作）。跑一次，提交产物（约 6.5MB）。
2. `components/cards/cardRuntime.ts`：动态加载 `/cards/cards.js`（只加载一次），加载前用 `CARD_DEFS` 覆盖 `window.CARDS` 的 name/how（随语言），暴露 `renderCard / attachTilt / flipCard` 的类型化包装。
3. 收集册 `CardAlbum`：顶栏或侧栏入口；4×9 按编号；已得显示卡面（格内只悬停微倾 ±10°），未得是凹槽只写编号和条件（无锁、无问号）；顶部 `NN / 36` + 四档计数；点开放大（±8° 可拖转、单击翻面），Esc 关闭。
4. 结算：`finishRunRef` 结算后用 `evaluateCards` + `newlyUnlocked` 算本局新卡，写 `saveRecordsMeta`（achievements 写 `{unlocked_at, song_id, tier}`），在 `ResultCard` 下方一张一张翻出（背面 → 正面 1.2s `cubic-bezier(.45,.05,.2,1)` + 一次 1.3s 柔光扫过；减少动效 = 0.4s 淡入）；同一张卡永不在结算页出现第二次。`RunFacts.in_time_segment` 在这里算（follow 且 min_speed ≥ 1：本局覆盖的某一段每个音 hit 且 |offset| ≤ 150ms）。
5. 补发：启动读完纪录后 `backfillGlobal` + `evaluateCards`（无 run），新得的写入 `backfilled: true`，toast 一次「补发了 N 张成就卡」，不翻卡。存作品后也判定一次，新卡 toast 一行「得到成就卡：<名>」。
6. records.json 读失败（禁写）→ 卡不写、不判定、toast 一次；随心弹与作品照常。
7. 遵守 SPEC「不要」：不加圆形跟随光晕、粒子、越来越亮。

## 验收（报告里贴命令和结果）
- `node --test ui/tests/*.test.ts`、`pnpm --dir ui build`
- 网页预览走 C1–C5、E9、R4–R6；截图到 `docs/qa/u2/`（收集册空/部分已得、结算翻卡中途一帧、放大视图）。

不做对外动作。完成后 `git commit` 到 `task/v040-U`，`hc send <汇报地址>` 发 3–5 行摘要。
