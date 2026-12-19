# LaptopPiano 代码审阅清单（Audio + Harmony + Transcribe 升级）

> 适用对象：Codex 代码审阅  
> 审阅范围：当前工作区未提交改动（`git diff` + 新增文件 `assets/grand_piano.sf2`、`tools/optimize_piano_sf2.py`）  
> 审阅重点：请逐项检查会导致**挂音（stuck notes）、音频爆音/削波、误杀真实音符、越界/NaN、实时线程隐患或演奏手感退化**的真实问题，按严重程度分级给出文件行号与最小修复建议。

---

## 1. 音频引擎与音源升级

### 变更文件
- `src-tauri/src/audio.rs`
- `tools/optimize_piano_sf2.py`（新增）
- `assets/grand_piano.sf2`（新增，30.1 MB）
- `assets/README.md`

### 核心改动
- `SynthBackend::DualSoundFont`：双音源架构（`piano_synth` 加载 5 力度层 44.1 kHz `grand_piano.sf2` 且关闭内部 Reverb/Chorus；`band_synth` 加载 `band.sf2` 处理非钢琴乐队与鼓组）。
- `HallReverb`：升级为 22 ms 立体声预延迟 + 每声道 8 路 Freeverb 梳状滤波 + 4 路全通扩散。
- `SoundboardPolish`：仅 18 Hz DC blocker（原 240 Hz 低中频抬升已去掉，避免声音发闷）。
- `TouchHumanizer`：基于按键间隔（IOI）、音区平衡与微随机抖动的力度人性化。
- `register_tail_ms`：按低/中/高音区缩放自然尾音（默认 `natural_tail_ms: 420`、`reverb: 0.36`）。

### 重点审阅项
- [ ] **双音源路由与 NoteOff 匹配**：同一 channel 在 `"band"` ↔ `"piano"` 切换或不同 program 交替时，`channel_target` 与 `deferred_offs` 会不会导致挂音（stuck notes）？
- [ ] **实时音频回调安全性**：`render()` / `handle()` / `tick_deferred_offs()` 内是否有不必要的堆分配（如 `Vec::new()`）、锁竞争或非正规数（denormal）风险？
- [ ] **增益与立体声平衡**：`PIANO_BASE_VOLUME = 1.25`、`BAND_BASE_VOLUME = 1.20`、`soft_limit`（0.82）在多声部齐奏 + 踩踏板下是否仍有削波或动态发闷风险？
- [ ] **SF2 裁切脚本正确性**：`tools/optimize_piano_sf2.py` 更新 `shdr` 偏移（`start/end/ls/le`）、46 个补零采样与 450 ms 余弦淡出是否严格符合 SF2 规范，会不会出现尾音咔哒声？
- [ ] **外部 SF2 覆盖路径**：`user_soundfont_candidates()` 加载用户自定义 `piano.sf2` 时与双音源是否兼容？

---

## 2. 和声、自动伴奏与乐句动态

### 变更文件
- `crates/mapper/src/lib.rs`
- `crates/mapper/src/notation.rs`

### 核心改动
- `estimate_chord_progression`：Viterbi 动态规划按半小节/小节估计和弦进行（功能转移权重 + 七和弦 + 一转位低音平滑）。
- `populate_smart_harmony`：快音/弱拍经过音留白；强拍/长音/句尾按当前和弦音就近声部连接（voice leading）并避开小二度碰撞。
- `synthesize_solo_accompaniment`：按拍号与 BPM 切换 4/4 抒情 `1-5-10` 分解、4/4 轻快律动、3/4 华尔兹型，带自然强弱起伏。
- `classify_melody_and_accompaniment`：单轨 Skyline 保留右手可弹柱式和弦（`≥ C4`、`≤ 10` 半音、`±25ms` 内最多 2 个下声部）。
- `apply_musical_dynamics`（`notation.rs`）：内置曲目自动强弱拍重音、4 小节乐句呼吸与和弦声部层次。

