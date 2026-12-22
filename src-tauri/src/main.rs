#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod capture;
mod config;
mod engine;
mod win;

use capture::Mode;
use config::{Position, Settings, Store, Trigger};
use engine::{EndReason, Phase, Run, Status};
use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering::Relaxed},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

struct AppState {
    path: PathBuf,
    store: Mutex<Store>,
    run: Mutex<Option<Arc<Run>>>,
    capture: Mutex<Option<(Mode, Arc<AtomicBool>)>>,
    toggle_item: MenuItem<tauri::Wry>,
}

type HotkeyErrors = HashMap<&'static str, String>;

// ---------- 点击控制 ----------

fn is_running(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    let run = state.run.lock().unwrap();
    run.as_ref().is_some_and(|r| !r.finished())
}

fn start_clicking(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let (cfg, settings) = {
        let store = state.store.lock().unwrap();
        (store.config.clone(), store.settings.clone())
    };
    if cfg.position == Position::Points && cfg.points.is_empty() {
        return Err("点位列表是空的，请先添加至少一个点位".into());
    }
    if state.capture.lock().unwrap().is_some() {
        return Err("正在取点或录制，请先结束".into());
    }

    let run = {
        let mut slot = state.run.lock().unwrap();
        if slot.as_ref().is_some_and(|r| !r.finished()) {
            return Ok(());
        }
        let run = Arc::new(Run::new(cfg, settings.failsafe));
        *slot = Some(run.clone());
        run
    };

    let worker = run.clone();
    thread::spawn(move || worker.execute());
    if settings.sound {
        win::beep(880, 70);
    }
    let _ = state.toggle_item.set_text("停止点击");
    let app = app.clone();
    thread::spawn(move || report(&app, &run, settings.sound));
    Ok(())
}

