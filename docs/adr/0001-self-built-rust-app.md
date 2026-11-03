# ADR 0001：自研 Rust 小应用，不 fork Neothesia

日期：2026-11-01

## 决定

用 Rust 自己写：egui/eframe 做界面，midly 解析 MIDI，cpal 输出音频，RustySynth（SoundFont）或内置合成器发声。

## 原因

- 产品只需要“按键即响 + 提示下一个键”，Neothesia 的下落音符、时间轴、播放器都用不上。
- Neothesia 是 GPL-3.0，选用的库都是宽松许可，以后开源或闭源都行。
- 映射逻辑放在独立的 `mapper` crate，可以单独测试，V2 的音频扒谱也只需产出 MIDI 交给它。
