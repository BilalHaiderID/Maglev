use std::{
    fs::File,
    io::IoSlice,
    ops::{Deref, DerefMut},
    path::PathBuf,
};

use anyhow::Context;
use parking_lot::{RwLock, RwLockReadGuard, RwLockWriteGuard};

use crate::Error;

pub trait OurFileExt {
    fn pwrite_all_vectored(&self, offset: u64, bufs: [IoSlice<'_>; 2]) -> anyhow::Result<usize>;
    fn pread_exact(&self, offset: u64, buf: &mut [u8]) -> anyhow::Result<()>;
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()>;
}

impl OurFileExt for File {
    #[cfg(unix)]
    fn pwrite_all_vectored(&self, offset: u64, bufs: [IoSlice<'_>; 2]) -> anyhow::Result<usize> {
        // off_t is 32 bits on 32-bit Android (and on 32-bit Linux built without
        // _FILE_OFFSET_BITS=64), so pwritev cannot address anything past 2 GiB there.
        // pwrite_all goes through pwrite64 and takes the u64 as is, so past that point
        // write the two buffers one after the other instead.
        match nix::libc::off_t::try_from(offset) {
            Ok(offset) => {
                nix::sys::uio::pwritev(self, &bufs, offset).context("error calling pwritev")
            }
            Err(_) => pwrite_all_unvectored(self, offset, bufs),
        }
    }

    #[cfg(not(unix))]
    fn pwrite_all_vectored(&self, offset: u64, bufs: [IoSlice<'_>; 2]) -> anyhow::Result<usize> {
        match (bufs[0].len(), bufs[1].len()) {
            (len, 0) if len > 0 => {
                self.pwrite_all(offset, &bufs[0])?;
                Ok(len)
            }
            (0, len) if len > 0 => {
                self.pwrite_all(offset, &bufs[1])?;
                Ok(len)
            }
            (0, 0) => Ok(0),
            (l0, l1) => {
                // concatenate the buffers in memory so that we issue one write call instead of 2
                // assumes the message is <= CHUNK_SIZE
                use librqbit_core::constants::CHUNK_SIZE;
                let mut buf = [0u8; CHUNK_SIZE as usize];

                buf.get_mut(..l0)
                    .context("buf too small")?
                    .copy_from_slice(&bufs[0]);
                buf.get_mut(l0..l0 + l1)
                    .context("buf too small")?
                    .copy_from_slice(&bufs[1]);
                self.pwrite_all(offset, &buf[..l0 + l1])?;
                Ok(l0 + l1)
            }
        }
    }

    #[cfg(unix)]
    fn pread_exact(&self, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        use std::os::unix::fs::FileExt;

        Ok(self.read_exact_at(buf, offset)?)
    }

    #[cfg(windows)]
    fn pread_exact(&self, mut offset: u64, mut buf: &mut [u8]) -> anyhow::Result<()> {
        use std::os::windows::fs::FileExt;
        while !buf.is_empty() {
            let n = self.seek_read(buf, offset)?;
            if n == 0 {
                return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "eof").into());
            }
            offset += n as u64;
            buf = &mut buf[n..];
        }
        Ok(())
    }

    #[cfg(not(any(windows, unix)))]
    fn pread_exact(&self, offset: u64, buf: &mut [u8]) -> anyhow::Result<()> {
        anyhow::bail!("pread_exact not implemented for your platform")
    }

    #[cfg(unix)]
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        use std::os::unix::fs::FileExt;
        Ok(self.write_all_at(buf, offset)?)
    }

    #[cfg(windows)]
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        use std::os::windows::fs::FileExt;

        let mut remaining = buf.len();
        let mut buf = buf;
        let mut offset = offset;
        while remaining > 0 {
            let written = self.seek_write(&buf[..remaining], offset)?;
            remaining -= written;
            offset += written as u64;
            buf = &buf[written..];
        }
        Ok(())
    }

    #[cfg(not(any(windows, unix)))]
    fn pwrite_all(&self, offset: u64, buf: &[u8]) -> anyhow::Result<()> {
        anyhow::bail!("pwrite_all not implemented for your platform")
    }
}

