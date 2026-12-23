use std::{
    fs,
    io::Read,
    net::{IpAddr, Ipv4Addr},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use ed25519_dalek::{Signer, SigningKey};
use http_body_util::{BodyExt, Full};
use hyper::{Request, StatusCode, body::Bytes};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use socket2::SockRef;
use tokio::{net::TcpListener, task::JoinHandle, time::sleep};
use tokio_util::sync::CancellationToken;

use crate::{
    VERSION,
    agent::{Agent, State},
    api::{Device, Http, Printer, Ticket},
    config::{Config, Store, clean_server},
    discover::{local_targets, scan_lan},
    journal::{Journal, Outcome, TicketState},
    local_ui,
    log::Log,
    platform,
    printer::{PrintError, allowed_printer, send_lan, send_ticket},
    update::{Release, Updater, can_start, check_swap, hex, newer, settle_swap, swap_exe},
};

async fn eventually(what: &str, ok: impl Fn() -> bool) {
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until {
        if ok() {
            return;
        }
        sleep(Duration::from_millis(5)).await;
    }
    panic!("chờ mãi không thấy: {what}");
}

/// Máy chủ giả: giao phiếu trong hàng, ghi lại kết quả.
#[derive(Default)]
struct ShopState {
    queue: Vec<Value>,
    results: Vec<Outcome>,
    holding: Vec<Vec<String>>,
    devices: Vec<Value>,
    scan: bool,
    revoked: bool,
    down: bool,   // rớt mạng: mọi lời gọi đều đứt
    silent: bool, // kết nối chết: gọi tới thì không bao giờ trả lời
}

struct Shop {
    url: String,
    state: Arc<Mutex<ShopState>>,
    stop: CancellationToken,
}

impl Drop for Shop {
    fn drop(&mut self) {
        self.stop.cancel();
    }
}

impl Shop {
    async fn open() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let shop = Self {
            url: format!("http://{}", listener.local_addr().unwrap()),
            state: Arc::default(),
            stop: CancellationToken::new(),
        };
        let state = shop.state.clone();
        tokio::spawn(local_ui::accept(listener, shop.stop.clone(), move |req| {
            let state = state.clone();
            async move {
                let (head, body) = req.into_parts();
                let body = body.collect().await.map(|b| b.to_bytes());
                let input: Value = serde_json::from_slice(&body.unwrap_or_default()).unwrap();
                if state.lock().unwrap().down {
                    return Err(std::io::Error::other("rớt mạng"));
                }
                let (status, out) = answer(&state, head.uri.path(), input).await;
                Ok(local_ui::reply(status, &out))
            }
        }));
        shop
    }

    fn set(&self, f: impl FnOnce(&mut ShopState)) {
        f(&mut self.state.lock().unwrap());
    }

    fn give(&self, tickets: &[(&str, &str)]) {
        let tickets = tickets.iter().map(|(key, printer)| {
            json!({
                "key": key, "title": format!("Phiếu {key}"), "data": BASE64.encode(key),
                "printer": { "id": printer, "name": format!("Máy {printer}"), "windows": null, "host": "", "port": 9100 },
            })
        });
        self.set(|s| s.queue.extend(tickets));
    }

    /// Số lần máy chủ nhận kết quả của phiếu, và kết quả cuối.
    fn got(&self, key: &str) -> (usize, Option<Outcome>) {
        let s = self.state.lock().unwrap();
        let mut of_key = s.results.iter().filter(|r| r.key == key);
        (of_key.clone().count(), of_key.next_back().cloned())
    }

    fn printed(&self, key: &str) -> bool {
        self.got(key).1.is_some_and(|r| r.ok)
    }

    fn unsure(&self, key: &str) -> bool {
        self.got(key)
            .1
            .is_some_and(|r| r.unsure && !r.ok && !r.error.is_empty())
    }
}

async fn answer(state: &Mutex<ShopState>, path: &str, input: Value) -> (StatusCode, Value) {
    let ok = |v| (StatusCode::OK, v);
    match path {
        "/api/tram-in/ghep" if input["code"] == "K7PM-4QXT" => {
            ok(json!({ "key": "khoa-moi", "agent": "Quầy", "branch": "Chi nhánh Quận 3" }))
        }
        "/api/tram-in/ghep" => (
            StatusCode::NOT_FOUND,
            json!({ "error": { "code": "NOT_FOUND", "message": "Mã ghép không đúng hoặc đã hết hạn." } }),
        ),
        "/api/tram-in/lay" => {
            let holding = serde_json::from_value(input["holding"].clone()).unwrap();
            let silent = {
                let mut s = state.lock().unwrap();
                s.holding.push(holding);
                s.silent
            };
            if silent {
                std::future::pending::<()>().await;
            }
            for _ in 0..20 {
                // giữ kết nối một lúc như máy chủ thật
                {
                    let mut s = state.lock().unwrap();
                    if s.revoked {
                        return (
                            StatusCode::UNAUTHORIZED,
                            json!({ "error": { "code": "AGENT_REVOKED", "message": "Trạm in này đã bị gỡ." } }),
                        );
                    }
                    if !s.queue.is_empty() || s.scan {
                        let tickets = std::mem::take(&mut s.queue);
                        let scan = std::mem::take(&mut s.scan);
                        return ok(poll_reply(tickets, scan));
                    }
                }
                sleep(Duration::from_millis(5)).await;
            }
            ok(poll_reply(vec![], false))
        }
        "/api/tram-in/ket-qua" => {
            let results: Vec<Outcome> = serde_json::from_value(input["results"].clone()).unwrap();
            state.lock().unwrap().results.extend(results);
            ok(json!({ "ok": true }))
        }
        "/api/tram-in/may-in" => {
            state.lock().unwrap().devices = input["devices"].as_array().unwrap().clone();
            ok(json!({ "ok": true }))
        }
        _ => panic!("trạm gọi {path}"),
    }
}

