use super::{PianoTierState, Shared, Tiers};
use reqwest::{header, Client, StatusCode};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::future::{poll_fn, Future};
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::{mpsc, Arc};
use std::task::Poll;
use std::time::{Duration, Instant};
use tauri::async_runtime;

#[derive(Clone, Copy)]
pub(super) struct Package {
    pub(super) id: &'static str,
    pub(super) size: u64,
    pub(super) sha256: &'static str,
    #[cfg(test)]
    pub(super) fail_write: Option<io::ErrorKind>,
}

pub(super) const PRO: Package = Package {
    id: "pro",
    size: 399_345_188,
    #[cfg(test)]
    fail_write: None,
    sha256: "687a864951447089c0f97c681d9156bcd33684a3124e7994e8f67218d1dd1995",
};
const ULTRA: Package = Package {
    id: "ultra",
    size: 380_604_072,
    #[cfg(test)]
    fail_write: None,
    sha256: "0f45d7f693158e7146e17df3d9807cf933063f12abc369f39028fc87fa5534d5",
};

pub(super) fn package(id: &str) -> Option<Package> {
    [PRO, ULTRA].into_iter().find(|pack| pack.id == id)
}

#[derive(Clone, Serialize)]
pub(super) struct Progress {
    pub(super) id: &'static str,
    pub(super) received: u64,
    total: u64,
    pub(super) phase: &'static str,
    #[serde(skip)]
    pub(super) auto_select: bool,
    #[serde(skip)]
    cancel: async_runtime::Sender<()>,
}

#[derive(Clone, Serialize)]
pub(super) struct DownloadError {
    pub(super) id: &'static str,
    pub(super) message: &'static str,
}

pub(super) struct Job {
    package: Package,
    url: String,
    cancel: async_runtime::Sender<()>,
    cancelled: async_runtime::Receiver<()>,
}

impl Drop for Tiers {
    fn drop(&mut self) {
        if let Ok(mut state) = self.shared.state.lock() {
            if let Some(progress) = state.download.take() {
                let _ = progress.cancel.try_send(());
            }
        }
    }
}

impl Tiers {
    pub fn download(&self, id: &str) -> PianoTierState {
        let Some(pack) = package(id) else {
            let state = self.shared.state.lock().unwrap();
            if state.download.is_some() {
                return state.clone();
            }
            drop(state);
            return self.select(id);
        };
        let url = format!("https://github.com/Rogerhub212/LaptopPiano/releases/download/soundfonts-v1/piano-{id}.sf2");
        self.start_download(pack, url)
    }

    pub(super) fn start_download(&self, package: Package, url: String) -> PianoTierState {
        let id = package.id;
        let tiers = self.shared.paths.installed();
        let mut state = self.shared.state.lock().unwrap();
        if state.download.is_some() {
            return state.clone();
        }
        state.tiers = tiers;
        state.download_error = None;
        if state.tiers.iter().any(|tier| tier.id == id && tier.installed) {
            self.shared.select(&mut state, &self.requests, id);
            return state.clone();
        }
        let (cancel, cancelled) = async_runtime::channel(1);
        state.download = Some(Progress {
            id,
            received: 0,
            total: package.size,
            phase: "downloading",
            auto_select: true,
            cancel: cancel.clone(),
        });
        if self
            .downloads
            .send(Job {
                package,
                url,
                cancel,
                cancelled,
            })
            .is_err()
        {
            state.download = None;
            state.download_error = Some(DownloadError {
                id,
                message: "下载服务已停止，请重启应用后重试。",
            });
        }
        (self.shared.emit)(state.clone());
        state.clone()
    }

    pub fn cancel_download(&self) -> PianoTierState {
        let mut state = self.shared.state.lock().unwrap();
        if let Some(progress) = state.download.take() {
            let _ = progress.cancel.try_send(());
            (self.shared.emit)(state.clone());
        }
        state.clone()
    }
}

pub(super) fn worker(shared: Arc<Shared>, requests: mpsc::Sender<(u64, &'static str)>) -> mpsc::Sender<Job> {
    let (send, receive) = mpsc::channel::<Job>();
    std::thread::spawn(move || {
        for mut job in receive {
            if !job.cancelled.is_empty() {
                continue;
            }
            let id = job.package.id;
            let result = job.install(&shared);
            let mut state = shared.state.lock().unwrap();
            let Some(progress) = state
                .download
                .take_if(|progress| progress.cancel.same_channel(&job.cancel))
            else {
                continue;
            };
            match result {
                Ok(()) => {
                    if let Some(tier) = state.tiers.iter_mut().find(|tier| tier.id == id) {
                        tier.installed = true;
                    }
                    if progress.auto_select && (state.active != id || state.loading.is_some()) {
                        shared.select(&mut state, &requests, id);
                        continue;
                    }
                }
                Err(message) => state.download_error = Some(DownloadError { id, message }),
            }
            (shared.emit)(state.clone());
        }
    });
    send
}

const NETWORK: &str = "网络连接中断，请检查网络后重试，可继续下载。";
const INVALID: &str = "音色包大小或校验结果不正确，请重新下载。";
const WRITE: &str = "无法写入音色目录，请检查目录和写入权限后重试。";
type Result = std::result::Result<(), &'static str>;

fn disk_error(error: io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "磁盘空间不足，请清理空间后重试。",
        io::ErrorKind::PermissionDenied => "没有音色目录的写入权限，请检查权限后重试。",
        _ => WRITE,
    }
}

