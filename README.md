<div align="center">
  <img src="assets/icon-256.png" alt="LaptopPiano Icon" width="96" height="96" />

  <h1>LaptopPiano</h1>

  <p>
    <strong>A concert-grade desktop piano for your laptop keyboard — with real rhythm waterfalls, ergonomic 8-key Flow mode, Smart Harmony, full-band MIDI accompaniment, and offline AI audio transcription.</strong>
  </p>

  <p>
    <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
  </p>

  <p>
    <a href="https://github.com/Rogerhub212/LaptopPiano/releases/latest">
      <img src="https://img.shields.io/github/v/release/Rogerhub212/LaptopPiano?style=flat-square&color=d6a957" alt="Release" />
    </a>
    <a href="https://github.com/Rogerhub212/LaptopPiano/actions/workflows/ci.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/Rogerhub212/LaptopPiano/ci.yml?style=flat-square&label=CI" alt="CI Status" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-555?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/stack-Rust%20%2B%20Tauri%20v2%20%2B%20React-2a2e3a?style=flat-square" alt="Tech Stack" />
    <a href="LICENSE-MIT">
      <img src="https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-3b82f6?style=flat-square" alt="License" />
    </a>
  </p>
</div>

---

## Why LaptopPiano?

Most laptop piano apps feel like typing tests: flat sounds that cut off the instant you lift a finger, cramped key layouts that force awkward jumps across the keyboard, and zero sense of musical rhythm.

**LaptopPiano** is engineered from the ground up in **Rust + Tauri v2 + HTML5 Canvas** to feel like a real studio instrument:

- **Ergonomic 8-Key Flow Mode (`A S D F` | `J K L ;`)** — Keep your hands naturally on the typing home row. A contour-aware solver maps any melody onto 8 smooth ivory lanes while playing **100% authentic 88-key pitches** (preserving every sharp, flat, and modulation).
- **21-Key Beginner & 36-Key Authentic Piano Modes** — Prefer fixed-pitch piano layouts? Switch in one click between **21 white keys** (`Q–U / A–J / Z–M`, with ergonomic `K / L` overlap) and **36 chromatic keys** (`Shift + white key`, with progressive disclosure for unused black keys).
- **Chord Cluster Mode** — All 36 notes on single keys, arranged so the notes of a chord sit next to each other: `G + H + J` is C major. No `Shift` for black keys, and an on-screen keyboard map lights up the keys to press next.
- **Smart Harmony Engine** — Automatically detects the song's key and layers soft, clash-free diatonic harmonies (3rds/6ths or concert octaves) with subtle human roll timing, plus automatic broken-chord accompaniment for solo melodies.
- **Full-Band MIDI & Solo Piano Accompaniment** — Ships with a curated 25-instrument General MIDI + drum kit SoundFont (`assets/band.sf2`). Play the melody on a concert grand while strings, guitars, bass, and drums follow the original MIDI — or toggle **Solo Piano** in one click.
- **Concert Hall Audio & Sustain Pedal** — Low-latency `cpal` + RustySynth engine with a custom stereo Schroeder hall reverb, warm soft-knee limiter, adjustable natural release tail, and real MIDI **CC 64 Sustain Pedal** (`Spacebar`) with visual left-edge `PED` guidance.
- **100% Offline AI Audio-to-MIDI Transcription** — Drag and drop any `.mp3`, `.wav`, `.flac`, `.ogg`, or `.m4a` file. Powered locally by Spotify's **Basic Pitch** ONNX model (`tract-onnx`) with confidence filtering, harmonic overtone suppression, and automatic BPM estimation.
- **36 Achievements & a Playable 3D Album** — Earn bronze, silver and gold cards, plus three prism badges you can turn in 3D. Collect all 36 to open a piano album with keys you can play.
- **Bilingual Studio UI** — Native **English** & **简体中文** interface switchable with one click.

---

## Download & Install

