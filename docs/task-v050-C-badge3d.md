# 任务 C：三枚 3D 徽章

白名单：`ui/src/components/cards/badge3d/**`（新）、`ui/public/badges/**`（只加静态图，不动 `.bin`）、`tools/render-badge-stills.mjs`、`tools/check-badge3d.mjs`、`ui/dev/badge3d.html`。

## 通用规则

- 先读 `PLAN-v050.md`（契约和验收清单在里面），契约文件 `ui/src/types/{cards,records}.ts`、`ui/src/components/cards/sceneLease.ts` 不得改；发现契约做不通就停下说明。
- 只改白名单里的文件。只在本 worktree 里干活，设计 worktree（`.worktrees/cards`、`cards-3d`、`album-3d`、`v040-*`）只读。
- 不推送、不开 PR、不动标签、不做任何对外动作，不向人提问。不弹窗口、不启动桌面版、不出声，浏览器一律无头。不碰 `%APPDATA%\LaptopPiano2`。8735 / 8741 / 8742 端口别人在用，不要关也不要占。
- 不用 `git stash`。TypeScript 注释用英文、只写必要的，风格跟旁边文件一致。
- 整个前端的类型检查此刻会因为别的文件还在用旧字段 `no` 报错；你只保证自己文件里没有错误。

## 素材（只读）

`F:/laptoppiano/LaptopPiano/.worktrees/cards-3d/docs/design/achievement-cards/`：`model34/badge.js`（心曲和共用的 `createBadge` / `attachSpin`）、`model35/spec.js`（千连）、`model36b/spec.js`（星轨）；相机、曝光、帧循环看 `badge35.html`、`badge36b.html`。模型用本仓库 `ui/public/badges/{heart,run,orbit}.bin`（已 meshopt 压缩，要 `setMeshoptDecoder`，解码器用 `three/examples/jsm/libs/meshopt_decoder.module.js`）。

## 要做的

1. 移植成 TypeScript，`three` 从 npm 引（0.170.0，已装）。外观、灯光、转动手感与设计稿一致，这是定稿，不得改。
2. 接口（B 会直接用，签名不得变）：

```ts
// badge3d/index.ts: this file and Badge3D.tsx must not import three statically
export interface MountedBadge { dispose(): void }
export function mountBadge(host: HTMLElement, opts: {
  kind: BadgeKind; cert: CertView; reduced: boolean;
  onLost: () => void;            // context lost after a good start
}): Promise<MountedBadge>;       // rejects on load failure / no WebGL
// badge3d/object.ts: used by the pop-up's own scene
export function createBadgeObject(renderer: THREE.WebGLRenderer, kind: BadgeKind, cert: CertView): Promise<BadgeObject>; // {scene, grp, key, keyDir, gems, light, sync, dispose}
export function attachSpin(...): ...  // as in the design
// badge3d/Badge3D.tsx
export const Badge3D: React.FC<{ kind; cert; reduced; label: string; fallback: React.ReactNode }>;
```

   `mountBadge` 负责 `acquireScene`、尺寸变化、像素比 ≤ 1.5、帧循环、`webglcontextlost`、全部释放和 `forceContextLoss()`。加载途中被关或被顶掉：不创建渲染器或立即释放，不抛未处理异常。页面隐藏时停帧。
3. 证书只画 `CertView` 里有的行，其余行按原版式上下重排居中，不留空标签；没有名字，所以「授予」和名字两行不画。中英文都要有（英文的标题等固定文字用合适的英文，排版风格不变）。曲名太长先缩字号再省略号，不出边。源码里不得留示例玩家、曲名、日期、分数。
4. `Badge3D`：加载中和失败都显示 `fallback`，就绪后换成画布；键盘左右键也能转；`reduced` 时没有自动转动和惯性。
5. `tools/render-badge-stills.mjs`：无头渲染静态图放 `ui/public/badges/`：`heart-still.webp`、`run-still.webp`、`orbit-still.webp`（正面，透明底，适合 132–340 px 宽卡格，2 倍清晰度，每张 ≤ 200 KB），以及 `orbit-face.jpg`（与 `ui/public/cards/emb/p36.jpg` 同尺寸、同类构图和暗底，给星轨的平面卡面用，≤ 300 KB）。
6. `tools/check-badge3d.mjs`：起自己的 vite 开发服务（空闲端口）+ 无头浏览器，打开 `ui/dev/badge3d.html` 自动查：三枚中英文各截一张图存 `docs/qa/v050/badge3d/`（允许）；缺字段的证书；开关各 10 次后活着的 WebGL 上下文为 0、`renderer.info.memory` 归零、JS 堆不持续涨；连点打开又立刻关；模型 404 时显示 fallback；手动触发上下文丢失后显示 fallback。任一不符退出码非 0。总时长约 1 分钟。

## 交付

截图自己看过、与设计稿并排比过。按步提交到本分支（提交信息末尾加 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`），最后报告：命令、结果、没做到的地方。
