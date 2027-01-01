//! Runtime performance configuration and WebView2 launch arguments.
//!
//! `data/performance.json` is generated only when absent and is never rewritten
//! when it already exists. Named presets (`balanced`, `performance`, `quality`,
//! `debug`) use their complete preset values; `preset: "custom"` (or an unknown
//! preset name) starts from `balanced` and overrides the fields present.

use serde::{Deserialize, Serialize};
use std::path::Path;

const WRY_DEFAULT_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

pub const PRESET_NAMES: [&str; 4] = ["balanced", "performance", "quality", "debug"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PerformanceConfig {
    /// balanced | performance | quality | debug (full preset) | custom (per-field)
    pub preset: String,
    /// Target render DPR for UI canvases: exact override (may be below native DPR).
    /// 0 disables override and keeps native DPR. 1.5 supersamples on a 1x display.
    pub dpr_cap: f64,
    /// Windows Chromium GPU rasterization (helps DOM/CSS based shop UI).
    pub gpu_rasterization: bool,
    /// Riskier: bypasses GPU driver blocklist; may cause black screen/context loss.
    pub ignore_gpu_blocklist: bool,
    /// Keep timers and background windows running when focus is lost.
    pub disable_background_throttling: bool,
    /// Debug only: removes the WebView2 frame cap (more jitter and heat).
    pub disable_frame_rate_limit: bool,
    /// Experimental: request low-latency 2D canvases; may tear with layered WebGL.
    pub desynchronized_2d: bool,
    /// Throttle auxiliary garage/shop part-model preview redraws (ms between draws).
    /// 0 disables throttling; 50 (~20 Hz) reduces idle preview CPU/GPU work.
    pub garage_throttle_ms: u32,
    /// Garage "My Items" runtime optimizations: card model LRU retention, render
    /// coalescing (at most one render per frame), and position-normalized 2D layer
    /// cache in the garage compositor. Can be toggled live via F6.
    pub garage_opt: bool,
}

impl Default for PerformanceConfig {
    fn default() -> Self {
        Self::for_preset("balanced")
    }
}

impl PerformanceConfig {
    pub fn for_preset(name: &str) -> Self {
        match name {
            "performance" => Self {
                preset: "performance".into(),
                dpr_cap: 1.0,
                gpu_rasterization: true,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: false,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                garage_opt: true,
            },
            "quality" => Self {
                preset: "quality".into(),
                dpr_cap: 2.0,
                gpu_rasterization: false,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: false,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                garage_opt: true,
            },
            "debug" => Self {
                preset: "debug".into(),
                dpr_cap: 1.5,
                gpu_rasterization: true,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: true,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                garage_opt: true,
            },
            // balanced: supersample UI canvases to 1.5x on a 1x display +
            // GPU rasterization and background throttling fixes.
            _ => Self {
                preset: "balanced".into(),
                dpr_cap: 1.5,
                gpu_rasterization: true,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: false,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                garage_opt: true,
            },
        }
    }

    fn sanitize(&mut self) {
        if !self.dpr_cap.is_finite() {
            self.dpr_cap = 1.5;
        } else if self.dpr_cap <= 0.0 {
            self.dpr_cap = 0.0;
        } else {
            self.dpr_cap = self.dpr_cap.clamp(0.5, 3.0);
        }
        self.garage_throttle_ms = self.garage_throttle_ms.min(200);
        if !PRESET_NAMES.contains(&self.preset.as_str()) {
            self.preset = "custom".into();
        }
    }

    /// Browser args passed to WebView2; always restores wry's disabled features.
    pub fn browser_args(&self) -> String {
        let mut args = String::from(WRY_DEFAULT_ARGS);
        if self.gpu_rasterization {
            args.push_str(" --enable-gpu-rasterization");
        }
        if self.ignore_gpu_blocklist {
            args.push_str(" --ignore-gpu-blocklist");
        }
        if self.disable_background_throttling {
            args.push_str(
                " --disable-background-timer-throttling --disable-renderer-backgrounding \
                 --disable-backgrounding-occluded-windows",
            );
        }
        if self.disable_frame_rate_limit {
            args.push_str(" --disable-frame-rate-limit");
        }
        args
    }

    /// The default balanced config reuses `base` directly so an existing
    /// `EBWebView` profile (and its login) is kept in place.
    pub fn uses_default_profile(&self) -> bool {
        self.browser_args() == Self::for_preset("balanced").browser_args()
    }

    /// WebView2 requires a distinct data directory for distinct browser args.
    pub fn webview_data_dir(&self, base: &Path) -> std::path::PathBuf {
        if self.uses_default_profile() {
            return base.to_path_buf();
        }
        let args = self.browser_args();
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
        for byte in args.as_bytes() {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x100_0000_01b3);
        }
        base.join(format!("webview-{}-{:08x}", self.preset, (hash >> 32) as u32))
    }
}

