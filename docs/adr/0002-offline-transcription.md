# ADR 0002：本地扒谱用 Basic Pitch + tract，不用 Demucs

日期：2026-11-01

## 决定

- 音频转 MIDI 用 Spotify 的 Basic Pitch 模型（`nmp.onnx`，230 KB，Apache-2.0），编进程序里。
- 推理用 tract（纯 Rust 的 ONNX 运行时，MIT/Apache），不依赖 Python 或 onnxruntime 动态库。
- 解码音频用 symphonia（mp3/wav/flac/ogg/m4a，MPL-2.0：按文件生效的弱 copyleft，我们不修改它的源码，所以不影响本项目以后开源或闭源）。
- 重采样自己写了一个加窗 sinc 滤波器，不再多引入依赖。
- 音符解码逐行移植了 Basic Pitch 的 `output_to_notes_polyphonic`（默认参数）。在一段 21 秒的钢琴录音上，和官方 Python 版（onnxruntime）输出的音符列表完全一致。

## 没做的

- 不做 Demucs 音轨分离：模型约 80 MB 以上，又需要 PyTorch，违背"单个安装包、不用装 Python"。Basic Pitch 对整首混音也能抓到主旋律，加上"只弹旋律"会取最高音，效果够用。以后如果需要，可以把分离作为可选的下载组件。
- 不做弯音（pitch bend）：键盘只能弹白键，用不上。
