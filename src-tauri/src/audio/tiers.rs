use super::{
    load_plus_synth, make_synth, piano_volume, user_soundfont_candidates, Engine, SynthBackend, C5_BANK, TARGET_BUFFER,
    ULTRA_BANK,
};
use crate::storage;
use rustysynth::{SoundFont, Synthesizer};
use serde::Serialize;
use std::fs;
use std::io::{BufReader, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, sync_channel, Receiver, Sender, SyncSender};
use std::sync::{Arc, Mutex};

mod download;

const TIERS: [(&str, &str); 3] = [
    ("plus", "Yamaha Disklavier Pro"),
    ("pro", "Yamaha C5 · Salamander Bright"),
    ("ultra", "Steinway D · bitKlavier Grand"),
];

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Tier {
    id: &'static str,
    name: &'static str,
    installed: bool,
    size_bytes: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PianoTierState {
    tiers: [Tier; 3],
    active: &'static str,
    loading: Option<&'static str>,
    error: Option<String>,
    custom_name: Option<String>,
    soundfont_dir: String,
    download: Option<download::Progress>,
    download_error: Option<download::DownloadError>,
}

impl PianoTierState {
    pub(super) fn display_name(&self) -> &str {
        self.tiers
            .iter()
            .find(|tier| tier.id == self.active)
            .map_or("自定义音源", |tier| tier.name)
    }
}

struct Paths {
    exe: PathBuf,
    data: Option<PathBuf>,
    custom: Vec<PathBuf>,
}

impl Paths {
    fn package(&self, id: &str) -> Option<PathBuf> {
        let file = format!("piano-{id}.sf2");
        let local = self.exe.join(&file);
        if local.is_file() {
            return Some(local);
        }
        self.data
            .as_ref()
            .map(|dir| dir.join("soundfonts").join(file))
            .filter(|path| path.is_file())
    }

    fn installed(&self) -> [Tier; 3] {
        TIERS.map(|(id, name)| Tier {
            id,
            name,
            installed: id == "plus" || self.package(id).is_some(),
            size_bytes: download::package(id).map_or(0, |pack| pack.size),
        })
    }

    fn preferred(&self, tiers: &[Tier; 3]) -> &'static str {
        let saved = self
            .data
            .as_ref()
            .and_then(|dir| fs::read_to_string(dir.join("piano-tier.txt")).ok());
        tiers
            .iter()
            .find(|tier| Some(tier.id) == saved.as_deref())
            .or_else(|| tiers.iter().rev().find(|tier| tier.installed))
            .unwrap()
            .id
    }

    fn save(&self, id: &str) -> std::io::Result<()> {
        let dir = self
            .data
            .as_ref()
            .ok_or_else(|| std::io::Error::other("找不到应用数据目录"))?;
        fs::create_dir_all(dir)?;
        storage::write_atomic(&dir.join("piano-tier.txt"), id.as_bytes(), false)
    }
}

struct Shared {
    state: Mutex<PianoTierState>,
    generation: Arc<AtomicU64>,
    paths: Paths,
    emit: Box<dyn Fn(PianoTierState) + Send + Sync>,
}

pub struct Tiers {
    shared: Arc<Shared>,
    requests: Sender<(u64, &'static str)>,
    downloads: Sender<download::Job>,
}

pub(super) struct Loader {
    shared: Arc<Shared>,
    requests: Receiver<(u64, &'static str)>,
}

impl Tiers {
    pub(super) fn new(emit: impl Fn(PianoTierState) + Send + Sync + 'static) -> (Self, Loader) {
        let paths = Paths {
            exe: std::env::current_exe()
                .ok()
                .and_then(|path| path.parent().map(Path::to_owned))
                .unwrap_or_default(),
            data: storage::data_dir(),
            custom: user_soundfont_candidates(),
        };
        Self::with_paths(paths, emit)
    }