fn poll_reply(tickets: Vec<Value>, scan: bool) -> Value {
    json!({
        "tickets": tickets, "scan": scan, "agent": "Quầy", "branch": "Chi nhánh Quận 3", "release": null,
    })
}

/// Máy in giả: ghi lại từng phiếu nhận được.
#[derive(Clone, Default)]
struct FakePrinter {
    pages: Arc<Mutex<Vec<String>>>,
    fail: Arc<Mutex<Option<PrintError>>>,
    delay: Duration,
}

impl FakePrinter {
    fn failing(e: PrintError) -> Self {
        let p = Self::default();
        *p.fail.lock().unwrap() = Some(e);
        p
    }
    fn fix(&self) {
        *self.fail.lock().unwrap() = None;
    }
    fn count(&self) -> usize {
        self.pages.lock().unwrap().len()
    }
    async fn send(self, p: Printer, data: Vec<u8>) -> Result<(), PrintError> {
        sleep(self.delay).await;
        if let Some(e) = self.fail.lock().unwrap().clone() {
            return Err(e);
        }
        let page = format!("{}:{}", p.id, String::from_utf8(data).unwrap());
        self.pages.lock().unwrap().push(page);
        Ok(())
    }
}

/// Trạm đang chạy trong bài thử.
struct Station {
    agent: Arc<Agent>,
    stop: CancellationToken,
    running: JoinHandle<()>,
}

impl Station {
    async fn stop(self) {
        self.stop.cancel();
        self.running.await.unwrap();
    }
}

impl std::ops::Deref for Station {
    type Target = Arc<Agent>;
    fn deref(&self) -> &Arc<Agent> {
        &self.agent
    }
}

fn new_agent(dir: &Path, printer: &FakePrinter) -> Agent {
    let store = Store::open(dir.join("cau-hinh.json")).unwrap();
    let journal = Journal::open(dir.join("phieu.jsonl")).unwrap();
    let log = Log::open(dir.join("nhat-ky.log"));
    let http = Http::new().unwrap();
    let mut agent = Agent::new(store, journal, log, Updater::new(dir), http);
    let printer = printer.clone();
    agent.send = Box::new(move |p, data| Box::pin(printer.clone().send(p, data)));
    agent.scan = Box::new(|| {
        Box::pin(async {
            vec![Device {
                kind: "windows",
                name: "XP-80C".into(),
                host: String::new(),
                port: 0,
                detail: String::new(),
            }]
        })
    });
    agent
}

fn run(agent: Agent) -> Station {
    let (agent, stop) = (Arc::new(agent), CancellationToken::new());
    let (a, s) = (agent.clone(), stop.clone());
    let running = tokio::spawn(async move { a.run(&s).await });
    Station {
        agent,
        stop,
        running,
    }
}

fn paired_with(shop: &Shop) -> Config {
    Config {
        server: shop.url.clone(),
        key: "khoa".into(),
        ..Config::default()
    }
}

fn start(dir: &Path, shop: &Shop, printer: &FakePrinter) -> Station {
    let agent = new_agent(dir, printer);
    if agent.store.get().key.is_empty() {
        agent.store.set(paired_with(shop)).unwrap();
    }
    run(agent)
}

#[tokio::test]
async fn in_roi_bao_ket_qua() {
    let (dir, shop, printer) = (temp(), Shop::open().await, FakePrinter::default());
    let a = start(dir.path(), &shop, &printer);
    shop.give(&[("A:0", "bep"), ("B:0", "bar")]);
    eventually("hai phiếu báo xong", || {
        shop.printed("A:0") && shop.printed("B:0")
    })
    .await;
    assert_eq!((shop.got("A:0").0, shop.got("B:0").0), (1, 1));
    eventually("trạng thái đang nối", || {
        a.status().state == State::Online
    })
    .await;
    let s = a.status();
    assert_eq!(s.branch, "Chi nhánh Quận 3");
    assert_eq!(s.recent.len(), 2);
}

