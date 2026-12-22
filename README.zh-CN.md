<div align="center">
  <img src="assets/icon-256.png" alt="LaptopPiano 图标" width="96" height="96" />

  <h1>LaptopPiano 键盘钢琴</h1>

  <p>
    <strong>为笔记本键盘打造的音乐厅级桌面钢琴 —— 真实节奏瀑布流、顺手 8 键打字律动模式、智能合音、原曲多乐器乐队伴奏与离线 AI 音频扒谱。</strong>
  </p>

  <p>
    <a href="README.md">English</a> · <strong>简体中文</strong>
  </p>

  <p>
    <a href="https://github.com/Rogerhub212/LaptopPiano/releases/latest">
      <img src="https://img.shields.io/github/v/release/Rogerhub212/LaptopPiano?style=flat-square&color=d6a957" alt="Release" />
    </a>
    <a href="https://github.com/Rogerhub212/LaptopPiano/actions/workflows/ci.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/Rogerhub212/LaptopPiano/ci.yml?style=flat-square&label=CI" alt="CI Status" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-555?style=flat-square" alt="支持平台" />
    <img src="https://img.shields.io/badge/stack-Rust%20%2B%20Tauri%20v2%20%2B%20React-2a2e3a?style=flat-square" alt="技术栈" />
    <a href="LICENSE-MIT">
      <img src="https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-3b82f6?style=flat-square" alt="开源协议" />
    </a>
  </p>
</div>

---

## 为什么做 LaptopPiano？

市面上很多键盘钢琴弹起来像打字练习：松手瞬间声音干瘪切断、音位强行塞进键盘导致频繁跨排大跳、缺少真实节奏与和声层次。

**LaptopPiano** 基于 **Rust + Tauri v2 + HTML5 Canvas** 构建，致力于让普通笔记本键盘也能弹出音乐厅般的沉浸质感：

- **顺手 8 键律动模式（`A S D F` | `J K L ;`）**：双手自然搭在最熟悉的盲打基准排，系统按旋律起伏智能编排顺手键位，**每个键按下发出的都是原曲 100% 精准的 88 键原音**（完整保留黑键半音与转调），彻底告别满屏找键。
- **21 键入门 & 36 键原声琴键**：想练固定音位？一键切换至 **21 键纯白键**（`Q–U / A–J / Z–M`，支持 `K / L` 顺手跨八度双键位）或 **36 键原声**（`Shift + 白键` 弹黑键，按需高亮不干扰视线）。
- **和弦簇**：36 个音各占一个键，同一个和弦的音挨在一起，`G + H + J` 就是 C 大三和弦。黑键不用按 `Shift`，屏幕上的电脑键盘图会点亮接下来要按的键。
- **智能合音引擎（Smart Harmony）**：自动识别曲目调性，按下主旋律时以微琶音错峰柔和叠入协和三度/六度或温暖低八度，单手也能弹出双手合奏的丰满光泽；对无伴奏单旋律曲目自动生成柔和钢琴分解和弦衬底。
- **原曲乐队伴奏 / 纯钢琴伴奏一键切换**：内置精选 25 乐器 + 标准鼓组音源（`assets/band.sf2`），导入《春日影》等复杂多轨 MIDI 时自动按原轨乐器（弦乐、吉他、贝斯、鼓组）伴奏，也可一键切回纯净大钢琴伴奏。
- **音乐厅混响 + 空格延音踏板**：低延迟 `cpal` + RustySynth 音频引擎，内置立体声音乐厅混响 DSP、温暖软限幅器、可调自然尾音，以及标准 MIDI **CC 64 延音踏板**（按住 `Space`）与画布左缘 `PED` 踏板引导条。
- **100% 离线 AI 音频扒谱**：直接把 `.mp3` / `.wav` / `.flac` / `.ogg` / `.m4a` 拖进窗口，本机运行 Spotify **Basic Pitch** ONNX 模型转成可弹曲谱，内置置信度滤噪、八度/泛音鬼音抑制与自动 BPM 估算。
- **36 个成就 & 能弹的 3D 琴册**：铜、银、金卡加三枚可以转着看的幻彩徽章；集齐 36 张，就能打开一本 3D 琴册，琴键按下去会响。
- **中英文双语界面**：软件内一键实时切换 **简体中文 / English**。

---

## 下载与安装

