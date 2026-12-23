use std::{
    collections::{HashMap, HashSet},
    pin::Pin,
    sync::{Arc, Mutex},
    time::Duration,
};

use serde::Serialize;
use serde_json::{Value, json};
use tokio::{
    sync::{Notify, mpsc},
    time::{Instant, sleep, timeout},
};
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::{
    VERSION,
    api::{Device, Http, PollReply, Printer, Ticket},
    config::Store,
    discover, journal,
    journal::{Journal, TicketState},
    log::Log,
    platform,
    printer::{self, PrintError},
    update::Updater,
};

const SECOND: Duration = Duration::from_secs(1);
const POLL_TIMEOUT: Duration = Duration::from_secs(40); // máy chủ giữ kết nối tối đa 20 giây
const SEND_TIMEOUT: Duration = Duration::from_secs(15);
const REVOKED_PAUSE: Duration = Duration::from_secs(5 * 60);
const MAX_WAIT: Duration = Duration::from_secs(10);

/// Các trạng thái hiện trên trang của trạm và ở khay hệ thống.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
pub enum State {
    #[serde(rename = "chua-ghep")]
    Unpaired,
    #[serde(rename = "dang-noi")]
    Trying,
    #[serde(rename = "dang-noi-tot")]
    Online,
    #[serde(rename = "mat-ket-noi")]
    Offline,
    #[serde(rename = "da-go")]
    Revoked,
}

pub type Task<T> = Pin<Box<dyn Future<Output = T> + Send>>;
pub type SendFn = Box<dyn Fn(Printer, Vec<u8>) -> Task<Result<(), PrintError>> + Send + Sync>;
pub type ScanFn = Box<dyn Fn() -> Task<Vec<Device>> + Send + Sync>;

pub struct Agent {
    pub store: Store,
    pub journal: Journal,
    pub log: Log,
    pub updater: Updater,
    pub http: Http,
    pub send: SendFn,
    pub scan: ScanFn,
    live: Mutex<Live>,
    paired: Notify,
    results: Notify,
    jobs: TaskTracker,
}

/// Tình trạng lúc này của trạm.
struct Live {
    state: State,
    problem: String,
    since: Instant,
    since_ms: i64,
    /// Phiếu đang gửi hoặc đang xếp hàng tới máy in.
    busy: HashSet<String>,
    /// Mỗi máy in một hàng riêng, in lần lượt đúng thứ tự nhận.
    queues: HashMap<String, mpsc::UnboundedSender<Ticket>>,
    scanning: bool,
    devices: Vec<Device>,
    last_work: Option<Instant>,
    /// Cắt kết nối đang chờ khi vừa ghép.
    restart: Option<CancellationToken>,
}

#[derive(Serialize)]
pub struct Status {
    pub version: &'static str,
    pub state: State,
    pub problem: String,
    pub since: i64,
    pub server: String,
    pub agent: String,
    pub branch: String,
    pub scanning: bool,
    pub devices: Vec<Device>,
    pub recent: Vec<journal::Entry>,
    pub log: Vec<String>,
}

/// Chờ hết giờ, có tín hiệu, hoặc tới lúc dừng chương trình.
async fn pause(stop: &CancellationToken, time: Duration, signal: Option<&Notify>) {
    let signal = async {
        match signal {
            Some(s) => s.notified().await,
            None => std::future::pending().await,
        }
    };
    tokio::select! {
        () = stop.cancelled() => {}
        () = sleep(time) => {}
        () = signal => {}
    }
}

impl Agent {
    pub fn new(store: Store, journal: Journal, log: Log, updater: Updater, http: Http) -> Self {
        Self {
            store,
            journal,
            log,
            updater,
            http,
            send: Box::new(|p, data| Box::pin(printer::send_ticket(p, data))),
            scan: Box::new(|| Box::pin(discover::find_printers())),
            live: Mutex::new(Live {
                state: State::Trying,
                problem: String::new(),
                since: Instant::now(),
                since_ms: journal::now_ms(),
                busy: HashSet::new(),
                queues: HashMap::new(),
                scanning: false,
                devices: Vec::new(),
                last_work: None,
                restart: None,
            }),
            paired: Notify::new(),
            results: Notify::new(),
            jobs: TaskTracker::new(),
        }
    }

    pub fn status(&self) -> Status {
        let cfg = self.store.get();
        let live = self.live.lock().unwrap();
        Status {
            version: VERSION,
            state: live.state,
            problem: live.problem.clone(),
            since: live.since_ms,
            server: cfg.server,
            agent: cfg.agent,
            branch: cfg.branch,
            scanning: live.scanning,
            devices: live.devices.clone(),
            recent: self.journal.recent(20),
            log: self.log.recent(80),
        }
    }