fn is_known_preset(name: &str) -> bool {
    PRESET_NAMES.contains(&name)
}

fn apply_field_overrides(
    mut cfg: PerformanceConfig,
    map: &serde_json::Map<String, serde_json::Value>,
) -> PerformanceConfig {
    // Wrong-typed fields are ignored individually instead of discarding the
    // whole file; unknown / legacy keys (e.g. show_perf_hud) are ignored.
    if let Some(v) = map.get("dpr_cap").and_then(|v| v.as_f64()) {
        cfg.dpr_cap = v;
    }
    if let Some(v) = map.get("gpu_rasterization").and_then(|v| v.as_bool()) {
        cfg.gpu_rasterization = v;
    }
    if let Some(v) = map.get("ignore_gpu_blocklist").and_then(|v| v.as_bool()) {
        cfg.ignore_gpu_blocklist = v;
    }
    if let Some(v) = map.get("disable_background_throttling").and_then(|v| v.as_bool()) {
        cfg.disable_background_throttling = v;
    }
    if let Some(v) = map.get("disable_frame_rate_limit").and_then(|v| v.as_bool()) {
        cfg.disable_frame_rate_limit = v;
    }
    if let Some(v) = map.get("desynchronized_2d").and_then(|v| v.as_bool()) {
        cfg.desynchronized_2d = v;
    }
    if let Some(v) = map.get("garage_throttle_ms").and_then(|v| v.as_u64()) {
        cfg.garage_throttle_ms = v.min(u64::from(u32::MAX)) as u32;
    }
    if let Some(v) = map.get("garage_opt").and_then(|v| v.as_bool()) {
        cfg.garage_opt = v;
    }
    cfg.preset = "custom".into();
    cfg
}

