# PENDING（等 Roger 看，不影响进度）

1. **本机默认 Rust 工具链编不过**：默认是 `1.98.0-x86_64-pc-windows-gnu`，缺 `dlltool.exe`，`cargo build` 直接失败；本次全部用已装的 msvc 工具链（`cargo +1.98.0-x86_64-pc-windows-msvc`）。建议 `rustup default 1.98.0-x86_64-pc-windows-msvc`（rustup 显示 Default host 本来就是 msvc）。没改，因为这是本机全局设置。
2. **Dissolve 组件用不上**：它只有 React / React Native / Web 版，LaptopPiano 是 egui 原生窗口；本次只借了它和 ui-moments 的参数（按压微缩、抖动关键帧）。要真用 Dissolve 得把界面换成 WebView，属于大改，没做。
3. **给 task-2：`view.rs` 里还有两处内联半透明黑**（`Color32::from_black_alpha(200)` 目标键上的简谱数字、`(190)` 键盘目标键上的简谱数字）没进 `theme.rs`，因为是“黑字的透明度变体”，task-1 只搬常量不改结构；task-2 做亮暗主题时建议一起收进令牌。