    fn set(&self, state: State, problem: &str) {
        {
            let mut live = self.live.lock().unwrap();
            live.problem = problem.into();
            if live.state == state {
                return;
            }
            live.state = state;
            live.since = Instant::now();
            live.since_ms = journal::now_ms();
        }
        match state {
            State::Online => self.log.line("Đã nối với máy chủ"),
            State::Offline => self.log.line(format!("Mất kết nối: {problem}")),
            State::Revoked => self.log.line("Trạm đã bị gỡ trên trang Quản lý"),
            State::Unpaired | State::Trying => {}
        }
    }

    pub async fn run(self: &Arc<Self>, stop: &CancellationToken) {
        tokio::join!(self.poll_loop(stop), self.report_loop(stop));
        // Phiếu đang gửi dở thì chờ gửi xong, để không phải hỏi thu ngân "có thể đã in".
        self.live.lock().unwrap().queues.clear();
        self.jobs.close();
        let _ = timeout(Duration::from_secs(10), self.jobs.wait()).await;
    }

    fn holding(&self) -> Vec<String> {
        // Xem phiếu đang gửi trước rồi mới xem sổ: phiếu xong đúng lúc này vẫn có mặt ở một trong hai nơi.
        let mut keys: Vec<String> = self.live.lock().unwrap().busy.iter().cloned().collect();
        keys.extend(self.journal.pending().into_iter().map(|r| r.key));
        keys
    }

    async fn poll_loop(self: &Arc<Self>, stop: &CancellationToken) {
        let mut wait = SECOND;
        let mut trimmed = false;
        while !stop.is_cancelled() {
            let mut cfg = self.store.get();
            if cfg.key.is_empty() {
                self.set(State::Unpaired, "");
                pause(stop, Duration::from_secs(3600), Some(&self.paired)).await;
                wait = SECOND;
                continue;
            }
            let restart = stop.child_token();
            let scanning = {
                let mut live = self.live.lock().unwrap();
                live.restart = Some(restart.clone());
                live.scanning
            };
            let body = json!({
                "version": VERSION,
                "platform": platform::NAME,
                "holding": self.holding(),
                "scanning": scanning,
            });
            let reply = tokio::select! {
                r = self.http.post::<PollReply>(&cfg, "/api/tram-in/lay", &body, POLL_TIMEOUT) => r,
                () = restart.cancelled() => {
                    wait = SECOND;
                    continue;
                }
            };
            if stop.is_cancelled() {
                return;
            }
            if self.store.get().key != cfg.key {
                wait = SECOND; // vừa ghép lại, kết quả này của lần ghép cũ
                continue;
            }
            let r = match reply {
                Ok(r) => r,
                Err(e) if e.revoked() => {
                    self.set(State::Revoked, &e.message);
                    pause(stop, REVOKED_PAUSE, Some(&self.paired)).await;
                    continue;
                }
                Err(e) => {
                    self.set(State::Offline, &e.message);
                    pause(stop, wait, Some(&self.paired)).await;
                    wait = (wait * 2).min(MAX_WAIT);
                    continue;
                }
            };
            wait = SECOND;
            self.set(State::Online, "");
            if r.agent != cfg.agent || r.branch != cfg.branch {
                (cfg.agent, cfg.branch) = (r.agent, r.branch);
                let _ = self.store.set(cfg.clone());
            }
            for t in r.tickets {
                self.take(t);
            }
            if r.scan {
                self.start_scan(stop);
            }
            let steady = self.live.lock().unwrap().since.elapsed() > Duration::from_secs(60);
            if steady {
                self.updater.healthy();
                if !trimmed {
                    trimmed = true;
                    platform::trim_memory();
                }
            }
            self.consider_update(&cfg, r.release);
        }
    }

    /// Nhận một phiếu. Phiếu đã in rồi thì chỉ báo lại kết quả (8B.4).
    fn take(self: &Arc<Self>, t: Ticket) {
        let mut live = self.live.lock().unwrap();
        if live.busy.contains(&t.key) {
            return;
        }
        if let Some(TicketState::Printed | TicketState::Unsure) = self.journal.state(&t.key) {
            self.journal.again(&t.key);
            self.results.notify_one();
            return;
        }
        live.busy.insert(t.key.clone());
        let queue = live
            .queues
            .entry(t.printer.id.clone())
            .or_insert_with(|| self.start_printer());
        let _ = queue.send(t);
    }