    fn with_paths(paths: Paths, emit: impl Fn(PianoTierState) + Send + Sync + 'static) -> (Self, Loader) {
        let tiers = paths.installed();
        let preferred = paths.preferred(&tiers);
        let dir = paths
            .data
            .as_ref()
            .map(|dir| dir.join("soundfonts"))
            .filter(|dir| fs::create_dir_all(dir).is_ok())
            .unwrap_or_else(|| paths.exe.clone());
        let state = PianoTierState {
            tiers,
            active: "plus",
            loading: (preferred != "plus").then_some(preferred),
            error: None,
            custom_name: None,
            soundfont_dir: dir.to_string_lossy().into_owned(),
            download: None,
            download_error: None,
        };
        let shared = Arc::new(Shared {
            state: Mutex::new(state),
            generation: Arc::new(AtomicU64::new(0)),
            paths,
            emit: Box::new(emit),
        });
        let (requests, receive) = channel();
        requests.send((0, preferred)).unwrap();
        let downloads = download::worker(shared.clone(), requests.clone());
        (
            Self {
                shared: shared.clone(),
                requests,
                downloads,
            },
            Loader {
                shared,
                requests: receive,
            },
        )
    }

    pub fn snapshot(&self) -> PianoTierState {
        let tiers = self.shared.paths.installed();
        let mut state = self.shared.state.lock().unwrap();
        state.tiers = tiers;
        state.clone()
    }

    pub fn select(&self, id: &str) -> PianoTierState {
        let mut state = self.shared.state.lock().unwrap();
        if let Some(&(id, _)) = TIERS.iter().find(|entry| entry.0 == id) {
            if let Some(download) = &mut state.download {
                download.auto_select = false;
            }
            self.shared.select(&mut state, &self.requests, id);
        } else {
            state.error = Some("没有这个音色档位。".into());
            (self.shared.emit)(state.clone());
        }
        state.clone()
    }
}

impl Shared {
    fn select(&self, state: &mut PianoTierState, requests: &Sender<(u64, &'static str)>, id: &'static str) {
        if id == state.active && state.loading.is_none() {
            if state.error.take().is_some() {
                (self.emit)(state.clone());
            }
            return;
        }
        let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        state.loading = (id != state.active).then_some(id);
        state.error = None;
        if requests.send((generation, id)).is_err() {
            state.loading = None;
            state.error = Some("声音输出已停止，请重启应用。".into());
        }
        (self.emit)(state.clone());
    }
}

type Piano = Box<Synthesizer>;

pub(super) fn load_file(path: &Path, rate: u32, expected: Option<&str>) -> Option<Piano> {
    std::panic::catch_unwind(|| {
        let mut file = BufReader::new(fs::File::open(path).ok()?);
        if expected.is_some() {
            let mut header = [0; 12];
            file.read_exact(&mut header).ok()?;
            let size = u32::from_le_bytes(header[4..8].try_into().ok()?);
            if &header[..4] != b"RIFF"
                || &header[8..] != b"sfbk"
                || u64::from(size) + 8 != file.get_ref().metadata().ok()?.len()
            {
                return None;
            }
            file.rewind().ok()?;
        }
        let font = SoundFont::new(&mut file).ok()?;
        if expected.is_some_and(|name| name != font.get_info().get_bank_name()) {
            return None;
        }
        make_synth(&Arc::new(font), rate, false)
    })
    .ok()
    .flatten()
}

struct Loaded {
    id: &'static str,
    custom_name: Option<String>,
    piano: Piano,
}

impl Loader {
    fn load(&self, rate: u32, id: &'static str, startup: bool) -> Result<Option<Loaded>, String> {
        let paths = &self.shared.paths;
        if startup {
            for path in &paths.custom {
                if let Some(piano) = load_file(path, rate, None) {
                    return Ok(Some(Loaded {
                        id: "custom",
                        custom_name: path.file_name().map(|name| name.to_string_lossy().into_owned()),
                        piano,
                    }));
                }
            }
        }
        if self.shared.state.lock().unwrap().active == id {
            return Ok(None);
        }
        let piano = if id == "plus" {
            load_plus_synth(rate).ok_or("内置钢琴加载失败，请重新安装应用。")?
        } else {
            let path = paths
                .package(id)
                .ok_or_else(|| format!("未安装此音色，请把 piano-{id}.sf2 放到应用旁或音色目录。"))?;
            let expected = if id == "pro" { C5_BANK } else { ULTRA_BANK };
            load_file(&path, rate, Some(expected))
                .ok_or_else(|| format!("无法读取 piano-{id}.sf2，请检查文件是否完整、版本是否正确。"))?
        };
        Ok(Some(Loaded {
            id,
            custom_name: None,
            piano,
        }))
    }

    pub(super) fn failed(&self, message: &str) {
        let mut state = self.shared.state.lock().unwrap();
        state.loading = None;
        state.error = Some(format!("声音输出不可用：{message}"));
        (self.shared.emit)(state.clone());
    }

