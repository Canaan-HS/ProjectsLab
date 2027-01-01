mod menu;
#[cfg(windows)]
mod pipeline;
mod performance;

use performance::{load_config, PerformanceConfig};
use std::path::PathBuf;
use tauri::{webview::PageLoadEvent, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

const INJECT_SCRIPT: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/inject.js"));
const PATCH_MANIFEST_SCRIPT: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/patch-manifest.js"));
const PATCH_INJECTOR_SCRIPT: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/patch-injector.js"));
const PERF_SCRIPT: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/perf.js"));
const ZH_TW_SCRIPT_BR: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/zh_tw.js.br"));

fn zh_tw_script() -> &'static str {
    static SCRIPT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    SCRIPT.get_or_init(|| {
        let mut raw = Vec::with_capacity(4 * 1024 * 1024);
        brotli::BrotliDecompress(&mut &ZH_TW_SCRIPT_BR[..], &mut raw)
            .expect("failed to decompress embedded zh_tw.js");
        String::from_utf8(raw).expect("decompressed zh_tw.js is not valid UTF-8")
    })
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("RKS_DATA_DIR") {
        let path = PathBuf::from(dir);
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

fn copy_dir(from: &std::path::Path, to: &std::path::Path) {
    if std::fs::create_dir_all(to).is_err() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(from) else { return; };
    for entry in entries.flatten() {
        let src = entry.path();
        let dst = to.join(entry.file_name());
        if src.is_dir() {
            copy_dir(&src, &dst);
        } else {
            let _ = std::fs::copy(&src, &dst);
        }
    }
}

fn perf_meta_json(data_dir: &std::path::Path, error: Option<String>) -> String {
    let meta = serde_json::json!({
        "path": data_dir.join("performance.json").to_string_lossy(),
        "error": error,
    });
    serde_json::to_string(&meta).unwrap_or_else(|_| "{}".to_string())
}

fn patch_config_json(data_dir: &std::path::Path) -> String {
    // Optional patch toggles. Keeps performance.json schema untouched.
    // Accepted (if present): {"patches": {"rt.dpr_cap": false, ...}}
    let path = data_dir.join("performance.json");
    let mut out = serde_json::json!({ "patches": {} });
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(serde_json::Value::Object(map)) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(p) = map.get("patches") {
                out["patches"] = p.clone();
            }
        }
    }
    // Dev/release same for now; future: remote feature scripts will be gated elsewhere.
    out["mode"] = serde_json::json!(if menu::is_dev() { "dev" } else { "release" });
    serde_json::to_string(&out).unwrap_or_else(|_| "{\"patches\":{}}".to_string())
}

