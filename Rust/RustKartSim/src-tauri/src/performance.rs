//! Runtime performance configuration and WebView2 launch arguments.
//!
//! `data/performance.json` is generated on first launch and can be edited
//! without rebuilding. preset defaults can be overridden field by field.

use serde::{Deserialize, Serialize};
use std::path::Path;

const WRY_DEFAULT_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PerformanceConfig {
    /// balanced | performance | quality | debug (any other name = custom)
    pub preset: String,
    /// Target render DPR for UI canvases (never below native DPR).
    /// 1.5 gives ~2K-class canvases on a 1x display with no measurable FPS loss;
    /// 2.0 gives ~4K but noticeably costs Garage FPS.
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
    /// Throttle static garage part-model thumbnail rendering (ms between redraws).
    /// 0 disables throttling; 50 (~20 Hz) is visually imperceptible and removes
    /// the main CPU hotspot in both Garage and Shop.
    pub garage_throttle_ms: u32,
    /// Legacy field kept for config compatibility; no HUD is rendered.
    pub show_perf_hud: bool,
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
                preset: name.into(),
                dpr_cap: 1.0,
                gpu_rasterization: true,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: false,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                show_perf_hud: false,
            },
            "quality" => Self {
                preset: name.into(),
                dpr_cap: 2.0,
                gpu_rasterization: false,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: false,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                show_perf_hud: false,
            },
            "debug" => Self {
                preset: name.into(),
                dpr_cap: 1.5,
                gpu_rasterization: true,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: true,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                show_perf_hud: true,
            },
            // balanced: supersample UI canvases to 1.5x (1920x1080 on a 1x
            // 1280x720 stage) + GPU rasterization and background throttling
            // fixes. Measured 1.5x vs 1.0x: no FPS loss on My Room / Shop /
            // Garage; 2.0x dropped Garage from ~52 to ~34 FPS.
            _ => Self {
                preset: "balanced".into(),
                dpr_cap: 1.5,
                gpu_rasterization: true,
                ignore_gpu_blocklist: false,
                disable_background_throttling: true,
                disable_frame_rate_limit: false,
                desynchronized_2d: false,
                garage_throttle_ms: 50,
                show_perf_hud: false,
            },
        }
    }

    fn sanitize(&mut self) {
        if !self.dpr_cap.is_finite() {
            self.dpr_cap = 3.0;
        }
        self.dpr_cap = self.dpr_cap.clamp(0.5, 3.0);
        self.garage_throttle_ms = self.garage_throttle_ms.min(200);
        if self.preset.is_empty() || self.preset.len() > 32 {
            self.preset = "custom".into();
        }
        self.preset = self
            .preset
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .collect();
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

/// Load `performance.json`, generating the balanced default when absent.
/// Fields omitted from the file inherit the selected preset's defaults.
pub fn load_config(data_dir: &Path) -> PerformanceConfig {
    let path = data_dir.join("performance.json");
    let mut config = match std::fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
            Ok(serde_json::Value::Object(map)) => {
                let preset = map
                    .get("preset")
                    .and_then(|v| v.as_str())
                    .unwrap_or("balanced");
                let base = serde_json::to_value(PerformanceConfig::for_preset(preset))
                    .unwrap_or_else(|_| serde_json::json!({}));
                let mut merged = match base {
                    serde_json::Value::Object(obj) => obj,
                    _ => serde_json::Map::new(),
                };
                for (key, value) in map {
                    merged.insert(key, value);
                }
                serde_json::from_value(serde_json::Value::Object(merged)).unwrap_or_default()
            }
            _ => PerformanceConfig::default(),
        },
        Err(_) => PerformanceConfig::default(),
    };
    config.sanitize();
    // Always persist a valid, complete document so the user can see every knob.
    if let Ok(text) = serde_json::to_string_pretty(&config) {
        let _ = std::fs::write(&path, text);
    }
    config
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn partial_config_inherits_preset() {
        let dir = std::env::temp_dir().join(format!("rks-perf-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("performance.json"), r#"{"preset":"performance","show_perf_hud":true,"dpr_cap":99}"#).unwrap();
        let cfg = load_config(&dir);
        assert_eq!(cfg.preset, "performance");
        assert_eq!(cfg.dpr_cap, 3.0);
        assert_eq!(cfg.gpu_rasterization, true);
        assert!(cfg.show_perf_hud);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