    pub(super) fn run(self, rate: u32, swaps: Sender<Swap>) {
        let shared = &self.shared;
        for (generation, id) in &self.requests {
            let current = || generation == shared.generation.load(Ordering::SeqCst);
            if !current() {
                continue;
            }
            let loaded = self.load(rate, id, generation == 0);
            if !current() {
                continue;
            }
            let mut active = None;
            let mut error = None;
            match loaded {
                Ok(Some(loaded)) => {
                    let (done, retired) = sync_channel(1);
                    let swap = Swap {
                        generation,
                        latest: shared.generation.clone(),
                        piano: loaded.piano,
                        done,
                    };
                    if swaps.send(swap).is_err() {
                        self.failed("请重启应用");
                        return;
                    }
                    match retired.recv() {
                        Ok((true, _)) => active = Some((loaded.id, loaded.custom_name)),
                        Ok((false, _)) if !current() => continue,
                        _ => error = Some("音色切换失败，请检查声音输出设备。".to_owned()),
                    }
                }
                Ok(None) => {}
                Err(message) => error = Some(message),
            }
            if current() && error.is_none() && generation != 0 && shared.paths.save(id).is_err() {
                error = Some("已切换，但无法保存选择。请检查应用数据目录的写入权限。".to_owned());
            }
            let tiers = shared.paths.installed();
            let mut state = shared.state.lock().unwrap();
            if let Some((id, name)) = active {
                state.active = id;
                state.custom_name = name;
            }
            if current() {
                state.loading = None;
                state.error = error;
            }
            state.tiers = tiers;
            (shared.emit)(state.clone());
        }
    }
}

pub(super) struct Swap {
    generation: u64,
    latest: Arc<AtomicU64>,
    piano: Piano,
    done: SyncSender<(bool, Piano)>,
}

pub(super) struct Fade {
    old: Piano,
    remaining: usize,
    length: usize,
    done: SyncSender<(bool, Piano)>,
}

impl Engine {
    pub(super) fn accept_swap(&mut self) {
        if let Some(swap) = self.swaps.as_ref().and_then(|queue| queue.try_recv().ok()) {
            self.begin_swap(swap);
        }
    }

    fn begin_swap(&mut self, mut swap: Swap) {
        let SynthBackend::DualSoundFont { piano_synth, .. } = &mut self.backend else {
            let _ = swap.done.try_send((false, swap.piano));
            return;
        };
        if swap.generation != swap.latest.load(Ordering::SeqCst) {
            let _ = swap.done.try_send((false, swap.piano));
            return;
        }
        let volume = piano_volume(swap.piano.get_sound_font().get_info().get_bank_name());
        swap.piano
            .set_master_volume(volume * self.settings.master_volume.clamp(0.0, 2.0));
        if self.pedal_down {
            for channel in 0..16 {
                swap.piano.process_midi_message(channel, 0xB0, 64, 127);
            }
        }
        let length = self.sample_rate as usize / 20;
        self.fading = Some(Fade {
            old: std::mem::replace(piano_synth, swap.piano),
            remaining: length,
            length,
            done: swap.done,
        });
    }
}

impl Fade {
    pub(super) fn mix(&mut self, left: &mut [f32], right: &mut [f32]) -> bool {
        let frames = left.len().min(self.remaining);
        let [mut old_left, mut old_right] = [[0.0; TARGET_BUFFER as usize]; 2];
        self.old.render(&mut old_left[..frames], &mut old_right[..frames]);
        for index in 0..frames {
            let gain = self.remaining as f32 / self.length as f32;
            left[index] += old_left[index] * gain;
            right[index] += old_right[index] * gain;
            self.remaining -= 1;
        }
        self.remaining == 0
    }

    pub(super) fn finish(self) {
        let _ = self.done.try_send((true, self.old));
    }
}

#[cfg(test)]
mod tests {
    mod downloads;

