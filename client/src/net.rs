use crate::{install::Files, model::*};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    io::{Read, Seek, Write},
    path::Path,
    sync::Arc,
    time::Duration,
};
pub type Progress<'a> = dyn Fn(&str, u64, u64) + 'a;
#[cfg(not(test))]
pub const ENDPOINT: &str = include_str!("../endpoint.txt");
#[cfg(test)]
pub const ENDPOINT: &str = match option_env!("ORBITA_TEST_API") {
    Some(endpoint) => endpoint,
    None => "http://127.0.0.1:39817/api/orbit",
};
const BLOCK: usize = 3 * 1024 * 1024;
pub struct Cloud {
    api: ureq::Agent,
    pub token: String,
}
impl Cloud {
    pub fn open(token: String) -> Result<Self> {
        let api = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout_connect(Duration::from_secs(8))
            .timeout(Duration::from_secs(75))
            .tls_connector(Arc::new(native_tls::TlsConnector::new()?))
            .build();
        Ok(Self { api, token })
    }
    fn send(&self, op: &str, body: &[u8], binary: bool) -> Result<Vec<u8>> {
        let mut req = self
            .api
            .post(&format!("{ENDPOINT}?op={op}"))
            .set(
                "Content-Type",
                if binary {
                    "application/octet-stream"
                } else {
                    "application/json"
                },
            )
            .set("Accept-Encoding", "gzip");
        if matches!(op, "login" | "register") {
            req = req.set("x-edition", include_str!("../edition.txt").trim())
        } else {
            req = req.set("x-session", &self.token)
        }
        match req.send_bytes(body) {
            Ok(r) => {
                let mut bytes = Vec::new();
                r.into_reader().take(LIMIT + 1).read_to_end(&mut bytes)?;
                ensure!(
                    bytes.len() <= LIMIT as usize,
                    "Catalog size limit exceeded."
                );
                Ok(bytes)
            }
            Err(ureq::Error::Status(code, res)) => {
                let msg = res
                    .into_json::<Value>()
                    .ok()
                    .and_then(|v| v["error"].as_str().map(str::to_owned))
                    .unwrap_or_else(|| format!("Server response {code}. Try again later."));
                bail!("{msg}")
            }
            Err(e) => bail!("Cannot connect to the server. {}", e),
        }
    }
    pub fn call(&self, op: &str, data: Value) -> Result<Value> {
        Ok(serde_json::from_slice(&self.send(
            op,
            &serde_json::to_vec(&data)?,
            false,
        )?)?)
    }
    pub fn list(&self, stamp: &str, poll: bool) -> Result<Option<Catalog>> {
        if poll && !stamp.is_empty() {
            let r = self
                .api
                .get(&format!("{ENDPOINT}?op=stamp"))
                .call()
                .context("Could not check for updates.")?
                .into_json::<Value>()?;
            if r["stamp"] == stamp {
                return Ok(None);
            }
        }
        let data = self.call("list", json!({"stamp":stamp}))?;
        if data["same"] == true {
            return Ok(None);
        }
        let c: Catalog = serde_json::from_value(data)?;
        c.validate()?;
        Ok(Some(c))
    }
    fn block(&self, b: &[u8]) -> Result<String> {
        let hash = digest(b);
        self.send(&format!("block&key={hash}"), b, true)?;
        Ok(hash)
    }
    pub fn push(
        &self,
        g: &mut Game,
        paths: &Files,
        prev: Option<&Game>,
        cb: &Progress,
    ) -> Result<u64> {
        let mut available = HashMap::new();
        if let Some(old) = prev {
            for f in &old.files {
                available.insert(f.sha.clone(), f.parts.clone());
            }
        }
        let mut todo = BTreeMap::new();
        for f in &g.files {
            if !available.contains_key(&f.sha) {
                todo.insert(f.sha.clone(), f.size);
            }
        }
        let total = todo.values().sum();
        let mut done = 0;
        let mut buf = Vec::with_capacity(BLOCK);
        let mut queue: Vec<(String, u64, u64)> = vec![];
        let flush = |buf: &mut Vec<u8>,
                     queue: &mut Vec<(String, u64, u64)>,
                     available: &mut HashMap<String, Vec<(String, u64, u64)>>,
                     done: &mut u64|
         -> Result<()> {
            if buf.is_empty() {
                return Ok(());
            }
            let key = self.block(buf)?;
            for (file, offset, n) in queue.drain(..) {
                available
                    .entry(file)
                    .or_default()
                    .push((key.clone(), offset, n));
            }
            *done += buf.len() as u64;
            cb("Uploading", *done, total);
            buf.clear();
            Ok(())
        };
        for (hash, len) in todo {
            let p = paths.get(&hash).context("Select the full build.")?;
            let mut file = fs::File::open(p)?;
            let mut left = len;
            if left == 0 {
                available.insert(hash.clone(), vec![]);
            }
            let mut h = sha2::Sha256::default();
            use sha2::Digest;
            while left > 0 {
                let off = buf.len();
                let n = (BLOCK - off).min(left as usize);
                buf.resize(off + n, 0);
                file.read_exact(&mut buf[off..])?;
                h.update(&buf[off..]);
                queue.push((hash.clone(), off as u64, n as u64));
                left -= n as u64;
                if buf.len() == BLOCK {
                    flush(&mut buf, &mut queue, &mut available, &mut done)?;
                }
            }
            ensure!(
                hex(&h.finalize()) == hash && file.metadata()?.len() == len,
                "A file changed during upload. Publish again."
            );
        }
        flush(&mut buf, &mut queue, &mut available, &mut done)?;
        for f in &mut g.files {
            f.parts = available[&f.sha].clone();
        }
        let msg = serde_json::to_vec(&json!({"game":g}))?;
        ensure!(msg.len() < 4 * 1024 * 1024, "The file list exceeds 4 MB.");
        self.send("publish", &msg, false)?;
        Ok(done)
    }
    pub fn pull(&self, _g: &Game, files: &[&Entry], dest: &Path, cb: &Progress) -> Result<u64> {
        let total = files.iter().map(|f| f.size).sum();
        let mut done = 0;
        let mut batches = BTreeMap::new();
        let mut copies = vec![];
        let mut seen = HashMap::new();
        for f in files {
            let p = dest.join(&f.path);
            fs::create_dir_all(p.parent().unwrap())?;
            if let Some(other) = seen.insert(&f.sha, p.clone()) {
                copies.push((other, p));
                continue;
            }
            fs::File::create_new(&p)?;
            let mut pos = 0;
            for (key, off, n) in &f.parts {
                ensure!(
                    *n > 0 && *n <= BLOCK as u64 && *off <= BLOCK as u64 - *n,
                    "Invalid block list."
                );
                batches
                    .entry(key)
                    .or_insert_with(Vec::new)
                    .push((*off, *n, p.clone(), pos));
                pos += n;
            }
            ensure!(pos == f.size, "Some blocks are unavailable.");
        }
        for (key, items) in batches {
            let ranges: Vec<_> = items.iter().map(|(off, n, _, _)| (*off, *n)).collect();
            let bytes = self.send(
                "download",
                &serde_json::to_vec(&json!({"key":key,"ranges":ranges}))?,
                false,
            )?;
            let mut at = 0;
            for (_, n, p, pos) in items {
                let mut f = fs::OpenOptions::new().write(true).open(p)?;
                f.seek(std::io::SeekFrom::Start(pos))?;
                let end = at + n as usize;
                ensure!(end <= bytes.len(), "The download was interrupted.");
                f.write_all(&bytes[at..end])?;
                at = end;
            }
            done += bytes.len() as u64;
            cb("Downloading", done, total);
        }
        for (from, to) in copies {
            fs::copy(from, to)?;
        }
        for (i, f) in files.iter().enumerate() {
            ensure!(
                hash_file(&dest.join(&f.path))? == f.sha,
                "Checksum mismatch. Download the file again."
            );
            cb("Verifying files", i as u64 + 1, files.len() as u64);
        }
        Ok(done)
    }
}
