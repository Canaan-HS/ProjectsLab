//! Menu UI assets.
//!
//! Release embeds `menu.css` / `menu.js` at compile time and never writes them
//! to disk. Dev builds (`debug_assertions` or `RKS_DEV_MENU=1`) copy defaults
//! into the data dir and load them from there so F4 hot-reloads UI edits.

use serde_json::to_string as json_string;
use std::path::Path;

const DEFAULT_CSS: &str = include_str!("menu/menu.css");
const DEFAULT_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/menu.js"));
const DEFAULT_PERF_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/perf.js"));
const DEFAULT_MENU_FEATURES_JS: &str = r#"// Dev-only local menu feature modules (NOT bundled in release).
// This file is loaded by menu core only in dev mode (RKS_DEV_MENU/debug build).
// Use it for local experiments; production feature delivery will be handled later (remote/hot-update).
(() => {
  'use strict';
  const g = globalThis;
  g.__RKS_MENU_FEATURES__ = Array.isArray(g.__RKS_MENU_FEATURES__) ? g.__RKS_MENU_FEATURES__ : [];

  // Example feature module:
  // g.__RKS_MENU_FEATURES__.push({
  //   id: 'example.hello',
  //   name: 'Hello',
  //   enabled: false,
  //   init(ctx) { ctx.log('hello feature loaded'); },
  //   dispose() {},
  // });
})();
"#;

pub fn is_dev() -> bool {
    cfg!(debug_assertions) || std::env::var("RKS_DEV_MENU").as_deref() == Ok("1")
}

pub fn ensure_assets(data_dir: &Path) {
    if !is_dev() {
        return;
    }
    write_if_missing(&data_dir.join("menu.css"), DEFAULT_CSS);
    write_if_missing(&data_dir.join("menu.js"), DEFAULT_JS);
    // Keep dev `data/perf.js` in sync with the build's embedded default so an
    // older leftover file never shadows new code. In-session edits (and F4)
    // still read from this file after startup.
    write_if_changed(&data_dir.join("perf.js"), DEFAULT_PERF_JS);
    // Optional local menu feature modules (dev only). Never overwritten.
    write_if_missing(&data_dir.join("menu-features.js"), DEFAULT_MENU_FEATURES_JS);
}

/// Dev-only hot-reloadable perf script; empty in release (embedded at build time).
pub fn load_perf_hot(data_dir: &Path) -> String {
    if is_dev() {
        std::fs::read_to_string(data_dir.join("perf.js"))
            .unwrap_or_else(|_| DEFAULT_PERF_JS.to_string())
    } else {
        String::new()
    }
}

/// Dev-only local menu feature modules; empty in release (not bundled).
pub fn load_menu_features_hot(data_dir: &Path) -> String {
    if is_dev() {
        std::fs::read_to_string(data_dir.join("menu-features.js")).unwrap_or_default()
    } else {
        String::new()
    }
}

fn write_if_missing(path: &Path, content: &str) {
    if !path.exists() {
        let _ = std::fs::write(path, content);
    }
}

fn write_if_changed(path: &Path, content: &str) {
    if std::fs::read_to_string(path).ok().as_deref() != Some(content) {
        let _ = std::fs::write(path, content);
    }
}

pub fn load_assets(data_dir: &Path) -> (String, String) {
    if is_dev() {
        let css = std::fs::read_to_string(data_dir.join("menu.css"))
            .unwrap_or_else(|_| DEFAULT_CSS.to_string());
        let js = std::fs::read_to_string(data_dir.join("menu.js"))
            .unwrap_or_else(|_| DEFAULT_JS.to_string());
        (css, js)
    } else {
        (DEFAULT_CSS.to_string(), DEFAULT_JS.to_string())
    }
}

pub fn injection_script(data_dir: &Path) -> String {
    let (css, js) = load_assets(data_dir);
    let css_json = json_string(&css).unwrap_or_else(|_| "\"\"".to_string());
    let features = load_menu_features_hot(data_dir);
    if features.is_empty() {
        format!(
            "window.__RKS_MENU_DEV__ = {};\nwindow.__RKS_MENU_CSS__ = {};\n{}",
            is_dev(),
            css_json,
            js
        )
    } else {
        format!(
            "window.__RKS_MENU_DEV__ = {};\nwindow.__RKS_MENU_CSS__ = {};\n{}\n;\n{}",
            is_dev(),
            css_json,
            js,
            features
        )
    }
}
