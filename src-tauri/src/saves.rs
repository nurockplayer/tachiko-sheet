//! Saving exports as new files the person names.
//!
//! The page hands the host the bytes of an export; the host asks for a
//! destination with a Save sheet and creates the file. WebKit downloads are not
//! used, so one owner sees an export from request to file.
//!
//! - Save a Copy creates a new file. In-place Save receives an XLSX
//!   destination from the native Open path, with the original file identity.
//! - The page orders its saves; the host serves one Save sheet at a time.
//! - Each page load the host allows starts a new page epoch; a page learns it
//!   when it starts, and a save from an earlier page is refused.
//! - Only the leave decision and an allowed page load change the phase:
//!   while leaving is being decided, no write starts; once decided, none will.
//!   A write already started is completed, and leaving waits for it without
//!   blocking the main thread.
//! - Each save has an id; its receipt is kept, so a transport retry of the
//!   same save returns the original outcome instead of a guess.
//! - The bytes go to an exclusively created temporary file in the destination
//!   folder. Save a Copy requires a free name, and in-place Save requires
//!   the original file. After the move the file identity is checked and the
//!   folder flushed. An in-place Save moves the displaced file to the OS Trash.

use std::collections::{HashMap, VecDeque};
use std::ffi::{OsStr, OsString};
use std::fs::{File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use crate::workbook_trash::{TRASH_NAME, move_to_trash};

#[cfg(unix)]
use std::ffi::CString;
#[cfg(unix)]
use std::os::fd::AsRawFd;
#[cfg(unix)]
use std::os::unix::ffi::OsStrExt;
#[cfg(unix)]
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
#[cfg(windows)]
use std::os::windows::fs::OpenOptionsExt as _;
#[cfg(windows)]
use std::os::windows::io::AsRawHandle;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, GetFileInformationByHandle,
    MOVEFILE_WRITE_THROUGH, MoveFileExW, ReplaceFileW,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Open,
    /// Leaving is being decided; no write starts.
    Held,
    /// Leaving is decided; no write will start.
    Sealed,
}

/// How many finished receipts are remembered for retries.
const RECEIPTS_KEPT: usize = 64;

#[derive(Debug)]
struct State {
    epoch: u64,
    phase: Phase,
    /// Writes started and not yet finished.
    writing: usize,
    /// Save id → its outcome, once known (`None` while in progress).
    receipts: HashMap<String, Option<Result<String, String>>>,
    finished: VecDeque<String>,
}

/// What became of one save.
#[derive(Debug, PartialEq, Eq)]
pub enum Published {
    Saved,
    SavedWithNotice(String),
    /// Leaving was decided first, or the save belongs to an earlier page.
    Cancelled,
}

/// The first request for a save id runs it; a retry gets its receipt.
pub enum Claim {
    Run,
    Receipt(Result<String, String>),
}

pub struct Saves {
    state: Mutex<State>,
    changed: tokio::sync::Notify,
    /// One Save sheet at a time, across pages.
    pub turn: tokio::sync::Mutex<()>,
}

impl Default for Saves {
    fn default() -> Self {
        Self {
            state: Mutex::new(State {
                epoch: 0,
                phase: Phase::Open,
                writing: 0,
                receipts: HashMap::new(),
                finished: VecDeque::new(),
            }),
            changed: tokio::sync::Notify::new(),
            turn: tokio::sync::Mutex::new(()),
        }
    }
}

impl Saves {
    /// The lock is only ever held briefly: never across file I/O.
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn set(&self, change: impl FnOnce(&mut State)) {
        change(&mut self.lock());
        self.changed.notify_waiters();
    }

    /// The host allowed a new page to load (first load or a decided reload):
    /// earlier pages are refused from now on, and saving is open.
    pub fn new_page(&self) {
        self.set(|state| {
            state.epoch += 1;
            state.phase = Phase::Open;
        });
    }

    /// The current page epoch. This never changes the phase.
    pub fn page(&self) -> u64 {
        self.lock().epoch
    }

    pub fn hold(&self) {
        self.set(|state| {
            if state.phase == Phase::Open {
                state.phase = Phase::Held;
            }
        });
    }

    pub fn release(&self) {
        self.set(|state| {
            if state.phase == Phase::Held {
                state.phase = Phase::Open;
            }
        });
    }

    /// Leaving is decided: no further write starts.
    pub fn seal(&self) {
        self.set(|state| state.phase = Phase::Sealed);
    }

    /// Resolves once no write is in progress.
    pub async fn writes_finished(&self) {
        loop {
            let changed = self.changed.notified();
            if self.lock().writing == 0 {
                return;
            }
            changed.await;
        }
    }

    /// Run the save `id` here, or wait for and return its earlier outcome.
    pub async fn claim(&self, id: &str) -> Claim {
        loop {
            let changed = self.changed.notified();
            {
                let mut state = self.lock();
                match state.receipts.get(id) {
                    None => {
                        state.receipts.insert(id.to_owned(), None);
                        return Claim::Run;
                    }
                    Some(Some(outcome)) => return Claim::Receipt(outcome.clone()),
                    Some(None) => {}
                }
            }
            changed.await;
        }
    }

    /// Record the outcome of save `id` for any retry of it.
    pub fn receipt(&self, id: &str, outcome: Result<String, String>) {
        self.set(|state| {
            state.receipts.insert(id.to_owned(), Some(outcome));
            state.finished.push_back(id.to_owned());
            while state.finished.len() > RECEIPTS_KEPT {
                if let Some(old) = state.finished.pop_front() {
                    state.receipts.remove(&old);
                }
            }
        });
    }

    /// Create `destination` with `bytes` for the page of `epoch`, unless
    /// leaving was decided or the page is gone. Waits while leaving is being
    /// decided.
    pub async fn publish(
        &self,
        epoch: u64,
        bytes: Vec<u8>,
        destination: PathBuf,
    ) -> Result<Published, WriteError> {
        self.publish_with_companion(epoch, bytes, destination, None).await
    }

    pub async fn publish_with_companion(
        &self,
        epoch: u64,
        bytes: Vec<u8>,
        destination: PathBuf,
        companion: Option<Vec<u8>>,
    ) -> Result<Published, WriteError> {
        self.publish_write(epoch, move || {
            if let Some(companion) = companion {
                write_with_companion(&bytes, &companion, &destination)
            } else { write_new(&bytes, &destination) }
            .map(|()| None)
        }).await
    }

