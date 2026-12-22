use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, Write},
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};

use crate::{
    config::{private_file, write_file_atomic},
    printer::PrintError,
};

const KEEP_MS: i64 = 3 * 24 * 3600 * 1000;
const MAX_LINES: usize = 5000;
const MAX_REPORT: usize = 100;

/// Các trạng thái của một phiếu trong sổ của trạm.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub enum TicketState {
    #[serde(rename = "dang-in")]
    Printing,
    #[serde(rename = "xong")]
    Printed,
    #[serde(rename = "loi")]
    Failed,
    /// Máy tắt giữa lúc in, hoặc Windows không cho biết phiếu đã ra giấy chưa.
    #[serde(rename = "khong-ro")]
    Unsure,
}

/// Một phiếu trạm đã nhận. Sổ ghi xuống đĩa trước và sau khi in, nên rớt mạng hay mất điện vẫn biết phiếu nào
/// đã ra giấy (8B.4).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Entry {
    #[serde(rename = "k")]
    pub key: String,
    #[serde(rename = "s")]
    pub state: TicketState,
    #[serde(rename = "e", default, skip_serializing_if = "String::is_empty")]
    pub error: String,
    #[serde(rename = "n", default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(rename = "m", default, skip_serializing_if = "String::is_empty")]
    pub printer: String,
    #[serde(rename = "t", default)]
    pub at: i64,
    #[serde(rename = "b", default, skip_serializing_if = "std::ops::Not::not")]
    pub reported: bool,
}

/// Kết quả báo về máy chủ.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Outcome {
    pub key: String,
    pub ok: bool,
    pub unsure: bool,
    pub error: String,
}

pub struct Journal(Mutex<Inner>);

struct Inner {
    path: PathBuf,
    file: Option<File>,
    entries: HashMap<String, Entry>,
    lines: usize,
    /// Lần ghi trước bị lỗi (đầy đĩa), trên đĩa đang thiếu: lần sau viết lại cả sổ từ bộ nhớ.
    behind: bool,
}

