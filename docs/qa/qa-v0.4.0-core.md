# LaptopPiano v0.4.0 core 第二轮网页验收报告

验收时间：2026-12-20（网页预览 `http://127.0.0.1:5199`，未启动 Tauri）  
脚本与素材：`docs/qa/run-qa2.mjs`、`docs/qa/fixtures/short8.mid`、`docs/qa/fixtures/short3.mid`

## 工程验证

| 项目 | 结果 | 实跑证据 |
|---|---|---|
| T1 单元测试 | 通过 | `pnpm.cmd --dir ui exec node --test tests/*.test.ts`：137 passed / 0 failed |
| UI 构建 | 通过 | `pnpm.cmd --dir ui build`：`tsc --noEmit && vite build` 成功 |
| Rust/Tauri | 未验证 | 本轮明确不启动 Tauri |

## 网页验收

| 项目 | 结果 | 实测证据 |
|---|---|---|
| V1 整首结算卡 | 通过 | 完成整首；结算卡出现 3 星位、4 段、`First full run`、`Best 0`；`final2/v1-result.png` |
| V2 详情/48 格时间轴 | 通过 | `Details` 展示 48 个 `Practice from ...` 格，可点格开始；`final2/v2-details-48-buckets.png` |
| V3 只练第 N 段 | 未验证 | 看到入口，未完整弹完该段 |
| V4 再弹一次 play_count 增加 | 未验证 | 本轮只完成一轮结算 |
| V5 跟随模式慢速通过 | 未验证 | 未完成整首 Follow + 降速弹奏 |
| V6 导入 MIDI/同样结算 | 未验证 | 已生成两个 MIDI；网页点击导入提示 `MIDI import requires the desktop app (Tauri)` |
| F1 命中出光/按错无字 | 部分通过 | 键位标签与键盘事件可用；未单独留存错误键提示截图 |
| F2 连击 50 | 未验证 | 未跑足够长的真实高命中曲目 |
| F3 踏板余晖 | 未验证 | 本轮未复核第一轮截图 |
| E1 坏 records | 通过 | 写入 `{bad` 后刷新，生成 `laptoppiano_records_v1_corrupt_<ts>`，主键重建并出现旧记录提示 |
| E2 中途拖进度 | 未验证 | 未完成拖动后整段结算 |
| E3 原曲试听不结算 | 未验证 | 未完成独立试听流程 |
| E4 short3 | 未验证 | fixture 已生成，但网页模式不能导入 MIDI |
| R1 刷新持久化 | 部分通过 | `localStorage` 保留 records 与 `locale=en`；未完成高分后故意低分比较 |
| R2 重复弹奏进度 | 未验证 | 未完成两遍对比 |
| R3 中英切换 | 通过 | 点击 `EN` 后整页按钮/文案变英文；`final2/r3-en.png` |
| T1 回归测试 | 通过 | 137 passed / 0 failed |

## 证据

- `final2/r3-en.png`：英文界面全页截图。
- `final2/v1-result.png`：整首结算卡截图。
- `final2/v2-details-48-buckets.png`：详情页 48 格时间轴截图。
- `run-qa2.mjs`：生成 `short8.mid`（8 音）与 `short3.mid`（3 音）。

结论：不通过（未验证项：V3、V4、V5、V6、F2、F3、E2、E3、E4、R2；R1/F1 部分通过；Rust/Tauri 未验证）