Grab the latest prebuilt installer from [**GitHub Releases**](https://github.com/Rogerhub212/LaptopPiano/releases/latest):

| Platform | Package | Notes |
| :--- | :--- | :--- |
| **Windows (x64)** | `LaptopPiano_0.5.0_x64-setup.exe` | Standard NSIS installer, per-user install, no admin required |
| **macOS (Universal)** | `LaptopPiano_0.5.0_universal.dmg` | Native Apple Silicon (M1–M4) & Intel; drag into Applications |

> **macOS First Launch**: Builds are currently unsigned. If macOS Gatekeeper blocks the first launch, open **System Settings → Privacy & Security** and click **Open Anyway**.

---

## Piano sounds

Open **Piano Sound** in the sidebar to switch between installed pianos. **Plus** comes with the app. Click **Pro** or **Ultra** (marked **Get**) to download one at a time. You can keep playing while the download runs. After a cancellation, lost connection or restart, click the same piano again to resume.

| Piano | Download | Recording and license |
| :--- | :--- | :--- |
| Plus | Built in | Yamaha Disklavier Pro recorded by Zenph Studios for OLPC, adapted by Roberto for [FreePats YDP Grand Piano](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Pro | About 400 MB | Yamaha C5 recorded by Alexander Holm for [Salamander Grand Piano](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Ultra | About 380 MB | Steinway D recorded by Princeton University's [bitKlavier Grand](https://doi.org/10.34770/r75s-9j74) team led by Dan Trueman · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

LaptopPiano checks the file before installing it and switches to the new piano unless you chose another one during the download. Installed pianos work offline. We shortened the sample tails for all three pianos, selected velocity layers and adjusted the treble for Pro and Ultra, and adjusted Ultra's stereo mix. See [sample processing and credits](assets/README.md) for details.

---

## Keyboard Modes & Controls

| Mode | Keys | Best For |
| :--- | :--- | :--- |
| **Flow 8-Key** *(default)* | Left: `A S D F` · Right: `J K L ;` | Zero awkward jumps, typing muscle memory, 100% authentic 88-key sound |
| **21-Key Beginner** | High: `Q–U` · Mid: `A–J` · Low: `Z–M` (`K / L` bridge) | Learning 3-octave diatonic positions with auto-transposition |
| **36-Key Authentic** | White keys + `Shift` for sharps/flats | Full chromatic 3-octave keyboard with zero note snapping |
| **Chord Cluster** | Low: `A Z Q X S W C D E F V R` · Mid: `G B T N H Y M J U K , I` · High: `L . O / ; P - ' [ ] = \` (each from C up to B by semitone) | Playing chords with one hand in one spot, black keys without `Shift` |

**Global Shortcuts**
- **`Space`** (hold): Sustain Pedal (`CC 64`), guided by the left-edge `PED` ribbon
- **`F5`**: Restart current piece
- **Drag & Drop**: Drop any `.mid` / `.midi` or audio file (`.mp3`, `.wav`, `.flac`, `.m4a`, `.ogg`, `.aac`) anywhere on the window

---

## Architecture

```mermaid
flowchart LR
    UI["ui/ (React 19 + TypeScript + 60fps Canvas)"]
    Tauri["src-tauri/ (Tauri v2 IPC + cpal + RustySynth + Hall Reverb)"]
    Mapper["crates/mapper (Timeline, Key Detection, Smart Harmony, Flow Solver)"]
    Transcribe["crates/transcribe (Basic Pitch ONNX + Overtones Filter + BPM)"]

    UI <--> Tauri
    Tauri --> Mapper
    Tauri --> Transcribe
```

| Directory | Responsibility |
| :--- | :--- |
| [`crates/mapper`](crates/mapper) | Pure Rust music engine: MIDI parsing (tempo map, velocity, GM programs, drums, `CC 64` pedal), key detection, melody/accompaniment separation, Smart Harmony, and 8-key Flow lane solver |
| [`crates/transcribe`](crates/transcribe) | Fully offline audio-to-MIDI pipeline using `symphonia` + `tract-onnx` (Basic Pitch), amplitude/harmonic ghost filtering, and autocorrelation BPM estimation |
| [`src-tauri`](src-tauri) | Tauri v2 desktop shell, low-latency `cpal` audio thread, multi-channel SoundFont synth, stereo concert-hall reverb, soft limiter, metronome, and local library persistence |
| [`ui`](ui) | Vite + React + TypeScript studio frontend with zero-reflow 60fps Canvas waterfall, ivory/ebony piano deck, and EN/ZH i18n |

---

## Custom SoundFonts

LaptopPiano embeds a curated 25-instrument + drum kit SoundFont (`assets/band.sf2`, subset from [GeneralUser GS](assets/README.md)). To use your own `.sf2` SoundFont:
- Place a `piano.sf2` file next to the executable, **or**
- Set the `LAPTOPPIANO_SF2` environment variable to your `.sf2` path.

---

## Building from Source

### Prerequisites
- [Rust](https://rustup.rs/) (stable, 1.85+)
- [Node.js](https://nodejs.org/) (20+) & [pnpm](https://pnpm.io/) (10+)
- Platform Tauri v2 prerequisites (Windows: WebView2 + MSVC Build Tools; macOS: Xcode Command Line Tools)

### Commands

```bash
# Run Rust unit & integration tests
cargo test -p laptoppiano-mapper -p laptoppiano-transcribe

# Install frontend dependencies
pnpm --dir ui install

# Run in development mode (hot-reload UI + Rust backend)
pnpm dlx @tauri-apps/cli@2 dev

# Build production installer (NSIS on Windows, DMG on macOS)
pnpm dlx @tauri-apps/cli@2 build
```

---

## Acknowledgments

- [GeneralUser GS](https://schristiancollins.com/generaluser.php) by S. Christian Collins — SoundFont samples
- [Basic Pitch](https://github.com/spotify/basic-pitch) by Spotify (Apache-2.0) — offline audio-to-MIDI neural model
- [Tauri](https://tauri.app/), [RustySynth](https://github.com/sinshu/rustysynth), [cpal](https://github.com/RustAudio/cpal), [tract](https://github.com/sonos/tract), and [Symphonia](https://github.com/pdeljanov/Symphonia)

## License

Dual-licensed under either [**MIT**](LICENSE-MIT) or [**Apache-2.0**](LICENSE-APACHE), at your option.