前往 [**GitHub Releases**](https://github.com/Rogerhub212/LaptopPiano/releases/latest) 下载对应系统的安装包：

| 平台 | 安装包 | 说明 |
| :--- | :--- | :--- |
| **Windows (x64)** | `LaptopPiano_0.5.0_x64-setup.exe` | 标准 NSIS 安装向导，当前用户安装，无需管理员权限 |
| **macOS (通用版)** | `LaptopPiano_0.5.0_universal.dmg` | 原生支持 Apple Silicon (M 系列) 与 Intel，拖入「应用程序」即可 |

> **macOS 首次打开提示**：由于目前为自编译未公证版本，首次打开如遇系统拦截，请在「系统设置 → 隐私与安全性」中点击 **「仍要打开」** 即可正常使用。

---

## 钢琴音色

在侧栏的「钢琴音色」里可以切换已安装的钢琴。**Plus** 随程序安装。想用 **Pro** 或 **Ultra**，点对应的「下载」即可。一次可以下载一档，下载时能继续弹琴。取消、断网或重启程序后，再点同一档的下载按钮就能续传。

| 音色 | 下载大小 | 录音来源与许可 |
| :--- | :--- | :--- |
| Plus | 已内置 | 雅马哈 Disklavier Pro，Zenph Studios 为 OLPC 录制，Roberto 为 [FreePats YDP Grand Piano](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) 制作音色库 · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Pro | 约 400 MB | 雅马哈 C5，Alexander Holm 录制的 [Salamander Grand Piano](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Ultra | 约 380 MB | 施坦威 D，Dan Trueman 带领的普林斯顿大学 [bitKlavier Grand](https://doi.org/10.34770/r75s-9j74) 团队录制 · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

下载完成后，程序会校验文件、安装并切换到新音色。如果你在下载期间手动换了音色，程序会保留你的选择。安装后可以离线使用。

LaptopPiano 缩短了三档采样的尾音，对 Pro 和 Ultra 做了力度层筛选和高频提亮，并调整了 Ultra 的立体声混音。详见[采样处理与署名](assets/README.md)。

---

## 键位模式与操作说明

| 模式 | 按键 | 适用场景 |
| :--- | :--- | :--- |
| **顺手 8 键** *（默认）* | 左手 `A S D F` · 右手 `J K L ;` | 零跨排大跳，顺应打字肌肉记忆，100% 原曲 88 键音高 |
| **21 键入门** | 高音 `Q–U` · 中音 `A–J` · 低音 `Z–M`（`K / L` 顺手衔接） | 学习三八度固定简谱音位，自动移调至最少黑键调性 |
| **36 键原声** | 白键 + `Shift` 触发黑键 | 完整三八度半音阶，零黑键吸附损耗 |
| **和弦簇** | 低音 `A Z Q X S W C D E F V R` · 中音 `G B T N H Y M J U K , I` · 高音 `L . O / ; P - ' [ ] = \`（每组从 C 到 B 逐个半音） | 一只手在一小片键上弹和弦，黑键不用 `Shift` |

**常用快捷键**
- **按住 `Space`**：踩下延音踏板（`CC 64`），可跟随画布最左缘金色 `PED` 引导条在每小节末轻抬换踏板
- **`F5`**：重新开始当前曲目
- **拖拽导入**：将 `.mid` / `.midi` 或音频文件（`.mp3`、`.wav`、`.flac`、`.m4a`、`.ogg`、`.aac`）直接拖进窗口即可导入

---

## 项目架构

```mermaid
flowchart LR
    UI["ui/ (React 19 + TypeScript + 60fps Canvas)"]
    Tauri["src-tauri/ (Tauri v2 IPC + cpal + RustySynth + 音乐厅混响)"]
    Mapper["crates/mapper (时间轴 / 调性分析 / 智能合音 / 8 键律动求解)"]
    Transcribe["crates/transcribe (Basic Pitch ONNX 离线扒谱 + 泛音过滤 + BPM 估算)"]

    UI <--> Tauri
    Tauri --> Mapper
    Tauri --> Transcribe
```

| 目录 | 职责说明 |
| :--- | :--- |
| [`crates/mapper`](crates/mapper) | 纯 Rust 乐理与编排核心：MIDI 全量解析（速度表、力度、GM 乐器、鼓组、`CC 64` 踏板）、调性识别、主旋律/伴奏分离、智能合音与 8 键律动求解 |
| [`crates/transcribe`](crates/transcribe) | 离线音频转 MIDI 管线：`symphonia` 解码 + `tract-onnx` 运行 Basic Pitch 模型、置信度与泛音鬼音过滤、自相关 BPM 估算 |
| [`src-tauri`](src-tauri) | Tauri v2 桌面端外壳、低延迟 `cpal` 音频线程、多通道 SoundFont 合成器、立体声音乐厅混响、软限幅器、节拍器与本地曲库存储 |
| [`ui`](ui) | Vite + React + TypeScript 工作室前端：零重排 60fps Canvas 瀑布流、象牙/黑曜石拟物琴键与中英文双语切换 |

---

## 自定义音色库（SoundFont）

程序内置了一套从 [GeneralUser GS](assets/README.md) 精选裁切的 25 乐器 + 标准鼓组音色库（`assets/band.sf2`）。如需更换自定义 `.sf2` 音色库：
- 将音色文件命名为 `piano.sf2` 放在程序同级目录，**或**
- 设置环境变量 `LAPTOPPIANO_SF2` 指向你的 `.sf2` 文件路径。

---

## 从源码构建

### 环境要求
- [Rust](https://rustup.rs/)（stable，1.85+）
- [Node.js](https://nodejs.org/)（20+）与 [pnpm](https://pnpm.io/)（10+）
- 对应平台的 Tauri v2 编译环境（Windows 需 MSVC Build Tools 与 WebView2；macOS 需 Xcode Command Line Tools）

### 常用命令

```bash
# 运行 Rust 单元测试与端到端测试
cargo test -p laptoppiano-mapper -p laptoppiano-transcribe

# 安装前端依赖
pnpm --dir ui install

# 开发模式运行（前端热更新 + Rust 后端）
pnpm dlx @tauri-apps/cli@2 dev

# 构建正式版安装包（Windows 生成 NSIS setup.exe，macOS 生成 .dmg）
pnpm dlx @tauri-apps/cli@2 build
```

---

## 致谢

- [GeneralUser GS](https://schristiancollins.com/generaluser.php)（S. Christian Collins）— 高品质 SoundFont 采样音色
- [Basic Pitch](https://github.com/spotify/basic-pitch)（Spotify，Apache-2.0）— 轻量级离线音频转 MIDI 模型
- [Tauri](https://tauri.app/)、[RustySynth](https://github.com/sinshu/rustysynth)、[cpal](https://github.com/RustAudio/cpal)、[tract](https://github.com/sonos/tract)、[Symphonia](https://github.com/pdeljanov/Symphonia)

## 开源协议

本项目采用 [**MIT**](LICENSE-MIT) 或 [**Apache-2.0**](LICENSE-APACHE) 双许可协议。
