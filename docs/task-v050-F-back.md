# v0.5.0 任务 F：琴册封底定稿同步

设计定稿：`design/album-3d` 的 `15aa967`，目录 `docs/design/achievement-cards/album3d/`。用 `git show 15aa967:<路径>` 读，改动看 `git diff eb4f5c9 15aa967`。软件现在接的是 `eb4f5c9`。

## 做什么
1. 把 `model.js` 的封底改动（`BACK_FONTS`、`loadFont`、封底排版、签名尺寸和位置）移植到 `album3d/model.ts`。数值逐个照搬，不自己调。封面、内页、琴键、灯光一律不动。
2. 5 个 woff2、`subset.py`、字体 README 放 `ui/src/components/cards/album3d/fonts/`；两份 OFL 许可证要能随安装包一起发出去（构建后 `ui/dist` 里找得到）。
3. `sign.png` 进软件，软件里唯一那处签名图常量指向它。收集册里的琴册和弹窗里的全册都要带上签名。
4. 加载失败：字体缺失、损坏、4 秒没载完 → 系统字体照画；签名缺失或损坏 → 右下空着。两种情况册子都照常打开。载字体途中关掉琴册，不留场景、不报未处理错误。
5. 断网：字体和签名都从软件自己的文件里取，不请求外部网址。

## 允许改的文件
- `ui/src/components/cards/album3d/**`、签名常量所在文件（只改那一处和必要的传参）、签名图和许可证的新文件
- `tools/check-album3d.mjs`、`ui/dev/album3d.html`、`docs/qa/v050/album3d/**`
- 如果某个现成断言写死了「没有签名」，可改 `tools/e2e-v050.mjs` 对应那一条

## 验收（写进 `tools/check-album3d.mjs`，总时长一分钟左右）
- 中英文封底各截一张，和 `15aa967` 的 `album3d/shots/back-zh.jpg`、`back-en.jpg` 同角度、同尺寸比，给出差异数字；差异大就查原因，不放宽标准。
- 封底文字与定稿逐字一致，5 个字体按语言真的用上（`document.fonts` 查得到）。
- 字体请求失败、签名请求失败各测一次：册子能打开、能翻开。
- 拦掉所有非本机请求后仍显示正常，且没有发出外部请求。
- 封面、内页和同步前同角度比，零差异。
- 原有各项（开关 10 次释放等）照常通过；至少改坏一处，确认新断言会报错。
- 另跑 `tsc --noEmit`、`node --test ui/tests/*.test.ts`、`pnpm --dir ui build`、`node tools/check-bundle.mjs`。

## 约束
- 只在自己的 worktree 里改；其他 worktree 只读。不弹窗口、不启动桌面版、不出声、不碰 `%APPDATA%\LaptopPiano2`。8735、8741、8742 端口不要关。
- 本机有透明加密，复制后的 woff2、png、txt 要核对和 git 里的字节一致（`git hash-object`）。
- 不推送、不开 PR、不做对外动作，不问 Roger。
- 单独提交，不带 `gen/schemas`。提交后用 `git log` 核对提交号再回报。
