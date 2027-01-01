use crate::{install::*, model::*, net::*};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
pub struct App {
    root: PathBuf,
    uid: String,
    cloud: Cloud,
    cat: Catalog,
    offline: String,
    chosen: Option<PathBuf>,
    running: HashMap<PathBuf, Arc<AtomicBool>>,
    pub on_finish: Option<Arc<dyn Fn(Value) + Send + Sync>>,
}
fn field<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("").trim()
}
impl App {
    #[cfg(test)]
    pub fn select_fixture(&mut self, path: PathBuf) {
        self.chosen = Some(path);
    }
    pub fn open(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(&root)?;
        let session: Value = read(&root.join("session.json")).unwrap_or_default();
        let uid = field(&session, "id").to_owned();
        if !uid.is_empty() {
            key(&uid)?;
        }
        let cloud = Cloud::open(field(&session, "token").into())?;
        let mut app = Self {
            root,
            uid,
            cloud,
            cat: Catalog::default(),
            offline: String::new(),
            chosen: None,
            running: HashMap::new(),
            on_finish: None,
        };
        if !app.uid.is_empty() {
            app.cat = read(&app.folder().join("cache.json")).unwrap_or_default();
            app.cat.validate()?;
        }
        Ok(app)
    }
    fn folder(&self) -> PathBuf {
        self.root.join("profiles").join(&self.uid[..24])
    }
    fn game_dir(&self, id: &str) -> PathBuf {
        self.folder().join(&id[..24])
    }
    fn refresh(&mut self, poll: bool) -> Result<()> {
        if let Some(c) = self.cloud.list(&self.cat.stamp, poll)? {
            self.cat = c;
            fs::create_dir_all(self.folder())?;
            save(&self.folder().join("cache.json"), &self.cat)?;
        }
        self.offline.clear();
        Ok(())
    }
    fn live(&mut self) -> Result<()> {
        self.refresh(false)
    }
    fn handle_auth(&mut self, op: &str, v: &Value) -> Result<Value> {
        let session = self
            .cloud
            .call(op, json!({"name":field(v,"name"),"password":v["password"]}))?;
        let uid = field(&session, "id");
        key(uid)?;
        key(field(&session, "token"))?;
        self.uid = uid.into();
        self.cloud.token = field(&session, "token").into();
        self.cat = Catalog::default();
        save(&self.root.join("session.json"), &session)?;
        self.live()?;
        self.snapshot()
    }
    fn name(&self) -> String {
        self.cat
            .profiles
            .iter()
            .find(|v| v["id"] == self.uid)
            .map(|v| field(v, "name").to_owned())
            .unwrap_or_default()
    }
    fn installation(&self, id: &str) -> Result<PathBuf> {
        key(id)?;
        let dir = self.game_dir(id);
        regular(&self.root.join("profiles"))?;
        regular(&self.folder())?;
        regular(&dir)?;
        ensure!(
            current(&dir)?.is_some_and(|g| g.id == id),
            "This game is not installed."
        );
        Ok(dir)
    }
    fn unpublished(&self) -> Result<Vec<Game>> {
        let mut games = Vec::new();
        if self.uid.is_empty() || !self.folder().is_dir() {
            return Ok(games);
        }
        for entry in fs::read_dir(self.folder())? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.len() != 24
                || !name.bytes().all(|b| b.is_ascii_hexdigit())
                || !entry.file_type()?.is_dir()
                || self.cat.games.iter().any(|g| g.id.starts_with(&name))
                || regular(&entry.path()).is_err()
            {
                continue;
            }
            let dir = entry.path();
            recover(&dir)?;
            if let Ok(Some(mut g)) = current(&dir)
                && g.id.starts_with(&name)
            {
                g.downloaders.clear();
                games.push(g);
            }
        }
        Ok(games)
    }
    fn snapshot(&mut self) -> Result<Value> {
        let uid = self.uid.clone();
        let mut games = vec![];
        let unpublished = self.unpublished()?;
        for (g, removed) in self
            .cat
            .games
            .iter()
            .map(|g| (g, false))
            .chain(unpublished.iter().map(|g| (g, true)))
        {
            let dir = self.game_dir(&g.id);
            recover(&dir)?;
            let old = current(&dir)?.filter(|local| local.id == g.id);
            let path = old.as_ref().and_then(|_| game_path(&dir).ok());
            let tracked: HashMap<_, _> = old
                .iter()
                .flat_map(|x| x.files.iter().map(|e| (&e.path, &e.sha)))
                .collect();
            let size: u64 = g.files.iter().map(|e| e.size).sum();
            let delta: u64 = g
                .files
                .iter()
                .filter(|e| tracked.get(&e.path) != Some(&&e.sha))
                .map(|e| e.size)
                .sum();
            games.push(json!({"id":g.id,"removed":removed,"path":path,"downloaders":g.downloaders,"title":g.title,"author":g.author,"mine":uid==g.owner,"owner":g.owner,"updated":g.updated,"version":g.version,"desc":g.description,"notes":g.notes,"cover":g.cover,"art":g.art,"exe":g.exe,"size":size,"delta":delta,"count":g.files.len(),"rev":g.rev,"local":old.as_ref().map(|o|&o.version),"update":old.is_some_and(|o|o.rev!=g.rev),"running":self.running.contains_key(&dir)}));
        }
        Ok(
            json!({"name":self.name(),"uid":uid,"games":games,"stamp":self.cat.stamp,"profiles":self.cat.profiles,"active":!self.uid.is_empty(),"error":self.offline,"used":self.cat.used,"capacity":self.cat.capacity}),
        )
    }
    fn choose(&mut self, patch: bool, language: &str) -> Result<Value> {
        let title = if patch {
            "Choose the replacement file"
        } else {
            "Choose a build folder"
        };
        let translations: Value = serde_json::from_str(include_str!("../ui/ru.json"))?;
        let title = if language == "ru" {
            translations[title].as_str().unwrap_or(title)
        } else {
            title
        };
        let dialog = rfd::FileDialog::new().set_title(title);
        let pick = if patch {
            dialog.pick_file()
        } else {
            dialog.pick_folder()
        };
        let Some(p) = pick else {
            return Ok(Value::Null);
        };
        regular(&p)?;
        let result = if patch {
            json!({"file":p.file_name().unwrap().to_string_lossy(),"size":p.metadata()?.len()})
        } else {
            let canonical = fs::canonicalize(&p)?;
            let own = fs::canonicalize(&self.root)?;
            ensure!(
                !own.starts_with(&canonical) && !canonical.starts_with(&own),
                "Choose a separate build folder outside Orbita."
            );
            let files = scan(&p)?;
            let exes: Vec<_> = files
                .iter()
                .filter(|e| e.path.to_ascii_lowercase().ends_with(".exe"))
                .map(|e| &e.path)
                .collect();
            ensure!(!files.is_empty(), "The selected folder is empty.");
            json!({"folder":p.display().to_string(),"exes":exes,"count":files.len(),"size":files.iter().map(|e|e.size).sum::<u64>(),"paths":files.iter().map(|e|&e.path).collect::<Vec<_>>()})
        };
        self.chosen = Some(p);
        Ok(result)
    }
    fn publish(&mut self, v: &Value, cb: &Progress) -> Result<Value> {
        self.live()?;
        let id = field(v, "id");
        let uid = self.uid.clone();
        let mut g = if id.is_empty() {
            Game {
                id: hex(&random()),
                owner: uid.clone(),
                author: String::new(),
                downloaders: vec![],
                title: String::new(),
                description: String::new(),
                version: String::new(),
                notes: String::new(),
                exe: String::new(),
                files: vec![],
                rev: 0,
                cover: String::new(),
                art: 0,
                updated: 0,
            }
        } else {
            self.cat.game(id)?.clone()
        };
        ensure!(
            g.owner == uid && g.rev == v["rev"].as_u64().unwrap_or(0),
            "This release has changed or belongs to another author."
        );
        ensure!(
            field(v, "version") != g.version,
            "Enter a new version number."
        );
        g.rev += 1;
        g.title = field(v, "title").into();
        g.author = self.name();
        g.version = field(v, "version").into();
        g.description = field(v, "desc").into();
        g.notes = field(v, "notes").into();
        g.cover = field(v, "cover").into();
        g.art = v["art"].as_u64().unwrap_or(0).min(6) as u8;
        let selected = self.chosen.as_ref().context("Select the files first.")?;
        regular(selected)?;
        let paths = if field(v, "mode") == "patch" {
            let e = g
                .files
                .iter_mut()
                .find(|e| e.path == field(v, "target"))
                .context("Select the original file.")?;
            ensure!(selected.is_file(), "Choose a new file.");
            e.size = selected.metadata()?.len();
            e.sha = hash_file(selected)?;
            HashMap::from([(e.sha.clone(), selected.clone())])
        } else {
            g.exe = field(v, "exe").into();
            g.files = scan(selected)?;
            let preview: Vec<String> = serde_json::from_value(v["paths"].clone())?;
            ensure!(
                g.files.iter().map(|e| &e.path).eq(preview.iter()),
                "The folder contents have changed. Select the folder again."
            );
            prepare(selected, &mut g.files, cb)?
        };
        g.validate()?;
        let previous = self.cat.game(&g.id).ok();
        let old: std::collections::HashSet<_> = previous
            .iter()
            .flat_map(|old| old.files.iter().map(|e| &e.sha))
            .collect();
        let mut seen = std::collections::HashSet::new();
        let new_bytes: u64 = g
            .files
            .iter()
            .filter(|e| !old.contains(&e.sha) && seen.insert(&e.sha))
            .map(|e| e.size)
            .sum();
        ensure!(
            self.cat.used + new_bytes <= self.cat.capacity,
            "There is not enough storage for this release."
        );
        let bytes = self.cloud.push(&mut g, &paths, previous, cb)?;
        self.chosen = None;
        self.live()?;
        Ok(json!({"bytes":bytes}))
    }
    pub fn handle(&mut self, v: Value, cb: &Progress) -> Result<Value> {
        let id = field(&v, "id");
        self.running
            .retain(|_, alive| alive.load(Ordering::Acquire));
        let op = field(&v, "op");
        match op {
            "login" | "register" => return self.handle_auth(op, &v),
            "state" | "poll" => {
                if !self.uid.is_empty()
                    && let Err(e) = self.refresh(op == "poll")
                {
                    self.offline = e.to_string()
                }
                return self.snapshot();
            }
            "local" => return self.snapshot(),
            "logout" => {
                let _ = self.cloud.call("logout", json!({}));
                self.uid.clear();
                self.cloud.token.clear();
                self.offline.clear();
                self.chosen = None;
                self.cat = Catalog::default();
                save(&self.root.join("session.json"), &json!({}))?;
                return self.snapshot();
            }
            _ => {}
        }
        ensure!(!self.uid.is_empty(), "Sign in to continue.");
        match op {
            "profile" => {
                self.cloud.call(
                    "profile",
                    json!({"bio":field(&v,"bio"),"avatar":field(&v,"avatar")}),
                )?;
                self.live()?;
                self.snapshot()
            }
            "pick" => self.choose(field(&v, "mode") == "patch", field(&v, "language")),
            "files" => {
                let g = self.cat.game(id)?;
                Ok(json!(g.files.iter().map(|e| &e.path).collect::<Vec<_>>()))
            }
            "publish" => self.publish(&v, cb),
            "unpublish" => {
                let g = self.cat.game(id)?;
                ensure!(
                    g.owner == self.uid && Some(g.rev) == v["rev"].as_u64(),
                    "This release has changed or belongs to another author."
                );
                self.cloud.call("unpublish", json!({"id":id,"rev":g.rev}))?;
                self.cat.games.retain(|game| game.id != id);
                self.cat.stamp.clear();
                save(&self.folder().join("cache.json"), &self.cat)?;
                if let Err(e) = self.live() {
                    self.offline = e.to_string();
                }
                self.snapshot()
            }
            "uninstall" => {
                let dir = self.installation(id)?;
                ensure!(!self.running.contains_key(&dir), "Close the game first.");
                uninstall(&dir, id)?;
                self.snapshot()
            }
            "install" => {
                self.live()?;
                let g = self.cat.game(id)?;
                let dir = self.game_dir(id);
                ensure!(
                    Some(g.rev) == v["rev"].as_u64(),
                    "A new version is available. Review the release notes."
                );
                ensure!(!self.running.contains_key(&dir), "Close the game first.");
                let bytes = install(&self.cloud, g, &dir, cb)?;
                // A reporting failure must not undo an already verified install.
                let mut reported = g.downloaders.contains(&self.uid);
                if !reported && self.cloud.call("installed", json!({"id":id})).is_ok() {
                    if let Some(game) = self.cat.games.iter_mut().find(|game| game.id == id) {
                        game.downloaders.push(self.uid.clone());
                    }
                    let _ = save(&self.folder().join("cache.json"), &self.cat);
                    reported = true;
                }
                Ok(json!({"bytes":bytes,"reported":reported}))
            }
            "play" => {
                let dir = self.installation(id)?;
                ensure!(
                    !self.running.contains_key(&dir),
                    "The game is already running."
                );
                let old = current(&dir)?.context("Install the game first.")?;
                ensure!(
                    self.cat.game(id).map_or(true, |g| old.rev == g.rev)
                        || !self.offline.is_empty(),
                    "Install the update first."
                );
                let mut child = launch(&dir, &old)?;
                let start = std::time::Instant::now();
                let alive = Arc::new(AtomicBool::new(true));
                self.running.insert(dir, alive.clone());
                let callback = self.on_finish.clone();
                let uid = self.uid.clone();
                std::thread::spawn(move || {
                    let _ = child.wait();
                    alive.store(false, Ordering::Release);
                    if let Some(done) = callback {
                        done(json!([uid, old.id, start.elapsed().as_secs()]));
                    }
                });
                Ok(Value::Null)
            }
            "folder" => {
                open_folder(&self.installation(id)?)?;
                Ok(Value::Null)
            }
            _ => bail!("Unknown action."),
        }
    }
}
