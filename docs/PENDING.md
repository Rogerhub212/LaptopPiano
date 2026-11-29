# PENDING（等 Roger 看，不影响进度）

1. **本机默认 Rust 工具链编不过**：默认是 `1.98.0-x86_64-pc-windows-gnu`，缺 `dlltool.exe`，`cargo build` 直接失败；本次全部用已装的 msvc 工具链（`cargo +1.98.0-x86_64-pc-windows-msvc`）。建议 `rustup default 1.98.0-x86_64-pc-windows-msvc`（rustup 显示 Default host 本来就是 msvc）。没改，因为这是本机全局设置。
2. **Dissolve 组件用不上**：它只有 React / React Native / Web 版，LaptopPiano 是 egui 原生窗口；本次只借了它和 ui-moments 的参数（按压微缩、抖动关键帧）。要真用 Dissolve 得把界面换成 WebView，属于大改，没做。
