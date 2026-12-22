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

## C、D 交接（已合并，按这个接）

- `Badge3D` 填满父元素，父元素要有尺寸；画布透明，深色底由你给。
- 场景被另一个 3D 画面顶掉，也会触发 `onLost`：要能分清「被顶掉」和「真的坏了」，两种都不能让人卡住。
- 千连、星轨背面的「累计 1000」「10/10」由 `CertView` 的 `song` / `score` 传入，用真实数据算，算不出就不传。
- 可选参数：`mountBadge` 的 `signal`、`createBadgeObject` 第 4 参 `loaded`、`attachSpin` 第 5 参 `reduced`。
- 琴键徽记先经 `loadCardRuntime(locale)` 载入，再读 cards.js 顶层的 `emblem`；这两个名字别改，cards.js 本身不改。
- `Album3D` 自带「看背面」和返回按钮；Esc 三段里最后一段走 `onClose`，外层不要再处理同一次 Esc。直接用 `mountAlbum` 就得自己接。
- `createAlbumCover(renderer, {cards, cert, locale, strings, sign?})` 已有，弹窗里的全册用它。
- 琴册的测试页当时用旧定义凑了星轨，现在换成真的 `CARD_DEFS`，然后重跑 `node tools/check-badge3d.mjs` 和 `node tools/check-album3d.mjs`，两个都要过。
- 封底的字体和签名图另有人在改（只动 `album3d/` 的封底代码、字体和签名资源），你不要改封底。

## 按顺序交

先做第 2、3 条（状态机、发卡接线、补写）并提交，再做弹窗画面，再做收集册，最后做端到端。每步单独提交，做到一半额度用完也能接着干。
