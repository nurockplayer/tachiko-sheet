//! Files the person opens: from the OS (double-click, Open With, a launch
//! argument) or from File > Open.
//!
//! The host reads the file and holds it; the page asks for it when it can act
//! on it. The page never names a path.

use std::collections::HashMap;
use std::fs::File;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

use crate::{lock, MAIN_WINDOW};
use crate::saves::{OpenedXlsx, Saves};

pub const EXTENSIONS: [&str; 5] = ["ro", "xlsx", "csv", "tsv", "txt"];
const MAX_BYTES: u64 = 256 * 1024 * 1024;

const READY_EVENT: &str =
    "window.dispatchEvent(new CustomEvent('tachiko-menu', { detail: 'file-opened' }));";

#[derive(Debug, PartialEq)]
enum Held {
    File { name: String, bytes: Vec<u8> },
    Xlsx { name: String, bytes: Vec<u8>, target: OpenedXlsx },
    XlsxCopyOnly { name: String, bytes: Vec<u8>, reason: &'static str },
    ImportedFile { name: String, bytes: Vec<u8>, companion: Vec<u8> },
    Refused { message: String },
}

/// The one file waiting for the page. The newest request wins, however long
/// each file takes to read.
#[derive(Default)]
pub struct OpenedFiles {
    waiting: Mutex<Option<Held>>,
    latest_request: AtomicU64,
    xlsx_tokens: AtomicU64,
    xlsx_targets: Mutex<HashMap<(u64, u64), Arc<Mutex<OpenedXlsx>>>>,
}

impl OpenedFiles {
    pub fn new_page(&self) {
        lock(&self.xlsx_targets).clear();
    }

    pub fn xlsx_target(&self, epoch: u64, token: u64) -> Option<Arc<Mutex<OpenedXlsx>>> {
        lock(&self.xlsx_targets).get(&(epoch, token)).cloned()
    }

    fn encode(&self, held: Option<Held>, epoch: u64) -> Vec<u8> {
        match held {
            Some(Held::Xlsx { name, bytes, target }) => {
                let token = self.xlsx_tokens.fetch_add(1, Ordering::Relaxed);
                lock(&self.xlsx_targets).insert((epoch, token), Arc::new(Mutex::new(target)));
                frame(3, &name, &[&token.to_le_bytes(), &bytes])
            }
            other => encode(other),
        }
    }

    /// A new request also drops an older file still waiting.
    fn begin(&self) -> u64 {
        let mut waiting = lock(&self.waiting);
        *waiting = None;
        self.latest_request.fetch_add(1, Ordering::SeqCst) + 1
    }

    /// False when a newer request has superseded this one.
    fn publish(&self, request: u64, held: Held) -> bool {
        let mut waiting = lock(&self.waiting);
        if self.latest_request.load(Ordering::SeqCst) != request {
            return false;
        }
        *waiting = Some(held);
        true
    }
}

pub fn supported(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            EXTENSIONS
                .iter()
                .any(|known| extension.eq_ignore_ascii_case(known))
        })
}

fn read(path: &Path, limit: u64) -> Held {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    if !supported(path) {
        return Held::Refused {
            message: format!(
                "Tachiko Sheet opens .ro, .xlsx, .csv, .tsv and .txt files. “{name}” was not opened."
            ),
        };
    }
    let mut bytes = Vec::new();
    let mut target = None;
    let result = File::open(path).and_then(|mut file| {
        if name.to_ascii_lowercase().ends_with(".xlsx") {
            target = Some(OpenedXlsx::capture(path, &file));
        }
        (&mut file).take(limit + 1).read_to_end(&mut bytes)
    });
    match result {
        Err(_) => Held::Refused {
            message: format!("“{name}” could not be read. Nothing was opened."),
        },
        Ok(size) if size as u64 > limit => Held::Refused {
            message: format!("“{name}” is too large to open. Nothing was opened."),
        },
        Ok(_) if name.to_ascii_lowercase().ends_with(".ro") => {
            let mut sidecar = path.as_os_str().to_os_string();
            sidecar.push(".import-metadata.json");
            let mut companion = Vec::new();
            // Optional host attachment: unreadable/oversized means absent; the page explains it.
            let result = File::open(Path::new(&sidecar)).and_then(|file| file.take(4 * 1024 * 1024 + 1).read_to_end(&mut companion));
            if result.is_err() || companion.len() > 4 * 1024 * 1024 { companion.clear(); }
            Held::ImportedFile { name, bytes, companion }
        },
        Ok(_) => match target {
            Some(Ok(target)) => Held::Xlsx { name, bytes, target },
            Some(Err(error)) => Held::XlsxCopyOnly {
                name,
                bytes,
                reason: match error.kind() {
                    ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => {
                        "The original XLSX is read-only."
                    }
                    _ => "The original XLSX changed or is unavailable.",
                },
            },
            None => Held::File { name, bytes },
        },
    }
}

