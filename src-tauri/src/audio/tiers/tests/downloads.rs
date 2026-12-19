use super::*;
use crate::audio::tiers::download::{Package, PRO};
use std::io::{self, BufRead, Write};
use std::net::{TcpListener, TcpStream};

const BODY: &[u8] = b"abcdefgh";
const WAIT: Duration = Duration::from_secs(10);

struct Server(TcpListener);

impl Server {
    fn new() -> Self {
        Self(TcpListener::bind("127.0.0.1:0").unwrap())
    }

    fn url(&self) -> String {
        format!("http://{}/piano-pro.sf2", self.0.local_addr().unwrap())
    }

    fn start(&self, tiers: &Tiers) -> PianoTierState {
        self.start_with_failure(tiers, None)
    }

    fn start_with_failure(&self, tiers: &Tiers, fail_write: Option<io::ErrorKind>) -> PianoTierState {
        let package = Package {
            size: BODY.len() as u64,
            sha256: "9c56cc51b374c3ba189210d5b6d4bf57790d351c96c47c02190ecf1e430635ab",
            fail_write,
            ..PRO
        };
        tiers.start_download(package, self.url())
    }

    fn request(&self, offset: u64) -> TcpStream {
        let listener = self.0.try_clone().unwrap();
        let (send, receive) = channel();
        std::thread::spawn(move || {
            let _ = send.send(listener.accept());
        });
        let (stream, _) = receive.recv_timeout(WAIT).unwrap().unwrap();
        stream.set_read_timeout(Some(WAIT)).unwrap();
        stream.set_write_timeout(Some(WAIT)).unwrap();
        let headers: Vec<_> = BufReader::new(&stream)
            .lines()
            .map(|line| line.unwrap().to_ascii_lowercase())
            .take_while(|line| !line.is_empty())
            .collect();
        assert_eq!(headers[0], "get /piano-pro.sf2 http/1.1");
        let range = headers.iter().find(|header| header.starts_with("range:"));
        assert_eq!(range.cloned(), (offset > 0).then(|| format!("range: bytes={offset}-")));
        stream
    }
}

fn setup(fixture: &Fixture) -> (Tiers, Loader, Receiver<PianoTierState>) {
    let (send, receive) = channel();
    let (tiers, loader) = Tiers::with_paths(fixture.paths(), move |state| {
        let _ = send.send(state);
    });
    loader.requests.recv().unwrap();
    (tiers, loader, receive)
}

fn wait_for(events: &Receiver<PianoTierState>, predicate: impl Fn(&PianoTierState) -> bool) -> PianoTierState {
    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        let state = events
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .unwrap();
        if predicate(&state) {
            return state;
        }
    }
}

fn part(fixture: &Fixture) -> PathBuf {
    fixture.0.join("data/soundfonts/piano-pro.sf2.part")
}

#[test]
fn contract_and_manual_install() {
    let fixture = Fixture::new();
    let (tiers, loader, _) = setup(&fixture);
    let state = serde_json::to_value(tiers.snapshot()).unwrap();
    for (index, size) in [0, 399345188, 380604072].iter().enumerate() {
        assert_eq!(state["tiers"][index]["sizeBytes"], *size);
    }
    assert_eq!(state.get("download"), Some(&serde_json::Value::Null));
    assert_eq!(state.get("downloadError"), Some(&serde_json::Value::Null));
    fs::write(fixture.0.join("piano-pro.sf2"), BODY).unwrap();
    let state = tiers.download("pro");
    assert!(state.download.is_none() && state.tiers[1].installed);
    assert_eq!(state.loading, Some("pro"));
    assert_eq!(loader.requests.recv_timeout(WAIT).unwrap().1, "pro");
}

#[test]
fn stalled_transfer_can_be_cancelled_and_immediately_resumed_once() {
    let fixture = Fixture::new();
    let (tiers, loader, events) = setup(&fixture);
    let server = Server::new();
    let state = serde_json::to_value(server.start(&tiers)).unwrap();
    assert_eq!(
        state["download"],
        serde_json::json!({"id":"pro", "received":0, "total":8, "phase":"downloading"})
    );
    assert_eq!(tiers.download("ultra").download.unwrap().id, "pro");
    assert_eq!(server.start(&tiers).download.unwrap().id, "pro");
    let mut stalled = server.request(0);
    write!(stalled, "HTTP/1.1 200 OK\r\nContent-Length: 8\r\n\r\nabc").unwrap();
    let partial = wait_for(&events, |state| {
        state.download.as_ref().is_some_and(|progress| progress.received == 3)
    });
    assert!(!partial.tiers[1].installed && !tiers.snapshot().tiers[1].installed);
    let cancelled = tiers.cancel_download();
    assert!(cancelled.download.is_none() && cancelled.download_error.is_none());
    server.start(&tiers);
    let mut resume = server.request(3);
    write!(
        resume,
        "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 3-7/8\r\nContent-Length: 5\r\n\r\ndefgh"
    )
    .unwrap();
    let verifying = wait_for(&events, |state| {
        state
            .download
            .as_ref()
            .is_some_and(|progress| progress.phase == "verifying")
    });
    assert!(!verifying.tiers[1].installed);
    let done = wait_for(&events, |state| state.download.is_none());
    assert!(done.download_error.is_none() && done.tiers[1].installed);
    assert_eq!(done.loading, Some("pro"));
    assert_eq!(loader.requests.recv_timeout(WAIT).unwrap().1, "pro");
    assert!(loader.requests.try_recv().is_err());
    assert_eq!(fs::read(fixture.paths().package("pro").unwrap()).unwrap(), BODY);
    assert!(!part(&fixture).exists());
}