    fn start_printer(self: &Arc<Self>) -> mpsc::UnboundedSender<Ticket> {
        let (queue, mut tickets) = mpsc::unbounded_channel();
        let me = self.clone();
        self.jobs.spawn(async move {
            while let Some(t) = tickets.recv().await {
                me.print(t).await;
            }
        });
        queue
    }

    async fn print(&self, t: Ticket) {
        let Ticket {
            key,
            title,
            printer,
            data,
        } = t;
        let name = printer.name.clone();
        if let Err(e) = self.journal.begin(&key, &title, &name) {
            self.log.line(format!("Không ghi được sổ phiếu: {e}"));
        }
        let result = (self.send)(printer, data).await;
        if let Err(e) = self.journal.finish(&key, &result) {
            self.log.line(format!("Không ghi được sổ phiếu: {e}"));
        }
        self.log.line(match &result {
            Ok(()) => format!("Đã in {title} ở {name}"),
            Err(e) => format!("Lỗi in {title} ở {name}: {e}"),
        });
        {
            let mut live = self.live.lock().unwrap();
            live.busy.remove(&key);
            live.last_work = Some(Instant::now());
        }
        self.results.notify_one();
    }

    async fn report_loop(&self, stop: &CancellationToken) {
        let mut wait = SECOND;
        while !stop.is_cancelled() {
            let results = self.journal.pending();
            let cfg = self.store.get();
            let _ = self.journal.flush(); // vừa hết đầy đĩa thì ghi bù ngay, không chờ phiếu sau
            if results.is_empty() || cfg.key.is_empty() {
                pause(stop, Duration::from_secs(30), Some(&self.results)).await;
                continue;
            }
            let body = json!({ "results": results });
            let sent = tokio::select! {
                r = self.http.post::<Value>(&cfg, "/api/tram-in/ket-qua", &body, SEND_TIMEOUT) => r,
                () = stop.cancelled() => return,
            };
            if sent.is_err() {
                pause(stop, wait, None).await;
                wait = (wait * 2).min(MAX_WAIT);
                continue;
            }
            wait = SECOND;
            self.journal.reported(&results);
        }
    }

    fn start_scan(self: &Arc<Self>, stop: &CancellationToken) {
        {
            let mut live = self.live.lock().unwrap();
            if live.scanning {
                return;
            }
            live.scanning = true;
        }
        let (me, stop) = (self.clone(), stop.clone());
        tokio::spawn(stop.clone().run_until_cancelled_owned(async move {
            let found = (me.scan)().await;
            me.log.line(format!("Tìm thấy {} máy in", found.len()));
            let body = json!({ "devices": found });
            let sent = me
                .http
                .post::<Value>(&me.store.get(), "/api/tram-in/may-in", &body, SEND_TIMEOUT)
                .await;
            if let Err(e) = sent {
                me.log
                    .line(format!("Chưa gửi được danh sách máy in: {}", e.message));
                pause(&stop, Duration::from_secs(5), None).await; // máy chủ sẽ nhắc lại
            }
            let mut live = me.live.lock().unwrap();
            live.scanning = false;
            live.devices = found;
        }));
    }

    /// Ghép trạm với quán bằng mã một lần lấy ở trang Quản lý. Trang của trạm ai dùng máy tính này cũng mở
    /// được, nên trạm đang ghép thì không cho ghép sang nơi khác hay bỏ ghép ở đây.
    pub async fn pair(&self, server: &str, code: &str) -> Result<(), String> {
        let revoked = self.live.lock().unwrap().state == State::Revoked;
        if !self.store.get().key.is_empty() && !revoked {
            return Err(
                "Trạm đang ghép với quán. Muốn ghép lại thì bấm Gỡ ở trang Quản lý trước.".into(),
            );
        }
        let cfg = self
            .http
            .pair(server, code, &platform::computer_name())
            .await
            .map_err(|e| e.message)?;
        self.store.set(cfg.clone()).map_err(|e| e.to_string())?;
        self.log.line(format!(
            "Đã ghép với {}, trạm {}, {}",
            cfg.server, cfg.agent, cfg.branch
        ));
        self.set(State::Trying, "");
        self.reconnect();
        Ok(())
    }

    /// Bỏ kết nối đang chờ, gọi lại máy chủ ngay.
    pub fn reconnect(&self) {
        if let Some(restart) = &self.live.lock().unwrap().restart {
            restart.cancel();
        }
        self.paired.notify_one();
    }

    /// Không in gì trong hai phút, cập nhật lúc này không làm chậm quán.
    pub fn idle(&self) -> bool {
        let live = self.live.lock().unwrap();
        live.busy.is_empty()
            && !live.scanning
            && live
                .last_work
                .is_none_or(|t| t.elapsed() > Duration::from_secs(120))
    }
}