#[tokio::test]
async fn may_in_loi_thi_bao_loi_va_in_lai_duoc() {
    let (dir, shop) = (temp(), Shop::open().await);
    let printer = FakePrinter::failing(PrintError::Failed("Máy in hết giấy".into()));
    let _a = start(dir.path(), &shop, &printer);
    shop.give(&[("A:0", "bep")]);
    eventually("báo lỗi", || {
        shop.got("A:0")
            .1
            .is_some_and(|r| r.error == "Máy in hết giấy" && !r.ok && !r.unsure)
    })
    .await;
    printer.fix();
    shop.give(&[("A:0", "bep")]); // máy chủ cho thử lại, cùng mã
    eventually("in lại được", || shop.printed("A:0")).await;
    assert_eq!(printer.count(), 1);
}

#[tokio::test]
async fn khong_ro_da_in_chua_thi_khong_in_lai() {
    let (dir, shop) = (temp(), Shop::open().await);
    let printer = FakePrinter::failing(PrintError::Unsure("Windows không cho biết".into()));
    let _a = start(dir.path(), &shop, &printer);
    shop.give(&[("A:0", "bep")]);
    eventually("báo không rõ", || shop.unsure("A:0")).await;
    printer.fix();
    shop.give(&[("A:0", "bep")]);
    eventually("báo lại lần hai", || shop.got("A:0").0 == 2).await;
    assert_eq!(printer.count(), 0, "tự in lại phiếu có thể đã ra giấy");
}

/// T8B.2 ở phía trạm: rớt mạng đúng lúc in xong, nối lại và được giao lại đúng phiếu đó.
#[tokio::test]
async fn rot_mang_luc_in_xong_khong_in_hai_lan() {
    let (dir, shop) = (temp(), Shop::open().await);
    let printer = FakePrinter {
        delay: Duration::from_millis(50),
        ..FakePrinter::default()
    };
    let a = start(dir.path(), &shop, &printer);
    shop.give(&[("A:0", "bep")]);
    eventually("đang in", || {
        a.journal.state("A:0") == Some(TicketState::Printing)
    })
    .await;
    shop.set(|s| s.down = true);
    eventually("in xong", || printer.count() == 1).await;
    eventually("thấy mất kết nối", || {
        a.status().state == State::Offline
    })
    .await;
    shop.set(|s| s.down = false);
    shop.give(&[("A:0", "bep")]);
    eventually("báo đã in", || shop.printed("A:0")).await;
    sleep(Duration::from_millis(50)).await;
    assert_eq!(printer.count(), 1);
    eventually("không còn giữ phiếu đã báo xong", || {
        shop.state
            .lock()
            .unwrap()
            .holding
            .last()
            .unwrap()
            .is_empty()
    })
    .await;
}

#[tokio::test]
async fn khoi_dong_lai_van_nho_phieu_da_in() {
    let (dir, shop, printer) = (temp(), Shop::open().await, FakePrinter::default());
    let a = start(dir.path(), &shop, &printer);
    shop.give(&[("A:0", "bep")]);
    eventually("trạm nhận được lời xác nhận", || {
        shop.got("A:0").0 == 1 && a.journal.pending().is_empty()
    })
    .await;
    a.stop().await;
    // Máy tắt đột ngột giữa lúc in một phiếu khác
    let journal = Journal::open(dir.path().join("phieu.jsonl")).unwrap();
    journal.begin("B:0", "Phiếu B", "Bếp").unwrap();
    drop(journal);

    let journal = Journal::open(dir.path().join("phieu.jsonl")).unwrap();
    assert_eq!(journal.state("B:0"), Some(TicketState::Unsure));
    drop(journal);
    let _a = start(dir.path(), &shop, &printer);
    eventually("báo không rõ đã in chưa", || {
        shop.got("B:0").1.is_some_and(|r| r.unsure && !r.ok)
    })
    .await;
    shop.give(&[("A:0", "bep"), ("B:0", "bep"), ("B:1", "bep")]);
    eventually("lượt mới của B được in", || shop.printed("B:1")).await;
    eventually("A được báo lại", || {
        shop.got("A:0").0 == 2 && shop.printed("A:0")
    })
    .await;
    assert_eq!(*printer.pages.lock().unwrap(), ["bep:A:0", "bep:B:1"]);
}

/// Đang gửi dở mà Windows bảo dừng thì gửi nốt, và nhớ là đã in.
#[tokio::test]
async fn tat_tram_giua_luc_in_thi_in_not() {
    let (dir, shop) = (temp(), Shop::open().await);
    let printer = FakePrinter {
        delay: Duration::from_millis(100),
        ..FakePrinter::default()
    };
    let a = start(dir.path(), &shop, &printer);
    shop.give(&[("A:0", "bep")]);
    eventually("đang in", || {
        a.journal.state("A:0") == Some(TicketState::Printing)
    })
    .await;
    a.stop().await;
    assert_eq!(printer.count(), 1);
    let journal = Journal::open(dir.path().join("phieu.jsonl")).unwrap();
    assert_eq!(journal.state("A:0"), Some(TicketState::Printed));
}