fn initialization_script(
    config: &PerformanceConfig,
    data_dir: &std::path::Path,
    load_error: Option<&str>,
) -> String {
    let json = serde_json::to_string(config).unwrap_or_else(|_| "{}".to_string());
    let meta_json = perf_meta_json(data_dir, load_error.map(|s| s.to_string()));
    let perf_script = if menu::is_dev() {
        menu::load_perf_hot(data_dir)
    } else {
        PERF_SCRIPT.to_string()
    };
    let patch_cfg_json = patch_config_json(data_dir);
    format!(
        "window.__RKS_PERF_CONFIG__ = {};\nwindow.__RKS_PERF_META__ = {};\nwindow.__RKS_LAUNCH_CONFIG__ = {};\nwindow.__RKS_PATCH_CONFIG__ = {};\n{}\n{}\n{}\n{}\n{}\n{}",
        json,
        meta_json,
        json,
        patch_cfg_json,
        zh_tw_script(),
        PATCH_MANIFEST_SCRIPT,
        PATCH_INJECTOR_SCRIPT,
        perf_script,
        INJECT_SCRIPT,
        menu::injection_script(data_dir)
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let data_dir = resolve_data_dir();
            menu::ensure_assets(&data_dir);

            let (config, config_error) = load_config(&data_dir);
            let webview_dir = config.webview_data_dir(&data_dir);
            std::fs::create_dir_all(&webview_dir)
                .expect("failed to create webview data directory");

            // Non-default browser args require their own WebView2 profile.
            // Copy (never move) the existing EBWebView so the main data dir
            // keeps its logged-in state intact.
            if webview_dir != data_dir {
                let legacy_profile = data_dir.join("EBWebView");
                let new_profile = webview_dir.join("EBWebView");
                if !new_profile.exists() && legacy_profile.exists() {
                    copy_dir(&legacy_profile, &new_profile);
                }
            }

            let url = "https://kartweb.app/play/".parse().expect("invalid kartweb url");

            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("KartSim")
                .inner_size(1280.0, 800.0)
                .maximized(true)
                .resizable(true)
                .visible(false)
                .devtools(cfg!(debug_assertions))
                .data_directory(webview_dir)
                .initialization_script(initialization_script(
                    &config,
                    &data_dir,
                    config_error.as_deref(),
                ))
                .on_page_load(|window, payload| {
                    if matches!(payload.event(), PageLoadEvent::Finished) {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                });

            // Calling additional_browser_args replaces wry's defaults; performance.rs
            // always puts --disable-features=... back. Debug builds also open a
            // local CDP port for automated runtime measurement.
            #[cfg(windows)]
            {
                let args = config.browser_args();
                #[cfg(debug_assertions)]
                let args = format!("{} --remote-debugging-port=9222", args);
                builder = builder.additional_browser_args(&args);
            }

            let window = builder.build()?;
            #[cfg(windows)]
            {
                let _ = window.with_webview(|platform| unsafe {
                    let controller = platform.controller();
                    if let Ok(webview) = controller.CoreWebView2() {
                        pipeline::install(&webview, &platform.environment());
                    }
                });
            }
            // If navigation never completes (offline / DNS failure), reveal the
            // maximized window anyway instead of leaving it hidden forever.
            let fallback_handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(4));
                if let Some(w) = fallback_handle.get_webview_window("main") {
                    if !w.is_visible().unwrap_or(true) {
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                }
            });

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
                if e.state != ShortcutState::Pressed { return; }
                if let Some(w) = app.get_webview_window("main") {
                    if !w.is_focused().unwrap_or(false) { return; }
                    let fs = w.is_fullscreen().unwrap_or(false);
                    let _ = w.set_fullscreen(!fs);
                }
            };
            let _ = app.global_shortcut().on_shortcut("F11", toggle);

            let reload_perf_dir = data_dir.clone();
            let reload_perf = move |app: &tauri::AppHandle, _s: &Shortcut, e: ShortcutEvent| {
                if e.state != ShortcutState::Pressed { return; }
                if let Some(w) = app.get_webview_window("main") {
                    if !w.is_focused().unwrap_or(false) { return; }
                    let (cfg, err) = load_config(&reload_perf_dir);
                    let json = serde_json::to_string(&cfg).unwrap_or_else(|_| "{}".into());
                    let meta_json = perf_meta_json(&reload_perf_dir, err);
                    let _ = w.eval(format!(
                        "window.__RKS_PERF_META__ = {meta_json};\n\
                         window.__RKS_PERF__ && window.__RKS_PERF__.applyConfig({json}, window.__RKS_PERF_META__);"
                    ));
                }
            };
            let _ = app.global_shortcut().on_shortcut("F6", reload_perf);

            if menu::is_dev() {
                let reload_dir = data_dir.clone();
                let reload_menu = move |app: &tauri::AppHandle, _s: &Shortcut, e: ShortcutEvent| {
                    if e.state != ShortcutState::Pressed { return; }
                    if let Some(w) = app.get_webview_window("main") {
                        if !w.is_focused().unwrap_or(false) { return; }
                        let (css, js) = menu::load_assets(&reload_dir);
                        let css_json = serde_json::to_string(&css).unwrap_or_else(|_| "\"\"".into());
                        let perf_js = menu::load_perf_hot(&reload_dir);
                        let features_js = menu::load_menu_features_hot(&reload_dir);
                        let _ = w.eval(format!(
                            "window.__RKS_MENU_CSS__ = {};\n{}\n{}\n;\n{}",
                            css_json, js, perf_js, features_js
                        ));
                    }
                };
                let _ = app.global_shortcut().on_shortcut("F4", reload_menu);
            }

            #[cfg(debug_assertions)]
            {
                let open_devtools = |app: &tauri::AppHandle, _s: &Shortcut, e: ShortcutEvent| {
                    if e.state != ShortcutState::Pressed { return; }
                    if let Some(w) = app.get_webview_window("main") {
                        if !w.is_focused().unwrap_or(false) { return; }
                        let _ = w.open_devtools();
                    }
                };
                let _ = app.global_shortcut().on_shortcut("F12", open_devtools);
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
