use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

const INJECT_SCRIPT: &str = include_str!("inject.js");

fn resolve_data_dir() -> std::path::PathBuf {
    if let Ok(dir) = std::env::var("RKS_DATA_DIR") {
        let path = std::path::PathBuf::from(dir);
        let _ = std::fs::create_dir_all(&path);
        return path;
    }

    let mut path = std::env::current_exe()
        .expect("failed to resolve current exe path")
        .parent()
        .expect("failed to resolve exe directory")
        .to_path_buf();
    path.push("data");
    std::fs::create_dir_all(&path).expect("failed to create data directory");
    path
}

fn initialization_script() -> String {
    INJECT_SCRIPT.to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let data_dir = resolve_data_dir();
            let url = "https://kartweb.app/play/".parse().expect("invalid kartweb url");

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("KartSim")
                .inner_size(1280.0, 800.0)
                .resizable(true)
                .devtools(cfg!(debug_assertions))
                .data_directory(data_dir)
                .initialization_script(initialization_script())
                .build()?;
            let _ = window.set_focus();

            let focus_window = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::Focused(focused) = event {
                    let _ = focus_window.eval(format!(
                        "window.__RKS_FOCUSED__ = {}; \
                         window.dispatchEvent(new CustomEvent('rks:focus-sync'));",
                        focused
                    ));
                }
            });

            let toggle = |app: &tauri::AppHandle, _s: &Shortcut, e: ShortcutEvent| {
                if e.state != ShortcutState::Pressed {
                    return;
                }
                if let Some(w) = app.get_webview_window("main") {
                    if !w.is_focused().unwrap_or(false) {
                        return;
                    }
                    let fs = w.is_fullscreen().unwrap_or(false);
                    let _ = w.set_fullscreen(!fs);
                }
            };
            let _ = app.global_shortcut().on_shortcut("F11", toggle);

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
