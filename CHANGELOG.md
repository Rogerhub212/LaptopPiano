# Changelog

All notable changes to **LaptopPiano** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.2] - 2026-12-30

### Changed

- Bronze and silver achievement cards now wait in the corner until clicked (or confirmed with Enter / Space), showing their position in the batch and a "Show all" button when two or more remain.
- Added an achievement overview modal to inspect all bronze and silver cards earned in a run at once before continuing to any gold or prism cards.
- The result page now lists earned achievement cards immediately, keeping unrevealed gold and prism cards hidden as tier-only placeholders until their pop-up finishes.

## [0.5.1] - 2026-12-29

### Fixed

- Rapidly re-pressed Freestyle notes on the same key and channel now end at or before the next press so exported `.mid` files no longer drop notes.
- Post-run practice suggestions now count segments lit in earlier runs as lit, prioritizing segments that have never been lit yet.
- Queued achievement cards now respect the next card's delay and recent Freestyle playing after the previous card exits.

## [0.5.0] - 2026-12-22

### Added

- Achievement cards now arrive in a pop-up of their own after a run or a saved take, never while you are playing. Bronze and silver slide in at the corner; gold and prism take over the screen with a show you can skip.
- The three prism achievements (Heart Song, Thousand Run, Star Orbit) are 3D badges you can turn with the mouse, with a certificate on the back.
- New achievement No. 036, Star Orbit: flawless full-speed runs on 10 different songs.
- Collecting all 36 now gives you a 3D piano album. Open it from Card Album: each card is a key, and the keys play.

### Changed

- The Complete card has no number of its own any more and needs all 36 cards, Star Orbit included. If you already have it, you keep it.

### Fixed

- A card earned while the records file could not be saved is written with the next save that works, so it is no longer lost when you restart the app.

## [0.4.0] - 2026-12-21

### Added

- 6-key Flow layout is the new default: songs play on `A S D | J K L`, with a switch back to 8 keys. Your 8-key and 6-key key bindings are kept separately.
- A result page after each run: stars, segments, your best score and one suggestion for what to practise next. "Only practise segment N" starts that segment directly.
- Song records are saved locally and only ever move up. A damaged records file is backed up and the app keeps working.
- Playing feels more alive: keys light up on a hit, misses stay quiet, long combos pulse, and the pedal shows when it is held.
- Freestyle mode: play freely on the 36-key layout (switchable to 21), with split hands, transpose, octave shift, touch levels, a metronome and a note trail.
- Recording in Freestyle: a count-in, up to 30 minutes per take, and takes with fewer than 3 notes are dropped. Saved takes appear under My Takes, where you can play them back, practise them, rename, export as `.mid` or delete them.
- A 36-card achievement album (14 bronze, 11 silver, 8 gold, 3 prism), in numbered order with empty slots shown. A new card flips over on the result page. Cards you already earned with past records are granted once when you open the new version.

### Changed

- At narrow window sizes, secondary top bar buttons show only their icon, so the top bar stays inside the window.

## [0.3.1] - 2026-12-20

### Fixed

- Pressing `Space` while a song in the sidebar has focus works the sustain pedal again instead of reloading the song. Use `Enter` to pick a focused song.
- MIDI files longer than 30 minutes or with more than 200,000 notes are refused with a clear message, so a malformed or crafted file can no longer use up memory or freeze the app.

### Changed

- The built-in song Merry Christmas Mr. Lawrence, which is still under copyright, is replaced by the public-domain Minuet in G Major (Petzold, attributed to J. S. Bach).

## [0.3.0] - 2026-12-19

### Added

- Chord Cluster layout: 36 notes on single keys, with the notes of a chord next to each other (`G + H + J` plays C major) and no `Shift` for black keys. A computer keyboard map shows the next keys faintly, then solid once pressing them counts.

### Fixed

- Drum notes no longer need a key press in any layout. With auto accompaniment off, wait mode used to stop on them.
- Switching layouts while an 8-key slot waits for a new key cancels the change, so the next key press plays a note.
- The top bar no longer runs past the window edge at narrow window sizes.

## [0.2.0] - 2026-12-19

### Added

- Choose a piano in the sidebar. Plus (Yamaha Disklavier Pro) is built in. Pro (Yamaha C5) and Ultra (Steinway D) are optional downloads.
- Download a piano while playing, track its progress, cancel and resume later. The app verifies the file before installation and remembers your piano selection.

### Changed

- The metronome and generated accompaniment follow tempo and meter changes in the score.
- Audio transcription better preserves repeated attacks and independent octave notes, and places triplets closer to their played rhythm.

### Fixed

- Pausing and resuming a preview restores sustained notes. Changing instruments or seeking no longer leaves the pedal stuck down.
- Releasing a key no longer cuts off a harmony note still held by another key. Chord notes that share a key in 21-key mode get separate targets.
- Late import results no longer switch away from the selected song. Deleting a library entry keeps MIDI files used by other entries, and replaying a piece preserves your furthest progress.

## [0.1.0] - 2026-12-18

### Initial Studio Release

#### Highlights
- **Tauri v2 + React + 60fps Canvas Desktop App** for Windows (x64 NSIS installer) and macOS (Universal Apple Silicon + Intel DMG).
- **Bilingual Studio UI**: Complete **English** and **简体中文** interface with one-click switcher and automatic locale detection.

#### Musicality & Playability
- **8-Key Ergonomic Flow Mode (`A S D F` | `J K L ;`)**: Unbound from fixed pitches; maps any melody along its natural contour onto the typing home row while playing 100% authentic 88-key pitches.
- **21-Key Beginner & 36-Key Chromatic Modes**: Fixed-pitch layouts with ergonomic `K / L` octave bridging, phrase-level debounce, and progressive disclosure of black keys.
- **Smart Harmony Engine**: Automatic Krumhansl-Schmuckler key detection, clash-free diatonic harmony layering (`Off / Soft / Rich`), and auto-generated broken-chord piano accompaniment for solo melodies.
- **Real Rhythm Waterfall**: Preserves MIDI tempo maps, time signatures, durations, and velocities across **Wait**, **Follow**, and **Preview** modes, with adjustable playback speed (`0.5x–1.35x`), fall speed, pre-roll lead-in, forgiving auto-advance, and zero-latency metronome.
- **5 Built-in Pieces**: Rewritten with authentic rhythms, expressive durations, tempos, and left-hand accompaniment.

#### Audio & Transcription
- **Full-Band 25-Instrument + Drums SoundFont (`assets/band.sf2`)**: Parses GM `ProgramChange` and channel 10 drums, with a one-click **Full Band / Solo Piano** accompaniment switch.
- **Concert-Hall Audio Polish**: Low-latency `cpal` + RustySynth engine with custom stereo Schroeder hall reverb, warm soft-knee limiter, adjustable natural release tail, and real MIDI `CC 64` sustain pedal (`Spacebar`) with left-edge `PED` visual guidance.
- **Offline AI Audio-to-MIDI (`crates/transcribe`)**: Spotify Basic Pitch ONNX inference with confidence filtering, octave/12th overtone ghost suppression, autocorrelation BPM estimation, and three source presets (`Solo Piano`, `Vocals`, `Full Mix`).