#[test]
fn closing_during_a_stall_preserves_the_partial_for_next_launch() {
    let fixture = Fixture::new();
    let server = Server::new();
    let (tiers, loader, events) = setup(&fixture);
    server.start(&tiers);
    let mut stalled = server.request(0);
    stalled
        .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\n\r\nabc")
        .unwrap();
    wait_for(&events, |state| {
        state.download.as_ref().is_some_and(|progress| progress.received == 3)
    });
    drop(tiers);
    assert!(matches!(
        loader.requests.recv_timeout(WAIT),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
    ));
    assert_eq!(fs::read(part(&fixture)).unwrap(), b"abc");
    let (tiers, _loader, events) = setup(&fixture);
    server.start(&tiers);
    server.request(3).write_all(b"HTTP/1.1 404 Not Found\r\n\r\n").unwrap();
    let failed = wait_for(&events, |state| state.download.is_none());
    let json = serde_json::to_value(failed).unwrap();
    assert_eq!(json["downloadError"]["id"], "pro");
    assert!(json["downloadError"]["message"].as_str().unwrap().contains("404"));
    assert!(server.start(&tiers).download_error.is_none());
    server
        .request(3)
        .write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 3-7/8\r\n\r\ndefgh")
        .unwrap();
    let installed = wait_for(&events, |state| state.download.is_none());
    assert!(installed.tiers[1].installed && installed.download_error.is_none());
}

#[test]
fn ignored_range_restarts_and_manual_switch_while_playing_wins() {
    let fixture = Fixture::new();
    let mut paths = fixture.paths();
    paths
        .custom
        .push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../assets/grand_piano.sf2"));
    let (tiers, mut engine, events) = start(paths);
    assert_eq!(settle(&mut engine, &events).active, "custom");
    fs::write(part(&fixture), b"old").unwrap();
    let server = Server::new();
    server.start(&tiers);
    let mut request = server.request(3);
    assert_eq!(tiers.snapshot().active, "custom");
    engine.handle(Msg::NoteOn {
        pitch: 60,
        velocity: 95,
        is_accomp: false,
        channel: 0,
        program: 0,
        is_drum: false,
    });
    let mut samples = [0.0_f32; 2048];
    engine.render(&mut samples, 2);
    assert!(samples.iter().any(|sample| sample.abs() > 0.01));
    while events.try_recv().is_ok() {}
    assert_eq!(tiers.select("plus").loading, Some("plus"));
    assert_eq!(settle(&mut engine, &events).active, "plus");
    write!(request, "HTTP/1.1 200 OK\r\nContent-Length: 8\r\n\r\nabcdefgh").unwrap();
    let done = wait_for(&events, |state| state.download.is_none());
    assert!(done.loading.is_none() && done.tiers[1].installed);
    assert_eq!(done.active, "plus");
    assert_eq!(fs::read(fixture.paths().package("pro").unwrap()).unwrap(), BODY);
}

#[test]
fn bad_responses_never_install_and_keep_only_resumable_parts() {
    for (response, message, retained) in [
        ("404 Not Found\r\n\r\n", "404", true),
        ("416 Range Not Satisfiable\r\n\r\n", "重新下载", false),
        (
            "206 Partial Content\r\nContent-Range: bytes 2-7/8\r\n\r\ndefgh",
            "重新下载",
            false,
        ),
        (
            "206 Partial Content\r\nContent-Range: bytes 3-7/9\r\n\r\ndefgh",
            "重新下载",
            false,
        ),
        ("206 Partial Content\r\n\r\ndefgh", "重新下载", false),
        ("200 OK\r\n\r\nabc", "重试", true),
        ("200 OK\r\n\r\nabcdefghi", "重新下载", false),
        ("200 OK\r\nContent-Length: 9\r\n\r\nabcdefghi", "重新下载", false),
        ("200 OK\r\n\r\nabcdefgX", "校验", false),
    ] {
        let fixture = Fixture::new();
        let (tiers, _loader, events) = setup(&fixture);
        fs::write(part(&fixture), b"abc").unwrap();
        let server = Server::new();
        server.start(&tiers);
        server
            .request(3)
            .write_all(format!("HTTP/1.1 {response}").as_bytes())
            .unwrap();
        let failed = wait_for(&events, |state| state.download.is_none());
        let error = failed.download_error.unwrap();
        assert_eq!(error.id, "pro");
        assert!(error.message.contains(message), "{response} -> {}", error.message);
        assert!(failed.error.is_none() && !tiers.snapshot().tiers[1].installed);
        assert_eq!(part(&fixture).exists(), retained, "{response}");
    }
}

