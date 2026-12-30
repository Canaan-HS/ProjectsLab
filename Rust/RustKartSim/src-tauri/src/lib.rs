use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let mut data_dir = std::env::current_exe()
                .expect("failed to resolve current exe path")
                .parent()
                .expect("failed to resolve exe directory")
                .to_path_buf();
            data_dir.push("data");
            std::fs::create_dir_all(&data_dir).expect("failed to create data directory");

            let url = "https://kartweb.app/play/".parse().expect("invalid kartweb url");

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("RustKartSim")
                .inner_size(1280.0, 800.0)
                .resizable(true)
                .devtools(false)
                .data_directory(data_dir)
                .initialization_script("document.addEventListener('contextmenu', e => e.preventDefault());")
                .build()?;
            let _ = window.set_focus();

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
