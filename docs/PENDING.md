# PENDING（等 Roger 看，不影响进度）

1. **本机默认 Rust 工具链编不过**：默认是 `1.98.0-x86_64-pc-windows-gnu`，缺 `dlltool.exe`，`cargo build` 直接失败；本次全部用已装的 msvc 工具链（`cargo +1.98.0-x86_64-pc-windows-msvc`）。建议 `rustup default 1.98.0-x86_64-pc-windows-msvc`（rustup 显示 Default host 本来就是 msvc）。没改，因为这是本机全局设置。
2. **Dissolve 组件用不上**：它只有 React / React Native / Web 版，LaptopPiano 是 egui 原生窗口；本次只借了它和 ui-moments 的参数（按压微缩、抖动关键帧）。要真用 Dissolve 得把界面换成 WebView，属于大改，没做。
3. **给 task-2：`view.rs` 里还有两处内联半透明黑**（`Color32::from_black_alpha(200)` 目标键上的简谱数字、`(190)` 键盘目标键上的简谱数字）没进 `theme.rs`，因为是“黑字的透明度变体”，task-1 只搬常量不改结构；task-2 做亮暗主题时建议一起收进令牌。
   - **已由 task-2 处理**：两处合并成一个令牌 `theme::Palette::on_target_soft`（黑 200 透明度；原 190 那处差别肉眼看不出，统一后少一个令牌），尺寸系数收进 `theme::size`。
4. **task-2：亮主题没截图**：本机系统是暗主题（`AppsUseLightTheme=0`），按要求不为截图加隐藏开关，`docs/ui-shots/after-light.png` 未截。亮主题的颜色对比度由 `theme.rs` 测试 `text_contrast_is_at_least_aa` 覆盖（错误字、提示字、工具文字都 ≥ 4.5:1）。Roger 切到亮主题后跑一次 `tools/screenshot.ps1` 即可补图。
5. **task-2：减少动态没用 windows-sys**：直接从 user32 声明 `SystemParametersInfoW`（`crates/app/src/anim.rs`，十来行），不加依赖、`Cargo.lock` 不变。只在 Windows 编译；其他系统默认开动画。没法在本机关掉「显示动画」实测（是全局系统设置），关掉后的“直接跳到终态”只靠代码路径保证（动画时长传 0、抖动不触发）。
6. **task-2：浮动工具的深色样式靠临时换 style**：egui 的窗口和提示气泡只认全局 style，所以「自定义键位」窗口和提示气泡在绘制时临时换成深色工具 style、画完换回（`theme::with_tool_style` / `theme::tooltip`），下拉菜单用 egui 自带的 `popup_style`。以后升级 egui 若出了按窗口设 style 的接口，可以换掉这层。
7. **task-2：低帧率下按压动画会变慢**（codex 第 2 轮建议，未改）：`anim.rs` 每帧步长有帧间隔上限，20 FPS 时完整按下 / 回弹约 200 / 400ms（60 FPS 时 133 / 250ms）。只影响低帧率时的手感，不影响行为；要改就按真实经过时间推进并单独处理空闲后的第一帧。
8. **QA 有 2 项没能独立实测**（`docs/qa/qa-2026-11-29.md`）：#7 用鼠标在曲库里点选一首歌、#9 在键位窗口改键后点「恢复默认」。QA 的模拟点击 / Tab 没打到 egui 控件，属于测试手段不够，不是复现了故障；开发会话的实跑记录（`docs/task-2-ui.md` 验收表第 7、9 行）和单测 `legacy_custom_keymap_is_restored` / `assign_swaps_duplicates` 都通过。Roger 有空手动点一下这两处即可确认。

## 2026-11-30 Roger 拍板（全按推荐）
- 1 默认工具链：本机已改为 `1.98.0-x86_64-pc-windows-msvc`（`rustup default` 已核实）。
- 2 Dissolve：不接入。
- 8 曲库点选、改键后恢复默认：Roger 自己真机试。
- 推送：已定推到私有仓库，由 Roger 运行推送脚本。其余条目维持现状。
