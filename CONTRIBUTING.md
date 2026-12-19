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
# Release metadata (Python 3.11+)
python tools/version.py check
python -B -m unittest discover -s tools -p test_version.py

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

## Releasing

1. On a release branch, run `python tools/version.py set X.Y.Z` with a new, higher version. Add `## [X.Y.Z] - YYYY-MM-DD` and the user-facing changes to `CHANGELOG.md`.
2. Run `python tools/version.py check --tag vX.Y.Z`. Include all updated files in a pull request to `main` and wait for checks and review before merging.
3. Tag the merged commit `vX.Y.Z` and push that tag. The release workflow uploads both installers to one draft and publishes it after both builds succeed. Manual runs are limited to `main`. If a build fails, rerun the failed jobs in the same run. A new run rejects an existing release or draft for that version.

## Project Layout

- `crates/mapper`: Pure music theory, MIDI parsing, timeline mapping, Smart Harmony, and Flow solver.
- `crates/transcribe`: Offline Basic Pitch ONNX audio-to-MIDI transcription.
- `src-tauri`: Tauri v2 desktop backend, `cpal` audio engine, reverb DSP, and library persistence.
- `ui`: React + TypeScript + Canvas frontend and i18n (`ui/src/i18n/`).

## License

By contributing, you agree that your contributions will be dual-licensed under MIT or Apache-2.0.