/// 定时向界面推送状态，直到该次运行结束。
fn report(app: &AppHandle, run: &Run, sound: bool) {
    let window = (run.interval() * 5).max(Duration::from_secs(1));
    let mut samples: VecDeque<(Instant, u64)> = VecDeque::new();
    loop {
        let mut status = run.status();
        if status.phase == Phase::Idle {
            let secs = status.elapsed_ms as f64 / 1000.0;
            status.cps = if secs > 0.0 { status.clicks as f64 / secs } else { 0.0 };
            if sound {
                win::beep(if status.reason == Some(EndReason::User) { 523 } else { 660 }, 90);
            }
            let _ = app.state::<AppState>().toggle_item.set_text("开始点击");
            let _ = app.emit("status", status);
            return;
        }
        let now = Instant::now();
        samples.push_back((now, status.clicks));
        while samples.len() > 2 && now - samples[0].0 > window {
            samples.pop_front();
        }
        let span = (now - samples[0].0).as_secs_f64();
        if span > 0.0 {
            status.cps = (status.clicks - samples[0].1) as f64 / span;
        }
        let _ = app.emit("status", status);
        // 细分等待，结束时能立刻反馈
        for _ in 0..10 {
            if run.finished() {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
}

fn stop_clicking(app: &AppHandle) {
    if let Some(run) = app.state::<AppState>().run.lock().unwrap().as_ref() {
        run.request_stop();
    }
}

fn start_or_notify(app: &AppHandle) {
    if let Err(message) = start_clicking(app) {
        let _ = app.emit("notice", message);
    }
}

fn toggle_clicking(app: &AppHandle) {
    if is_running(app) {
        stop_clicking(app);
    } else {
        start_or_notify(app);
    }
}

// ---------- 取点与录制 ----------

fn begin_capture(app: &AppHandle, mode: Mode) -> Result<(), String> {
    if is_running(app) {
        return Err("点击进行中，请先停止".into());
    }
    let stop = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<AppState>();
        let mut slot = state.capture.lock().unwrap();
        if slot.is_some() {
            return Err("正在取点或录制，请先结束".into());
        }
        *slot = Some((mode, stop.clone()));
    }
    let _ = app.emit("capture-start", mode);
    let app = app.clone();
    thread::spawn(move || {
        let ok = capture::run(mode, stop, |event| {
            let _ = match event {
                capture::Event::Cursor(x, y) => app.emit("capture-cursor", (x, y)),
                capture::Event::Click(click) => app.emit("capture-click", click),
            };
        });
        *app.state::<AppState>().capture.lock().unwrap() = None;
        let _ = app.emit("capture-end", mode);
        if !ok {
            let _ = app.emit("notice", "无法安装鼠标钩子，取点失败");
        }
    });
    Ok(())
}

fn end_capture(app: &AppHandle) {
    if let Some((_, stop)) = app.state::<AppState>().capture.lock().unwrap().as_ref() {
        stop.store(true, Relaxed);
    }
}

fn toggle_record(app: &AppHandle) {
    let active = app.state::<AppState>().capture.lock().unwrap().is_some();
    if active {
        end_capture(app);
    } else if let Err(message) = begin_capture(app, Mode::Record) {
        let _ = app.emit("notice", message);
    }
}

// ---------- 热键 ----------

fn register_hotkeys(app: &AppHandle, settings: &Settings) -> HotkeyErrors {
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    let mut errors = HotkeyErrors::new();
    let mut used: Vec<Shortcut> = vec![];
    let entries = [
        ("hotkeyToggle", &settings.hotkey_toggle),
        ("hotkeyPoint", &settings.hotkey_point),
        ("hotkeyRecord", &settings.hotkey_record),
    ];
    for (id, keys) in entries {
        if keys.is_empty() {
            continue;
        }
        let Ok(shortcut) = keys.parse::<Shortcut>() else {
            errors.insert(id, "不支持这个按键".into());
            continue;
        };
        if used.contains(&shortcut) {
            errors.insert(id, "与其他热键重复".into());
            continue;
        }
        used.push(shortcut);
        let result = shortcuts.on_shortcut(shortcut, move |app, _, event| {
            on_hotkey(app, id, event.state == ShortcutState::Pressed)
        });
        if result.is_err() {
            errors.insert(id, "已被其他程序占用，请换一个".into());
        }
    }
    errors
}

fn on_hotkey(app: &AppHandle, id: &str, pressed: bool) {
    let trigger = app.state::<AppState>().store.lock().unwrap().settings.trigger;
    match (id, pressed) {
        ("hotkeyToggle", true) if trigger == Trigger::Toggle => toggle_clicking(app),
        ("hotkeyToggle", true) => start_or_notify(app),
        ("hotkeyToggle", false) if trigger == Trigger::Hold => stop_clicking(app),
        ("hotkeyPoint", true) => {
            let _ = app.emit("point-hotkey", win::cursor_pos());
        }
        ("hotkeyRecord", true) => toggle_record(app),
        _ => {}
    }
}

// ---------- 前端命令 ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InitData {
    store: Store,
    status: Status,
    hotkey_errors: HotkeyErrors,
    is_admin: bool,
}

#[tauri::command]
fn init(app: AppHandle, state: State<AppState>) -> InitData {
    let store = state.store.lock().unwrap().clone();
    let status = state.run.lock().unwrap().as_ref().map_or_else(Status::idle, |r| r.status());
    let hotkey_errors = register_hotkeys(&app, &store.settings);
    InitData { store, status, hotkey_errors, is_admin: win::is_admin() }
}

#[tauri::command]
fn save_store(state: State<AppState>, store: Store) -> Result<(), String> {
    let mut current = state.store.lock().unwrap();
    *current = store;
    current.save(&state.path).map_err(|e| format!("保存配置失败：{e}"))
}

#[tauri::command]
fn apply_hotkeys(app: AppHandle, state: State<AppState>) -> HotkeyErrors {
    let settings = state.store.lock().unwrap().settings.clone();
    register_hotkeys(&app, &settings)
}

/// 录入新热键期间暂停全局热键，否则按键会被系统截走。
#[tauri::command]
fn suspend_hotkeys(app: AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

#[tauri::command]
fn set_always_on_top(window: tauri::WebviewWindow, value: bool) {
    let _ = window.set_always_on_top(value);
}

#[tauri::command]
fn start(app: AppHandle) -> Result<(), String> {
    start_clicking(&app)
}

#[tauri::command]
fn stop(app: AppHandle) {
    stop_clicking(&app);
}

#[tauri::command]
fn start_capture(app: AppHandle, record: bool) -> Result<(), String> {
    begin_capture(&app, if record { Mode::Record } else { Mode::Pick })
}

#[tauri::command]
fn stop_capture(app: AppHandle) {
    end_capture(&app);
}

#[tauri::command(async)]
fn list_windows() -> Vec<win::WindowInfo> {
    win::list_windows()
}

#[tauri::command(async)]
fn restart_as_admin(app: AppHandle) -> Result<(), String> {
    if win::relaunch_as_admin() {
        app.exit(0);
        Ok(())
    } else {
        Err("未获得管理员授权".into())
    }
}

// ---------- 启动 ----------

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "开始点击", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &toggle, &separator, &quit])?;

    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("缺少应用图标").clone())
        .tooltip("鼠标连点器")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "toggle" => toggle_clicking(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;

    let path = app.path().app_config_dir()?.join("config.json");
    let store = Store::load(&path);
    let on_top = store.settings.always_on_top;
    app.manage(AppState {
        path,
        store: Mutex::new(store),
        run: Mutex::new(None),
        capture: Mutex::new(None),
        toggle_item: toggle,
    });
    if let Some(window) = app.get_webview_window("main") {
        window.set_always_on_top(on_top)?;
        window.show()?;
    }
    Ok(())
}

fn main() {
    win::wait_for_previous_instance();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(setup)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let to_tray = app.state::<AppState>().store.lock().unwrap().settings.close_to_tray;
                api.prevent_close();
                if to_tray {
                    let _ = window.hide();
                } else {
                    app.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            init,
            save_store,
            apply_hotkeys,
            suspend_hotkeys,
            set_always_on_top,
            start,
            stop,
            start_capture,
            stop_capture,
            list_windows,
            restart_as_admin,
        ])
        .build(tauri::generate_context!())
        .expect("启动失败")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // 等引擎线程抬起可能仍按住的鼠标键
                stop_clicking(app);
                for _ in 0..50 {
                    if !is_running(app) {
                        break;
                    }
                    thread::sleep(Duration::from_millis(10));
                }
            }
        });
}
