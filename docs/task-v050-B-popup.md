# 任务 B：弹窗与总装（A、C、D 合并后开工）

白名单：`ui/src/components/cards/**`（A 的规则、C 和 D 的画面不改外观）、`ui/src/App.tsx`、`ui/src/components/ResultCard.tsx`、`ui/src/i18n/index.ts`、`ui/src/styles/studio.css`、`ui/vite.config.ts`、`tools/{e2e-v050,check-bundle}.mjs`、`docs/qa/v050/popup/**`。

## 通用规则

- 先读 `PLAN-v050.md`（契约和验收清单在里面），契约文件 `ui/src/types/{cards,records}.ts`、`ui/src/components/cards/sceneLease.ts` 不得改；发现契约做不通就停下说明。
- 只改白名单里的文件。只在本 worktree 里干活，设计 worktree（`.worktrees/cards`、`cards-3d`、`album-3d`、`v040-*`）只读。
- 不推送、不开 PR、不动标签、不做任何对外动作，不向人提问。不弹窗口、不启动桌面版、不出声，浏览器一律无头。不碰 `%APPDATA%\LaptopPiano2`。8735 / 8741 / 8742 端口别人在用，不要关也不要占。
- 不用 `git stash`。TypeScript 注释用英文、只写必要的，风格跟旁边文件一致。
- 你收口：整个前端的类型检查、测试、构建必须全绿。

## 要做的

1. 弹窗：移植 `F:/laptoppiano/LaptopPiano/.worktrees/cards/docs/design/achievement-cards/unlock.html` 的四档动画与音效，时长和参数不改；行为按 `PLAN-v050.md` §5。幻彩用 `createBadgeObject`，全册用 `createAlbumCover`（没有就用平面卡面）。音量跟随软件音量，静音时不出声。3D 起不来时用 `CardView` 走同一套收下流程。
2. 队列和时序做成不依赖 DOM 的纯状态机，配单测：排序、350 ms 防误触、跳过、收下、切歌 / 关结算取消。
3. `App.tsx`：发卡时传 `cert`（这一局的曲名、分数、星数）；接 `pendingAchievements`，所有 meta 保存（含 `play_ms`）都经过它；结算 / 作品卡进弹窗，启动补发仍是 toast。
4. 收集册：格子按 `order`；三枚徽章用 `/badges/<kind>-still.webp` 静态图，点开是 `Badge3D`；全册单独一个入口，未得时显示条件，已得时打开 `Album3D`（签名图地址是一处常量，现在为 `undefined`）。编号一律用 `displayNo`。`cardRuntime` 按 `artNo` / `artImage` 出图，并把 cards.js 写死的编号、英文名换成定义里的，全册不显示编号。
5. 删掉 `PRISM_SEQ`、固定的演奏者；`CertView` 由一个函数统一生成，缺项不传。
6. 收下后结算页留一行文字；去掉翻卡行 `NewCards` 及没用的样式和文案。
7. three 单独分包；`tools/check-bundle.mjs` 查启动包不含 three。
8. `tools/e2e-v050.mjs`：对开发服务做无头端到端，覆盖 `PLAN-v050.md` §8 的 1、3–10；可拆成几段并行跑，总时长约 1–2 分钟。
