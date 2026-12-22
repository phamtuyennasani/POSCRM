use std::{
    collections::VecDeque,
    fs::{self, File},
    io::Write,
    path::PathBuf,
    sync::Mutex,
};

use crate::config::{private_file, with_suffix};

const MAX_LOG: u64 = 2 << 20;
const KEEP_LINES: usize = 200;

/// Nhật ký ghi ra tệp, đầy 2 MB thì giữ một tệp cũ rồi ghi tệp mới. Trang trạng thái xem được các dòng gần nhất.
pub struct Log {
    path: PathBuf,
    inner: Mutex<Inner>,
}

struct Inner {
    file: Option<File>, // không ghi được nhật ký thì vẫn phải in được
    size: u64,
    lines: VecDeque<String>,
}

impl Log {
    pub fn open(path: PathBuf) -> Self {
        let file = open(&path);
        let size = file
            .as_ref()
            .and_then(|f| f.metadata().ok())
            .map_or(0, |m| m.len());
        Self {
            path,
            inner: Mutex::new(Inner {
                file,
                size,
                lines: VecDeque::new(),
            }),
        }
    }

    pub fn line(&self, text: impl AsRef<str>) {
        let line = format!(
            "{}  {}",
            chrono::Local::now().format("%d/%m %H:%M:%S"),
            text.as_ref().replace(['\r', '\n'], " ")
        );
        let mut l = self.inner.lock().unwrap();
        if l.lines.len() == KEEP_LINES {
            l.lines.pop_front();
        }
        l.lines.push_back(line.clone());
        if l.size > MAX_LOG {
            l.file = None;
            let _ = fs::rename(&self.path, with_suffix(&self.path, ".cu"));
            l.file = open(&self.path);
            l.size = 0;
        }
        if let Some(f) = &mut l.file
            && write!(f, "{line}\r\n").is_ok()
        {
            l.size += line.len() as u64 + 2;
        }
    }

    pub fn recent(&self, n: usize) -> Vec<String> {
        let l = self.inner.lock().unwrap();
        l.lines
            .iter()
            .skip(l.lines.len().saturating_sub(n))
            .cloned()
            .collect()
    }
}

fn open(path: &PathBuf) -> Option<File> {
    private_file().create(true).append(true).open(path).ok()
}
