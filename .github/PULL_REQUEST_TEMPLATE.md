## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Audio / DSP / MIDI improvement
- [ ] UI / UX / i18n improvement
- [ ] Documentation / Chore

## Checklist

- [ ] `cargo fmt --all --check` passes
- [ ] `cargo clippy -p laptoppiano-mapper -p laptoppiano-transcribe --all-targets -- -D warnings` passes
- [ ] `cargo test -p laptoppiano-mapper -p laptoppiano-transcribe` passes
- [ ] `pnpm --dir ui build` passes
- [ ] `cargo check --manifest-path src-tauri/Cargo.toml` passes