#[tokio::test]
async fn may_in_cham_khong_chan_may_khac() {
    let (dir, shop) = (temp(), Shop::open().await);
    let order = Arc::new(Mutex::new(Vec::new()));
    let mut agent = new_agent(dir.path(), &FakePrinter::default());
    let seen = order.clone();
    agent.send = Box::new(move |p, data| {
        let seen = seen.clone();
        Box::pin(async move {
            if p.id == "cham" {
                sleep(Duration::from_millis(150)).await;
            }
            seen.lock().unwrap().push(String::from_utf8(data).unwrap());
            Ok(())
        })
    });
    let a = run(agent);
    eventually("chưa ghép", || a.status().state == State::Unpaired).await;
    a.store.set(paired_with(&shop)).unwrap();
    a.reconnect();
    shop.give(&[("1:0", "cham")]);
    eventually("đang in phiếu đầu", || {
        a.journal.state("1:0").is_some()
    })
    .await;
    shop.give(&[("2:0", "cham"), ("4:0", "cham"), ("3:0", "nhanh")]);
    eventually("đủ bốn phiếu", || shop.printed("4:0")).await;
    assert_eq!(*order.lock().unwrap(), ["3:0", "1:0", "2:0", "4:0"]);
}

#[tokio::test]
async fn ghep_bi_go_roi_ghep_lai() {
    let (dir, shop, other) = (temp(), Shop::open().await, Shop::open().await);
    let a = run(new_agent(dir.path(), &FakePrinter::default()));
    eventually("chưa ghép", || a.status().state == State::Unpaired).await;
    let wrong = a.pair(&shop.url, "SAI").await.unwrap_err();
    assert!(wrong.contains("hết hạn"), "mã sai phải báo rõ: {wrong}");
    shop.set(|s| s.scan = true);
    let page = format!("{}/dang-nhap", shop.url);
    a.pair(&page, "K7PM-4QXT").await.unwrap();
    eventually("nối được", || a.status().state == State::Online).await;
    eventually("gửi máy in tìm thấy", || {
        let s = shop.state.lock().unwrap();
        s.devices.len() == 1
            && s.devices[0]["name"] == "XP-80C"
            && s.devices[0]["kind"] == "windows"
    })
    .await;
    let again = Store::open(dir.path().join("cau-hinh.json")).unwrap().get();
    assert_eq!((again.key.as_str(), &again.server), ("khoa-moi", &shop.url));
    // Ai dùng máy này cũng mở được trang của trạm: đang ghép thì không cho đổi sang nơi khác.
    a.pair(&other.url, "K7PM-4QXT").await.unwrap_err();
    assert_eq!(a.store.get().server, shop.url);
    shop.set(|s| s.revoked = true);
    eventually("biết đã bị gỡ", || {
        a.status().state == State::Revoked
    })
    .await;
    a.pair(&other.url, "K7PM-4QXT").await.unwrap();
    eventually("nối sang nơi mới", || {
        a.status().state == State::Online && a.store.get().server == other.url
    })
    .await;
}

/// Máy vừa ngủ dậy: kết nối cũ đã chết mà không báo lỗi. Phải gọi lại ngay, không chờ nó hết giờ.
#[tokio::test]
async fn thuc_day_thi_goi_lai_ngay() {
    let (dir, shop) = (temp(), Shop::open().await);
    shop.set(|s| s.silent = true);
    let a = start(dir.path(), &shop, &FakePrinter::default());
    eventually("đang chờ ở kết nối chết", || {
        !shop.state.lock().unwrap().holding.is_empty()
    })
    .await;
    shop.set(|s| s.silent = false);
    shop.give(&[("A:0", "bep")]);
    a.reconnect();
    eventually("in được ngay", || shop.printed("A:0")).await;
}

#[tokio::test]
async fn khong_goi_duoc_thi_bao_de_hieu() {
    let dir = temp();
    let agent = new_agent(dir.path(), &FakePrinter::default());
    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let e = agent.pair(&addr, "K7PM-4QXT").await.unwrap_err();
    assert!(e.starts_with("Không gọi được máy chủ của quán ("), "{e}");
    let e = agent.pair("khong-co-that.invalid", "X").await.unwrap_err();
    assert!(e.starts_with("Không tìm thấy địa chỉ của quán"), "{e}");
}

#[test]
fn dia_chi_quan() {
    for (input, want) in [
        ("tenquan.vn", "https://tenquan.vn"),
        (" https://TenQuan.vn/dang-nhap ", "https://tenquan.vn"),
        ("http://192.168.1.10:3000", "http://192.168.1.10:3000"),
        ("http://localhost:3000/", "http://localhost:3000"),
    ] {
        assert_eq!(clean_server(input).as_deref(), Ok(want), "{input:?}");
    }
    for input in [
        "",
        "http://tenquan.vn",
        "ftp://tenquan.vn",
        "https://a:b@tenquan.vn",
        "http://8.8.8.8",
    ] {
        assert!(clean_server(input).is_err(), "{input:?} phải bị từ chối");
    }
}

