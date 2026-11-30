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

## 结果

### Commit（分支 task-2-ui，未推送、未合并）

| Commit | 内容 |
|---|---|
| `d5c9119` | 主题令牌与亮暗：`theme.rs` 亮暗两套 `Palette` + `ThemePreference::System`；`view.rs` 半透明黑和尺寸系数收进 `theme::size`；浮动工具深色；21 键名旧键位测试 |
| `96c7446` | 按压与抖动与减少动态：新 `anim.rs`；按住缩 0.97（120ms 下 / 240ms 回，可打断）；按错抖动 0.45s；系统关「显示动画」时直接到终态 |
| 本文件所在 commit | 截图脚本 `tools/screenshot.ps1`、`docs/ui-shots/*`、本「结果」、`docs/PENDING.md` |

### 验收（PLAN.md 清单 1–10，均在本轮实跑，cargo 全用 `+1.98.0-x86_64-pc-windows-msvc`，`CARGO_TARGET_DIR` 指主仓库 target）

| # | 命令 / 做法 | 结果 |
|---|---|---|
| 1 | `cargo fmt --all -- --check` | 通过（exit 0） |
| 2 | `cargo clippy --workspace --all-targets -- -D warnings` | 通过，无警告 |
| 3 | `cargo test --workspace` | 37 个全过（app 14 / mapper 20 / transcribe 2 / end_to_end 1），基线 27 |
| 4 | `cargo build --workspace` | 通过 |
| 5 | `laptoppiano.exe --render-wav out.wav`（临时 APPDATA） | 1,866,356 字节，与基线相同 |
| 6 | 旧版 state.json 往返（原有测试） | 通过；另加 `legacy_custom_keymap_is_restored`（21 个键名、改过键） |
| 7 | 临时 APPDATA 实跑：点「两只老虎」→ A S D → Backspace → F5 → A S，截图；关掉再用同一 APPDATA 打开 | 停在第 3/32 步；重开后仍是第 3/32 步，state.json `position: 2`（`after-dark-walk.png`） |
| 8 | 错误字对比度：测试 `text_contrast_is_at_least_aa` + 打开坏 MIDI 截图 | 亮 `#b91c1c` / 暗 `#f87171` 都 ≥ 4.5:1；暗主题截图可读（`after-dark-error.png`） |
| 9 | 实跑：键位窗口把 do A 改成 K → state.json 存了 K；再点「恢复默认」→ keymap 变回 `[]`；同一 MIDI 打开两次 → 曲库只有一条 | 都对 |
| 10 | 每批单独 commit，无人名、无密钥 | 是 |

### 截图

- 改前：`docs/ui-shots/before.png`（BEFORE_EXE）
- 改后暗主题：`docs/ui-shots/after-dark.png`（A,S 后按住 D）、`after-dark-error.png`（坏 MIDI 的错误提示）、`after-dark-walk.png`（主流程）、`after-dark-keymap.png`（浮动键位窗口）
- 改后亮主题：**未截**（系统是暗主题，不加隐藏开关；见 PENDING 第 4 条）
- 每张都看过：中文正常，没有重叠。

### 取舍理由

- **按住的键用中性色，不用深琥珀**：深一档的琥珀已经用在和弦里“已按对的键”（`target_done`），再拿来表示“按住”会和它混；中性色（暗主题浅灰 `#d4d4d8`、亮主题深灰 `#3f3f46`）保证琥珀是唯一强调色，只代表“该按这个”。
- **两处半透明黑合成一个令牌**（`on_target_soft`，200）：190 和 200 肉眼分不出，少一个令牌。
- **减少动态不用 windows-sys**：直接声明 user32 的一个函数，不动 `Cargo.lock`。
- **浮动工具深色靠临时换 style**：egui 窗口和提示气泡只认全局 style，见 PENDING 第 6 条。
- 截图脚本用 `PrintWindow` 截窗口（被遮也能截），失败直接报错（审查后去掉了屏幕区域回退）；支持 `-Keys`（按键 / `+X` 按住 / `@x:y` 点击）、`-Open`（启动时打开文件）、`-AppData`（复用同一临时目录做“关掉再打开”）。

## 审查修复（codex-review 第 1 轮 CHANGES_REQUESTED → 修复）

- d5f1eda `tools/screenshot.ps1`：`-AppData` 只认脚本自建的 `%TEMP%\laptoppiano-shot-*`，真实 APPDATA 及其父/子目录一律拒绝；APPDATA 只传给子进程；PrintWindow 失败直接报错，不再退回屏幕区域截图。`-SelfTest` 14/14 PASS。
- bb90c99 `anim.rs`：按压缩放自己保存当前值，改目标时从当前比例接续（不再从 0.97 跳到 0.9825）；补连续性单测。
- a759551 `theme.rs`/`view.rs`：「弹完啦」与已按和弦键文字各有令牌，对比度测试 ≥4.5；`view.rs` 硬编码间距/字号收进 `theme.rs`。
- Lead 复验（修复工人途中撞 Claude Pro 5h 限额，余下验证由 Lead 跑）：`fmt --check` OK；`clippy -D warnings` OK；`test` 40 全过；`--render-wav` 1,866,356 字节（同基线）；重截 `docs/ui-shots/after-dark.png`（临时 APPDATA，A,S 后按住 D）已看图。

## 审查修复（第 2 轮 CHANGES_REQUESTED → Lead 直接修）

- 同一处（截图脚本的 APPDATA 隔离）第 2 次被打回，Lead 停下改根因：不再只看路径文字，`Find-Link` 检查 `-AppData` 目录本身及其下所有项，有联接 / 符号链接就拒绝。`-SelfTest` 加 2 例（目录本身是联接、目录里有联接），16/16 PASS，自测用的联接只指向临时目录，用后清掉。
- 被覆盖的坏 MIDI 截图补成 `docs/ui-shots/after-dark-error.png`，图注同步。
- 第 2 轮建议「20 FPS 下按压时长被帧间隔上限拉长」未改：只在低帧率时更慢，不影响行为，记入 PENDING。