### 重点审阅项
- [ ] **边界条件与时间精度**：空谱、极短曲目、非标准拍号（如 6/8、5/4）、BPM 极值下，`estimate_chord_progression` 和 `synthesize_solo_accompaniment` 是否存在除零、越界或节奏漂移？
- [ ] **Flow 8 键模式兼容性**：右手和弦保留后，单轨曲目在 `flow8` / `white21` / `chromatic36` 模式下是否会导致同时按键过多或手感变难？
- [ ] **声部连接与碰撞检查**：`populate_smart_harmony` 的留白阈值（`240ms` / `260ms`）在快歌（150+ BPM）与慢歌（60 BPM）下是否合理，是否应该与 `beat_ms` 挂钩而非纯绝对毫秒？
- [ ] **乐句动态范围**：`apply_musical_dynamics` 的力度区间（主旋律 `62..=114`，伴奏 `44..=82`）与 `grand_piano.sf2` 的 5 个力度分层（`0..73 / 74..87 / 88..96 / 97..107 / 108..127`）衔接是否自然？

---

## 3. AI 扒谱管线

### 变更文件
- `crates/transcribe/src/audio.rs`
- `crates/transcribe/src/notes.rs`
- `crates/transcribe/src/lib.rs`

### 核心改动
- `high_pass_filter`（2 阶 Butterworth 27.5 Hz）+ `normalize_loudness`（目标 RMS 0.12、峰值 ≤ 0.92、增益上限 +12 dB、静音保护）+ `preprocess_audio`。
- `suppress_harmonics` 扩展拦截 `+24`（双八度）和 `-2..=+4` 帧延迟起音泛音；新增 `merge_sustain_retriggers`、`filter_short_fragments`、`filter_percussive_bass_blips`。
- `soft_quantize_tick`：十六分/三连音 70% 柔性拍格吸附，保证 `end > start`。
- `TranscriptionMetrics` / `analyze_events`：4 项质量诊断指标。

### 重点审阅项
- [ ] **滤波与数值稳定性**：27.5 Hz Butterworth 系数在 22,050 Hz / 44,100 Hz / 48,000 Hz 下是否稳定、无瞬态爆音或 NaN？
- [ ] **泛音误杀风险**：`+24` 抑制和 `-2..=+4` 帧窗口是否会在真实双手八度/双八度齐奏钢琴曲里误删高音旋律？
- [ ] **合并与量化顺序**：`merge_sustain_retriggers` 是否可能把快速同音反复（如颤音/连击）误合并？`soft_quantize_tick` 在 BPM 估计偏差或 rubato（自由速度）曲目下会不会把节奏拉歪？
- [ ] **端到端一致性**：`transcribe_file_with_preset` 调用 `preprocess_audio` 是在重采样前还是重采样后，采样率参数是否正确对应？

---

## 4. 前端默认值与状态本地化

### 变更文件
- `ui/src/App.tsx`（默认 `reverb: 0.36`, `natural_tail_ms: 420`）
- `ui/src/api/webAudio.ts`（浏览器回退音色与立体声改进）
- `ui/src/i18n/index.ts`（Yamaha 音源状态英文翻译）

### 重点审阅项
- [ ] 前后端默认 `AudioSettings` 是否完全对齐，以及 `TopBar.tsx` 滑块范围/步长是否适配 `420ms` 默认尾音？
- [ ] `webAudio.ts` 新增的 `StereoPannerNode` / `GainNode` 在 `releaseVoice` 时是否会造成节点泄漏？

---

## 5. 回归验证命令

```powershell
cd F:\laptoppiano\LaptopPiano
cargo test -p laptoppiano-mapper -p laptoppiano-transcribe
cd F:\laptoppiano\LaptopPiano\src-tauri
cargo test
cd F:\laptoppiano\LaptopPiano\ui
npm run build
```
