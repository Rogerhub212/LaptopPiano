# Contributing to LaptopPiano

Thank you for your interest in contributing to **LaptopPiano**!

## Development Setup

1. Install [Rust](https://rustup.rs/) (stable), [Node.js](https://nodejs.org/) (20+), and [pnpm](https://pnpm.io/) (10+).
2. Clone the repository and install frontend dependencies:
   ```bash
   git clone https://github.com/Rogerhub212/LaptopPiano.git
   cd LaptopPiano
   pnpm --dir ui install
   ```
3. Launch the desktop app in development mode:
   ```bash
   pnpm dlx @tauri-apps/cli@2 dev
   ```

## Before Opening a Pull Request

Please run all checks locally before submitting:

```bash
# Rust formatting & linting
cargo fmt --all --check
cargo clippy -p laptoppiano-mapper -p laptoppiano-transcribe --all-targets -- -D warnings

# Rust unit & end-to-end tests
cargo test -p laptoppiano-mapper -p laptoppiano-transcribe

# Frontend type-check & production build
pnpm --dir ui build

# Tauri backend check
cargo check --manifest-path src-tauri/Cargo.toml
```

## Project Layout

- `crates/mapper`: Pure music theory, MIDI parsing, timeline mapping, Smart Harmony, and Flow solver.
- `crates/transcribe`: Offline Basic Pitch ONNX audio-to-MIDI transcription.
- `src-tauri`: Tauri v2 desktop backend, `cpal` audio engine, reverb DSP, and library persistence.
- `ui`: React + TypeScript + Canvas frontend and i18n (`ui/src/i18n/`).

## License

By contributing, you agree that your contributions will be dual-licensed under MIT or Apache-2.0.
