use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::HashSet, fs, io::Read, path::Path};

pub const LIMIT: u64 = 32 * 1024 * 1024;

pub fn random() -> [u8; 32] {
    let mut b = [0; 32];
    getrandom::getrandom(&mut b).expect("Windows RNG");
    b
}
pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
pub fn key(s: &str) -> Result<[u8; 32]> {
    ensure!(
        s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()),
        "Invalid key."
    );
    let mut v = [0; 32];
    for (i, b) in v.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16)?;
    }
    Ok(v)
}
pub fn digest(b: &[u8]) -> String {
    hex(&Sha256::digest(b))
}
pub fn hash_file(p: &Path) -> Result<String> {
    let mut f = fs::File::open(p).with_context(|| format!("Could not open {}", p.display()))?;
    let mut h = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex(&h.finalize()))
}
pub fn save<T: Serialize>(p: &Path, x: &T) -> Result<()> {
    let tmp = p.with_extension("pending");
    let data = serde_json::to_vec(x)?;
    fs::write(&tmp, data)?;
    fs::rename(tmp, p)?;
    Ok(())
}
pub fn read<T: serde::de::DeserializeOwned>(p: &Path) -> Result<T> {
    Ok(serde_json::from_slice(&fs::read(p)?)?)
}
pub fn check_path(s: &str) -> Result<()> {
    ensure!(
        !s.is_empty() && s.chars().count() <= 240,
        "The path is empty or too long."
    );
    for part in s.split('/') {
        let stem = part.split('.').next().unwrap().trim_end().to_uppercase();
        if part.is_empty()
            || part.ends_with(['.', ' '])
            || part
                .chars()
                .any(|c| c.is_control() || r#"\:*?"<>|"#.contains(c))
            || matches!(
                stem.as_str(),
                "CON" | "NUL" | "AUX" | "PRN" | "CONIN$" | "CONOUT$"
            )
            || (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.chars().count() == 4
        {
            bail!("Invalid filename: {s}")
        }
    }
    Ok(())
}
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Entry {
    pub path: String,
    pub sha: String,
    pub size: u64,
    pub parts: Vec<(String, u64, u64)>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Game {
    pub id: String,
    pub owner: String,
    pub author: String,
    #[serde(default)]
    pub downloaders: Vec<String>,
    pub title: String,
    pub description: String,
    pub version: String,
    pub rev: u64,
    pub notes: String,
    pub exe: String,
    pub files: Vec<Entry>,
    pub cover: String,
    #[serde(default)]
    pub art: u8,
    pub updated: u64,
}
impl Game {
    pub fn validate(&self) -> Result<()> {
        key(&self.id)?;
        key(&self.owner)?;
        ensure!(
            !self.title.trim().is_empty()
                && self.title.len() <= 256
                && self.author.len() <= 128
                && !self.author.trim().is_empty()
                && self.description.len() <= 4096
                && self.version.len() <= 80
                && !self.version.trim().is_empty()
                && self.notes.len() <= 4096
                && self.rev > 0
                && self.rev < 1_000_000,
            "Check the project details."
        );
        ensure!(
            self.cover.len() < 400_000
                && self
                    .cover
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c)),
            "Invalid cover image."
        );
        ensure!(
            self.files.len() <= 100_000
                && !self.files.is_empty()
                && (self.exe.is_empty()
                    || self.exe.to_ascii_lowercase().ends_with(".exe")
                        && self.files.iter().any(|e| e.path == self.exe)),
            "Select an executable from the game folder."
        );
        let mut names = HashSet::new();
        for e in &self.files {
            check_path(&e.path)?;
            key(&e.sha)?;
            ensure!(
                names.insert(e.path.to_uppercase()) && e.size <= 200 * 1024 * 1024 * 1024,
                "Duplicate filename or file larger than 200 GB: {}",
                e.path
            );
        }
        Ok(())
    }
}
#[derive(Clone, Serialize, Deserialize, Default)]
pub struct Catalog {
    pub games: Vec<Game>,
    pub profiles: Vec<serde_json::Value>,
    pub stamp: String,
    pub used: u64,
    pub capacity: u64,
}
impl Catalog {
    pub fn game(&self, id: &str) -> Result<&Game> {
        self.games
            .iter()
            .find(|g| g.id == id)
            .context("Game not found.")
    }
    pub fn validate(&self) -> Result<()> {
        let mut ids = HashSet::new();
        for g in &self.games {
            g.validate()?;
            ensure!(ids.insert(&g.id), "Duplicate project.");
        }
        Ok(())
    }
}