/// What pwrite_all_vectored() falls back to when the offset does not fit the platform's
/// pwritev: the same bytes, in two plain positional writes.
#[cfg(unix)]
fn pwrite_all_unvectored(
    file: &File,
    mut offset: u64,
    bufs: [IoSlice<'_>; 2],
) -> anyhow::Result<usize> {
    for buf in &bufs {
        file.pwrite_all(offset, buf)?;
        offset += buf.len() as u64;
    }
    Ok(bufs[0].len() + bufs[1].len())
}

#[cfg(unix)]
#[derive(Debug, PartialEq, Eq)]
struct FileVersion {
    device: u64,
    inode: u64,
    size: u64,
    modified: (i64, i64),
    changed: (i64, i64),
}

#[cfg(unix)]
impl FileVersion {
    fn from_metadata(metadata: std::fs::Metadata) -> Option<Self> {
        use std::os::unix::fs::MetadataExt;

        metadata.is_file().then(|| Self {
            device: metadata.dev(),
            inode: metadata.ino(),
            size: metadata.len(),
            modified: (metadata.mtime(), metadata.mtime_nsec()),
            changed: (metadata.ctime(), metadata.ctime_nsec()),
        })
    }

    fn read(file: &File) -> Option<Self> {
        file.metadata().ok().and_then(Self::from_metadata)
    }
}

#[derive(Default, Debug)]
struct OpenedFileLocked {
    #[allow(unused)]
    path: PathBuf,
    fd: Option<File>,
    #[cfg(unix)]
    version: Option<FileVersion>,
    /// A changed version after a failed write can identify the retry target, never authorize deletion.
    #[cfg(unix)]
    retry_only: bool,
    #[cfg(windows)]
    tried_marking_sparse: bool,
}

impl Deref for OpenedFileLocked {
    type Target = Option<File>;

    fn deref(&self) -> &Self::Target {
        &self.fd
    }
}

impl DerefMut for OpenedFileLocked {
    fn deref_mut(&mut self) -> &mut Self::Target {
        &mut self.fd
    }
}

#[derive(Debug)]
pub(crate) struct OpenedFile {
    file: RwLock<OpenedFileLocked>,
}

impl OpenedFile {
    pub fn new(path: PathBuf, f: File) -> Self {
        Self {
            file: RwLock::new(OpenedFileLocked {
                path,
                #[cfg(unix)]
                version: FileVersion::read(&f),
                fd: Some(f),
                #[cfg(unix)]
                retry_only: false,
                #[cfg(windows)]
                tried_marking_sparse: false,
            }),
        }
    }

    pub fn new_dummy() -> Self {
        Self {
            file: RwLock::new(Default::default()),
        }
    }

    /// MAGLEV PATCH (hunk 25, see MAGLEV_PATCH.md): a file that is not opened yet. It is opened on first
    /// use (`lock_or_open`) by its path. Used for files the user skipped.
    pub fn new_lazy(path: PathBuf) -> Self {
        Self {
            file: RwLock::new(OpenedFileLocked {
                path,
                fd: None,
                #[cfg(unix)]
                version: None,
                #[cfg(unix)]
                retry_only: false,
                #[cfg(windows)]
                tried_marking_sparse: false,
            }),
        }
    }

    /// MAGLEV PATCH (hunk 25): drops the open handle but keeps the path, so the next `lock_or_open`
    /// opens (and, for writes, creates) the file by path again. Waits for readers and writers that
    /// hold the handle. A no-op for a padding file or a file that was taken on pause.
    pub fn close(&self) {
        let mut state = self.file.write();
        state.fd = None;
        #[cfg(unix)]
        {
            state.version = None;
        }
    }

    /// Only used on storage taken out of service. Never pin an unlinked file while waiting for space.
    #[cfg(unix)]
    pub fn detach_after_failure(&self) {
        let mut state = self.file.write();
        if let Some(file) = state.fd.take() {
            if state.version.is_some() && FileVersion::read(&file) != state.version {
                state.version = None;
                state.retry_only = true;
            }
        }
    }

    /// Lazy skipped members may have no prior version. Lost evidence for a previously
    /// tracked member is different and cannot be treated as a new selection.
    #[cfg(unix)]
    pub fn check_for_retry(&self) -> anyhow::Result<()> {
        let state = self.file.read();
        if state.version.is_some() || state.retry_only {
            Self::check_selected_locked(&state, &state.path, true)?;
        }
        Ok(())
    }

    /// Keep the version of an exclusive creation even if another member fails later.
    /// An existing occupant never becomes new deletion proof on a failed retry.
    #[cfg(unix)]
    pub fn open_for_retry(&self, max_len: u64) -> anyhow::Result<File> {
        let mut state = self.file.write();
        let mut options = std::fs::OpenOptions::new();
        options.read(true).write(true);
        match options.open(&state.path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let file = options.create_new(true).open(&state.path).map_err(super::MemberAccessDenied::classify)?;
                state.version = FileVersion::read(&file);
                state.retry_only = false;
                Ok(file)
            }
            Ok(file) => {
                let actual = FileVersion::read(&file).ok_or(crate::storage::StaleSelectedFile)?;
                if actual.size > max_len || state.version.as_ref().map_or(state.retry_only, |v| v != &actual) {
                    return Err(crate::storage::StaleSelectedFile.into());
                }
                Ok(file)
            }
            Err(e) => Err(super::MemberAccessDenied::classify(e)),
        }
    }

    /// MAGLEV PATCH (hunk 25): opens the file by its path when it has no handle. `create` makes a
    /// missing file (and its folders); without it a missing file is an error. A file with no path
    /// (padding, or the old storage after `take`) stays closed and gives `FsFileIsNone`.
    fn reopen(&self, create: bool) -> anyhow::Result<()> {
        let mut g = self.file.write();
        if g.fd.is_some() {
            return Ok(());
        }
        if g.path.as_os_str().is_empty() {
            return Err(Error::FsFileIsNone.into());
        }
        if create {
            if let Some(parent) = g.path.parent() {
                std::fs::create_dir_all(parent)
                    .with_context(|| format!("error creating folder {parent:?}"))?;
            }
        }
        let mut options = std::fs::OpenOptions::new();
        options.read(true).write(true);
        if create {
            match options.clone().create_new(true).open(&g.path) {
                Ok(file) => {
                    #[cfg(unix)]
                    {
                        g.version = FileVersion::read(&file);
                        g.retry_only = false;
                    }
                    g.fd = Some(file);
                    return Ok(());
                }
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error.into()),
            }
        }
        g.fd = Some(options.open(&g.path)
            .with_context(|| format!("error opening {:?} in read/write mode", g.path))?);
        Ok(())
    }

    /// MAGLEV PATCH (hunk 25): `lock_read`, but a closed file is opened first. Writes pass
    /// `create = true`; reads and truncation pass `false` so they never make an empty file appear.
    pub fn lock_or_open(&self, create: bool) -> anyhow::Result<impl Deref<Target = File>> {
        if self.file.read().fd.is_none() {
            self.reopen(create)?;
        }
        Ok(self.lock_read()?)
    }

    /// Advance the expected version only across a write that started from known bytes.
    #[cfg(unix)]
    pub fn modify<T>(
        &self, create: bool, write: impl FnOnce(&File) -> anyhow::Result<T>,
    ) -> anyhow::Result<T> {
        if self.file.read().fd.is_none() {
            self.reopen(create)?;
        }
        let mut state = self.file.write();
        let file = state.fd.as_ref().ok_or(Error::FsFileIsNone)?;
        let known = state.version.is_some() && FileVersion::read(file) == state.version;
        let result = write(file);
        let after = known.then(|| FileVersion::read(file)).flatten();
        if state.version.is_some() && (after.is_none() || (result.is_err() && after != state.version)) {
            state.retry_only = true;
        }
        state.version = after;
        result
    }

    /// Only failed storage retains a version without a descriptor. Ordinary close clears both.
    pub fn check_selected(&self, path: &std::path::Path) -> anyhow::Result<()> {
        let state = self.file.read();
        Self::check_selected_locked(&state, path, false).map(|_| ())
    }

    pub fn remove_selected(&self, path: &std::path::Path) -> anyhow::Result<()> {
        let mut state = self.file.write();
        let named = Self::check_selected_locked(&state, path, false)?;
        if named {
            std::fs::remove_file(path)?;
        }
        #[cfg(unix)]
        {
            state.version = None;
            if let Some(file) = state.fd.as_ref().filter(|file| is_unlinked(file)) {
                // Boundary pieces still need the descriptor. Reclaim space only after the
                // filesystem confirms that this inode has no names left, including aliases.
                if named {
                    if let Err(error) = file.set_len(0) {
                        tracing::warn!(%error, "could not reclaim blocks from an unlinked file");
                    }
                }
                return Ok(());
            }
        }
        state.fd = None;
        Ok(())
    }

    fn check_selected_locked(
        state: &OpenedFileLocked, path: &std::path::Path, for_retry: bool,
    ) -> anyhow::Result<bool> {
        use crate::storage::StaleSelectedFile;

        if state.path != path {
            return Err(StaleSelectedFile.into());
        }
        let metadata = match std::fs::symlink_metadata(path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                if state.fd.is_none() {
                    return Ok(false);
                }
                #[cfg(unix)]
                if state.fd.as_ref().is_some_and(is_unlinked) {
                    return Ok(false);
                }
                return Err(StaleSelectedFile.into());
            }
            Err(_) => return Err(StaleSelectedFile.into()),
        };
        #[cfg(unix)]
        if let Some(named) = FileVersion::from_metadata(metadata) {
            if (for_retry || !state.retry_only) && state.version.as_ref() == Some(&named)
                && state.fd.as_ref().is_none_or(|file| FileVersion::read(file).as_ref() == Some(&named))
            {
                return Ok(true);
            }
        }
        #[cfg(not(unix))]
        let _ = (metadata, for_retry);
        Err(StaleSelectedFile.into())
    }

    pub fn take_clone(&self) -> anyhow::Result<Self> {
        let f = std::mem::take(&mut *self.file.write());
        Ok(Self {
            file: RwLock::new(f),
        })
    }

    pub fn lock_read(&self) -> crate::Result<impl Deref<Target = File>> {
        RwLockReadGuard::try_map(self.file.read(), |f| f.as_ref())
            .ok()
            .ok_or(Error::FsFileIsNone)
    }

    #[allow(dead_code)]
    pub fn lock_write(&self) -> crate::Result<impl DerefMut<Target = File>> {
        RwLockWriteGuard::try_map(self.file.write(), |f| f.as_mut())
            .ok()
            .ok_or(Error::FsFileIsNone)
    }

    #[cfg(windows)]
    pub fn try_mark_sparse(&self) -> crate::Result<impl Deref<Target = File>> {
        {
            let g = self.file.read();
            if g.tried_marking_sparse {
                return RwLockReadGuard::try_map(g, |f| f.fd.as_ref())
                    .ok()
                    .ok_or(Error::FsFileIsNone);
            }
        }
        let mut g = self.file.write();
        if !g.tried_marking_sparse {
            g.tried_marking_sparse = true;
            let f = g.fd.as_ref().ok_or(Error::FsFileIsNone)?;
            let marked = super::sparse::mark_file_sparse(f);
            tracing::debug!(path=?g.path, marked, "marking sparse");
        }
        let g = parking_lot::RwLockWriteGuard::downgrade(g);
        Ok(RwLockReadGuard::try_map(g, |f| f.fd.as_ref()).ok().unwrap())
    }
}