    pub async fn publish_write(
        &self,
        epoch: u64,
        write: impl FnOnce() -> Result<Option<String>, WriteError> + Send + 'static,
    ) -> Result<Published, WriteError> {
        loop {
            let changed = self.changed.notified();
            {
                let mut state = self.lock();
                if state.epoch != epoch || state.phase == Phase::Sealed {
                    return Ok(Published::Cancelled);
                }
                if state.phase == Phase::Open {
                    state.writing += 1;
                    break;
                }
            }
            changed.await;
        }
        let written = tauri::async_runtime::spawn_blocking(write)
            .await
            .unwrap_or_else(|_| {
                Err(WriteError::Unconfirmed(io::Error::other(
                    "the save stopped unexpectedly",
                )))
            });
        self.set(|state| state.writing -= 1);
        written.map(|notice| notice.map_or(Published::Saved, Published::SavedWithNotice))
    }
}

/// Publish the durable companion first, then the unchanged .ro as the commit point.
/// Both names are create-only. An interrupted save can leave only an orphan sidecar.
pub fn write_with_companion(bytes: &[u8], companion: &[u8], destination: &Path) -> Result<(), WriteError> {
    if std::fs::symlink_metadata(destination).is_ok() { return Err(WriteError::Exists); }
    let mut sidecar = destination.as_os_str().to_os_string();
    sidecar.push(".import-metadata.json");
    write_new(companion, Path::new(&sidecar))?;
    write_new(bytes, destination)
}

/// Why a save did not complete as expected.
#[derive(Debug)]
pub enum WriteError {
    /// Something already has this name; nothing was written there.
    Exists,
    /// Nothing was created; nothing at the destination changed.
    NotSaved(io::Error),
    /// The replacement could not keep the original owner's UID.
    OwnerUnavailable,
    /// Another app's workbook lock file was found before replacement.
    WorkbookLocked(OsString),
    /// The original was restored. The displaced replacement remains recoverable.
    TrashUnavailable(Option<PathBuf>),
    /// The new file was created, but it could not be confirmed (another
    /// program changed it, or the folder could not be flushed).
    Unconfirmed(io::Error),
}

impl std::fmt::Display for WriteError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Exists => formatter.write_str("the name is already in use"),
            Self::NotSaved(error) | Self::Unconfirmed(error) => error.fmt(formatter),
            Self::OwnerUnavailable => formatter.write_str("The original workbook’s owner could not be preserved."),
            Self::WorkbookLocked(name) => write!(
                formatter,
                "Another app may be editing this workbook ({} found). Sheet left the original unchanged. Save a copy to keep your changes.",
                name.to_string_lossy()
            ),
            Self::TrashUnavailable(_) => formatter.write_str("the Trash is unavailable"),
        }
    }
}

/// Which entry a name refers to: the device and inode on Unix, the volume
/// serial and file index on Windows. Reading it can fail; that is a file that
/// is not ours.
type Identity = (u64, u64);

/// The identity of the entry at `path`; a symlink is not followed.
#[cfg(unix)]
fn identity(path: &Path) -> io::Result<Identity> {
    let metadata = std::fs::symlink_metadata(path)?;
    Ok((metadata.dev(), metadata.ino()))
}

/// The identity of a file this process holds open, from its own handle, so no
/// other program can swap the name in between.
#[cfg(unix)]
fn open_identity(file: &File) -> io::Result<Identity> {
    let metadata = file.metadata()?;
    Ok((metadata.dev(), metadata.ino()))
}

/// The identity of the entry at `path`; a symlink is not followed.
///
/// Windows has no stat identity, so a handle is opened on the entry itself
/// (sharing read, write and delete) and queried. `FILE_FLAG_OPEN_REPARSE_POINT`
/// stops a link from being followed, and `FILE_FLAG_BACKUP_SEMANTICS` lets the
/// same call look at a directory.
#[cfg(windows)]
fn identity(path: &Path) -> io::Result<Identity> {
    let file = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(path)?;
    open_identity(&file)
}

/// The identity of a file this process holds open, from its own handle, so no
/// other program can swap the name in between.
#[cfg(windows)]
fn open_identity(file: &File) -> io::Result<Identity> {
    let mut information = std::mem::MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::zeroed();
    // SAFETY: both are valid for the duration of the call, and the caller keeps
    // the file open.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, information.as_mut_ptr()) }
        == 0
    {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the call succeeded, so it filled the struct.
    let information = unsafe { information.assume_init() };
    Ok((
        u64::from(information.dwVolumeSerialNumber),
        (u64::from(information.nFileIndexHigh) << 32) | u64::from(information.nFileIndexLow),
    ))
}

#[cfg(unix)]
fn c_path(path: &Path) -> io::Result<CString> {
    CString::new(path.as_os_str().as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "the name contains a NUL byte"))
}