/// Máy in LAN giả: nhận tối đa `take` byte rồi làm việc `then` với kết nối. Trả về những gì đã nhận.
fn lan_printer(
    take: usize,
    then: impl FnOnce(std::net::TcpStream) + Send + 'static,
) -> (u16, std::thread::JoinHandle<Vec<u8>>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    // Bộ nhớ nhận nhỏ như máy in thật, nếu không máy tính nhận hộ cả phiếu.
    SockRef::from(&listener).set_recv_buffer_size(8192).unwrap();
    let port = listener.local_addr().unwrap().port();
    let paper = std::thread::spawn(move || {
        let (mut c, _) = listener.accept().unwrap();
        std::io::Write::write_all(&mut c, &[0x12]).unwrap(); // máy in gửi trạng thái về giữa chừng
        let mut got = Vec::new();
        std::io::Read::by_ref(&mut c)
            .take(take as u64)
            .read_to_end(&mut got)
            .unwrap();
        then(c);
        got
    });
    (port, paper)
}

/// Việc máy in giả làm với kết nối sau khi nhận.
type Ending = fn(std::net::TcpStream);

/// Ngắt kết nối ngay, không đóng êm.
fn cut_off(c: std::net::TcpStream) {
    SockRef::from(&c).set_linger(Some(Duration::ZERO)).unwrap();
}

/// Nghe trạm báo hết dữ liệu rồi mới ngắt. macOS không giữ số đếm sau khi đứt, nên máy in ngắt đúng lúc nhận byte
/// cuối thì trạm trên Mac không biết chắc và sẽ hỏi thu ngân.
fn cut_off_at_end(mut c: std::net::TcpStream) {
    if platform::COUNT_FIRST {
        assert_eq!(c.read(&mut [0]).unwrap(), 0);
    }
    cut_off(c);
}

const STALL: Duration = Duration::from_millis(700);

#[tokio::test]
async fn in_may_lan() {
    let data = b"PosCRM".repeat(40_000);
    let (port, paper) = lan_printer(usize::MAX, drop);
    let refused = send_lan("127.0.0.1", port, &data, false, STALL).await;
    let refused = refused.unwrap_err().to_string();
    assert!(refused.contains("không nằm trong mạng"), "{refused}");
    send_lan("127.0.0.1", port, &data, true, STALL)
        .await
        .unwrap();
    assert!(paper.join().unwrap() == data, "máy in nhận thiếu hoặc sai");
    match send_lan("127.0.0.1", port, &data, true, STALL).await {
        Err(PrintError::Failed(why)) if why.contains("từ chối kết nối") => {}
        other => panic!("máy tắt phải báo rõ: {other:?}"),
    }
    for (ip, want) in [
        ("192.168.1.50", true),
        ("10.0.0.9", true),
        ("8.8.8.8", false),
        ("127.0.0.1", false),
        ("::ffff:1.1.1.1", false),
        ("fe80::1", true),
    ] {
        let ip: IpAddr = ip.parse().unwrap();
        assert_eq!(allowed_printer(ip, false), want, "{ip}");
    }
}

/// Máy in nhận đủ rồi mới đóng, giữ kết nối, hay ngắt ngang thì đều là đã in.
#[tokio::test]
async fn may_in_lan_nhan_du_thi_da_in() {
    let data = vec![7; 200_000];
    let endings: [(&str, Ending); 2] = [
        ("giữ kết nối", |c| {
            std::thread::sleep(Duration::from_secs(3));
            drop(c);
        }),
        ("ngắt ngang", cut_off_at_end),
    ];
    for (how, then) in endings {
        let (port, paper) = lan_printer(data.len(), then);
        let sent = send_lan("127.0.0.1", port, &data, true, STALL).await;
        assert_eq!(sent, Ok(()), "{how}");
        assert_eq!(paper.join().unwrap().len(), data.len(), "{how}");
    }
}

/// Máy in chậm nhưng vẫn nhận thì chờ, dù lâu hơn thời hạn kẹt.
#[tokio::test]
async fn may_in_lan_cham_thi_cho() {
    let data = vec![7; 500_000];
    let len = data.len();
    let (port, paper) = lan_printer(0, move |mut c| {
        let (mut got, mut part) = (0, [0; 8192]);
        while got < len {
            std::thread::sleep(Duration::from_millis(25));
            got += c.read(&mut part).unwrap();
        }
    });
    let started = Instant::now();
    let sent = send_lan("127.0.0.1", port, &data, true, STALL).await;
    assert_eq!(sent, Ok(()));
    assert!(
        started.elapsed() > STALL,
        "bài thử này phải lâu hơn thời hạn kẹt"
    );
    paper.join().unwrap();
}