#[test]
fn disk_failures_have_actionable_messages() {
    for (kind, message) in [
        (io::ErrorKind::StorageFull, "空间"),
        (io::ErrorKind::PermissionDenied, "权限"),
    ] {
        let fixture = Fixture::new();
        let (tiers, _loader, events) = setup(&fixture);
        let server = Server::new();
        fs::write(part(&fixture), b"abc").unwrap();
        server.start_with_failure(&tiers, Some(kind));
        server
            .request(3)
            .write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 3-7/8\r\n\r\ndefgh")
            .unwrap();
        let failed = wait_for(&events, |state| state.download.is_none());
        assert!(failed.download_error.unwrap().message.contains(message));
        assert!(!failed.tiers[1].installed && !tiers.snapshot().tiers[1].installed);
        assert_eq!(fs::read(part(&fixture)).unwrap(), b"abc");
    }
    let fixture = Fixture::new();
    fs::write(fixture.0.join("data"), b"blocked").unwrap();
    let (tiers, _loader, events) = setup(&fixture);
    Server::new().start(&tiers);
    let failed = wait_for(&events, |state| state.download.is_none());
    assert!(failed.download_error.unwrap().message.contains("写入"));
    assert!(!failed.tiers[1].installed);
}

#[test]
#[ignore = "Set LAPTOPPIANO_PACKS to the folder containing piano-pro.sf2"]
fn real_pro_disconnect_restart_resume_verify_install_and_reload() {
    let fixture = Fixture::new();
    let source = PathBuf::from(std::env::var_os("LAPTOPPIANO_PACKS").unwrap()).join("piano-pro.sf2");
    let copy = fixture.0.join("source.sf2");
    assert_eq!(fs::copy(source, &copy).unwrap(), PRO.size);
    let mut file = fs::File::open(copy).unwrap();
    let server = Server::new();
    let split = 4 * 1024 * 1024;
    {
        let (tiers, _loader, events) = setup(&fixture);
        tiers.start_download(PRO, server.url());
        let mut stream = server.request(0);
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", PRO.size).unwrap();
        io::copy(&mut (&mut file).take(split), &mut stream).unwrap();
        drop(stream);
        let failed = wait_for(&events, |state| state.download.is_none());
        assert!(failed.download_error.unwrap().message.contains("网络"));
        assert!(!failed.tiers[1].installed);
        assert_eq!(part(&fixture).metadata().unwrap().len(), split);
    }
    let (tiers, mut engine, events) = start(fixture.paths());
    assert_eq!(settle(&mut engine, &events).active, "plus");
    tiers.start_download(PRO, server.url());
    let mut stream = server.request(split);
    write!(
        stream,
        "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {split}-{}/{}\r\nContent-Length: {}\r\n\r\n",
        PRO.size - 1,
        PRO.size,
        PRO.size - split
    )
    .unwrap();
    assert_eq!(io::copy(&mut file, &mut stream).unwrap(), PRO.size - split);
    drop(stream);
    let verifying = wait_for(&events, |state| {
        state
            .download
            .as_ref()
            .is_some_and(|progress| progress.phase == "verifying")
    });
    assert_eq!(verifying.download.unwrap().received, PRO.size);
    assert!(tiers.cancel_download().download.is_none());
    assert!(!tiers.snapshot().tiers[1].installed);
    assert!(tiers.start_download(PRO, server.url()).download_error.is_none());
    wait_for(&events, |state| state.download.is_some());
    let installed = wait_for(&events, |state| state.download.is_none());
    assert!(installed.tiers[1].installed && installed.download_error.is_none());
    assert_eq!(installed.loading, Some("pro"));
    assert!(!part(&fixture).exists());
    assert_eq!(settle(&mut engine, &events).active, "pro");
    drop((tiers, engine));
    assert_eq!(
        fs::read_to_string(fixture.0.join("data/piano-tier.txt")).unwrap(),
        "pro"
    );
    let (_tiers, mut engine, events) = start(fixture.paths());
    assert_eq!(settle(&mut engine, &events).active, "pro");
}
