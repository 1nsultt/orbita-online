use crate::{app::App, install::*, model::*};
use anyhow::Result;
use serde_json::{Value, json};
use std::{fs, path::PathBuf};
fn noop(_: &str, _: u64, _: u64) {}
struct Tmp(PathBuf);
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
#[test]
fn paths() {
    for p in [
        "../file", "C:/boot", "x\\file", "/x", "a//b", "a/.", "x:stream", "CON.exe", "a./test",
        "a/aux", "LPT1", "nul",
    ] {
        assert!(check_path(p).is_err(), "{p}");
    }
    assert!(check_path("Data/Niveau été 1.txt").is_ok());
}
#[test]
fn interrupted_swap() -> Result<()> {
    let t = Tmp(std::env::temp_dir().join(hex(&random())));
    fs::create_dir_all(t.0.join("previous"))?;
    recover(&t.0)?;
    assert!(t.0.join("current").is_dir());
    Ok(())
}
#[test]
#[ignore = "needs an isolated test deployment and two disposable accounts"]
fn online() -> Result<()> {
    let login: Value = read(&PathBuf::from(std::env::var("ORBITA_TEST_USERS")?))?;
    let t = Tmp(std::env::temp_dir().join(hex(&random())));
    let mut a = App::open(t.0.join("a"))?;
    let mut b = App::open(t.0.join("b"))?;
    a.handle(login[0].clone(), &noop)?;
    b.handle(login[1].clone(), &noop)?;
    let data = t.0.join("project");
    fs::create_dir(&data)?;
    fs::copy(std::env::var("ORBITA_TEST_EXE")?, data.join("game.exe"))?;
    fs::write(data.join("data.txt"), b"123")?;
    fs::write(data.join("tiles.dat"), vec![20u8; 3 * 1024 * 1024 + 1])?;
    a.select_fixture(data.clone());
    let title = format!("Test{}", &hex(&random())[..6]);
    let published=a.handle(json!({"op":"publish","mode":"full","title":title,"version":"1","exe":"game.exe","paths":["data.txt","game.exe","tiles.dat"]}),&noop)?;
    let s = b.handle(json!({"op":"state"}), &noop)?;
    let game = &s["games"][0];
    let id = &game["id"];
    assert_eq!(game["title"], title);
    assert_eq!(game["mine"], false);
    let received = b.handle(json!({"op":"install","id":id,"rev":1}), &noop)?;
    assert_eq!(published["bytes"], received["bytes"]);
    assert_eq!(received["reported"], true);
    let after = a.handle(json!({"op":"state"}), &noop)?;
    assert_eq!(after["games"][0]["downloaders"], json!([s["uid"]]));
    assert!(
        b.handle(json!({"op":"unpublish","id":id,"rev":1}), &noop)
            .is_err()
    );
    b.handle(json!({"op":"play","id":id}), &noop)?;
    std::thread::sleep(std::time::Duration::from_millis(400));
    let base =
        t.0.join("b/profiles")
            .join(&s["uid"].as_str().unwrap()[..24])
            .join(&id.as_str().unwrap()[..24])
            .join("current/game");
    assert_eq!(fs::read(base.join("played.txt"))?, b"OK");
    fs::write(data.join("data.txt"), b"2222")?;
    a.select_fixture(data.join("data.txt"));
    let patch = json!({"op":"publish","id":id,"rev":1,"mode":"patch","target":"data.txt","version":"2","title":title});
    assert!(b.handle(patch.clone(), &noop).is_err());
    assert_eq!(a.handle(patch, &noop)?["bytes"], 4);
    let tile = b.handle(json!({"op":"state"}), &noop)?["games"][0].clone();
    assert_eq!(tile["update"], true);
    assert_eq!(tile["delta"], 4);
    assert_eq!(
        b.handle(json!({"op":"install","id":id,"rev":2}), &noop)?["bytes"],
        4
    );
    assert_eq!(fs::read(base.join("played.txt"))?, b"OK");
    assert_eq!(fs::read(base.join("data.txt"))?, b"2222");
    assert_eq!(
        b.handle(json!({"op":"install","id":id,"rev":2}), &noop)?["bytes"],
        0
    );
    let mut project = App::open(t.0.join("b"))?;
    let project_dir = t.0.join("documents");
    fs::create_dir(&project_dir)?;
    fs::write(project_dir.join("level.json"), b"{}")?;
    project.select_fixture(project_dir);
    project.handle(json!({"op":"publish","mode":"full","title":"Test00ffbb","version":"1","exe":"","paths":["level.json"]}),&noop)?;
    let catalog = a.handle(json!({"op":"state"}), &noop)?;
    let item = &catalog["games"][0];
    assert_eq!(item["exe"], "");
    assert_eq!(
        a.handle(json!({"op":"install","id":item["id"],"rev":1}), &noop)?["bytes"],
        2
    );
    b.handle(
        json!({"op":"profile","avatar":"","bio":"Playtesting"}),
        &noop,
    )?;
    let s = b.handle(json!({"op":"local"}), &noop)?;
    assert!(
        s["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .any(|x| x["bio"] == "Playtesting")
    );
    b.handle(json!({"op":"logout"}), &noop)?;
    let mut other = login[1].clone();
    other["op"] = json!("login");
    assert!(
        b.handle(other, &noop)?["games"]
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["local"] == "2" && g["update"] == false)
    );
    assert!(
        a.handle(json!({"op":"unpublish","id":id,"rev":1}), &noop)
            .is_err()
    );
    let after = a.handle(json!({"op":"unpublish","id":id,"rev":2}), &noop)?;
    assert!(
        !after["games"]
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["id"] == *id)
    );
    let local = b.handle(json!({"op":"state"}), &noop)?;
    let copy = local["games"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["id"] == *id)
        .unwrap();
    assert_eq!(copy["removed"], true);
    assert_eq!(copy["path"], json!(dunce::canonicalize(&base)?));
    assert_eq!(fs::read(base.join("data.txt"))?, b"2222");
    b.handle(json!({"op":"uninstall","id":id}), &noop)?;
    assert!(!base.exists());
    assert_eq!(fs::read(data.join("data.txt"))?, b"2222");
    assert!(
        a.handle(json!({"op":"uninstall","id":item["id"]}), &noop)?["games"][0]["local"].is_null()
    );
    assert!(a.handle(json!({"op":"state"}), &noop)?["games"][0]["local"].is_null());
    b.handle(json!({"op":"unpublish","id":item["id"],"rev":1}), &noop)?;
    Ok(())
}