/// Move `from` to `to` only if `to` does not exist (`renamex_np` with
/// `RENAME_EXCL`): an existing entry is never replaced.
#[cfg(target_os = "macos")]
fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    // SAFETY: both are valid NUL-terminated paths for the duration of the call.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) } == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// Move `from` to `to` only if `to` does not exist (`renameat2` with
/// `RENAME_NOREPLACE`). A filesystem without that flag falls back to a hard
/// link, which also refuses an existing name, then removes `from`.
#[cfg(target_os = "linux")]
fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    let (from_c, to_c) = (c_path(from)?, c_path(to)?);
    // SAFETY: both are valid NUL-terminated paths for the duration of the call.
    let renamed = unsafe {
        libc::renameat2(
            libc::AT_FDCWD,
            from_c.as_ptr(),
            libc::AT_FDCWD,
            to_c.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    if renamed == 0 {
        return Ok(());
    }
    let error = io::Error::last_os_error();
    if error.raw_os_error() != Some(libc::EINVAL) && error.raw_os_error() != Some(libc::ENOSYS) {
        return Err(error);
    }
    std::fs::hard_link(from, to)?;
    std::fs::remove_file(from)
}

/// The NUL-terminated wide form of `path` for a Windows file API. A long
/// absolute path is given the `\\?\` verbatim prefix, as std's own file calls
/// do; without it `MoveFileExW` stops at `MAX_PATH`.
#[cfg(windows)]
fn wide_path(path: &Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt as _;

    const MAX_PATH: usize = 260;
    let backslash = u16::from(b'\\');
    let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
    let verbatim = [backslash, backslash, u16::from(b'?'), backslash];
    if path.is_absolute() && wide.len() >= MAX_PATH && !wide.starts_with(&verbatim) {
        let mut prefixed = if wide.starts_with(&[backslash, backslash]) {
            // A UNC path: `\\server\share` becomes `\\?\UNC\server\share`.
            vec![
                backslash,
                backslash,
                u16::from(b'?'),
                backslash,
                u16::from(b'U'),
                u16::from(b'N'),
                u16::from(b'C'),
                backslash,
            ]
        } else {
            verbatim.to_vec()
        };
        let rest = if wide.starts_with(&[backslash, backslash]) {
            &wide[2..]
        } else {
            &wide[..]
        };
        prefixed.extend_from_slice(rest);
        wide = prefixed;
    }
    wide.push(0);
    wide
}

#[derive(Debug, PartialEq)]
struct FileStamp {
    id: Identity,
    length: u64,
    modified: std::time::SystemTime,
}

impl FileStamp {
    fn of(file: &File) -> io::Result<Self> {
        let metadata = file.metadata()?;
        Ok(Self { id: open_identity(file)?, length: metadata.len(), modified: metadata.modified()? })
    }

    fn at(path: &Path) -> io::Result<Self> {
        #[cfg(unix)]
        {
            let metadata = std::fs::symlink_metadata(path)?;
            Ok(Self {
                id: (metadata.dev(), metadata.ino()),
                length: metadata.len(),
                modified: metadata.modified()?,
            })
        }
        #[cfg(windows)]
        {
            let file = OpenOptions::new()
                .read(true)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
                .open(path)?;
            Self::of(&file)
        }
    }
}

/// A destination selected by the user and tied to the file the host read.
#[derive(Debug, PartialEq)]
pub struct OpenedXlsx {
    path: PathBuf,
    stamp: FileStamp,
}

impl OpenedXlsx {
    pub fn capture(path: &Path, file: &File) -> io::Result<Self> {
        let target = Self { path: path.to_owned(), stamp: FileStamp::of(file)? };
        target.unchanged()?;
        Ok(target)
    }

    fn unchanged(&self) -> io::Result<File> {
        let changed = || io::Error::other("the original workbook changed since it was opened or last saved");
        let metadata = std::fs::symlink_metadata(&self.path)?;
        if !metadata.is_file() || FileStamp::at(&self.path)? != self.stamp {
            return Err(changed());
        }
        let mut options = OpenOptions::new();
        options.read(true).write(true);
        #[cfg(unix)]
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        #[cfg(windows)]
        options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
        let file = options.open(&self.path)?;
        if FileStamp::of(&file)? != self.stamp {
            return Err(changed());
        }
        Ok(file)
    }

    pub fn write(&mut self, bytes: &[u8]) -> Result<Option<String>, WriteError> {
        let (stamp, notice) = write_at(bytes, &self.path, Some(self), move_to_trash)?;
        self.stamp = stamp;
        Ok(notice)
    }
}

#[cfg(unix)]
fn exchange(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    // SAFETY: both paths are valid NUL-terminated strings for the call.
    let result = unsafe {
        #[cfg(target_os = "macos")]
        { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_SWAP) }
        #[cfg(target_os = "linux")]
        { libc::renameat2(libc::AT_FDCWD, from.as_ptr(), libc::AT_FDCWD, to.as_ptr(), libc::RENAME_EXCHANGE) }
    };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

// Exchange the paths so the original inode remains available for recovery.
#[cfg(unix)]
fn displace(from: &Path, to: &Path) -> Result<PathBuf, WriteError> {
    exchange(from, to).map_err(WriteError::NotSaved)?;
    Ok(from.to_owned())
}

#[cfg(windows)]
fn displace(from: &Path, to: &Path) -> Result<PathBuf, WriteError> {
    let mut backup = from.as_os_str().to_os_string();
    backup.push(".xlsx");
    let backup = PathBuf::from(backup);
    let (from, to_wide, backup_wide) = (wide_path(from), wide_path(to), wide_path(&backup));
    // ReplaceFileW merges the original's DACL and named streams with flags 0.
    // SAFETY: the paths remain NUL-terminated and valid throughout the call.
    let replaced = unsafe {
        ReplaceFileW(to_wide.as_ptr(), from.as_ptr(), backup_wide.as_ptr(), 0, std::ptr::null(), std::ptr::null())
    };
    if replaced != 0 {
        return Ok(backup);
    }
    let error = io::Error::last_os_error();
    // ReplaceFileW can fail after it moves the original to the backup name.
    if error.raw_os_error() == Some(windows_sys::Win32::Foundation::ERROR_UNABLE_TO_MOVE_REPLACEMENT_2 as i32) {
        rename_new(&backup, to).map_err(|restore| recovery_error(&backup, restore))?;
    }
    Err(WriteError::NotSaved(error))
}

fn recovery_error(path: &Path, error: impl std::fmt::Display) -> WriteError {
    WriteError::Unconfirmed(io::Error::other(format!(
        "could not confirm the replacement: {error}. The displaced file was kept at {}",
        path.display()
    )))
}

fn finish_opened_replacement(
    displaced: &Path,
    opened: &OpenedXlsx,
    candidate: &FileStamp,
    mut trash: impl FnMut(&Path) -> io::Result<std::ffi::OsString>,
) -> Result<Option<String>, WriteError> {
    // Keep the checked inode readable even when the Trash API gives no path.
    let mut options = OpenOptions::new();
    #[cfg(unix)]
    options.read(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    #[cfg(windows)]
    options.access_mode(FILE_READ_ATTRIBUTES).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    let previous = options.open(displaced).map_err(|error| recovery_error(displaced, error))?;
    let displaced_stamp = FileStamp::of(&previous).map_err(|error| recovery_error(displaced, error))?;
    let (reason, trash_failed) = if displaced_stamp == opened.stamp {
        // A late writer can still have this inode open. Trash moves it
        // without unlinking it or leaving the old contents beside the workbook.
        match trash(displaced) {
            Ok(name) => {
                let name = name.to_string_lossy();
                let after_trash = FileStamp::of(&previous).map_err(|error| {
                    WriteError::Unconfirmed(io::Error::other(format!(
                        "could not check the previous workbook “{name}” in the {TRASH_NAME} ({error})"
                    )))
                })?;
                return Ok((after_trash != displaced_stamp).then(|| format!(
                    "Another app changed the workbook during Save. Recover its version from the {TRASH_NAME} item “{name}”."
                )));
            }
            Err(error) => (error, true),
        }
    } else {
        (io::Error::other("the original workbook changed while it was being saved"), false)
    };
    drop(previous);
    if !FileStamp::at(&opened.path).is_ok_and(|stamp| stamp == *candidate) {
        return Err(recovery_error(displaced, reason));
    }
    // If another writer wins during restoration, the exchange keeps its
    // version too. Keep the displaced inode during rollback as well.
    let restored = displace(displaced, &opened.path)
        .map_err(|error| recovery_error(displaced, error))?;
    if !FileStamp::at(&opened.path).is_ok_and(|stamp| stamp.id == displaced_stamp.id)
        || !FileStamp::at(&restored).is_ok_and(|stamp| stamp == *candidate)
    {
        return Err(recovery_error(&restored, reason));
    }
    // The candidate was briefly at the original path and may now have an
    // external writer of its own. Move it to Trash too, or disclose its path.
    let recovery = trash(&restored).err().map(|_| restored);
    if trash_failed || recovery.is_some() {
        return Err(WriteError::TrashUnavailable(recovery));
    }
    Err(WriteError::NotSaved(reason))
}

#[cfg(target_os = "linux")]
fn copy_linux_xattrs(original: &File, output: &File) -> io::Result<()> {
    // Linux caps both the name list and each individual value at 64 KiB.
    const XATTR_LIMIT: usize = 64 * 1024;
    let (original, output) = (original.as_raw_fd(), output.as_raw_fd());
    let mut names = vec![0u8; XATTR_LIMIT];
    // SAFETY: the descriptor is open and names is writable for its full length.
    let size = unsafe { libc::flistxattr(original, names.as_mut_ptr().cast(), names.len()) };
    if size < 0 {
        let error = io::Error::last_os_error();
        if error.raw_os_error() == Some(libc::ENOTSUP) {
            return Ok(());
        }
        return Err(error);
    }
    let acl = c"system.posix_acl_access";
    let mut has_acl = false;
    let mut value = vec![0u8; XATTR_LIMIT];
    let mut existing = vec![0u8; XATTR_LIMIT];
    for name in names[..size as usize].split_inclusive(|byte| *byte == 0) {
        let name = std::ffi::CStr::from_bytes_with_nul(name)
            .expect("Linux xattr name is NUL-terminated");
        has_acl |= name == acl;
        // SAFETY: the descriptor, NUL-terminated name and buffer are valid.
        let size = unsafe {
            libc::fgetxattr(original, name.as_ptr(), value.as_mut_ptr().cast(), value.len())
        };
        if size < 0 {
            return Err(io::Error::last_os_error());
        }
        let value = &value[..size as usize];
        // A newly created file can already have the same security label.
        // SAFETY: the descriptor, NUL-terminated name and buffer are valid.
        let current_size = unsafe {
            libc::fgetxattr(output, name.as_ptr(), existing.as_mut_ptr().cast(), existing.len())
        };
        if current_size < 0 {
            let error = io::Error::last_os_error();
            if error.raw_os_error() != Some(libc::ENODATA) {
                return Err(error);
            }
        }
        if current_size == size && &existing[..value.len()] == value {
            continue;
        }
        // SAFETY: the descriptor, NUL-terminated name and value are valid.
        if unsafe { libc::fsetxattr(output, name.as_ptr(), value.as_ptr().cast(), value.len(), 0) }
            != 0
        {
            return Err(io::Error::last_os_error());
        }
    }
    // Creating the temporary file can inherit an ACL from the parent directory.
    // SAFETY: the descriptor is open and acl is NUL-terminated.
    if !has_acl && unsafe { libc::fremovexattr(output, acl.as_ptr()) } != 0 {
        let error = io::Error::last_os_error();
        if !matches!(error.raw_os_error(), Some(libc::ENODATA | libc::ENOTSUP)) {
            return Err(error);
        }
    }
    Ok(())
}

fn copy_opened_metadata(original: &File, output: &File) -> Result<(), WriteError> {
    let not_saved = WriteError::NotSaved;
    let metadata = original.metadata().map_err(not_saved)?;
    #[cfg(unix)]
    {
        let current = output.metadata().map_err(not_saved)?;
        let fd = output.as_raw_fd();
        // SAFETY: output holds fd open. All-ones IDs leave that field unchanged.
        if current.uid() != metadata.uid()
            && unsafe { libc::fchown(fd, metadata.uid(), !0) } != 0
        {
            return Err(WriteError::OwnerUnavailable);
        }
        // SAFETY: output holds fd open and the owner is left unchanged.
        if current.gid() != metadata.gid()
            && unsafe { libc::fchown(fd, !0, metadata.gid()) } != 0
        {
            return Err(not_saved(io::Error::last_os_error()));
        }
    }
    // Changing ownership can clear set-ID bits, so restore the mode afterward.
    output.set_permissions(metadata.permissions()).map_err(not_saved)?;
    #[cfg(target_os = "linux")]
    copy_linux_xattrs(original, output).map_err(not_saved)?;
    #[cfg(target_os = "macos")]
    {
        // SAFETY: both descriptors remain open, and no copyfile state is used.
        if unsafe { libc::fcopyfile(original.as_raw_fd(), output.as_raw_fd(), std::ptr::null_mut(), libc::COPYFILE_ACL | libc::COPYFILE_XATTR) } != 0 {
            return Err(not_saved(io::Error::last_os_error()));
        }
    }
    Ok(())
}

/// Move `from` to `to` only if `to` does not exist (`MoveFileExW` without
/// `MOVEFILE_REPLACE_EXISTING`): an existing entry is never replaced.
#[cfg(windows)]
fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    move_windows(from, to, MOVEFILE_WRITE_THROUGH)
}

#[cfg(windows)]
fn move_windows(from: &Path, to: &Path, flags: u32) -> io::Result<()> {
    let (from, to) = (wide_path(from), wide_path(to));
    // SAFETY: both are valid NUL-terminated wide strings for the call, which
    // does not keep them.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), flags) } != 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// Create `destination` with `bytes` as a new file; never open or replace
/// anything already there.
pub fn write_new(bytes: &[u8], destination: &Path) -> Result<(), WriteError> {
    write_at(bytes, destination, None, move_to_trash).map(|_| ())
}

fn check_workbook_locks(folder: &Path, file_name: &OsStr) -> Result<(), WriteError> {
    #[cfg(unix)]
    const NAME_TOO_LONG: i32 = libc::ENAMETOOLONG;
    #[cfg(windows)]
    const NAME_TOO_LONG: i32 = windows_sys::Win32::Foundation::ERROR_FILENAME_EXCED_RANGE as i32;

    for (prefix, suffix) in [("~$", ""), (".~lock.", "#")] {
        let mut lock_name = OsString::from(prefix);
        lock_name.push(file_name);
        lock_name.push(suffix);
        match std::fs::metadata(folder.join(&lock_name)) {
            Ok(metadata) if metadata.is_file() => return Err(WriteError::WorkbookLocked(lock_name)),
            Ok(_) => {}
            // A marker whose name cannot exist on this filesystem (Windows reports ERROR_INVALID_NAME) is no marker.
            Err(error)
                if matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::InvalidFilename)
                    || error.raw_os_error() == Some(NAME_TOO_LONG) => {}
            Err(error) => return Err(WriteError::NotSaved(error)),
        }
    }
    Ok(())
}

fn write_at(
    bytes: &[u8],
    destination: &Path,
    opened: Option<&OpenedXlsx>,
    trash: impl FnMut(&Path) -> io::Result<std::ffi::OsString>,
) -> Result<(FileStamp, Option<String>), WriteError> {
    static UNIQUE: AtomicU64 = AtomicU64::new(0);
    let not_saved = WriteError::NotSaved;
    let folder = destination
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| {
            not_saved(io::Error::new(
                io::ErrorKind::InvalidInput,
                "destination has no folder",
            ))
        })?;
    let Some(file_name) = destination.file_name() else {
        return Err(not_saved(io::Error::new(
            io::ErrorKind::InvalidInput,
            "destination has no file name",
        )));
    };
    // Looked at without opening or following it.
    let original = match opened {
        Some(opened) => {
            // A writer holding the workbook can deny our writable reopen.
            check_workbook_locks(folder, file_name)?;
            Some(opened.unchanged().map_err(not_saved)?)
        }
        None if std::fs::symlink_metadata(destination).is_ok() => return Err(WriteError::Exists),
        None => None,
    };
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.subsec_nanos());
    let serial = UNIQUE.fetch_add(1, Ordering::SeqCst);
    let pid = std::process::id();
    let temporary = if opened.is_some() {
        // A readable name remains visible when the OS lists the trashed file.
        folder.join(format!("Tachiko Sheet previous workbook {pid}-{nanos}-{serial}.xlsx"))
    } else {
        folder.join(format!(".tachiko-save-{pid}-{nanos}-{serial}.tmp"))
    };
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(if opened.is_some() { 0o600 } else { 0o666 });
    let mut output = options.open(&temporary).map_err(not_saved)?;
    let ours = open_identity(&output).map_err(not_saved)?;
    let still_ours = |path: &Path| identity(path).is_ok_and(|named| named == ours);
    let prepared = output
        .write_all(bytes)
        .map_err(not_saved)
        .and_then(|()| original.as_ref().map_or(Ok(()), |file| copy_opened_metadata(file, &output)))
        .and_then(|()| output.sync_all().map_err(not_saved))
        .and_then(|()| {
            if still_ours(&temporary) {
                Ok(())
            } else {
                Err(not_saved(io::Error::other(
                    "the temporary file was replaced by another program",
                )))
            }
        });
    drop(original);
    #[cfg(windows)]
    if opened.is_some() {
        // ReplaceFileW opens the candidate without sharing.
        drop(output);
    }
    let placement = prepared.and_then(|()| {
        if let Some(opened) = opened {
            let candidate = FileStamp::at(&temporary).map_err(not_saved)?;
            if candidate.id != ours {
                return Err(not_saved(io::Error::other("the temporary file was replaced by another program")));
            }
            check_workbook_locks(folder, file_name)?;
            return displace(&temporary, &opened.path)
                .map(|displaced| Some((opened, candidate, displaced)));
        }
        rename_new(&temporary, destination).map_err(|error| {
            if error.kind() == io::ErrorKind::AlreadyExists { WriteError::Exists } else { not_saved(error) }
        }).map(|()| None)
    });
    let notice = match placement {
        Ok(Some((opened, candidate, displaced))) =>
            finish_opened_replacement(&displaced, opened, &candidate, trash)?,
        Ok(None) => None,
        Err(error) => {
            if !matches!(error, WriteError::Unconfirmed(_)) && still_ours(&temporary) {
                let _ = std::fs::remove_file(&temporary);
            }
            return Err(error);
        }
    };
    let unconfirmed = WriteError::Unconfirmed;
    if !still_ours(destination) {
        return Err(unconfirmed(io::Error::other(
            "another program changed the file while it was being saved",
        )));
    }
    #[cfg(unix)]
    {
        let directory = File::open(folder).map_err(unconfirmed)?;
        // F_FULLFSYNC where the volume supports it on a folder, else fsync.
        // SAFETY: the descriptor is open for the duration of the call.
        if directory.sync_all().is_err() && unsafe { libc::fsync(directory.as_raw_fd()) } != 0 {
            return Err(unconfirmed(io::Error::last_os_error()));
        }
    }
    #[cfg(windows)]
    {
        // Nothing to flush: MOVEFILE_WRITE_THROUGH already flushed the move.
    }
    let installed = FileStamp::at(destination).map_err(unconfirmed)?;
    if installed.id != ours {
        return Err(unconfirmed(io::Error::other(
            "another program changed the file while it was being saved",
        )));
    }
    Ok((installed, notice))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(label: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("tachiko-saves-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn block_on<F: std::future::Future>(future: F) -> F::Output {
        tauri::async_runtime::block_on(future)
    }

    fn publish(saves: &Saves, epoch: u64, bytes: &[u8], destination: &Path) -> Published {
        block_on(saves.publish(epoch, bytes.to_vec(), destination.to_path_buf())).unwrap()
    }

    fn hidden_leftovers(dir: &Path) -> usize {
        std::fs::read_dir(dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().starts_with('.'))
            .count()
    }

    fn assert_xlsx_lock_refuses_in_place(label: &str, lock_name: &str) {
        let dir = scratch(label);
        let destination = dir.join("Budget.xlsx");
        std::fs::write(&destination, b"original").unwrap();
        let opened = OpenedXlsx::capture(&destination, &File::open(&destination).unwrap()).unwrap();
        std::fs::write(dir.join(lock_name), b"lock").unwrap();
        #[cfg(windows)]
        let held = OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(&destination).unwrap();

        let mut trash_called = false;
        let result = write_at(b"Sheet's export", &destination, Some(&opened), |_| {
            trash_called = true;
            Err(io::Error::other("unexpected Trash call"))
        });

        assert_eq!(result.unwrap_err().to_string(), format!(
            "Another app may be editing this workbook ({lock_name} found). Sheet left the original unchanged. Save a copy to keep your changes."
        ));
        assert!(!trash_called);
        assert_eq!(std::fs::read(&destination).unwrap(), b"original");
        assert_eq!(FileStamp::at(&destination).unwrap(), opened.stamp);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        #[cfg(windows)]
        drop(held);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn xlsx_lock_from_excel_refuses_in_place_save() {
        assert_xlsx_lock_refuses_in_place("xlsx-excel-lock", "~$Budget.xlsx");
    }

    #[test]
    fn xlsx_lock_from_libreoffice_refuses_in_place_save() {
        assert_xlsx_lock_refuses_in_place("xlsx-libreoffice-lock", ".~lock.Budget.xlsx#");
    }

    #[test]
    fn xlsx_lock_missing_or_for_another_workbook_allows_in_place_save() {
        let long_name = format!("{}.xlsx", "a".repeat(245));
        for (label, workbook, lock_name) in [
            ("xlsx-no-lock", "Budget.xlsx", None),
            ("xlsx-other-lock", "Budget.xlsx", Some("~$Other.xlsx")),
            ("xlsx-long-name", long_name.as_str(), None),
        ] {
            let dir = scratch(label);
            let destination = dir.join(workbook);
            let trashed = dir.join("trashed.xlsx");
            std::fs::write(&destination, b"original").unwrap();
            let opened = OpenedXlsx::capture(&destination, &File::open(&destination).unwrap()).unwrap();
            if let Some(lock_name) = lock_name {
                std::fs::write(dir.join(lock_name), b"lock").unwrap();
            }

            let (installed, _) = write_at(b"Sheet's export", &destination, Some(&opened), |path| {
                std::fs::rename(path, &trashed)?;
                Ok("trashed.xlsx".into())
            }).unwrap();

            assert_ne!(installed.id, opened.stamp.id);
            assert_eq!(std::fs::read(&destination).unwrap(), b"Sheet's export");
            assert_eq!(FileStamp::at(&trashed).unwrap().id, opened.stamp.id);
            assert_eq!(std::fs::read(&trashed).unwrap(), b"original");
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn replacement_preserves_a_workbook_changed_after_the_original_check() {
        let dir = scratch("xlsx-race");
        let destination = dir.join("book.xlsx");
        for (index, replace_entry) in [false, true].into_iter().enumerate() {
            let temporary = dir.join(format!(".candidate-{index}.tmp"));
            std::fs::write(&destination, b"original").unwrap();
            let original = File::open(&destination).unwrap();
            let opened = OpenedXlsx::capture(&destination, &original).unwrap();
            drop(original);
            std::fs::write(&temporary, b"Sheet's export").unwrap();
            let candidate = FileStamp::at(&temporary).unwrap();
            if replace_entry {
                std::fs::remove_file(&destination).unwrap();
            }
            std::fs::write(&destination, b"newer data from another program").unwrap();
            let displaced = displace(&temporary, &destination).unwrap();
            assert!(matches!(
                finish_opened_replacement(&displaced, &opened, &candidate, |path| {
                    let name = format!("discarded-{index}");
                    std::fs::rename(path, dir.join(&name))?;
                    Ok(name.into())
                }),
                Err(WriteError::NotSaved(_))
            ));
            assert_eq!(std::fs::read(&destination).unwrap(), b"newer data from another program");
            assert_eq!(hidden_leftovers(&dir), 0);
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_after_displaced_check_survives_in_trash_and_names_the_item() {
        let dir = scratch("xlsx-after-check");
        let destination = dir.join("book.xlsx");
        let temporary = dir.join(".candidate.tmp");
        std::fs::write(&destination, b"original").unwrap();
        let opened = OpenedXlsx::capture(&destination, &File::open(&destination).unwrap()).unwrap();
        let mut external = OpenOptions::new().write(true).open(&destination).unwrap();
        std::fs::write(&temporary, b"Sheet's export").unwrap();
        let candidate = FileStamp::at(&temporary).unwrap();
        let backup = displace(&temporary, &destination).unwrap();
        #[cfg(target_os = "macos")]
        let mut trashed = PathBuf::new();
        #[cfg(not(target_os = "macos"))]
        let trashed = dir.join("trashed.xlsx");
        let notice = finish_opened_replacement(&backup, &opened, &candidate, |displaced| {
            external.write_all(b"late external write").unwrap();
            #[cfg(target_os = "macos")]
            {
                trashed = crate::workbook_trash::trash_macos(displaced)?.unwrap();
            }
            #[cfg(not(target_os = "macos"))]
            std::fs::rename(displaced, &trashed)?;
            Ok(trashed.file_name().unwrap().to_owned())
        })
        .unwrap()
        .unwrap();
        drop(external);
        assert!(notice.contains("Another app changed the workbook during Save"));
        assert!(notice.contains(&*trashed.file_name().unwrap().to_string_lossy()));
        assert!(!backup.exists());
        assert_eq!(std::fs::read(&destination).unwrap(), b"Sheet's export");
        assert_eq!(std::fs::read(&trashed).unwrap(), b"late external write");
        assert_eq!(FileStamp::at(&trashed).unwrap().id, opened.stamp.id);
        std::fs::remove_file(trashed).unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn trash_failure_restores_the_original_and_offers_save_a_copy() {
        let dir = scratch("xlsx-trash-failure");
        let destination = dir.join("book.xlsx");
        let temporary = dir.join(".candidate.tmp");
        std::fs::write(&destination, b"original").unwrap();
        let opened = OpenedXlsx::capture(&destination, &File::open(&destination).unwrap()).unwrap();
        std::fs::write(&temporary, b"Sheet's export").unwrap();
        let candidate = FileStamp::at(&temporary).unwrap();
        let backup = displace(&temporary, &destination).unwrap();
        let result = finish_opened_replacement(&backup, &opened, &candidate, |_| {
            Err(io::Error::new(io::ErrorKind::PermissionDenied, "Trash unavailable"))
        });
        let Err(WriteError::TrashUnavailable(Some(recovery))) = result else {
            panic!("expected Save a Copy fallback after rollback, got {result:?}");
        };
        assert_eq!(FileStamp::at(&destination).unwrap(), opened.stamp);
        assert_eq!(std::fs::read(&destination).unwrap(), b"original");
        assert_eq!(std::fs::read(recovery).unwrap(), b"Sheet's export");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn in_place_save_preserves_non_default_group_and_mode() {
        use std::os::unix::fs::PermissionsExt;

        let dir = scratch("xlsx-ownership");
        let destination = dir.join("book.xlsx");
        std::fs::write(&destination, b"original").unwrap();
        let original = File::open(&destination).unwrap();
        let default_gid = original.metadata().unwrap().gid();
        let groups = std::process::Command::new("id").arg("-G").output().unwrap();
        assert!(groups.status.success());
        let group = String::from_utf8(groups.stdout)
            .unwrap()
            .split_whitespace()
            .map(|gid| gid.parse::<libc::gid_t>().unwrap())
            .find(|&gid| gid != default_gid);
        // SAFETY: geteuid has no preconditions.
        let group = group.or_else(|| (unsafe { libc::geteuid() } == 0).then_some(default_gid ^ 1));
        let Some(group) = group else {
            eprintln!("skipping: this account cannot assign a non-default group");
            std::fs::remove_dir_all(dir).unwrap();
            return;
        };
        // SAFETY: original holds the descriptor open and the owner is unchanged.
        assert_eq!(
            unsafe { libc::fchown(original.as_raw_fd(), !0, group) },
            0,
            "{}",
            io::Error::last_os_error()
        );
        let mode = 0o2640;
        original.set_permissions(std::fs::Permissions::from_mode(mode)).unwrap();
        let mut opened = OpenedXlsx::capture(&destination, &original).unwrap();
        opened.write(b"Sheet's export").unwrap();

        let saved = std::fs::metadata(&destination).unwrap();
        assert_eq!(saved.uid(), original.metadata().unwrap().uid());
        assert_eq!(saved.gid(), group);
        assert_eq!(saved.mode() & 0o7777, mode);
        assert_eq!(std::fs::read(&destination).unwrap(), b"Sheet's export");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn in_place_save_offers_a_copy_when_the_owner_cannot_be_preserved() {
        use std::os::unix::{fs::PermissionsExt, process::CommandExt};
        use std::process::Command;

        fn assert_refused(destination: &Path) {
            let original = File::open(destination).unwrap();
            let metadata = original.metadata().unwrap();
            let stamp = FileStamp::of(&original).unwrap();
            // SAFETY: geteuid has no preconditions.
            assert_ne!(metadata.uid(), unsafe { libc::geteuid() });
            let mut opened = OpenedXlsx::capture(destination, &original).unwrap();
            let error = opened.write(b"Sheet's export").unwrap_err();
            assert!(matches!(error, WriteError::OwnerUnavailable), "{error:?}");
            assert_eq!(error.to_string(), "The original workbook’s owner could not be preserved.");

            assert_eq!(FileStamp::at(destination).unwrap(), stamp);
            let after = std::fs::metadata(destination).unwrap();
            assert_eq!((after.uid(), after.gid(), after.mode()), (metadata.uid(), metadata.gid(), metadata.mode()));
            assert_eq!(std::fs::read(destination).unwrap(), b"original");
            assert_eq!(std::fs::read_dir(destination.parent().unwrap()).unwrap().count(), 1);
        }

        const FIXTURE: &str = "TACHIKO_SAVE_OTHER_OWNER_TEST_FIXTURE";
        if let Some(destination) = std::env::var_os(FIXTURE) {
            assert_refused(Path::new(&destination));
            return;
        }
        // SAFETY: geteuid has no preconditions.
        let uid = unsafe { libc::geteuid() };
        let nobody = Command::new("id").args(["-u", "nobody"]).output().unwrap();
        if !nobody.status.success() {
            eprintln!("skipping: no alternate nobody account");
            return;
        }
        let other_uid: libc::uid_t = String::from_utf8(nobody.stdout).unwrap().trim().parse().unwrap();
        if other_uid == uid {
            eprintln!("skipping: already running as nobody");
            return;
        }

        let dir = scratch("xlsx-other-owner");
        let destination = dir.join("book.xlsx");
        std::fs::write(&destination, b"original").unwrap();
        std::fs::set_permissions(&destination, std::fs::Permissions::from_mode(0o660)).unwrap();
        if uid == 0 {
            // Run only this case as an unprivileged member of the workbook's group.
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o770)).unwrap();
            let gid = std::fs::metadata(&destination).unwrap().gid();
            let status = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "saves::tests::in_place_save_offers_a_copy_when_the_owner_cannot_be_preserved"])
                .env(FIXTURE, &destination)
                .gid(gid)
                .uid(other_uid)
                .status()
                .unwrap();
            assert!(status.success(), "unprivileged save test exited with {status}");
        } else if Command::new("sudo")
            .args(["-n", "chown", "-h", "--", &other_uid.to_string()])
            .arg(&destination)
            .output()
            .is_ok_and(|output| output.status.success())
        {
            assert_refused(&destination);
        } else {
            eprintln!("skipping: cannot create a workbook owned by another account");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn in_place_save_preserves_linux_extended_attributes_and_acl() {
        let dir = scratch("xlsx-linux-metadata");
        let destination = dir.join("book.xlsx");
        std::fs::write(&destination, b"original").unwrap();
        let original = File::open(&destination).unwrap();
        // Linux ACL xattr v2 with owner, a named user, group, mask and other.
        let mut acl = 2u32.to_le_bytes().to_vec();
        for (tag, permissions, id) in [
            (1u16, 6u16, u32::MAX),
            (2, 4, 65534),
            (4, 4, u32::MAX),
            (16, 4, u32::MAX),
            (32, 0, u32::MAX),
        ] {
            acl.extend(tag.to_le_bytes());
            acl.extend(permissions.to_le_bytes());
            acl.extend(id.to_le_bytes());
        }
        let attributes = [
            (c"user.tachikosheet.test", b"test\0tag".as_slice()),
            (c"system.posix_acl_access", acl.as_slice()),
        ];
        for (name, value) in attributes {
            // SAFETY: the descriptor, name, and value remain valid for the call.
            let set = unsafe {
                libc::fsetxattr(original.as_raw_fd(), name.as_ptr(), value.as_ptr().cast(), value.len(), 0)
            };
            assert_eq!(set, 0, "{name:?}: {}", io::Error::last_os_error());
        }
        let mut opened = OpenedXlsx::capture(&destination, &original).unwrap();
        opened.write(b"Sheet's export").unwrap();
        let saved = File::open(&destination).unwrap();
        for (name, value) in attributes {
            let mut actual = vec![0u8; value.len()];
            // SAFETY: the descriptor, name, and output buffer remain valid for the call.
            let read = unsafe {
                libc::fgetxattr(saved.as_raw_fd(), name.as_ptr(), actual.as_mut_ptr().cast(), actual.len())
            };
            assert_eq!(read, value.len() as isize, "{name:?}: {}", io::Error::last_os_error());
            assert_eq!(actual, value);
        }
        assert_eq!(std::fs::read(&destination).unwrap(), b"Sheet's export");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn in_place_save_preserves_extended_attributes_and_acl() {
        use std::process::Command;

        let dir = scratch("xlsx-metadata");
        let destination = dir.join("book.xlsx");
        std::fs::write(&destination, b"original").unwrap();
        let attribute = "com.tachikosheet.test";
        assert!(Command::new("/usr/bin/xattr")
            .args(["-w", attribute, "test tag"])
            .arg(&destination)
            .status().unwrap().success());
        assert!(Command::new("/bin/chmod")
            .args(["+a", "everyone allow read"])
            .arg(&destination)
            .status().unwrap().success());
        let acl = || {
            let output = Command::new("/bin/ls").arg("-le").arg(&destination).output().unwrap();
            assert!(output.status.success());
            String::from_utf8(output.stdout).unwrap().lines().skip(1).collect::<Vec<_>>().join("\n")
        };
        let original_acl = acl();
        assert!(original_acl.contains("everyone allow read"));
        let mut opened = OpenedXlsx::capture(&destination, &File::open(&destination).unwrap()).unwrap();
        opened.write(b"Sheet's export").unwrap();
        let tag = Command::new("/usr/bin/xattr").args(["-p", attribute]).arg(&destination).output().unwrap();
        assert!(tag.status.success());
        assert_eq!(tag.stdout, b"test tag\n");
        assert_eq!(acl(), original_acl);
        assert_eq!(std::fs::read(&destination).unwrap(), b"Sheet's export");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn companion_is_durable_before_ro_and_existing_names_are_preserved() {
        let dir = scratch("companion");
        let destination = dir.join("book.ro");
        let sidecar = dir.join("book.ro.import-metadata.json");
        write_with_companion(b"unchanged-ro", b"opaque-companion", &destination).unwrap();
        assert_eq!(std::fs::read(&destination).unwrap(), b"unchanged-ro");
        assert_eq!(std::fs::read(&sidecar).unwrap(), b"opaque-companion");
        assert!(matches!(write_with_companion(b"new", b"new-mapping", &destination), Err(WriteError::Exists)));
        std::fs::remove_file(&destination).unwrap();
        assert!(matches!(write_with_companion(b"new", b"new-mapping", &destination), Err(WriteError::Exists)));
        assert!(!destination.exists());
        assert_eq!(std::fs::read(&sidecar).unwrap(), b"opaque-companion");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_file_is_created_and_flushed() {
        let dir = scratch("new");
        let destination = dir.join(format!("{}.csv", "n".repeat(240)));
        write_new(b"new", &destination).unwrap();
        assert_eq!(std::fs::read_to_string(&destination).unwrap(), "new");
        assert_eq!(hidden_leftovers(&dir), 0);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn nothing_already_named_is_opened_or_replaced() {
        let dir = scratch("exists");
        let file = dir.join("Report.csv");
        std::fs::write(&file, "old").unwrap();
        assert!(matches!(write_new(b"new", &file), Err(WriteError::Exists)));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "old");

        #[cfg(unix)]
        {
            let target = dir.join("elsewhere.txt");
            std::fs::write(&target, "precious").unwrap();
            let link = dir.join("Linked.csv");
            std::os::unix::fs::symlink(&target, &link).unwrap();
            assert!(matches!(write_new(b"new", &link), Err(WriteError::Exists)));
            assert_eq!(std::fs::read_to_string(&target).unwrap(), "precious");

            // A named pipe without a writer would block an open: it is never opened.
            let pipe = dir.join("Pipe.csv");
            let path = c_path(&pipe).unwrap();
            // SAFETY: a valid NUL-terminated path.
            assert_eq!(unsafe { libc::mkfifo(path.as_ptr(), 0o600) }, 0);
            assert!(matches!(write_new(b"new", &pipe), Err(WriteError::Exists)));
        }

        // The final move never replaces a name taken after the first check.
        let raced = dir.join("Raced.csv");
        let temporary = dir.join(".candidate.tmp");
        std::fs::write(&temporary, "new").unwrap();
        std::fs::write(&raced, "theirs").unwrap();
        assert_eq!(
            rename_new(&temporary, &raced).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(std::fs::read_to_string(&raced).unwrap(), "theirs");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn an_existing_file_is_refused_and_left_unchanged() {
        let dir = scratch("windows-exists");
        let file = dir.join("Report.csv");
        std::fs::write(&file, "old").unwrap();
        assert!(matches!(write_new(b"new", &file), Err(WriteError::Exists)));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "old");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_missing_folder_saves_nothing() {
        let dir = scratch("missing");
        let destination = dir.join("gone").join("Report.csv");
        assert!(matches!(
            write_new(b"new", &destination),
            Err(WriteError::NotSaved(_))
        ));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_an_allowed_page_load_reopens_saving() {
        let dir = scratch("fence");
        let saves = Saves::default();
        saves.new_page();
        let first = saves.page();
        assert_eq!(
            publish(&saves, first, b"a", &dir.join("a.csv")),
            Published::Saved
        );

        saves.seal();
        assert_eq!(saves.page(), first, "asking for the page never reopens it");
        assert_eq!(
            publish(&saves, first, b"late", &dir.join("late.csv")),
            Published::Cancelled
        );
        assert!(!dir.join("late.csv").exists());

        saves.new_page();
        let second = saves.page();
        assert_ne!(first, second);
        assert_eq!(
            publish(&saves, first, b"stale", &dir.join("stale.csv")),
            Published::Cancelled
        );
        assert_eq!(
            publish(&saves, second, b"b", &dir.join("b.csv")),
            Published::Saved
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn no_write_starts_while_leaving_is_decided() {
        use std::sync::Arc;
        let dir = scratch("held");
        let saves = Arc::new(Saves::default());
        saves.new_page();
        let epoch = saves.page();
        saves.hold();
        let kept = dir.join("kept.csv");
        let waiting = {
            let (saves, kept) = (Arc::clone(&saves), kept.clone());
            std::thread::spawn(move || publish(&saves, epoch, b"kept", &kept))
        };
        std::thread::sleep(std::time::Duration::from_millis(100));
        assert!(
            !kept.exists(),
            "nothing is written while leaving is decided"
        );
        saves.release();
        assert_eq!(waiting.join().unwrap(), Published::Saved);
        block_on(saves.writes_finished());

        saves.hold();
        let lost = dir.join("lost.csv");
        let refused = {
            let (saves, lost) = (Arc::clone(&saves), lost.clone());
            std::thread::spawn(move || publish(&saves, epoch, b"lost", &lost))
        };
        std::thread::sleep(std::time::Duration::from_millis(100));
        saves.seal();
        assert_eq!(refused.join().unwrap(), Published::Cancelled);
        assert!(!lost.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_retried_save_returns_its_original_receipt() {
        let saves = Saves::default();
        assert!(matches!(block_on(saves.claim("save-1")), Claim::Run));
        saves.receipt("save-1", Ok("saved".to_owned()));
        match block_on(saves.claim("save-1")) {
            Claim::Receipt(outcome) => assert_eq!(outcome, Ok("saved".to_owned())),
            Claim::Run => panic!("a retry must not run the save again"),
        }
        assert!(matches!(block_on(saves.claim("save-2")), Claim::Run));
    }
}