#[cfg(unix)]
fn is_unlinked(file: &File) -> bool {
    use std::os::unix::fs::MetadataExt;

    file.metadata().is_ok_and(|metadata| metadata.nlink() == 0)
}

#[cfg(test)]
mod tests {
    use std::io::{IoSlice, Read};

    use librqbit_core::constants::CHUNK_SIZE;
    use peer_binary_protocol::DoubleBufHelper;
    use tempfile::TempDir;

    use crate::storage::filesystem::opened_file::OurFileExt;

    // Writes every split of a random buffer at `offset` with `write`, and checks the file
    // holds exactly those bytes there.
    fn check_pwrite_all_vectored(
        name: &str,
        offset: u64,
        write: impl Fn(&std::fs::File, u64, [IoSlice<'_>; 2]) -> anyhow::Result<usize>,
    ) {
        use std::io::Seek;

        let td = TempDir::with_prefix(name).unwrap();
        let mut tmp_buf = [0u8; CHUNK_SIZE as usize];
        for bufsize in [10000usize, CHUNK_SIZE as usize] {
            let mut buf = vec![0u8; bufsize];
            rand::fill(&mut buf[..]);
            for split_point in [0, bufsize / 2, bufsize] {
                let path = td.path().join(format!("file_{bufsize}_{split_point}"));
                let file = std::fs::OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(&path)
                    .unwrap();
                let (first, second) = buf.split_at(split_point);
                let bufs = DoubleBufHelper::new(first, second).as_ioslices(bufsize);
                assert_eq!(write(&file, offset, bufs).unwrap(), bufsize, "{path:?}");

                let mut file = std::fs::File::open(&path).unwrap();
                assert_eq!(
                    file.metadata().unwrap().len(),
                    offset + bufsize as u64,
                    "{path:?}"
                );
                file.seek(std::io::SeekFrom::Start(offset)).unwrap();
                file.read_exact(&mut tmp_buf[..bufsize]).unwrap();
                assert_eq!(&tmp_buf[..bufsize], buf);
            }
        }
    }

    #[test]
    fn test_pwrite_all_vectored() {
        check_pwrite_all_vectored("test_pwrite_all_vectored", 0, |f, offset, bufs| {
            f.pwrite_all_vectored(offset, bufs)
        });
    }

    // 2 GiB is where a 32-bit off_t runs out. On a 64-bit host this still goes through
    // pwritev, so it cannot reproduce the 32-bit failure; on a 32-bit target the same
    // test takes the fallback.
    //
    // Unix only, and not because the code under test is: writing at this offset leaves a
    // 2 GiB hole, which is free where files are sparse by default and is not on NTFS,
    // where Windows zero-fills it -- six files of it, more than a CI runner has room or
    // time for. Windows takes the seek_write path below, whose offset is a u64 with no
    // such boundary, so there is nothing there for this test to find.
    #[cfg(unix)]
    #[test]
    fn test_pwrite_all_vectored_past_2gib() {
        check_pwrite_all_vectored(
            "test_pwrite_all_vectored_past_2gib",
            1u64 << 31,
            |f, offset, bufs| f.pwrite_all_vectored(offset, bufs),
        );
    }

    // The fallback itself, at an offset a 32-bit off_t cannot hold: the path a 32-bit
    // Android device takes for every write past 2 GiB into a file.
    #[cfg(unix)]
    #[test]
    fn test_pwrite_all_unvectored_past_2gib() {
        check_pwrite_all_vectored(
            "test_pwrite_all_unvectored_past_2gib",
            (1u64 << 31) + 12345,
            super::pwrite_all_unvectored,
        );
    }
}

#[cfg(all(test, unix))]
#[test]
fn partial_write_retry_rejects_replacement_even_of_same_length() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("member");
    let member = OpenedFile::new(path.clone(), File::create_new(&path)?);
    let err = member.modify(false, |file| -> anyhow::Result<()> {
        file.pwrite_all(0, b"partial")?;
        Err(std::io::Error::from_raw_os_error(nix::libc::ENOSPC).into())
    }).unwrap_err();
    assert_eq!(err.downcast_ref::<std::io::Error>().unwrap().raw_os_error(), Some(nix::libc::ENOSPC));
    member.detach_after_failure();
    assert!(member.check_selected(&path).is_err(), "partial progress is not deletion proof");
    drop(member.open_for_retry(16)?);
    std::fs::rename(&path, dir.path().join("original"))?;
    std::fs::write(&path, b"another")?;
    assert!(member.open_for_retry(16).is_err(), "retry adopted a replacement");
    assert!(member.remove_selected(&path).is_err());
    assert_eq!(std::fs::read(&path)?, b"another");
    Ok(())
}