/// Load `data_dir/performance.json`.
/// - Absent: write a complete balanced default file once and return it.
/// - Present: read-only (never rewritten, even when invalid).
/// Returns `(config, error_message)`; on parse/read error `config` is the
/// balanced default and the original file is left untouched.
pub fn load_config(data_dir: &Path) -> (PerformanceConfig, Option<String>) {
    let path = data_dir.join("performance.json");
    match std::fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
            Ok(serde_json::Value::Object(map)) => {
                let preset = map
                    .get("preset")
                    .and_then(|v| v.as_str())
                    .unwrap_or("balanced");
                let mut config = if is_known_preset(preset) {
                    PerformanceConfig::for_preset(preset)
                } else {
                    apply_field_overrides(PerformanceConfig::for_preset("balanced"), &map)
                };
                config.sanitize();
                (config, None)
            }
            Ok(_) => (
                PerformanceConfig::default(),
                Some("performance.json 根節點必須是 JSON 物件（原檔已保留未更動，本次暫用預設值）".into()),
            ),
            Err(e) => (
                PerformanceConfig::default(),
                Some(format!(
                    "performance.json JSON 解析失敗（原檔已保留未更動，本次暫用預設值）: {e}"
                )),
            ),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let mut config = PerformanceConfig::default();
            config.sanitize();
            let write_result = serde_json::to_string_pretty(&config)
                .map_err(|e| e.to_string())
                .and_then(|s| {
                    std::fs::write(&path, format!("{s}\n")).map_err(|e| e.to_string())
                });
            match write_result {
                Ok(()) => (config, None),
                Err(we) => (
                    config,
                    Some(format!("無法寫入預設 performance.json（本次使用預設值）: {we}")),
                ),
            }
        }
        Err(e) => (
            PerformanceConfig::default(),
            Some(format!("無法讀取 performance.json（原檔未更動，本次暫用預設值）: {e}")),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir()
            .join("rks-tw-test")
            .join(format!("perf-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn browser_args_restore_wry_defaults() {
        let args = PerformanceConfig::default().browser_args();
        assert!(args.starts_with(WRY_DEFAULT_ARGS));
        assert!(args.contains("--enable-gpu-rasterization"));
        assert!(args.contains("--disable-background-timer-throttling"));
        assert!(!args.contains("--ignore-gpu-blocklist"));
        assert!(!args.contains("--disable-frame-rate-limit"));
    }

    #[test]
    fn debug_preset_enables_frame_rate_unlock() {
        let args = PerformanceConfig::for_preset("debug").browser_args();
        assert!(args.contains("--disable-frame-rate-limit"));
    }

    #[test]
    fn distinct_args_use_distinct_data_dirs() {
        let base = Path::new("data");
        let a = PerformanceConfig::default().webview_data_dir(base);
        let mut perf = PerformanceConfig::for_preset("performance");
        perf.gpu_rasterization = false;
        let b = perf.webview_data_dir(base);
        assert_ne!(a, b);
    }

    #[test]
    fn missing_file_writes_default_once_then_never_overwrites() {
        let dir = test_dir("once");
        let (cfg, err) = load_config(&dir);
        assert!(err.is_none());
        assert_eq!(cfg.preset, "balanced");
        assert!(cfg.garage_opt);
        let path = dir.join("performance.json");
        assert!(path.exists());
        let first_bytes = std::fs::read(&path).unwrap();

        // Second load with an existing file must not touch its bytes.
        let custom = r#"{"preset":"custom","dpr_cap":0,"garage_throttle_ms":0,"garage_opt":false,"show_perf_hud":true}"#;
        std::fs::write(&path, custom).unwrap();
        let (cfg2, err2) = load_config(&dir);
        assert!(err2.is_none());
        assert_eq!(cfg2.preset, "custom");
        assert_eq!(cfg2.dpr_cap, 0.0);
        assert_eq!(cfg2.garage_throttle_ms, 0);
        assert!(!cfg2.garage_opt);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), custom);

        // Reloading untouched first default also leaves bytes unchanged.
        std::fs::write(&path, &first_bytes).unwrap();
        let _ = load_config(&dir);
        assert_eq!(std::fs::read(&path).unwrap(), first_bytes);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn named_preset_uses_full_preset_values() {
        let dir = test_dir("preset");
        std::fs::write(
            dir.join("performance.json"),
            r#"{"preset":"performance","dpr_cap":1.0,"garage_throttle_ms":50}"#,
        )
        .unwrap();
        let (cfg, err) = load_config(&dir);
        assert!(err.is_none());
        assert_eq!(cfg.preset, "performance");
        assert_eq!(cfg.dpr_cap, 1.0);
        assert!(cfg.gpu_rasterization);

        // balanced ignores explicit dpr_cap in file and uses preset's 1.5
        std::fs::write(
            dir.join("performance.json"),
            r#"{"preset":"balanced","dpr_cap":1.0,"garage_throttle_ms":120}"#,
        )
        .unwrap();
        let (cfg2, _) = load_config(&dir);
        assert_eq!(cfg2.preset, "balanced");
        assert_eq!(cfg2.dpr_cap, 1.5);
        assert_eq!(cfg2.garage_throttle_ms, 50);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn custom_overrides_fields_and_sanitizes_dpr() {
        let dir = test_dir("custom");
        std::fs::write(
            dir.join("performance.json"),
            r#"{"preset":"custom","dpr_cap":0.2,"garage_throttle_ms":999,"dpr_cap_extra":1}"#,
        )
        .unwrap();
        let (cfg, err) = load_config(&dir);
        assert!(err.is_none());
        assert_eq!(cfg.preset, "custom");
        assert_eq!(cfg.dpr_cap, 0.5);
        assert_eq!(cfg.garage_throttle_ms, 200);
        assert!(cfg.garage_opt);

        std::fs::write(
            dir.join("performance.json"),
            r#"{"preset":"custom","dpr_cap":99}"#,
        )
        .unwrap();
        assert_eq!(load_config(&dir).0.dpr_cap, 3.0);

        std::fs::write(
            dir.join("performance.json"),
            r#"{"preset":"custom","dpr_cap":-2}"#,
        )
        .unwrap();
        assert_eq!(load_config(&dir).0.dpr_cap, 0.0);

        // Unknown preset name behaves as custom over balanced defaults.
        std::fs::write(
            dir.join("performance.json"),
            r#"{"preset":"myOwn","desynchronized_2d":true}"#,
        )
        .unwrap();
        let (cfg2, _) = load_config(&dir);
        assert_eq!(cfg2.preset, "custom");
        assert!(cfg2.desynchronized_2d);
        assert_eq!(cfg2.dpr_cap, 1.5);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn broken_json_is_kept_and_reported() {
        let dir = test_dir("broken");
        let path = dir.join("performance.json");
        std::fs::write(&path, "{ not valid json ,, ").unwrap();
        let (cfg, err) = load_config(&dir);
        assert!(err.is_some());
        assert_eq!(cfg.preset, "balanced");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not valid json ,, ");

        std::fs::write(&path, "[1,2,3]").unwrap();
        let (_, err2) = load_config(&dir);
        assert!(err2.is_some());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "[1,2,3]");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
