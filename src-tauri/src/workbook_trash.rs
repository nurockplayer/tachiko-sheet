use std::{io, path::Path};

#[cfg(target_os = "macos")]
pub fn move_to_trash(path: &Path) -> io::Result<()> {
    trash_macos(path).map(|_| ())
}

#[cfg(target_os = "macos")]
pub fn trash_macos(path: &Path) -> io::Result<Option<std::path::PathBuf>> {
    use objc2_foundation::{NSFileManager, NSURL};

    objc2::rc::autoreleasepool(|_| {
        let url = NSURL::from_path(path, false, None)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid Trash path"))?;
        let mut trashed = None;
        NSFileManager::defaultManager()
            .trashItemAtURL_resultingItemURL_error(&url, Some(&mut trashed))
            .map_err(|error| io::Error::other(error.to_string()))?;
        Ok(trashed.and_then(|url| url.to_file_path()))
    })
}

#[cfg(target_os = "linux")]
pub fn move_to_trash(path: &Path) -> io::Result<()> {
    use gtk::gio::{self, prelude::FileExt};

    // GIO's local-file Trash uses the XDG directory for the mount and renames
    // the file. An unavailable Trash is an error, including across mounts.
    gio::File::for_path(path)
        .trash(gio::Cancellable::NONE)
        .map_err(|error| io::Error::other(error.to_string()))
}

#[cfg(windows)]
pub use windows_trash::move_to_trash;

#[cfg(windows)]
mod windows_trash {
    use super::*;
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{implement, Ref, Result, HRESULT, PCWSTR};
    use windows::Win32::{
        Foundation::E_ABORT,
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{
            FileOperation, IFileOperation, IFileOperationProgressSink,
            IFileOperationProgressSink_Impl, IShellItem, SHCreateItemFromParsingName,
            FOFX_EARLYFAILURE, FOFX_RECYCLEONDELETE, FOF_ALLOWUNDO, FOF_NO_UI,
            TSF_DELETE_RECYCLE_IF_POSSIBLE,
        },
    };

    pub fn move_to_trash(path: &Path) -> io::Result<()> {
        let path_wide: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
        // SAFETY: COM is initialized and released on this blocking worker, and
        // the path remains a valid NUL-terminated string for the Shell call.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
                .ok()
                .map_err(io::Error::other)?;
            let recycled = (|| -> Result<()> {
                let operation: IFileOperation =
                    CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
                let item: IShellItem =
                    SHCreateItemFromParsingName(PCWSTR(path_wide.as_ptr()), None)?;
                let sink: IFileOperationProgressSink = RecycleOnly.into();
                operation.SetOperationFlags(
                    FOF_ALLOWUNDO | FOFX_RECYCLEONDELETE | FOFX_EARLYFAILURE | FOF_NO_UI,
                )?;
                operation.DeleteItem(&item, &sink)?;
                operation.PerformOperations()?;
                if operation.GetAnyOperationsAborted()?.as_bool() {
                    return Err(E_ABORT.into());
                }
                Ok(())
            })();
            CoUninitialize();
            recycled.map_err(io::Error::other)?;
        }
        // The Shell can return success when an item was skipped.
        match std::fs::symlink_metadata(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
            Ok(_) => Err(io::Error::other(
                "the Recycle Bin did not accept the workbook",
            )),
        }
    }

    #[implement(IFileOperationProgressSink)]
    struct RecycleOnly;

    #[allow(non_snake_case)]
    impl IFileOperationProgressSink_Impl for RecycleOnly_Impl {
        fn PreDeleteItem(&self, flags: u32, _: Ref<IShellItem>) -> Result<()> {
            // Reject the operation if Shell attempts a permanent delete.
            if flags & TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32 == 0 {
                return Err(E_ABORT.into());
            }
            Ok(())
        }

        fn PostDeleteItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            result: HRESULT,
            _: Ref<IShellItem>,
        ) -> Result<()> {
            result.ok()
        }

        fn StartOperations(&self) -> Result<()> {
            Ok(())
        }
        fn FinishOperations(&self, _: HRESULT) -> Result<()> {
            Ok(())
        }
        fn PreRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> Result<()> {
            Ok(())
        }
        fn PostRenameItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            _: &PCWSTR,
            _: HRESULT,
            _: Ref<IShellItem>,
        ) -> Result<()> {
            Ok(())
        }
        fn PreMoveItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            _: Ref<IShellItem>,
            _: &PCWSTR,
        ) -> Result<()> {
            Ok(())
        }
        fn PostMoveItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            _: Ref<IShellItem>,
            _: &PCWSTR,
            _: HRESULT,
            _: Ref<IShellItem>,
        ) -> Result<()> {
            Ok(())
        }
        fn PreCopyItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            _: Ref<IShellItem>,
            _: &PCWSTR,
        ) -> Result<()> {
            Ok(())
        }
        fn PostCopyItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            _: Ref<IShellItem>,
            _: &PCWSTR,
            _: HRESULT,
            _: Ref<IShellItem>,
        ) -> Result<()> {
            Ok(())
        }
        fn PreNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> Result<()> {
            Ok(())
        }
        fn PostNewItem(
            &self,
            _: u32,
            _: Ref<IShellItem>,
            _: &PCWSTR,
            _: &PCWSTR,
            _: u32,
            _: HRESULT,
            _: Ref<IShellItem>,
        ) -> Result<()> {
            Ok(())
        }
        fn UpdateProgress(&self, _: u32, _: u32) -> Result<()> {
            Ok(())
        }
        fn ResetTimer(&self) -> Result<()> {
            Ok(())
        }
        fn PauseTimer(&self) -> Result<()> {
            Ok(())
        }
        fn ResumeTimer(&self) -> Result<()> {
            Ok(())
        }
    }
}
