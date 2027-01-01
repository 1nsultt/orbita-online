#![cfg_attr(not(test), windows_subsystem = "windows")]
mod app;
mod install;
mod model;
mod net;
#[cfg(test)]
mod tests;
mod tray;

use anyhow::{Context, Result};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use serde_json::{Value, json};
use std::{
    cell::Cell,
    fs,
    path::PathBuf,
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowExtWindows},
    window::{Icon, WindowBuilder},
};
use wry::WebViewBuilderExtWindows;
use wry::{WebContext, WebViewBuilder};
fn main() {
    if let Err(e) = run() {
        rfd::MessageDialog::new()
            .set_title("Orbita Online")
            .set_description(format!("{e:#}"))
            .set_level(rfd::MessageLevel::Error)
            .show();
    }
}
fn run() -> Result<()> {
    let root = std::env::var_os("ORBITA_DATA")
        .map(PathBuf::from)
        .unwrap_or(
            PathBuf::from(
                std::env::var_os("LOCALAPPDATA").context("LocalAppData folder not found.")?,
            )
            .join("OrbitaOnline")
            .join(&model::digest(net::ENDPOINT.as_bytes())[..16]),
        );
    fs::create_dir_all(&root)?;
    let lock = fs::File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.join("app.lock"))?;
    lock.try_lock()
        .context("Orbita is already running. Check the taskbar.")?;
    let app = app::App::open(root.clone())?;
    let event_loop = EventLoopBuilder::<String>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let window = WindowBuilder::new()
        .with_title("Orbita Online")
        .with_inner_size(LogicalSize::new(1240., 815.))
        .with_min_inner_size(LogicalSize::new(800., 580.))
        .with_window_icon(Icon::from_resource(1, None).ok())
        .build(&event_loop)?;
    let hwnd = window.hwnd() as windows_sys::Win32::Foundation::HWND;
    let has_tray = tray::attach(hwnd);
    let mut hide_on_close = has_tray;
    let mut exiting = false;
    let (tx, rx) = mpsc::channel::<String>();
    let (social_tx, social_rx) = mpsc::channel::<Value>();
    let events = proxy.clone();
    let session = root.join("session.json");
    // Keep presence and comments responsive during a large transfer.
    thread::spawn(move || {
        for v in social_rx {
            let call = || -> Result<Value> {
                let auth: Value = model::read(&session)?;
                anyhow::ensure!(
                    v["uid"].is_string() && auth["id"] == v["uid"],
                    "Sign in to continue."
                );
                let cloud = net::Cloud::open(
                    auth["token"]
                        .as_str()
                        .context("Sign in to continue.")?
                        .to_owned(),
                )?;
                cloud.call("hub", v["payload"].clone())
            };
            let response = match call() {
                Ok(value) => json!([v["n"], value, null]),
                Err(error) => json!([v["n"], null, format!("{error:#}")]),
            };
            let _ = events.send_event(format!("receive({response})"));
        }
    });
    let events = proxy.clone();
    thread::spawn(move || {
        loop {
            thread::sleep(Duration::from_secs(60));
            if events.send_event("window.orbitaPulse?.()".into()).is_err() {
                break;
            }
        }
    });
    let shell = proxy.clone();
    let shutdown = proxy.clone();
    thread::spawn(move || {
        let mut app = app;
        let events = proxy.clone();
        app.on_finish = Some(std::sync::Arc::new(move |data| {
            let _ = events.send_event(format!("window.gameEnded?.({data})"));
        }));
        for raw in rx {
            let Ok(v) = serde_json::from_str::<Value>(&raw) else {
                continue;
            };
            let n = v["n"].as_u64().unwrap_or(0);
            let last = Cell::new(Instant::now() - Duration::from_secs(1));
            let cb = |label: &str, i: u64, total: u64| {
                if last.get().elapsed() > Duration::from_millis(90) || i == total {
                    last.set(Instant::now());
                    let _ = proxy.send_event(format!("progress({})", json!([label, i, total])));
                }
            };
            let reply = match app.handle(v, &cb) {
                Ok(x) => json!([n, x, null]),
                Err(e) => json!([n, null, format!("{e:#}")]),
            };
            let _ = proxy.send_event(format!("receive({reply})"));
        }
    });
    let html = include_str!("../ui/index.html")
        .replace("__RU__", include_str!("../ui/ru.json"))
        .replace("__CSS__", include_str!("../ui/style.css"))
        .replace(
            "__SCRIPT__",
            concat!(
                include_str!("../ui/app.js"),
                "\n",
                include_str!("../ui/planets.js"),
                "\n",
                include_str!("../ui/community.js"),
                "\n",
                include_str!("../ui/store.js"),
                "\n",
                include_str!("../ui/actions.js"),
                "\n",
                include_str!("../ui/controls.js")
            ),
        )
        .replace("__ART__", &B64.encode(include_bytes!("../ui/space.webp")))
        .replace("__LOGO__", &B64.encode(include_bytes!("../ui/icon.png")));
    let mut context = WebContext::new(Some(root.join("webview")));
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_https_scheme(true)
        .with_custom_protocol("orbita".into(), move |_, _| {
            wry::http::Response::builder()
                .header("Content-Type", "text/html; charset=utf-8")
                .header("Cache-Control", "no-store")
                .body(std::borrow::Cow::Owned(html.as_bytes().to_vec()))
                .unwrap()
        })
        .with_url("orbita://localhost/")
        .with_devtools(false)
        .with_navigation_handler(|url| {
            url == "https://orbita.localhost/" || url == "orbita://localhost/"
        })
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_ipc_handler(move |request| {
            if let Ok(v) = serde_json::from_str::<Value>(request.body()) {
                match v["op"].as_str() {
                    Some("hub") => {
                        let _ = social_tx.send(v);
                        return;
                    }
                    Some("system") => {
                        let _ = shell.send_event(format!("!{v}"));
                        return;
                    }
                    _ => {}
                }
            }
            let _ = tx.send(request.body().to_owned());
        })
        .build(&window)?;
    event_loop.run(move |event, _, flow| {
        let _guard = &lock;
        let _window = &window;
        let _ctx = &context;
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(script) if script.starts_with('!') => {
                if let Ok(v) = serde_json::from_str::<Value>(&script[1..]) {
                    if let Some(hide) = v["tray"].as_bool() {
                        hide_on_close = hide && has_tray;
                    }
                    if let Some(ru) = v["ru"].as_bool() {
                        tray::RU.store(ru, std::sync::atomic::Ordering::Relaxed);
                    }
                    if let Some(text) = v["notice"].as_str() {
                        tray::notify(hwnd, text, v["sound"] == true);
                    }
                    if v["exit"] == true {
                        *flow = ControlFlow::Exit;
                    }
                }
            }
            Event::UserEvent(script) => {
                let _ = webview.evaluate_script(&script);
            }
            Event::WindowEvent {
                event: WindowEvent::Focused(true),
                ..
            } => {
                let _ = webview.evaluate_script("window.setTrayVisibility?.(false)");
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if hide_on_close && !tray::EXIT.load(std::sync::atomic::Ordering::Relaxed) {
                    let _ = webview.evaluate_script("window.setTrayVisibility?.(true)");
                    window.set_visible(false);
                } else if exiting {
                    *flow = ControlFlow::Exit;
                } else {
                    exiting = true;
                    let _ = webview.evaluate_script("window.orbitaExit?.()");
                    let finish = shutdown.clone();
                    thread::spawn(move || {
                        thread::sleep(Duration::from_secs(3));
                        let _ = finish.send_event("!{\"exit\":true}".into());
                    });
                }
            }
            _ => (),
        }
    })
}