/// Status 4 prefixes the XLSX bytes with a length-prefixed UTF-8 reason.
fn encode(held: Option<Held>) -> Vec<u8> {
    let (status, text, bytes) = match held {
        Some(Held::ImportedFile { name, bytes, companion }) => {
            let mut payload = Vec::new();
            payload.extend_from_slice(&(companion.len() as u32).to_le_bytes());
            payload.extend_from_slice(&companion);
            payload.extend_from_slice(&bytes);
            (2, name, payload)
        },
        None => return Vec::new(),
        Some(Held::File { name, bytes }) => (0, name, bytes),
        Some(Held::Refused { message }) => (1, message, Vec::new()),
        Some(Held::XlsxCopyOnly { name, bytes, reason }) => {
            return frame(
                4,
                &name,
                &[&(reason.len() as u32).to_le_bytes(), reason.as_bytes(), &bytes],
            );
        }
        Some(Held::Xlsx { .. }) => unreachable!("XLSX must be encoded with its native target"),
    };
    frame(status, &text, &[&bytes])
}

fn frame(status: u8, text: &str, parts: &[&[u8]]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(5 + text.len() + parts.iter().map(|part| part.len()).sum::<usize>());
    frame.push(status);
    frame.extend_from_slice(&(text.len() as u32).to_le_bytes());
    frame.extend_from_slice(text.as_bytes());
    for part in parts { frame.extend_from_slice(part); }
    frame
}

/// Read the file off the main thread, hold it, and tell the page.
pub fn offer(app: &AppHandle, path: PathBuf) {
    let app = app.clone();
    let request = app.state::<OpenedFiles>().begin();
    tauri::async_runtime::spawn_blocking(move || {
        let held = read(&path, MAX_BYTES);
        if !app.state::<OpenedFiles>().publish(request, held) {
            return;
        }
        // A page that isn't listening yet asks when it starts.
        if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
            let _ = window.eval(READY_EVENT);
        }
    });
}

