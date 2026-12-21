# Assets

## Piano tiers

Use Download in the app to install Pro or Ultra, or to resume an interrupted download.

Plus uses the embedded grand piano. Pro and Ultra use separate SoundFonts. Place `piano-pro.sf2` and `piano-ultra.sf2` beside the executable or in the application data folder's `soundfonts` subdirectory. Files beside the executable take priority. A valid `LAPTOPPIANO_SF2` override or legacy `piano.sf2` takes precedence on launch. Otherwise the first launch selects the highest installed tier. The app saves explicit selections in `piano-tier.txt` in the data folder.

## Pro · `piano-pro.sf2` (399.35 MB)

The **Salamander Grand Piano** Yamaha C5 recordings are by **Alexander Holm**, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The source is the [FreePats acoustic grand piano collection](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html), `SalamanderGrandPiano-SF2-V3+20200602`.

LaptopPiano retains all 30 stereo key zones at 48 kHz, 16-bit PCM. To fit 400 MB, the build keeps layers 2 and 6 through 16. Layers 2 and 6 now cover velocities 1–39 and 40–50. Velocities 51–127 retain their original recordings. The builder trims quiet tails and limits the duration by pitch from 9.6 seconds at A0 to 2.4 seconds at C8, with a raised cosine fade of up to 1.5 seconds. It applies a zero-phase high shelf of `8 f² / (f² + 2200²)` dB with `f` in Hz and scales the whole bank to a peak of 32000.

Rebuild from the extracted SF2 using Python 3 and NumPy from the project root in PowerShell.

```powershell
python tools/build_salamander_sf2.py ../salamander/x/SalamanderGrandPiano-SF2-V3+20200602/SalamanderGrandPiano-V3+20200602.sf2 ../tone-out/piano-pro.sf2
```

The build checks stereo links, full velocity coverage and 46 silent samples after each channel. The engine identifies this version by its `INAM` field `LaptopPiano C5 Bright v1`. It compensates for the common sample gain of 0.6044713 and applies a further 1.24× piano level adjustment. Recalibrate and change the tag if the source or processing changes.

## Ultra · `piano-ultra.sf2` (380.60 MB)

The [bitKlavier Grand](https://doi.org/10.34770/r75s-9j74) sample library is by the Princeton University bitKlavier team, led by Dan Trueman. The `PianoBar_44k16b` set captures a Steinway D from inside the piano. The recordings are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the original project and link to its dataset and license when distributing the modified sound bank.

LaptopPiano keeps 30 stereo zones at 44.1 kHz, 16-bit PCM, with layers 2, 5 and 7–16. Layers 2 and 5 span velocities 1–24 and 25–48. The remaining layers cover velocities 49–127. Tail limits range from 10 s at A0 to 2.5 s at C8 with a raised cosine fade up to 1.5 s. The shortest retained bass sample through F♯2 is 7.82 s. Version 2 applies the same zero-phase shelf as Pro, `8 f² / (f² + 2200²)` dB at frequency `f` in Hz. One gain of 0.85463639 scales the entire bank to a peak of 32000, preserving relative dynamics.

For the first seven seconds of each of the 480 source recordings, the minimum and median channel correlations were −0.941 and 0.451. Mixing to mono as `(L+R)/2` lost more than 6 dB on 32 recordings relative to the average channel power, with a worst loss of 14.18 dB. The builder reverses right-channel polarity when the retained audio has correlation below −0.5 and mixes 10% of the opposite channel into each side. Across all 360 retained pairs after EQ, minimum and median correlation are −0.292 and 0.652. Worst mono loss is 4.41 dB and median loss is 1.00 dB.

The recordings already encode the dynamics. For `LaptopPiano Steinway D v2` only, the engine sends the selected layer's upper velocity `v` to rustysynth. The builder sets SF2 generator 48 to `round(1000 log10(v/24))`. Rustysynth 1.3.8 applies 0.04 dB per unit, canceling the velocity-dependent part of its `40 log10(v/127)` dB gain. The master gain of 64 compensates for the common attenuation and matches both songs to Plus. Recheck this calibration when changing synth versions.

To estimate the noise floor, we measured the middle 500 ms of the last second of each of the 30 original layer-2 recordings with 10% stereo crossfeed. Median stereo RMS rose from −84.53 to −80.78 dBFS with EQ. In the shorter retained samples, the 500 ms immediately before the fade measured −73.88 and −72.87 dBFS respectively. Both measurements exclude global gain and may include residual string decay.

```powershell
python -B tools/build_bitklavier_sf2.py ../bitklavier/PianoBar_44k16b ../tone-out/piano-ultra.sf2
$env:LAPTOPPIANO_PACKS = (Resolve-Path ../tone-out).Path
cargo test --offline -j 2 --release --features custom-protocol --manifest-path src-tauri/Cargo.toml --lib -- --ignored --test-threads=1 --nocapture
```

### Offline comparison at 48 kHz

Each cell in the first table is the unadjusted stereo RMS in dBFS. The six isolated notes test touch response at velocities 50 and 118. All nine renders stayed below the limiter threshold of 0.82.

| Excerpt | Plus | Pro | Ultra |
|---|---:|---:|---:|
| Canon | −25.53 | −25.43 | −25.64 |
| Merry Christmas, Mr. Lawrence¹ | −23.64 | −23.81 | −23.47 |
| Soft then loud | −28.38 | −23.29 | −25.34 |

¹ Measured on the v0.3.0 built-in excerpt. v0.3.1 replaced that song with the public-domain Minuet in G Major; these numbers were not re-measured.

The loud-minus-soft RMS difference over two consecutive 4.2 s windows increased from 14.33 dB in Ultra v1 to 14.79 dB in v2 (+0.45 dB before rounding). The highest absolute sample across the three v2 renders was 0.657.

The table shows Ultra v2 minus Pro in dB after matching total energy. Bands use summed stereo FFT energy over the full excerpt. A negative value means Ultra has less energy in that band.

| Excerpt | 0–80 Hz | 80–250 | 250–500 | 500–1k | 1–2k | 2–4k | 4–8k | 8–24k |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Canon | +8.29 | +2.92 | +0.13 | −1.49 | +4.42 | −0.06 | +0.60 | +0.98 |
| Merry Christmas, Mr. Lawrence | +6.99 | +6.93 | +0.80 | −2.23 | +3.45 | −1.30 | −0.80 | +2.87 |
| Soft then loud | +9.59 | −3.50 | +3.15 | −4.94 | +4.85 | −1.29 | +4.57 | +10.08 |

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
