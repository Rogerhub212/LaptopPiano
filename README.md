# LaptopPiano 键盘钢琴

用笔记本键盘弹钢琴。每个字母键固定对应一个音，按一个键响一个音。导入一首歌的 MIDI 后，屏幕只提示**下一个该按哪个键**，按对了就跳到下一个。不放歌、没有时间轴、不计分，快慢全由你自己决定。

## 键位

| 键盘行 | 按键 | 对应 |
|---|---|---|
| 上行 | Q W E R T Y U | 高音 do re mi fa sol la si |
| 中行 | A S D F G H J | 中音 do re mi fa sol la si |
| 下行 | Z X C V B N M | 低音 do re mi fa sol la si |

按的是物理键位，不受输入法影响（建议切到英文输入法）。`Backspace` 退一步，`F5` 重新开始。点顶部的「⌨ 键位」可以把任何一个音改到别的键上。

## 曲库

左边是曲库：内置 10 首公版曲（小星星、两只老虎、欢乐颂、致爱丽丝、新年好、生日快乐、铃儿响叮当、茉莉花、送别、卡农），下面是你导入的 MIDI。每首歌都会自动记住弹到了哪一步，下次打开接着弹。

曲库和设置保存在 `%APPDATA%\LaptopPiano\`（Mac 是 `~/Library/Application Support/LaptopPiano/`），导入的 MIDI 会复制一份进去。

## 安装

在 GitHub Release 下载 `LaptopPiano-x.y.z-setup.exe`，双击安装（只装给当前用户，不需要管理员权限），也可以下载 portable.zip 解压直接运行。安装后可以在 .mid 文件上右键「打开方式」选 LaptopPiano。打 `v*` tag 会自动构建 Release。

## 导入 MIDI 时发生了什么

`crates/mapper` 把 MIDI 变成一串按键：

1. **取音**：只弹旋律时，每个时刻取最高的音（被更高的长音盖住的伴奏音会跳过）；带和弦时保留同时开始的音，最多 3 个。
2. **移调**：整首歌移到半音最少的调。
3. **半音吸附**：剩下的半音归到相邻白键。
4. **八度挪移**：超出 3 个八度的音按八度挪进来。

可以直接把 `.mid` 文件拖进窗口。

## 没有曲谱的歌：扒谱

点「🎧 扒谱…」选一个 mp3 / wav / flac / ogg / m4a，或者直接把音频拖进窗口。程序在本机用 Spotify 的 Basic Pitch 模型把它转成音符（不联网），转好的歌会进曲库，标题后面带「（扒谱）」。一首 3 分钟的歌大约 20–40 秒。

单一乐器或清唱效果最好；整首带伴奏的流行歌也能抓到主旋律，但会有杂音符，可以用「只弹旋律」模式。细节见 `docs/adr/0002-offline-transcription.md`。

## 音色

程序自带一个钢琴采样音色（从 GeneralUser GS 里裁出的大钢琴，2 MB，见 `assets/README.md`）。想换别的音色，把 SoundFont 命名为 `piano.sf2` 放在程序旁边，或用环境变量 `LAPTOPPIANO_SF2` 指定路径。万一音色加载失败，会退回到内置的合成钢琴。

## 开发

```bash
cargo run -p laptoppiano          # 运行
cargo test --workspace            # 测试
cargo run -p laptoppiano -- --render-wav demo.wav   # 用当前音色把《小星星》渲染成 wav
```

- `crates/mapper`：纯逻辑（MIDI 解析、映射、跟弹进度），不依赖界面和音频。
- `crates/transcribe`：音频 → MIDI（symphonia 解码，Basic Pitch 模型 + tract 推理）。`cargo run --release -p laptoppiano-transcribe --example transcribe -- 歌.mp3 out.mid`
- `crates/app`：界面（egui/eframe）、发声（cpal + RustySynth / 内置合成器）、曲库。

依赖都是 MIT / Apache-2.0 / Unlicense 等宽松许可；音频解码库 symphonia 是 MPL-2.0（未修改，不影响本项目的许可）。