    use super::*;
    use crate::audio::{make_engine_with_candidates, Msg};
    use std::time::{Duration, Instant};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            static NEXT: AtomicU64 = AtomicU64::new(0);
            let path = std::env::temp_dir().join(format!(
                "piano-tier-{}-{}-{}",
                std::process::id(),
                storage::now_secs(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&path).unwrap();
            Self(path)
        }

        fn paths(&self) -> Paths {
            Paths {
                exe: self.0.clone(),
                data: Some(self.0.join("data")),
                custom: vec![],
            }
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn start(paths: Paths) -> (Tiers, Engine, Receiver<PianoTierState>) {
        let (events, receive) = channel();
        let (tiers, loader) = Tiers::with_paths(paths, move |state| {
            let _ = events.send(state);
        });
        let (send, swaps) = channel();
        let (mut engine, _) = make_engine_with_candidates(48_000, vec![]);
        engine.swaps = Some(swaps);
        std::thread::spawn(move || loader.run(48_000, send));
        (tiers, engine, receive)
    }

    fn settle(engine: &mut Engine, events: &Receiver<PianoTierState>) -> PianoTierState {
        let start = Instant::now();
        let mut output = [0.0_f32; 512];
        loop {
            engine.accept_swap();
            engine.render(&mut output, 2);
            assert!(output.iter().all(|sample| sample.is_finite() && sample.abs() < 1.0));
            while let Ok(state) = events.try_recv() {
                if state.loading.is_none() {
                    return state;
                }
            }
            assert!(start.elapsed() < Duration::from_secs(15));
            std::thread::yield_now();
        }
    }

    #[test]
    fn startup_creates_soundfont_directory_or_points_to_executable_directory() {
        let fixture = Fixture::new();
        let (tiers, _) = Tiers::with_paths(fixture.paths(), |_| {});
        let dir = PathBuf::from(tiers.snapshot().soundfont_dir);
        assert_eq!(dir, fixture.0.join("data/soundfonts"));
        assert!(dir.is_dir());

        let blocked = Fixture::new();
        fs::write(blocked.0.join("data"), b"file").unwrap();
        let (tiers, _) = Tiers::with_paths(blocked.paths(), |_| {});
        assert_eq!(PathBuf::from(tiers.snapshot().soundfont_dir), blocked.0);
    }

    #[test]
    fn reselecting_active_tier_skips_reload_and_cancels_pending_swap() {
        for (active, other) in [("pro", "ultra"), ("ultra", "pro")] {
            let fixture = Fixture::new();
            let (tiers, loader) = Tiers::with_paths(fixture.paths(), |_| {});
            loader.requests.recv().unwrap();
            tiers.shared.state.lock().unwrap().active = active;
            assert!(tiers.select(active).loading.is_none());
            assert!(loader.requests.try_recv().is_err());
            assert_eq!(tiers.select(other).loading, Some(other));
            let (pending, _) = loader.requests.recv().unwrap();
            assert!(tiers.select(active).loading.is_none());
            let (latest, id) = loader.requests.recv().unwrap();
            assert_ne!(pending, latest);
            assert_eq!(latest, tiers.shared.generation.load(Ordering::SeqCst));
            assert_eq!(id, active);
            assert!(loader.load(48_000, id, false).unwrap().is_none());
        }
    }

    #[test]
    fn executable_precedes_data_and_saved_choice_survives_restart() {
        let fixture = Fixture::new();
        let paths = fixture.paths();
        let dir = paths.data.as_ref().unwrap().join("soundfonts");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("piano-pro.sf2"), b"test").unwrap();
        assert_eq!(paths.package("pro").unwrap(), dir.join("piano-pro.sf2"));
        fs::write(paths.exe.join("piano-pro.sf2"), b"local").unwrap();
        fs::write(dir.join("piano-ultra.sf2"), b"test").unwrap();
        assert_eq!(paths.package("pro").unwrap(), paths.exe.join("piano-pro.sf2"));
        assert_eq!(paths.preferred(&paths.installed()), "ultra");
        paths.save("pro").unwrap();
        let (tiers, _) = Tiers::with_paths(fixture.paths(), |_| {});
        let state = serde_json::to_value(tiers.snapshot()).unwrap();
        assert_eq!(state["loading"], "pro");
        assert_eq!(state["soundfontDir"], dir.to_string_lossy().as_ref());
        assert!(state.get("customName").unwrap().is_null());
        assert_eq!(state["tiers"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn missing_and_corrupt_files_keep_current_piano() {
        let fixture = Fixture::new();
        let (tiers, mut engine, events) = start(fixture.paths());
        assert_eq!(settle(&mut engine, &events).active, "plus");
        for message in ["未安装", "无法读取"] {
            assert_eq!(tiers.select("pro").loading, Some("pro"));
            let state = settle(&mut engine, &events);
            assert!(state.error.unwrap().contains(message));
            assert_eq!(state.active, "plus");
            fs::write(fixture.0.join("piano-pro.sf2"), b"RIFF").unwrap();
        }
        assert!(!fixture.0.join("data/piano-tier.txt").exists());
    }

    #[test]
    fn custom_can_switch_while_playing_and_last_request_wins() {
        let fixture = Fixture::new();
        let mut paths = fixture.paths();
        paths
            .custom
            .push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../assets/grand_piano.sf2"));
        fs::write(paths.exe.join("piano-ultra.sf2"), b"invalid").unwrap();
        let (tiers, mut engine, events) = start(paths);
        let state = settle(&mut engine, &events);
        assert_eq!(state.active, "custom");
        assert_eq!(state.custom_name.as_deref(), Some("grand_piano.sf2"));
        engine.handle(Msg::Pedal(true));
        engine.handle(Msg::NoteOn {
            pitch: 60,
            velocity: 95,
            is_accomp: false,
            channel: 0,
            program: 0,
            is_drum: false,
        });
        let mut output = [0.0_f32; 2048];
        engine.render(&mut output, 2);
        assert!(output.iter().any(|sample| sample.abs() > 0.01));
        assert_eq!(tiers.select("plus").loading, Some("plus"));
        let first = engine
            .swaps
            .as_ref()
            .unwrap()
            .recv_timeout(Duration::from_secs(5))
            .unwrap();
        assert_eq!(tiers.select("ultra").loading, Some("ultra"));
        assert_eq!(tiers.select("plus").loading, Some("plus"));
        assert_ne!(first.generation, first.latest.load(Ordering::SeqCst));
        engine.begin_swap(first);
        assert!(engine.fading.is_none());
        engine.render(&mut output, 2);
        assert!(output.iter().any(|sample| sample.abs() > 0.01));
        let state = settle(&mut engine, &events);
        assert_eq!(state.active, "plus");
        assert!(state.custom_name.is_none() && state.error.is_none());
        assert!(engine.pedal_down && engine.fading.is_none());
        assert_eq!(
            fs::read_to_string(fixture.0.join("data/piano-tier.txt")).unwrap(),
            "plus"
        );
        let (restarted, mut engine, events) = start(fixture.paths());
        assert_eq!(settle(&mut engine, &events).active, "plus");
        assert!(restarted.snapshot().error.is_none());
    }

    #[test]
    #[ignore = "Set LAPTOPPIANO_PACKS to the folder containing both tier banks"]
    fn missing_and_truncated_real_pro_keep_ultra() {
        let fixture = Fixture::new();
        let packs = PathBuf::from(std::env::var_os("LAPTOPPIANO_PACKS").unwrap());
        let ultra = "piano-ultra.sf2";
        fs::copy(packs.join(ultra), fixture.0.join(ultra)).unwrap();
        let (tiers, mut engine, events) = start(fixture.paths());
        assert_eq!(settle(&mut engine, &events).active, "ultra");
        for message in ["未安装", "无法读取"] {
            if message == "无法读取" {
                let pro = "piano-pro.sf2";
                let mut source = fs::File::open(packs.join(pro)).unwrap().take(4096);
                let mut file = fs::File::create(fixture.0.join(pro)).unwrap();
                assert_eq!(std::io::copy(&mut source, &mut file).unwrap(), 4096);
            }
            tiers.select("pro");
            let state = settle(&mut engine, &events);
            assert_eq!(state.active, "ultra");
            let error = state.error.unwrap();
            assert!(error.contains(message) && error.contains("piano-pro.sf2"), "{error}");
            eprintln!("{}: {error}", state.active);
        }
    }

    #[test]
    #[ignore = "Set LAPTOPPIANO_PACKS to the folder containing both tier banks"]
    fn switch_real_packs() {
        let fixture = Fixture::new();
        let mut paths = fixture.paths();
        paths.exe = PathBuf::from(std::env::var_os("LAPTOPPIANO_PACKS").unwrap());
        let (tiers, mut engine, events) = start(paths);
        assert_eq!(settle(&mut engine, &events).active, "ultra");
        for id in ["pro", "ultra", "plus"] {
            assert_eq!(tiers.select(id).loading, Some(id));
            let state = settle(&mut engine, &events);
            assert_eq!(state.active, id, "{:?}", state.error);
            assert!(state.error.is_none());
        }
    }
}
