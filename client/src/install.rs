use crate::{
    model::*,
    net::{Cloud, Progress},
};
use anyhow::{Context, Result, ensure};
use std::{
    collections::{HashMap, HashSet},
    fs,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
use walkdir::WalkDir;
pub type Files = HashMap<String, PathBuf>;
pub fn regular(p: &Path) -> Result<()> {
    ensure!(
        fs::symlink_metadata(p)?.file_attributes() & 0x400 == 0,
        "Links and cloud placeholders are unsupported: {}",
        p.display()
    );
    Ok(())
}
pub fn scan(root: &Path) -> Result<Vec<Entry>> {
    scan_files(root, true)
}
fn scan_files(root: &Path, publishing: bool) -> Result<Vec<Entry>> {
    ensure!(root.is_dir(), "Select the folder containing the build.");
    let mut files = vec![];
    for item in WalkDir::new(root).follow_links(false) {
        let item = item?;
        let p = item.path();
        regular(p)?;
        if item.file_type().is_dir() {
            continue;
        }
        let path = p
            .strip_prefix(root)?
            .to_str()
            .context("Unsupported filename.")?
            .replace('\\', "/");
        check_path(&path)?;
        ensure!(
            !publishing
                || !path.split('/').any(|v| v.eq_ignore_ascii_case(".git")
                    || v.to_ascii_lowercase().starts_with(".env")),
            "The folder contains .git or .env. Select only the exported build."
        );
        files.push(Entry {
            path,
            sha: String::new(),
            parts: vec![],
            size: item.metadata()?.len(),
        });
        ensure!(
            files.len() <= 100000,
            "A build cannot contain more than 100,000 files."
        );
    }
    files.sort_by_key(|e| e.path.to_lowercase());
    Ok(files)
}
pub fn prepare(root: &Path, files: &mut [Entry], cb: &Progress) -> Result<Files> {
    let mut paths = HashMap::new();
    let count = files.len();
    for (i, e) in files.iter_mut().enumerate() {
        let p = root.join(&e.path);
        regular(&p)?;
        e.sha = hash_file(&p)?;
        paths.insert(e.sha.clone(), p);
        cb("Checking files", i as u64 + 1, count as u64);
    }
    Ok(paths)
}
pub fn current(dir: &Path) -> Result<Option<Game>> {
    let f = dir.join("current/info.json");
    if !f.exists() {
        return Ok(None);
    }
    let g: Game = read(&f)?;
    g.validate()?;
    Ok(Some(g))
}
pub fn recover(dir: &Path) -> Result<()> {
    let old = dir.join("previous");
    let cur = dir.join("current");
    if !cur.exists() && old.exists() {
        fs::rename(old, cur)?;
    }
    Ok(())
}
pub fn game_path(dir: &Path) -> Result<PathBuf> {
    let path = dir.join("current").join("game");
    ensure!(path.is_dir(), "This game is not installed.");
    regular(dir)?;
    regular(&dir.join("current"))?;
    regular(&path)?;
    // Normalize separators and remove the extended path prefix for the Windows shell.
    Ok(dunce::canonicalize(path)?)
}
pub fn open_folder(dir: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let path: Vec<u16> = game_path(dir)?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    // SAFETY: both UTF-16 strings are NUL-terminated and live for the call.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            windows_sys::w!("open"),
            path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    ensure!(
        result as isize > 32,
        "Could not open the installation folder."
    );
    Ok(())
}
pub fn uninstall(dir: &Path, id: &str) -> Result<()> {
    regular(dir)?;
    let active = dir.join("current");
    regular(&active)?;
    ensure!(
        current(dir)?.is_some_and(|g| g.id == id),
        "This game is not installed."
    );
    // Discard rollback first, otherwise recover() could restore the previous build.
    for name in ["previous", "staging", "current"] {
        let path = dir.join(name);
        if path.try_exists()? {
            regular(&path)?;
            fs::remove_dir_all(path).context("Close the game and retry the uninstall.")?;
        }
    }
    let _ = fs::remove_dir(dir);
    Ok(())
}
pub fn install(cloud: &Cloud, g: &Game, dir: &Path, cb: &Progress) -> Result<u64> {
    g.validate()?;
    fs::create_dir_all(dir)?;
    regular(dir)?;
    recover(dir)?;
    let active = dir.join("current");
    let prev = dir.join("previous");
    let temp = dir.join("staging");
    if temp.exists() {
        fs::remove_dir_all(&temp)?;
    }
    let next = temp.join("game");
    fs::create_dir_all(&next)?;
    let root = active.join("game");
    let old = current(dir)?;
    let tracked: HashSet<_> = old
        .iter()
        .flat_map(|game| game.files.iter().map(|e| e.path.to_uppercase()))
        .collect();
    let wanted: HashMap<_, _> = g.files.iter().map(|e| (e.path.to_uppercase(), e)).collect();
    let mut reused = HashSet::new();
    if root.exists() {
        let local = scan_files(&root, false)?;
        let count = local.len();
        for (i, e) in local.iter().enumerate() {
            cb("Verifying files", i as u64 + 1, count as u64);
            let name = e.path.to_uppercase();
            let p = root.join(&e.path);
            let dest = if let Some(target) = wanted.get(&name) {
                if e.size != target.size || hash_file(&p)? != target.sha {
                    continue;
                }
                reused.insert(name);
                next.join(&target.path)
            } else if !tracked.contains(&name) {
                next.join(&e.path)
            } else {
                continue;
            };
            fs::create_dir_all(dest.parent().unwrap())?;
            if fs::hard_link(&p, &dest).is_err() {
                fs::copy(&p, &dest)?;
            }
        }
    }
    let need: Vec<_> = g
        .files
        .iter()
        .filter(|e| !reused.contains(&e.path.to_uppercase()))
        .collect();
    let bytes = cloud.pull(g, &need, &next, cb)?;
    save(&temp.join("info.json"), g)?;
    if prev.exists() {
        fs::remove_dir_all(&prev).context("Close the game and retry the update.")?;
    }
    if active.exists() {
        fs::rename(&active, &prev).context("Close the game before updating.")?;
    }
    if let Err(e) = fs::rename(&temp, &active) {
        recover(dir)?;
        return Err(e.into());
    }
    Ok(bytes)
}
pub fn launch(dir: &Path, g: &Game) -> Result<std::process::Child> {
    g.validate()?;
    let root = dir.join("current/game");
    regular(&root)?;
    let mut exe = root.clone();
    for part in g.exe.split('/') {
        exe.push(part);
        regular(&exe)?;
    }
    let entry = g
        .files
        .iter()
        .find(|e| e.path == g.exe)
        .context("Executable not found.")?;
    ensure!(
        hash_file(&exe)? == entry.sha,
        "The executable has changed. Repair the game."
    );
    std::process::Command::new(&exe)
        .current_dir(exe.parent().unwrap())
        .spawn()
        .context("Could not launch the game.")
}