#[tauri::command]
pub async fn take_opened_file(app: AppHandle, pick: Option<bool>, spreadsheet: Option<bool>) -> Response {
    let epoch = app.state::<Saves>().page();
    let held = if pick == Some(true) || spreadsheet == Some(true) {
        let mut dialog = if spreadsheet == Some(true) {
            rfd::AsyncFileDialog::new().add_filter("Spreadsheets", &EXTENSIONS[1..])
        } else {
            rfd::AsyncFileDialog::new().add_filter("Work files", &["ro"])
        };
        if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
            dialog = dialog.set_parent(&window);
        }
        let Some(handle) = dialog.pick_file().await else { return Response::new(Vec::<u8>::new()); };
        let path = handle.path().to_path_buf();
        Some(tauri::async_runtime::spawn_blocking(move || read(&path, MAX_BYTES))
            .await.expect("file picker read worker"))
    } else {
        lock(&app.state::<OpenedFiles>().waiting).take()
    };
    Response::new(app.state::<OpenedFiles>().encode(held, epoch))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str, content: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sheet-opened-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, content).unwrap();
        path
    }

    #[test]
    fn ro_reads_optional_sidecar_without_touching_the_file() {
        let path = temp_file("companion.ro", b"original-ro");
        let sidecar = path.with_file_name("companion.ro.import-metadata.json");
        std::fs::write(&sidecar, b"opaque-companion").unwrap();
        assert!(matches!(read(&path, 100), Held::ImportedFile { bytes, companion, .. }
            if bytes == b"original-ro" && companion == b"opaque-companion"));
        std::fs::remove_file(sidecar).unwrap();
        assert!(matches!(read(&path, 100), Held::ImportedFile { bytes, companion, .. }
            if bytes == b"original-ro" && companion.is_empty()));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn read_only_xlsx_keeps_its_bytes_and_sends_the_copy_reason() {
        let path = temp_file("read-only.xlsx", b"original");
        let permissions = std::fs::metadata(&path).unwrap().permissions();
        let mut read_only = permissions.clone();
        read_only.set_readonly(true);
        std::fs::set_permissions(&path, read_only).unwrap();

        let reply = OpenedFiles::default().encode(Some(read(&path, 100)), 0);
        std::fs::set_permissions(&path, permissions).unwrap();
        std::fs::remove_file(path).unwrap();

        let reason = b"The original XLSX is read-only.";
        assert_eq!(
            reply,
            [
                &[4, 14, 0, 0, 0][..],
                b"read-only.xlsx",
                &(reason.len() as u32).to_le_bytes(),
                reason,
                b"original",
            ]
            .concat()
        );
    }

    #[test]
    fn opened_xlsx_replaces_the_same_path_and_refuses_a_changed_file() {
        let path = temp_file("overwrite.xlsx", b"original");
        let Held::Xlsx { mut target, .. } = read(&path, 100) else {
            panic!("expected a writable workbook");
        };
        target.write(b"first save").unwrap();
        target.write(b"second save").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"second save");
        std::fs::write(&path, b"changed outside Sheet").unwrap();
        assert!(target.write(b"stale save").is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"changed outside Sheet");
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn known_extensions_in_any_case_are_supported() {
        assert!(supported(Path::new("/a/book.XLSX")));
        assert!(supported(Path::new("work.ro")));
        assert!(!supported(Path::new("/a/notes.pdf")));
        assert!(!supported(Path::new("/a/--flag")));
    }

    #[test]
    fn a_file_is_read_up_to_the_limit_and_refused_past_it() {
        let path = temp_file("limit.csv", b"12345");
        assert_eq!(
            read(&path, 5),
            Held::File {
                name: "limit.csv".into(),
                bytes: b"12345".to_vec()
            }
        );
        assert!(matches!(read(&path, 4), Held::Refused { .. }));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn an_unsupported_or_missing_file_is_refused_by_name() {
        let Held::Refused { message } = read(Path::new("/no/such/notes.pdf"), 5) else {
            panic!("an unsupported file was read");
        };
        assert!(message.contains("notes.pdf"));
        let Held::Refused { message } = read(Path::new("/no/such/book.csv"), 5) else {
            panic!("a missing file was read");
        };
        assert!(message.contains("book.csv"));
    }

    #[test]
    fn an_older_request_that_finishes_last_does_not_replace_a_newer_one() {
        let refused = |message: &str| Held::Refused {
            message: message.into(),
        };
        let files = OpenedFiles::default();
        let older = files.begin();
        let newer = files.begin();
        assert!(files.publish(newer, refused("newer")));
        assert!(!files.publish(older, refused("older")));
        assert_eq!(lock(&files.waiting).take(), Some(refused("newer")));
    }

    #[test]
    fn a_new_request_drops_an_older_file_still_waiting() {
        let files = OpenedFiles::default();
        let older = files.begin();
        assert!(files.publish(
            older,
            Held::Refused {
                message: "older".into()
            }
        ));
        files.begin();
        assert_eq!(lock(&files.waiting).take(), None);
    }

    #[test]
    fn the_frame_carries_status_name_and_bytes() {
        assert!(encode(None).is_empty());
        let frame = encode(Some(Held::File {
            name: "a.ro".into(),
            bytes: vec![9, 8],
        }));
        assert_eq!(frame, [&[0, 4, 0, 0, 0][..], b"a.ro", &[9, 8]].concat());
        let refused = encode(Some(Held::Refused {
            message: "no".into(),
        }));
        assert_eq!(refused, [&[1, 2, 0, 0, 0][..], b"no"].concat());
    }
}