/// Hết giấy hoặc mất điện giữa chừng: không được báo đã in.
#[cfg(any(windows, target_os = "macos"))]
#[tokio::test]
async fn may_in_lan_ket_thi_bao_khong_ro() {
    // macOS nhận hộ máy in giả khoảng 310 KB và giữ thêm khoảng 170 KB chờ gửi: phiếu vừa lọt hết vào bộ nhớ của
    // máy tính, và phiếu còn chưa đưa hết vào đó.
    let sizes: &[usize] = if cfg!(windows) {
        &[200_000]
    } else {
        &[400_000, 900_000]
    };
    let endings: [(&str, Ending); 2] = [
        ("ngừng nhận", |c| {
            std::thread::sleep(Duration::from_secs(2));
            drop(c);
        }),
        ("mất điện", cut_off),
    ];
    for ((how, then), size) in endings
        .into_iter()
        .flat_map(|e| sizes.iter().map(move |s| (e, *s)))
    {
        let data = vec![7; size];
        let (port, paper) = lan_printer(12_288, then);
        let sent = send_lan("127.0.0.1", port, &data, true, STALL).await;
        assert!(
            matches!(sent, Err(PrintError::Unsure(_))),
            "{how}, {size}: {sent:?}"
        );
        paper.join().unwrap();
    }
}

#[tokio::test]
async fn tim_may_in_mang() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let found = scan_lan(vec![Ipv4Addr::LOCALHOST], port).await;
    assert_eq!(found.len(), 1);
    assert_eq!((found[0].host.as_str(), found[0].port), ("127.0.0.1", port));
    for ip in local_targets() {
        assert!(ip.is_private(), "dò ra ngoài mạng quán: {ip}");
    }
}

#[tokio::test]
async fn trang_tren_may_nay() {
    let (dir, shop) = (temp(), Shop::open().await);
    let a = start(dir.path(), &shop, &FakePrinter::default());
    for (method, path, host, header, want) in [
        ("GET", "/", "127.0.0.1:17600", "", 200),
        ("GET", "/api/trang-thai", "localhost:17600", "", 200),
        ("GET", "/api/trang-thai", "trang-la.vn:17600", "", 403), // tên miền lạ trỏ về máy này
        ("POST", "/api/ghep", "127.0.0.1:17600", "", 403),        // trang web khác gửi biểu mẫu tới
        ("POST", "/api/ghep", "127.0.0.1:17600", "1", 422),       // đang ghép thì không đổi được
        ("GET", "/khac", "127.0.0.1:17600", "", 404),
        ("GET", "/chu/latin-400.woff2", "127.0.0.1:17600", "", 200),
        ("GET", "/chu/latin-400.woff2", "trang-la.vn:17600", "", 403),
    ] {
        let mut req = Request::builder()
            .method(method)
            .uri(path)
            .header("Host", host);
        if !header.is_empty() {
            req = req.header("X-Tram-In", header);
        }
        let req = req.body(Full::<Bytes>::from("{}")).unwrap();
        let got = local_ui::handle(a.agent.clone(), 17600, req).await;
        assert_eq!(got.status().as_u16(), want, "{method} {host} {path}");
    }
}

/// Trang của trạm và biểu tượng ở khay đọc đúng các tên này.
#[tokio::test]
async fn trang_thai_dung_ten_truong() {
    let dir = temp();
    let a = new_agent(dir.path(), &FakePrinter::default());
    a.journal.begin("A:0", "Phiếu A", "Bếp").unwrap();
    let why = Err(PrintError::Failed("hết giấy".into()));
    a.journal.finish("A:0", &why).unwrap();
    let s = serde_json::to_value(a.status()).unwrap();
    assert_eq!(s["state"], "dang-noi");
    assert_eq!(s["version"], VERSION);
    for name in [
        "problem", "since", "server", "agent", "branch", "scanning", "devices", "log",
    ] {
        assert!(!s[name].is_null(), "thiếu {name}");
    }
    let e = &s["recent"][0];
    assert_eq!((&e["n"], &e["m"]), (&json!("Phiếu A"), &json!("Bếp")));
    assert_eq!((&e["s"], &e["e"]), (&json!("loi"), &json!("hết giấy")));
    assert!(e["t"].as_i64().unwrap() > 0);
}

#[tokio::test]
async fn cap_nhat() {
    const EXE: &[u8] = "MZ bản mới".as_bytes();
    let key = SigningKey::from_bytes(&[7; 32]);
    let sign = |mut r: Release| {
        r.signature = BASE64.encode(key.sign(r.message().as_bytes()).to_bytes());
        r
    };
    let good = Release {
        version: "9.0.0".into(),
        sha256: hex(&Sha256::digest(EXE)),
        size: EXE.len() as u64,
        signature: String::new(),
    };
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let server = format!("http://{}", listener.local_addr().unwrap());
    let stop = CancellationToken::new();
    tokio::spawn(local_ui::accept(listener, stop.clone(), |_| async {
        Ok::<_, std::io::Error>(hyper::Response::new(Full::from(EXE)))
    }));
    let public_key = BASE64.encode(key.verifying_key().as_bytes());

    let attempt = async |r: Release| {
        let dir = temp();
        let applied = Arc::new(Mutex::new(None));
        let mut agent = new_agent(dir.path(), &FakePrinter::default());
        let seen = applied.clone();
        agent.updater.public_key = public_key.clone();
        agent.updater.apply = Some(Box::new(move |path, r| {
            let text = fs::read_to_string(path)?;
            *seen.lock().unwrap() = Some(format!("{} {text}", r.version));
            Ok(())
        }));
        let agent = Arc::new(agent);
        let cfg = Config {
            server: server.clone(),
            ..Config::default()
        };
        agent.consider_update(&cfg, Some(r));
        eventually("xong lượt cập nhật", || !agent.updater.running()).await;
        applied.lock().unwrap().take()
    };
    assert_eq!(
        attempt(sign(good.clone())).await.as_deref(),
        Some("9.0.0 MZ bản mới"),
        "bản đúng phải được cài"
    );
    let forged = Release {
        version: "9.9.9".into(),
        ..sign(good.clone())
    };
    assert_eq!(attempt(forged).await, None, "sửa số phiên bản mà vẫn cài");
    let wrong = sign(Release {
        sha256: "0".repeat(64),
        ..good.clone()
    });
    assert_eq!(attempt(wrong).await, None, "tệp không khớp mà vẫn cài");
    let long = sign(Release {
        size: 3,
        ..good.clone()
    });
    assert_eq!(
        attempt(long).await,
        None,
        "tệp dài hơn thông báo mà vẫn cài"
    );
    let old = sign(Release {
        version: VERSION.into(),
        ..good
    });
    assert_eq!(attempt(old).await, None, "không được cài lại bản đang chạy");
    stop.cancel();
}

