# 任务 E：界面——6/8 键切换、键位提示、改键、存设置

契约以 `PLAN.md` 第 7.1、7.2、7.6 节为准。

- 白名单见 PLAN 7.5 表里的 E 行；后端的 `ui/src/api/backend.ts` 不改，`backendLayoutMode` 在 `keyboard.ts` 里改。
- 做什么：
  - `flowKeyCount` 设置（默认 6），存 `laptoppiano_flow_count`。
  - 6 键默认是 `a s d j k l`（2026-12-21 起；原为 `s d f j k l`，存着旧默认的读出来按新默认），存 `laptoppiano_flow_keys6`。
  - 8 键继续用旧键 `laptoppiano_flow_keys`，原样读写，不要改它的格式。
  - 坏值回到默认，不报错。
  - `backendLayoutMode(layout, count)` 返回 `'flow6'` 或 `'flow8'`；切换 6/8 键要重新加载当前曲目。
  - 键位提示、PianoDeck 底部键帽、瀑布流道数都按 6 或 8 画（6 键时左 3 道、右 3 道）。
  - 自由弹（`flowFreePitch`）在 6 键下取音阶的前 6 个音级。
  - 网页模式的假数据里，`flow_lane` 缺失或越界时，夹到合法范围内。
  - 按钮和设置里的文字改成「顺手 6 键 / 顺手 8 键」（中英两套），8 键注明「含小指」。
- 测试：新建 `ui/tests/flowKeys.test.ts`，覆盖：
  - 读设置：缺失、坏值、旧的 8 键数组保留不动；
  - `backendLayoutMode`；
  - 越界 lane 被夹到合法范围；
  - 6 键下的 `flowFreePitch`。
  需要的话，把读写设置的函数抽成纯函数，放在 `keyboard.ts`。
- 自测命令：`node --test ui/tests/*.test.ts`；`pnpm --dir ui build`。可以用网页预览（`pnpm --dir ui dev`）配 playwright 截图，看 6 道瀑布流和键位提示，截图放 `docs/qa/e/`。