impl Journal {
    pub fn open(path: PathBuf) -> io::Result<Self> {
        let raw = match fs::read(&path) {
            Ok(raw) => raw,
            Err(e) if e.kind() == io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e),
        };
        let mut entries = HashMap::new();
        // Dòng cuối có thể bị cắt khi mất điện, bỏ qua dòng hỏng.
        for mut e in raw
            .split(|b| *b == b'\n')
            .filter_map(|line| serde_json::from_slice::<Entry>(line).ok())
            .filter(|e| !e.key.is_empty())
        {
            if e.state == TicketState::Printing {
                e.state = TicketState::Unsure;
                e.reported = false;
            }
            entries.insert(e.key.clone(), e);
        }
        let mut inner = Inner {
            path,
            file: None,
            entries,
            lines: 0,
            behind: false,
        };
        // Đã đọc được sổ thì đĩa đầy vẫn phải in được: giữ trong bộ nhớ, ghi lại sau.
        let _ = inner.compact();
        Ok(Self(Mutex::new(inner)))
    }

    /// Ghi nốt phần lần trước chưa ghi được.
    pub fn flush(&self) -> io::Result<()> {
        let mut j = self.0.lock().unwrap();
        if j.behind { j.compact() } else { Ok(()) }
    }

    pub fn begin(&self, key: &str, title: &str, printer: &str) -> io::Result<()> {
        self.0.lock().unwrap().save(
            Entry {
                key: key.into(),
                state: TicketState::Printing,
                error: String::new(),
                title: title.into(),
                printer: printer.into(),
                at: now_ms(),
                reported: false,
            },
            true,
        )
    }

    pub fn finish(&self, key: &str, result: &Result<(), PrintError>) -> io::Result<()> {
        let mut j = self.0.lock().unwrap();
        let (title, printer) = match j.entries.get(key) {
            Some(e) => (e.title.clone(), e.printer.clone()),
            None => Default::default(),
        };
        let (state, error) = match result {
            Ok(()) => (TicketState::Printed, String::new()),
            Err(PrintError::Failed(why)) => (TicketState::Failed, why.clone()),
            Err(PrintError::Unsure(why)) => (TicketState::Unsure, why.clone()),
        };
        j.save(
            Entry {
                key: key.into(),
                state,
                error,
                title,
                printer,
                at: now_ms(),
                reported: false,
            },
            true,
        )
    }

    pub fn state(&self, key: &str) -> Option<TicketState> {
        self.0.lock().unwrap().entries.get(key).map(|e| e.state)
    }

    /// Đánh dấu phải báo lại kết quả vì máy chủ vừa giao lại phiếu đã xong.
    pub fn again(&self, key: &str) {
        let mut j = self.0.lock().unwrap();
        if let Some(e) = j.entries.get(key).filter(|e| e.reported) {
            let e = Entry {
                reported: false,
                ..e.clone()
            };
            let _ = j.save(e, false);
        }
    }

    /// Các kết quả máy chủ chưa xác nhận.
    pub fn pending(&self) -> Vec<Outcome> {
        let j = self.0.lock().unwrap();
        let mut out: Vec<Outcome> = j
            .entries
            .values()
            .filter(|e| !e.reported && e.state != TicketState::Printing)
            .map(|e| Outcome {
                key: e.key.clone(),
                ok: e.state == TicketState::Printed,
                unsure: e.state == TicketState::Unsure,
                error: cut(&e.error, 500),
            })
            .collect();
        out.sort_by(|a, b| a.key.cmp(&b.key));
        out.truncate(MAX_REPORT);
        out
    }

    pub fn reported(&self, results: &[Outcome]) {
        let mut j = self.0.lock().unwrap();
        for r in results {
            // Trong lúc gửi, phiếu có thể đã được in lại: chỉ đánh dấu khi kết quả vẫn như lúc gửi.
            let same = j.entries.get(&r.key).filter(|e| {
                e.state != TicketState::Printing
                    && (e.state == TicketState::Printed) == r.ok
                    && (e.state == TicketState::Unsure) == r.unsure
            });
            if let Some(e) = same {
                let e = Entry {
                    reported: true,
                    ..e.clone()
                };
                let _ = j.save(e, false);
            }
        }
    }

    pub fn recent(&self, n: usize) -> Vec<Entry> {
        let j = self.0.lock().unwrap();
        let mut out: Vec<Entry> = j.entries.values().cloned().collect();
        out.sort_by_key(|e| std::cmp::Reverse(e.at));
        out.truncate(n);
        out
    }
}

impl Inner {
    /// Viết lại sổ, bỏ phiếu cũ đã báo xong.
    fn compact(&mut self) -> io::Result<()> {
        let old = now_ms() - KEEP_MS;
        self.entries.retain(|_, e| e.at >= old || !e.reported);
        let mut buf = Vec::new();
        for e in self.entries.values() {
            serde_json::to_writer(&mut buf, e)?;
            buf.push(b'\n');
        }
        self.file = None;
        self.behind = true;
        write_file_atomic(&self.path, &buf)?;
        self.behind = false;
        self.lines = self.entries.len();
        Ok(())
    }

    fn save(&mut self, e: Entry, sync: bool) -> io::Result<()> {
        let mut line = serde_json::to_vec(&e)?;
        line.push(b'\n');
        self.entries.insert(e.key.clone(), e);
        if self.behind || self.lines > MAX_LINES {
            return self.compact();
        }
        self.append(&line, sync).inspect_err(|_| {
            self.file = None;
            self.behind = true;
        })
    }

    fn append(&mut self, line: &[u8], sync: bool) -> io::Result<()> {
        if self.file.is_none() {
            self.file = Some(private_file().create(true).append(true).open(&self.path)?);
        }
        let Some(f) = &mut self.file else {
            unreachable!()
        };
        f.write_all(line)?;
        self.lines += 1;
        if sync { f.sync_all() } else { Ok(()) }
    }
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

/// Cắt chuỗi theo ký tự, không cắt giữa một chữ có dấu.
pub fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
