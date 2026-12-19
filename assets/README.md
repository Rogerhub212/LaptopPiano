# Assets

## `piano.sf2` (399.35 MB, optional beside the executable)

The **Salamander Grand Piano** Yamaha C5 recordings are by **Alexander Holm**, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The source is the [FreePats acoustic grand piano collection](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html), `SalamanderGrandPiano-SF2-V3+20200602`.

LaptopPiano retains all 30 stereo key zones at 48 kHz, 16-bit PCM. To fit 400 MB, the build keeps layers 2 and 6 through 16. Layers 2 and 6 now cover velocities 1–39 and 40–50. Velocities 51–127 retain their original recordings. The builder trims quiet tails and limits the duration by pitch from 9.6 seconds at A0 to 2.4 seconds at C8, with a raised cosine fade of up to 1.5 seconds. It applies a zero-phase high shelf of `8 f² / (f² + 2200²)` dB with `f` in Hz and scales the whole bank to a peak of 32000.

Rebuild from the extracted SF2 using Python 3 and NumPy, then run the optional stereo sustain test from the project root in PowerShell.

```powershell
python tools/build_salamander_sf2.py ../salamander/x/SalamanderGrandPiano-SF2-V3+20200602/SalamanderGrandPiano-V3+20200602.sf2 ../tone-out/piano.sf2
$env:LAPTOPPIANO_SF2 = (Resolve-Path ../tone-out/piano.sf2).Path
cargo test --offline -j 2 --release --manifest-path src-tauri/Cargo.toml --lib c5_pedal_mix -- --ignored --nocapture
```

The build checks stereo links, full velocity coverage and 46 silent samples after each channel. The engine identifies this version by its `INAM` field `LaptopPiano C5 Bright v1`. It compensates for the common sample gain of 0.6044713 and applies a further 1.24× piano level adjustment. Recalibrate and change the tag if the source or processing changes. `LAPTOPPIANO_SF2` takes priority over the adjacent file. With neither available, the embedded grand piano remains the default.

## `grand_piano.sf2` (30.1 MB, embedded in LaptopPiano Studio)

Dedicated **Yamaha Disklavier Pro** 5-velocity-layer 44.1 kHz Concert Grand Piano SoundFont (unlooped natural acoustic decay, 30 key zones per layer, 121 unique recordings, natural stereo soundboard panning), built from the FreePats **YDP Grand Piano** (Zenph Studios OLPC multisamples) and tail-trimmed cleanly using `tools/optimize_piano_sf2.py`:

```bash
curl -LO https://freepats.zenvoid.org/Piano/YDP-GrandPiano/YDP-GrandPiano-SF2-20160804.tar.bz2
tar -xjf YDP-GrandPiano-SF2-20160804.tar.bz2
python3 tools/optimize_piano_sf2.py YDP-GrandPiano-SF2-20160804/YDP-GrandPiano-20160804.sf2 assets/grand_piano.sf2
```

License: **CC BY 3.0** — Original Yamaha Disklavier Pro multisamples by Zenph Studios for OLPC; SoundFont and modifications by Roberto (`roberto@zenvoid.org`) for the FreePats project (`https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html`).

## `band.sf2` (15.5 MB, embedded in LaptopPiano Studio)

Curated 25-instrument General MIDI bank + Standard Drum Kit (`128:0`) extracted from **GeneralUser GS v2.0.3** by S. Christian Collins using `tools/subset_sf2.py`:

```bash
curl -LO https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2
python3 tools/subset_sf2.py GeneralUser-GS.sf2 assets/band.sf2 \
  0:0 0:4 0:16 0:24 0:25 0:27 0:29 0:30 0:32 0:33 0:34 \
  0:40 0:42 0:46 0:48 0:49 0:52 0:56 0:65 0:73 0:80 0:81 0:88 0:89 128:0
```

Includes Acoustic Grand Piano, Electric Piano, Organ, Nylon/Steel/Electric/Overdrive/Distortion Guitars, Acoustic/Finger/Pick Bass, Violin, Cello, Harp, String Ensembles, Choir, Trumpet, Sax, Flute, Synth Leads/Pads, and the Standard Drum Kit.

## `piano.sf2` (2.1 MB, legacy solo piano subset)

Single Acoustic Grand Piano preset (`0:0`) from GeneralUser GS v2.0.3, kept for the legacy `crates/app` crate.

## License

GeneralUser GS License (excerpt): *"You may use GeneralUser GS without restriction for your own music creation, private or commercial. Please feel free to use it in your software projects, and to modify the SoundFont bank or its packaging to suit your needs."*
Full text: https://github.com/mrbumpy409/GeneralUser-GS/blob/main/documentation/LICENSE.txt
