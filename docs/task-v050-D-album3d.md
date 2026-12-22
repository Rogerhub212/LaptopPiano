# 任务 D：3D 琴册

白名单：`ui/src/components/cards/album3d/**`（新）、`tools/check-album3d.mjs`、`ui/dev/album3d.html`、`docs/qa/v050/album3d/**`。

## 通用规则

- 先读 `PLAN-v050.md`（契约和验收清单在里面），契约文件 `ui/src/types/{cards,records}.ts`、`ui/src/components/cards/sceneLease.ts` 不得改；发现契约做不通就停下说明。
- 只改白名单里的文件。只在本 worktree 里干活，设计 worktree（`.worktrees/cards`、`cards-3d`、`album-3d`、`v040-*`）只读。
- 不推送、不开 PR、不动标签、不做任何对外动作，不向人提问。不弹窗口、不启动桌面版、不出声，浏览器一律无头。不碰 `%APPDATA%\LaptopPiano2`。8735 / 8741 / 8742 端口别人在用，不要关也不要占。
- 不用 `git stash`。TypeScript 注释用英文、只写必要的，风格跟旁边文件一致。
- 整个前端的类型检查此刻会因为别的文件还在用旧字段 `no` 报错；你只保证自己文件里没有错误。

## 素材（只读）

最终版在提交 `eb4f5c9`：`git show eb4f5c9:docs/design/achievement-cards/album3d/<album.js|model.js|data.js|sound.js|index.html 等>`。**不要**读那个 worktree 的工作区文件，里面有别的窗口没提交的改动。这就是最终版，之后只会换签名图。保留原文件划分和函数名。

## 要做的

1. 移植成 TypeScript，`three` 从 npm 引（0.170.0，已装）。外观和手感与设计稿一致，不得改。`sound.js` 不移植，声音一律走 `noteOn/noteOff`。
2. 接口（B 会直接用，签名不得变）：

```ts
// album3d/index.ts: this file and Album3D.tsx must not import three statically
export interface AlbumCard { displayNo: number; name: string; how: string; tier: CardTier; motif: string; owned: boolean; date?: string }
export interface AlbumStrings { /* every fixed text drawn or announced; you define the fields, zh and en defaults in album3d/strings.ts */ }
export interface MountedAlbum { open(): void; close(): void; flip(toBack?: boolean): void; readonly isOpen: boolean; readonly isBack: boolean; releaseAll(): void; dispose(): void }
export function mountAlbum(host: HTMLElement, opts: {
  cards: AlbumCard[];                 // exactly the 36 numbered cards, sorted by displayNo
  cert: { date?: string }; locale: Locale; strings: AlbumStrings; reduced: boolean;
  sign?: string;                      // signature image url; omitted = left empty, no placeholder
  noteOn: (midi: number, velocity: number) => void; noteOff: (midi: number) => void;
  onLost: () => void;
}): Promise<MountedAlbum>;            // rejects on load failure / no WebGL
// album3d/cover.ts: closed album as a plain object for the pop-up's own scene
export function createAlbumCover(renderer: THREE.WebGLRenderer, ...): Promise<{ scene; grp; key; dispose() }>;
// album3d/Album3D.tsx
export const Album3D: React.FC<{ ...same data...; onClose: () => void; fallback: React.ReactNode }>;
```

   `createAlbumCover` 如果拆不干净就不做，报告原因，B 会用平面卡面代替。
3. 去掉设计稿里的示例：缺日期时填的假日期、默认玩家和日期、按编号把 36 改名成星轨的逻辑（数据由外面给）。缺日期、缺名字就不画那行；没有名字所以「授予」行不画。星轨徽记用原来的 `ORBIT` 图形。
4. 新增「未得」键：`owned: false` 的键和徽记是暗的，说明显示获得条件而不是日期；按下照常动、照常出声。
5. 固定文字全部走 `strings`，中英文都不溢出：按钮、「获得于」、证书、全册标题都要补英文（样品只有封底和按钮有英文），成就名由外面从 `CARD_DEFS` 传入。封底感谢文字 `THANKS` 是 Roger 定稿，逐字照搬。
6. 键盘：组件挂着时在捕获阶段独占它认识的键（`stopImmediatePropagation`），App 的弹琴和快捷键不能同时响应；忽略输入框和 Ctrl/Alt/Meta 组合。Esc：在背面先翻回正面，再按合盖，合着则 `onClose`。关闭、失焦、页面隐藏、释放时放掉所有按住的音。
7. 资源：`acquireScene`、像素比 ≤ 1.5、`webglcontextlost`、隐藏时停帧、全部释放和 `forceContextLoss()`；加载途中关闭不泄漏。`reduced` 时无入场和惯性动画。
8. `tools/check-album3d.mjs`：起自己的 vite 开发服务（空闲端口）+ 无头浏览器，打开 `ui/dev/album3d.html` 自动查：合 / 开 / 封底各截图（中英文，含有未得键的）；封底文字与 `eb4f5c9` 的 `THANKS` 逐字一致；不传签名、传测试签名图、传坏图三种都正常；36 键按下松开的 midi 依次是 48–83 且一一配对；按住键时关闭能收到 noteOff；Esc 三段；按键不冒泡到页面上的另一个监听；开关 10 次后活着的上下文为 0、内存不涨；上下文丢失显示 fallback；源码和画面没有示例值。任一不符退出码非 0。总时长约 1 分钟。

## 交付

截图自己看过、与设计稿并排比过。按步提交到本分支（提交信息末尾加 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`），最后报告：命令、结果、没做到的地方。
