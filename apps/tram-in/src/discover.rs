use std::{
    collections::HashSet,
    net::{IpAddr, Ipv4Addr},
    sync::Arc,
    time::Duration,
};

use tokio::{
    net::TcpStream,
    sync::Semaphore,
    task::{JoinSet, spawn_blocking},
    time::timeout,
};

use crate::{api::Device, platform};

const PRINTER_PORT: u16 = 9100;

/// Tìm máy in đã cài trong Windows và máy in mạng mở cổng 9100. Chỉ thử mở kết nối, không gửi gì, vì máy in
/// văn phòng cũng dùng cổng này và sẽ in ra giấy bất cứ thứ gì nhận được.
pub async fn find_printers() -> Vec<Device> {
    let (mut out, targets) = spawn_blocking(|| (platform::windows_printers(), local_targets()))
        .await
        .unwrap_or_default();
    out.extend(scan_lan(targets, PRINTER_PORT).await);
    out
}

/// Các địa chỉ cùng mạng với máy này, mỗi card mạng tối đa một dải 254 địa chỉ.
pub fn local_targets() -> Vec<Ipv4Addr> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for i in if_addrs::get_if_addrs().unwrap_or_default() {
        let if_addrs::IfAddr::V4(a) = &i.addr else {
            continue;
        };
        if !i.is_oper_up() || i.is_loopback() || !a.ip.is_private() {
            continue;
        }
        let bits = a.prefixlen.max(24);
        let mask = u32::MAX.checked_shl(32 - u32::from(bits)).unwrap_or(0);
        let first = a.ip.to_bits() & mask;
        if bits > 30 || !seen.insert((first, bits)) {
            continue;
        }
        let last = first | !mask;
        out.extend(
            (first + 1..last)
                .map(Ipv4Addr::from_bits)
                .filter(|ip| *ip != a.ip),
        );
    }
    out
}

pub async fn scan_lan(targets: Vec<Ipv4Addr>, port: u16) -> Vec<Device> {
    let slots = Arc::new(Semaphore::new(64));
    let mut tries = JoinSet::new();
    for ip in targets {
        let slots = slots.clone();
        tries.spawn(async move {
            let _slot = slots.acquire_owned().await.ok()?;
            let connect = TcpStream::connect((IpAddr::V4(ip), port));
            matches!(
                timeout(Duration::from_millis(600), connect).await,
                Ok(Ok(_))
            )
            .then_some(ip)
        });
    }
    let mut found: Vec<Ipv4Addr> = tries.join_all().await.into_iter().flatten().collect();
    found.sort();
    found
        .into_iter()
        .map(|ip| Device {
            kind: "lan",
            name: ip.to_string(),
            host: ip.to_string(),
            port,
            detail: "Máy in mạng".into(),
        })
        .collect()
}
