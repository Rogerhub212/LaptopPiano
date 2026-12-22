# LaptopPiano v0.5.0 计划：成就卡接进软件

基线 `41f1419`（v0.4.0），分支 `feat/v0.5.0-cards`。需求正本是 Master 的 brief（2026-12-21），与设计 HANDOFF 冲突时以 brief 为准。

## 1. 目标

弹完一首 → 结算页 → 约 1.2 秒后弹解锁卡（铜 → 银 → 金 → 幻彩，一张一张来）→ 收下后回到结算页。
034 心曲、035 千连、036 星轨点开是能转的 3D 徽章；集齐 36 张得到「全册」：能翻开、能弹响的 3D 琴册。
牌面、徽章、琴册的外观和解锁音效都已定稿，不改。

## 2. 数据契约（T0 冻结，任务里不得改）

### 2.1 卡片定义 `CardDef`（`ui/src/types/cards.ts`）

| 字段 | 含义 |
|---|---|
| `id` | 存档键，永不改。`card_01`…`card_35`、`card_36` = 全册、`card_37` = 星轨 |
| `displayNo: number \| null` | 给人看的编号 1–36；星轨 = 36；全册 = `null` |
| `order` | 排序和弹出次序（同档内）；星轨 36，全册 37 |
| `artNo` | 只给 `cards.js` 选图用；星轨和全册都是 36，星轨另用 `artImage` 换图 |
| `artImage?` | 覆盖 `cards.js` 的牌面图 |
| `badge?: 'heart' \| 'run' \| 'orbit'` | 有 3D 徽章的卡 |

旧字段 `no` 删除，任何地方不得从 `id` 推编号。

- 计数：只数 `displayNo !== null` 的卡，显示 `NN / 36`；全册不进分子分母，单独一个入口。幻彩档计 3 张。
- 星轨：10 首**不同**的曲子有原速零失误，筛选与 026 零失误完全相同（`f.long` 且 `first_zero_miss_at` 已有），`>= 10`。
- 全册：36 张有编号的全部拥有才发。同一局先发星轨，再发全册。
- 千连：不变，各首最长连击之和 ≥ 1000。
- 老存档：有 `card_36` 就一直有全册；没有 `card_37` 时计数如实显示（如 35 / 36），琴册里星轨那颗键是暗的，之后照常能得星轨，且不会再发一次全册。

### 2.2 证书快照 `AchievementEntry.cert?`（`ui/src/types/records.ts`）

```ts
cert?: { song_title?: string; score?: number; stars?: number }
```

- 结算发卡时写入**这一局**的曲名、分数、星数，之后不变。Rust 端按键存 `Value`，不用改、不用迁移，`schema_version` 不变。
- 补发、老卡、作品触发的卡没有 `cert`。老卡只显示真知道的：解锁日期，和由 `song_id` 查到的曲名。**不**拿现在的最高分冒充当时的分数。
- 软件里没有玩家名设置，这版也不加：「授予」和名字两行一起省略。
- 缺哪项就不画哪行，不留空标签。写死的示例旋律 `PRISM_SEQ`、固定的「演奏者」、琴册的示例日期全部去掉。

绘制层统一收 `CertView`（所有字段已本地化，缺的不传）：

```ts
interface CertView { locale: Locale; name: string; no?: string; date?: string; song?: string; score?: string }
```

### 2.3 存档失败不丢卡（修 v0.4.0 已有 bug）

现状：发卡时保存失败，卡只留在内存，之后的保存不会补写，重启就丢。
契约：本次会话里没存上的条目单独记着，之后**每一次** meta 保存（含 `play_ms`）都并进去，成功后才清掉。弹窗照样出现，并提示没存上。

## 3. 模型怎么进仓库和安装包

`tools/pack-badges.mjs` 用 meshopt 压缩，不减面、不动贴图和材质，宝石几何无损。

| 徽章 | 原 `.bin` | 压缩后 |
|---|---|---|
| 心曲 | 9.93 MB | 4.57 MB |
| 千连 | 11.48 MB | 6.16 MB |
| 星轨 | 15.99 MB | 5.61 MB |
| 合计 | 37.40 MB | **16.34 MB**（其中 7.9 MB 是原样保留的贴图） |