#[test]
fn local_uninstall_is_scoped_and_does_not_restore_rollback() -> Result<()> {
    let t = Tmp(std::env::temp_dir().join(hex(&random())));
    let id = hex(&random());
    let dir = t.0.join("game install");
    let root = dir.join("current/game");
    let game = json!({"id": id, "owner": hex(&random()), "author": "Nova", "title": "Demo",
        "description": "", "version": "1", "rev": 1, "notes": "", "cover": "", "updated": 0,
        "exe": "", "files":[{"path":"level","size":1,"sha":digest(b"a"),"parts":[]}]});
    fs::create_dir_all(&root)?;
    fs::create_dir_all(dir.join("previous/game"))?;
    fs::create_dir_all(dir.join("staging"))?;
    fs::write(dir.join("keep.txt"), b"keep")?;
    save(&dir.join("current/info.json"), &game)?;
    assert_eq!(game_path(&dir)?, dunce::canonicalize(&root)?);
    assert!(!game_path(&dir)?.to_string_lossy().contains('/'));
    assert!(uninstall(&dir, &hex(&random())).is_err());
    assert!(root.is_dir());
    uninstall(&dir, &id)?;
    recover(&dir)?;
    assert!(!root.exists() && !dir.join("previous").exists() && !dir.join("staging").exists());
    assert_eq!(fs::read(dir.join("keep.txt"))?, b"keep");
    Ok(())
}

#[test]
fn locale_catalog_matches_both_server_versions() {
    let messages: std::collections::HashMap<String, String> =
        serde_json::from_str(include_str!("../ui/ru.json")).unwrap();
    let values: std::collections::HashSet<_> = messages.values().collect();
    assert_eq!(
        values.len(),
        messages.len(),
        "Ambiguous reverse lookup for legacy API messages"
    );
    for key in [
        "Choose the replacement file",
        "Choose a build folder",
        "Check your username and password.",
        "Update",
        "Check for updates",
        "Server response {code}. Try again later.",
    ] {
        assert!(!messages[key].is_empty());
    }
    assert!(messages["Server response {code}. Try again later."].contains("{code}"));
}