#[test]
fn ban_moi_khong_chay_thi_quay_ve_ban_cu() {
    let dir = temp();
    let at = |name: &str| dir.path().join(name);
    let (exe, next, bad) = (at("TramIn.exe"), at("TramIn.moi"), at("ban-loi.txt"));
    fs::write(&exe, "cũ").unwrap();
    fs::write(&next, "mới").unwrap();
    swap_exe(&exe, &next, VERSION).unwrap();
    let read = || fs::read_to_string(&exe).unwrap();
    assert_eq!(read(), "mới");
    for i in 1..=3 {
        assert!(!check_swap(&exe, &bad).unwrap(), "lần {i}");
    }
    assert!(check_swap(&exe, &bad).unwrap(), "phải quay về bản cũ");
    assert_eq!(read(), "cũ");
    assert_eq!(fs::read_to_string(&bad).unwrap(), VERSION);

    fs::write(&next, "mới 2").unwrap();
    swap_exe(&exe, &next, VERSION).unwrap();
    settle_swap(&exe);
    for _ in 0..5 {
        assert!(
            !check_swap(&exe, &bad).unwrap(),
            "bản đã chạy ổn không được quay lại"
        );
    }
    assert_eq!(read(), "mới 2");
}

/// Trạm vừa chạy ổn đúng lúc đang thay bản: không được dọn mất dấu dùng để quay về bản cũ.
#[tokio::test]
async fn dang_thay_ban_thi_khong_don() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let server = format!("http://{}", listener.local_addr().unwrap());
    let stop = CancellationToken::new();
    tokio::spawn(local_ui::accept(listener, stop.clone(), |_| async {
        Ok::<_, std::io::Error>(hyper::Response::new(Full::from("MZ")))
    }));
    let mut r = Release {
        version: "9.0.0".into(),
        sha256: hex(&Sha256::digest("MZ")),
        size: 2,
        signature: String::new(),
    };
    r.signature = BASE64.encode(key.sign(r.message().as_bytes()).to_bytes());

    let dir = temp();
    let mut agent = new_agent(dir.path(), &FakePrinter::default());
    let settled = Arc::new(Mutex::new(false));
    let seen = settled.clone();
    let (applying, finish) = (CancellationToken::new(), CancellationToken::new());
    let (started, wait) = (applying.clone(), finish.clone());
    agent.updater.public_key = BASE64.encode(key.verifying_key().as_bytes());
    agent.updater.settle = Mutex::new(Some(Box::new(move || *seen.lock().unwrap() = true)));
    agent.updater.apply = Some(Box::new(move |_, _| {
        started.cancel();
        while !wait.is_cancelled() {
            std::thread::sleep(Duration::from_millis(5));
        }
        Ok(())
    }));
    let agent = Arc::new(agent);
    let cfg = Config {
        server,
        ..Config::default()
    };
    agent.consider_update(&cfg, Some(r));
    applying.cancelled().await;
    agent.updater.healthy();
    assert!(!*settled.lock().unwrap(), "dọn trong lúc đang thay bản");
    finish.cancel();
    eventually("xong lượt cập nhật", || !agent.updater.running()).await;
    agent.updater.healthy();
    assert!(*settled.lock().unwrap(), "xong rồi thì phải dọn");
    stop.cancel();
}

#[test]
fn ban_moi_khong_mo_duoc_thi_khong_thay() {
    let dir = temp();
    let broken = dir.path().join("TramIn.moi");
    fs::write(&broken, "MZ không phải chương trình").unwrap();
    can_start(&broken, "9.0.0").unwrap_err();
    // Chương trình mở được nhưng không phải Trạm in: chính tệp chạy bài thử này.
    let other = std::env::current_exe().unwrap();
    can_start(&other, "9.0.0").unwrap_err();
}