- 同机位 5 个角度对比（`docs/qa/v050/models/`，`tools/compare-badges.mjs` 可复跑）：平均差 0.21–0.66 / 255，差值超过 8 的像素 0.14–0.42 %，肉眼看不出。
- 放 `ui/public/badges/*.bin`。`.bin` 只在设计目录自己的 `.gitignore` 里被忽略，这里不受影响（`git check-ignore` 已查）。后缀保持 `.bin`，避开本机对 `.glb` 的透明加密；文件头仍是 `glTF`。
- 不用 git LFS：共 16 MB，已定稿、基本不再变，直接提交最简单，克隆的人不用装东西。

## 4. 3D 加载与释放

- `three@0.170.0` 是正式依赖，跟设计稿同版本。只能通过动态 `import()` 进入，独立分包；**启动用的包里不得出现 three**（构建后用脚本查）。
- 同一时刻只有一个 3D 场景（弹窗 / 徽章 / 琴册），由 `sceneLease.ts` 保证：新场景申请时先关旧的。
- 关闭：停帧循环 → 释放几何、材质、贴图、环境图 → `renderer.dispose()` + `forceContextLoss()` → 摘掉 canvas 和监听。加载途中关闭也要释放。
- 加载失败、WebGL 不可用、`webglcontextlost`：换回现有 `CardView`，不黑屏。
- 收集册格子只放静态图（由 3D 模型离线渲染），点开才进 3D。

## 5. 弹窗契约

- 只在结算页出现后约 1.2 s 开始。弹奏中绝不弹。作品保存触发的卡等保存完、不在弹奏时用同一弹窗。启动补发仍是 toast。
- 卡在弹窗之前就已发放并保存；中途跳过、切歌、关结算页只取消动画，不丢卡。
- 排序：档位 → `order`。一次一张。
- 点击 / Esc / Enter / 空格：演出中 = 直接跳到落定；落定后 = 收下。开头 350 ms 忽略键盘，防弹琴余键误触；忽略 `repeat`。
- 弹窗用捕获阶段独占键盘；同一次 Esc 不得顺带关掉结算页，琴键不得响。
- 减弱动态效果：四档都直接落定，无粒子。
- 幻彩弹窗内是 3D 徽章；全册弹窗用同一套幻彩演出，主角用合着的琴册，若琴册模型拆不出来就用现有全册牌面。
- 原结算页的翻卡行 `NewCards` 由弹窗取代；收下后结算页留一行「这一局得到：…」文字。

## 6. 琴册契约

- 取最终版提交 `eb4f5c9`（含封底感谢文字、看背面按钮），不用再等。来源：brief「补充（12-22）」。
- 感谢文字是 Roger 定稿，中英文各三行，逐字照搬，不润色。
- 签名：接口留 `sign?: string`（图片地址），不传就空着、不留占位框；图坏了不影响册子。软件里只有一处常量，到时只换图。
- **封底待同步**（Master 12-22 通知）：Roger 改了封底字体（中文细宋体、英文 Cormorant 斜体）并给了签名图，正在 `design/album-3d` 上改，基线 `eb4f5c9`。`lang` / `sign` 接口不变；等 Master 发新提交号，只同步封底代码、子集字体和签名资源。交付前必须做完这一步。
- 样品里的成就名、「获得于」、证书只有中文，接入时补齐英文；成就名一律取 `CARD_DEFS`。
- Esc 依次：背面 → 翻回正面；开着 → 合上；合着 → 关闭琴册。
- `noteOn/noteOff` 接 `backend`，用当前钢琴音色；琴册打开时 App 的弹琴键盘和快捷键不响应；关闭、失焦时放掉所有按住的音。
- 新增「未得」状态：没有的卡对应琴键暗、不显示日期，按下仍出声。
- 样品里的获得日期、玩家名是演示值，换成真数据；没有就不画那行。固定文字走传入的字符串，中英文齐全。

## 7. 拆分与白名单

先 T0（Lead）→ A、C、D 并行（各自 worktree，白名单不重叠）→ B 总装 → E 版本与文案。