fn discard(part: &Path) -> Result {
    match fs::remove_file(part) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(disk_error(error)),
        _ => Err(INVALID),
    }
}

impl Job {
    fn install(&mut self, shared: &Shared) -> Result {
        let Package { id, size, sha256, .. } = self.package;
        let dir = shared.paths.data.as_ref().ok_or(WRITE)?.join("soundfonts");
        fs::create_dir_all(&dir).map_err(disk_error)?;
        let part = dir.join(format!("piano-{id}.sf2.part"));
        let offset = match fs::metadata(&part) {
            Ok(info) => info.len(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => 0,
            Err(error) => return Err(disk_error(error)),
        };
        if offset > size {
            return discard(&part);
        }
        if offset < size {
            let mut last = None;
            let mut transfer = std::pin::pin!(transfer(&self.url, &part, offset, self.package, |received| {
                if last.is_none_or(|time: Instant| time.elapsed() >= Duration::from_millis(200)) {
                    Self::progress(shared, &self.cancel, received, "downloading");
                    last = Some(Instant::now());
                }
            }));
            async_runtime::block_on(poll_fn(|context| {
                if self.cancelled.poll_recv(context).is_ready() {
                    return Poll::Ready(Err(NETWORK));
                }
                transfer.as_mut().poll(context)
            }))?;
        }
        Self::progress(shared, &self.cancel, size, "verifying");
        let mut file = File::open(&part).map_err(disk_error)?;
        let mut hash = Sha256::new();
        let mut buffer = vec![0; 256 * 1024];
        let mut count = 0;
        while self.cancelled.is_empty() {
            let read = file.read(&mut buffer).map_err(disk_error)?;
            if read == 0 {
                break;
            }
            count += read as u64;
            hash.update(&buffer[..read]);
        }
        drop(file);
        let digest: String = hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
        if !self.cancelled.is_empty() {
            return Ok(());
        }
        if count != size || digest != sha256 {
            return discard(&part);
        }
        let target = dir.join(format!("piano-{id}.sf2"));
        if target.is_file() {
            return fs::remove_file(part).map_err(disk_error);
        }
        if self.cancelled.is_empty() {
            fs::rename(part, target).map_err(disk_error)?;
        }
        Ok(())
    }

    fn progress(shared: &Shared, cancel: &async_runtime::Sender<()>, received: u64, phase: &'static str) {
        let mut state = shared.state.lock().unwrap();
        if let Some(progress) = state
            .download
            .as_mut()
            .filter(|progress| progress.cancel.same_channel(cancel))
        {
            progress.received = received;
            progress.phase = phase;
            (shared.emit)(state.clone());
        }
    }
}

async fn transfer(url: &str, part: &Path, offset: u64, package: Package, mut progress: impl FnMut(u64)) -> Result {
    let total = package.size;
    let builder = Client::builder()
        .user_agent("LaptopPiano")
        .https_only(true)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30));
    #[cfg(test)]
    let builder = {
        assert!(url.starts_with("http://127.0.0.1:"));
        builder
            .https_only(false)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
    };
    let mut request = builder.build().map_err(|_| NETWORK)?.get(url);
    if offset > 0 {
        request = request.header(header::RANGE, format!("bytes={offset}-"));
    }
    let mut response = request.send().await.map_err(|_| NETWORK)?;
    let mut received = match response.status() {
        StatusCode::OK => 0,
        StatusCode::PARTIAL_CONTENT => {
            let expected = format!("bytes {offset}-{}/{total}", total - 1);
            if !response
                .headers()
                .get(header::CONTENT_RANGE)
                .is_some_and(|value| value == expected.as_str())
            {
                return discard(part);
            }
            offset
        }
        StatusCode::RANGE_NOT_SATISFIABLE => return discard(part),
        StatusCode::NOT_FOUND => return Err("未找到音色包（404），请稍后重试或手动安装。"),
        _ => return Err("下载服务器暂时不可用，请稍后重试。"),
    };
    if response
        .content_length()
        .is_some_and(|length| length > total - received)
    {
        return discard(part);
    }
    let mut file = OpenOptions::new()
        .create(true)
        .write(true)
        .append(received > 0)
        .truncate(received == 0)
        .open(part)
        .map_err(disk_error)?;
    if received > 0 {
        progress(received);
    }
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        if chunk.len() as u64 > total - received {
            drop(file);
            return discard(part);
        }
        #[cfg(test)]
        if let Some(kind) = package.fail_write {
            return Err(disk_error(kind.into()));
        }
        file.write_all(&chunk).map_err(disk_error)?;
        received += chunk.len() as u64;
        progress(received);
    }
    if received != total {
        return Err("音色包下载不完整，请检查网络后重试，可继续下载。");
    }
    file.sync_all().map_err(disk_error)
}