#[test]
fn so_phieu_hong_dong_cuoi() {
    let dir = temp();
    let path = dir.path().join("so.jsonl");
    let lines = r#"{"k":"A:0","s":"xong","t":1,"b":true}
{"k":"B:0","s":"loi","t":1}
{"k":"C:0","s":"xo"#;
    fs::write(&path, lines).unwrap();
    let j = Journal::open(path).unwrap();
    assert_eq!(j.state("A:0"), None, "phiếu cũ đã báo phải được dọn");
    let keys: Vec<String> = j.pending().into_iter().map(|r| r.key).collect();
    assert_eq!(keys, ["B:0"], "phải còn đúng phiếu chưa báo");
}

/// Đầy đĩa: vẫn in được, và khi ghi lại được thì không quên phiếu nào đã in.
#[test]
fn khong_ghi_duoc_so_thi_ghi_bu_sau() {
    let dir = temp();
    let path = dir.path().join("so.jsonl");
    fs::write(&path, "{\"k\":\"A:0\",\"s\":\"xong\",\"t\":1}\n").unwrap();
    // Thư mục trùng tên tệp tạm làm mọi lần viết lại sổ đều lỗi.
    let blocker = dir.path().join("so.jsonl.tam");
    fs::create_dir(&blocker).unwrap();
    let j = Journal::open(path.clone()).unwrap();
    assert_eq!(j.state("A:0"), Some(TicketState::Printed));
    j.flush().unwrap_err();
    j.begin("B:0", "Phiếu B", "Bếp").unwrap_err();
    j.finish("B:0", &Ok(())).unwrap_err();
    fs::remove_dir(&blocker).unwrap();
    j.begin("C:0", "Phiếu C", "Bếp").unwrap();
    drop(j);
    let j = Journal::open(path).unwrap();
    assert_eq!(j.state("A:0"), Some(TicketState::Printed));
    assert_eq!(j.state("B:0"), Some(TicketState::Printed));
    assert_eq!(j.state("C:0"), Some(TicketState::Unsure));
}

/// Không khai báo TRAM_IN_THU thì trạm không gọi ra chính máy này, dù máy chủ bảo.
#[tokio::test]
async fn phieu_that_khong_gui_toi_may_nay() {
    if std::env::var_os("TRAM_IN_THU").is_some() {
        return; // đang chạy thử với máy in giả
    }
    let local = Printer {
        host: "127.0.0.1".into(),
        port: 9100,
        ..Printer::default()
    };
    for (data, want) in [
        (vec![1], "không nằm trong mạng"),
        (vec![], "Phiếu không có nội dung"),
    ] {
        match send_ticket(local.clone(), data).await {
            Err(PrintError::Failed(why)) if why.contains(want) => {}
            other => panic!("phải báo {want:?}: {other:?}"),
        }
    }
    let no_printer = Printer {
        windows: Some("May in khong co that".into()),
        ..local
    };
    let e = send_ticket(no_printer, vec![1]).await.unwrap_err();
    assert!(
        e.to_string().contains("May in khong co that") || e.to_string().contains("Windows"),
        "phải in qua bộ in của máy: {e}"
    );
}

#[test]
fn so_phien_ban() {
    assert!(newer("1.10.0", "1.9.9"));
    assert!(!newer("1.0.0", "1.0.0"));
    assert!(!newer("1.0", "1.0.1"));
}

/// Máy chủ gửi `windows: null` cho máy in mạng.
#[test]
fn doc_phieu_cua_may_chu() {
    let ticket = json!({
        "key": "01M9T31H9KNNKV5XQG2J57V16A:0", "title": "Bếp", "data": "G0A=",
        "printer": { "id": "p", "name": "Bếp nóng", "windows": null, "host": "192.168.1.50", "port": 9100 },
    });
    let t: Ticket = serde_json::from_value(ticket).unwrap();
    assert_eq!(t.data, [0x1b, 0x40]);
    assert_eq!((t.printer.windows, t.printer.port), (None, 9100));
}

#[test]
fn khoa_ma_hoa_theo_may() {
    let mut sealed = platform::seal(b"khoa-cua-tram").unwrap();
    assert_eq!(platform::unseal(&sealed).unwrap(), b"khoa-cua-tram");
    if cfg!(any(windows, target_os = "macos")) {
        assert!(
            !sealed.windows(13).any(|w| w == b"khoa-cua-tram"),
            "khóa còn nguyên trong tệp"
        );
        let middle = sealed.len() / 2;
        sealed[middle] ^= 1;
        assert!(
            platform::unseal(&sealed).is_err(),
            "tệp bị sửa mà vẫn mở được"
        );
    }
}

#[cfg(any(windows, target_os = "macos"))]
#[test]
fn may_in_khong_co() {
    let e = platform::send_system("May in khong co that", b"x", Instant::now()).unwrap_err();
    assert!(
        e.to_string().contains("Không thấy máy in"),
        "phải báo rõ: {e}"
    );
}

fn temp() -> tempfile::TempDir {
    tempfile::tempdir().unwrap()
}
