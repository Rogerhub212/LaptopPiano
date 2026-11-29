# task-2 小幅 UI 优化（egui）

工作目录：`C:/Users/Administrator/Documents/ChatGPT/LaptopPiano/.worktrees/task-2`（分支 `task-2-ui`，基于已合入 task-1 的 main）。先读 `docs/PLAN.md`（契约、白名单、验收清单、工具链），再读 `~/.claude/skills/ui-design-ref/SKILL.md` 第 2、5 节。

## 要做（只改外观和视觉反馈，不改行为、快捷键、数据格式）

1. **令牌唯一来源**：所有颜色、圆角、间距、动效时长都在 `crates/app/src/theme.rs`，`app.rs` / `view.rs` 不写死颜色。
2. **跟随系统亮暗**：用 egui 的系统主题（`ThemePreference::System`，亮暗两套 `Visuals` 都配好）。
   - 中性黑白灰底 + **一种强调色**（保留现在的琥珀色当"该按的键"）。现在"按住的键"用蓝色是第二种强调色：改成中性深色（亮主题）/ 中性浅色（暗主题）或强调色的深一档，选一个并在报告里写理由。"下一个"描边用强调色低透明度。
   - 浅底深色工具：亮主题下主界面浅色；浮在上面的「自定义键位」窗口、下拉菜单、提示气泡用深色（文字对比 ≥ 4.5:1）。暗主题下主界面深色，浮动元素比底色亮一档。
   - 错误文字在两种主题下对比度 ≥ 4.5:1。
3. **按键像实物**：屏幕键盘上被按住的键缩到 0.97，按下 120ms、松开 240ms 回到 1.0，可被打断（用 `ctx.animate_value_with_time` 之类按目标值插值，不播固定动画）。
4. **按错左右抖动**：按了不在当前步骤里的音键（`Practice::press` 返回 false 且该键不在当前步骤），当前提示块左右抖动一次：0.45s，`translateX` 0 → -3 → 3 → -2 → 3 → -2 → 0 px（关键帧 0/15/25/45/65/85/100%）。只是视觉，不改进度逻辑。
5. **减少动态效果**：Windows 上读系统「显示动画」设置（`SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION)`），关掉时第 3、4 条直接跳到终态。只能用已在 `Cargo.lock` 里的 crate（例如 `windows-sys`，看锁文件里有哪个版本和 feature）；加不了就退回"不降级"并写进 `docs/PENDING.md`。非 Windows 默认开动画。
6. **task-1 审查遗留**（codex-review 建议）：`view.rs` 里两处 `Color32::from_black_alpha(200/190)` 和绘制尺寸系数收进 `theme.rs`；`storage.rs` 旧版 state.json 测试再补一份含 21 个键名且改过键的样本，断言 `Keymap::from_names` 恢复出自定义键位（可放 `keymap.rs` 测试）。
7. 不加粒子、发光、渐变、弹跳缓动。不改布局结构（顶栏 / 左曲库 / 中间提示 / 下键盘不变），间距统一成 4 的倍数即可。

## 截图（前后对比）

- 写 `tools/screenshot.ps1`：参数为 exe 路径和输出 png；**先把 `$env:APPDATA` 设成一个新建的临时目录**（绝不能写 Roger 真实曲库），启动 exe，等窗口出现约 3 秒，用 .NET `System.Drawing` 按窗口矩形截图，然后关掉进程。
- before：Lead 已把改前的 exe 复制到 `BEFORE_EXE`（见派单消息），用它截 → `docs/ui-shots/before.png`。
- after：改完后 → `docs/ui-shots/after-<当前系统主题>.png`。另一种主题若无法切系统设置，就写明"未截"，不要为截图加隐藏开关。
- 截图前后都看一遍图片本身，确认中文正常、没有元素重叠。

## 验收

`docs/PLAN.md` 验收清单 1–10 全部，命令一次一条，cargo 全用 `+1.98.0-x86_64-pc-windows-msvc`，设 `CARGO_TARGET_DIR=C:/Users/Administrator/Documents/ChatGPT/LaptopPiano/target`。第 7 条用临时 APPDATA 实际启动走一遍（能做多少做多少，做不到的写明）。

## 交付

- 分 2–3 个 commit（主题令牌与亮暗 / 按压与抖动与减少动态 / 截图脚本与截图），末尾带 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。
- 本文件末尾追加「结果」：commit hash、验收命令与结果、截图路径、取舍理由。
- 疑问写 `docs/PENDING.md` 继续，不提问。不推送、不 merge、不派子会话、不做对外动作。命令一次只跑一条，不用分号串。
- 做完在最后一条输出写 5 行内摘要。