| 任务 | 执行 | 允许修改 |
|---|---|---|
| T0 契约 | Lead | `ui/src/types/{cards,records}.ts`、`ui/src/components/cards/sceneLease.ts` |
| A 规则与存档 | codex-impl | `ui/src/utils/cards.ts`、`ui/src/components/cards/cardFlow.ts`、`ui/src/components/cards/pendingAchievements.ts`（新）、`ui/tests/{cards,cardFlow,pendingAchievements}.test.ts`、`src-tauri/src/records.rs`（只加测试） |
| C 3D 徽章 | claude-dev | `ui/src/components/cards/badge3d/**`（新）、`ui/public/badges/**`（只加静态图）、`tools/{render-badge-stills,check-badge3d}.mjs`、`ui/dev/badge3d.html` |
| D 3D 琴册 | claude-dev | `ui/src/components/cards/album3d/**`（新）、`tools/check-album3d.mjs`、`ui/dev/album3d.html` |
| B 弹窗与总装 | claude-dev | `ui/src/components/cards/**`（不含 A 已定的规则）、`ui/src/App.tsx`、`ui/src/components/ResultCard.tsx`、`ui/src/i18n/index.ts`、`ui/src/styles/studio.css`、`ui/vite.config.ts`、`tools/{e2e-v050,check-bundle}.mjs` |
| E 版本与文案 | Lead / claude-dev | `tools/version.py` 管的 9 处、`CHANGELOG.md`、README、i18n 文案 |

T0 之后到 B 完成之前，整个前端的类型检查会因旧字段 `no` 报错；A、C、D 只对自己的文件负责，B 收口时必须全绿。

审查：A 由 claude-review，B / C / D 由 codex-review，端到端由 codex-qa。同一任务第 2 次被打回就停下报 Master。

## 8. 验收清单（执行和审查共用）

1. 五种老存档（35 张 + 全册 / 有全册 / 无全册 / 缺字段 / 空）：不丢卡、不报错、星轨状态对。
2. 星轨：9 首不给，10 首给，同一首 10 次不给。
3. 多张同时解锁按铜 → 银 → 金 → 幻彩、星轨先于全册；中途跳过、切歌、关结算页都不丢卡。
4. 启动补发只有 toast。四档弹窗在弹奏中都不出现。
5. 点击 / Esc / Enter / 空格都能收下，收下后结算页按钮可用，同一次按键不关结算页、不出琴音。
6. 幻彩演出可跳过；减弱动态效果下四档都正常。
7. 中英文都正常（含琴册的成就名、「获得于」、证书、封底）；徽章背面是真数据，缺的行不显示，搜不到示例值。封底文字与定稿逐字一致；没传签名时右下空着，换一张测试图能显示。
8. 存档文件损坏：有提示、不崩、原文件有备份。只读 / 读不了：有提示、不崩、原文件字节不变。保存失败后再成功：卡补写进去。
9. 3D 加载失败、上下文丢失：退回现有卡面，不黑屏。
10. 徽章、琴册、弹窗各开关 10 次：WebGL 上下文和内存不累积。
11. 启动包不含 three；安装包大小变化写明前后数字。
12. 类型检查、前端测试、Rust 测试、构建全过，附命令和结果。
13. 版本号 9 处一致为 0.5.0。
14. 真机走查、核显 ≥ 45 fps、音画观感：未验证，待 Roger 试。

## 9. 双方案合并记录

- **一致**：编号 / 排序 / 计数分开；老用户保留全册；meshopt、不用 LFS；懒加载 + 单独分包；`cert` 可选快照；不加玩家名设置。
- **采纳顾问**：全局单场景锁；上下文丢失回退；弹窗独占键盘 + 350 ms 防误触；切歌取消；修存档失败丢卡。
- **未采纳**：减面（不需要，且有改外观风险；其 4–8 MB 估计与实测 16.3 MB 不符）；老卡用现在的最高分顶替（不是当时的数据）；超过 10 MB 改走 LFS 或下载（定稿素材，不值得）。
- **Master 的决定均照做**，没有反驳项。
