// Larvagon Fase 4 — shell desktop Tauri.
// Core tetap server.js (dikompilasi Bun jadi satu binary sidecar
// "larvagon-core"); Tauri hanya cangkang: jendela + tray + updater.
// Data user di ~/.local/share/larvagon (Linux) / %APPDATA%\Larvagon (Windows);
// binary server diunduh setup.js ke folder data itu saat pertama jalan.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

const UI_PORT: u16 = 3790;
struct Core(Mutex<Option<Child>>);

fn data_dir() -> PathBuf {
    if let Ok(d) = std::env::var("LARVAGON_ROOT") {
        return PathBuf::from(d);
    }
    #[cfg(windows)]
    let base = std::env::var("APPDATA").unwrap_or_else(|_| ".".into());
    #[cfg(not(windows))]
    let base = std::env::var("XDG_DATA_HOME").unwrap_or_else(|_| {
        format!("{}/.local/share", std::env::var("HOME").unwrap_or_else(|_| ".".into()))
    });
    PathBuf::from(base).join("larvagon")
}

fn resource_dir(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(d) = std::env::var("LARVAGON_RES") {
        return PathBuf::from(d);
    }
    app.path()
        .resource_dir()
        .unwrap_or_else(|_| std::env::current_exe().unwrap().parent().unwrap().to_path_buf())
}

fn core_binary(res: &PathBuf) -> PathBuf {
    let name = if cfg!(windows) { "larvagon-core.exe" } else { "larvagon-core" };
    for cand in [
        res.join(name),
        std::env::current_exe().unwrap().parent().unwrap().join(name),
    ] {
        if cand.exists() {
            return cand;
        }
    }
    res.join(name)
}

fn seed_data_dir(res: &PathBuf, data: &PathBuf) {
    for d in ["www", "bin", "data", "logs", "config", "run"] {
        let _ = std::fs::create_dir_all(data.join(d));
    }
    // contoh project + config bawaan installer, hanya bila belum ada
    let cfg = data.join("larvagon.json");
    if !cfg.exists() {
        let _ = std::fs::copy(res.join("larvagon.json"), &cfg);
    }
    let toko = data.join("www/toko");
    if !toko.exists() {
        let src = res.join("www/toko");
        if src.exists() {
            let _ = std::fs::create_dir_all(&toko);
            if let Ok(rd) = std::fs::read_dir(&src) {
                for e in rd.flatten() {
                    let _ = std::fs::copy(e.path(), toko.join(e.file_name()));
                }
            }
        }
    }
}

fn port_open() -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{UI_PORT}").parse().unwrap(),
        Duration::from_millis(400),
    )
    .is_ok()
}

fn post(path: &str) {
    if let Ok(mut s) = TcpStream::connect(format!("127.0.0.1:{UI_PORT}")) {
        let _ = s.set_read_timeout(Some(Duration::from_secs(120)));
        let req = format!(
            "POST {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 2\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{{}}"
        );
        let _ = s.write_all(req.as_bytes());
        let mut buf = [0u8; 4096];
        let _ = s.read(&mut buf);
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Core(Mutex::new(None)))
        .setup(|app| {
            let res = resource_dir(app.handle());
            let data = data_dir();
            seed_data_dir(&res, &data);

            // nyalakan core bila belum jalan (mis. dari sesi sebelumnya)
            if !port_open() {
                let child = Command::new(core_binary(&res))
                    .env("LARVAGON_ROOT", &data)
                    .env("LARVAGON_RES", &res)
                    .current_dir(&data)
                    .spawn();
                match child {
                    Ok(c) => *app.state::<Core>().0.lock().unwrap() = Some(c),
                    Err(e) => eprintln!("Larvagon: gagal menyalakan core: {e}"),
                }
            }

            // tunggu UI core siap lalu arahkan jendela ke sana
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                for _ in 0..100 {
                    if port_open() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(300));
                }
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.eval(&format!(
                        "location.replace('http://127.0.0.1:{UI_PORT}/')"
                    ));
                }
            });

            // tray: Buka / Start All / Stop All / Keluar (semua berfungsi)
            let open = MenuItem::with_id(app, "open", "Buka Larvagon", true, None::<&str>)?;
            let start = MenuItem::with_id(app, "start", "Start All", true, None::<&str>)?;
            let stop = MenuItem::with_id(app, "stop", "Stop All", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Keluar (hentikan service)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &start, &stop, &quit])?;
            let _tray = TrayIconBuilder::with_id("larvagon-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Larvagon")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "start" => {
                        std::thread::spawn(|| post("/api/start-all"));
                    }
                    "stop" => {
                        std::thread::spawn(|| post("/api/stop-all"));
                    }
                    "quit" => {
                        // hentikan service + core, lalu keluar penuh
                        post("/api/stop-all");
                        if let Some(mut c) = app.state::<Core>().0.lock().unwrap().take() {
                            let _ = c.kill();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) {
                                let _ = w.hide();
                            } else {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // tutup jendela = sembunyi ke tray, service tetap jalan
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("gagal menjalankan Larvagon");
}
