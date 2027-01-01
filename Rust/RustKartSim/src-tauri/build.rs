use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

use brotli::enc::backward_references::{BrotliEncoderMode, BrotliEncoderParams};

// (source relative to src-tauri, output filename under OUT_DIR/rks_min, run terser in release)
const EMBEDDED_JS: &[(&str, &str, bool)] = &[
    ("src/inject.js", "inject.js", true),
    ("src/patches/manifest.js", "patch-manifest.js", true),
    ("src/patches/injector.js", "patch-injector.js", true),
    ("src/perf.js", "perf.js", true),
    ("src/menu/menu.js", "menu.js", true),
    ("src/pipeline/sw-locale.js", "sw-locale.js", true),
    // sw.js defines top-level `patchFormats` for sw-locale.js to wrap; keep verbatim.
    ("src/pipeline/sw.js", "sw.js", false),
];

fn main() {
    tauri_build::build();

    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("missing CARGO_MANIFEST_DIR"));
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("missing OUT_DIR"));
    let min_dir = out_dir.join("rks_min");
    std::fs::create_dir_all(&min_dir).expect("failed to create OUT_DIR/rks_min");

    let release = std::env::var("PROFILE").as_deref() == Ok("release");
    println!("cargo:rerun-if-env-changed=PROFILE");
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rerun-if-changed=../pnpm-lock.yaml");

    let terser_bin = manifest_dir
        .parent()
        .expect("src-tauri has no parent directory")
        .join("node_modules/terser/bin/terser");
    if release {
        println!("cargo:rerun-if-changed={}", terser_bin.display());
    }

    for &(src_rel, out_name, minify) in EMBEDDED_JS {
        let src = manifest_dir.join(src_rel);
        println!("cargo:rerun-if-changed={src_rel}");
        let dest = min_dir.join(out_name);

        if release && minify {
            assert!(
                terser_bin.is_file(),
                "project-local terser not found at {}; run `pnpm install` in the project root",
                terser_bin.display()
            );
            let output = Command::new("node")
                .arg(&terser_bin)
                .arg(&src)
                .args([
                    "-c",
                    "passes=2,drop_console,drop_debugger",
                    "-m",
                    "--format",
                    "comments=false",
                    "-o",
                ])
                .arg(&dest)
                .output()
                .unwrap_or_else(|e| panic!("failed to spawn node for terser on {src_rel}: {e}"));
            assert!(
                output.status.success(),
                "terser failed on {src_rel} ({}):\n{}{}",
                output.status,
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            let before = std::fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
            let after = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
            assert!(after > 0, "terser produced empty output for {src_rel}");
            println!("cargo:warning=terser {out_name}: {before} -> {after} bytes");
        } else {
            std::fs::copy(&src, &dest)
                .unwrap_or_else(|e| panic!("failed to copy {src_rel} to {}: {e}", dest.display()));
        }
    }

    compress_zh_tw(&manifest_dir, &out_dir);
}

fn compress_zh_tw(manifest_dir: &Path, out_dir: &Path) {
    let src = manifest_dir.join("src/zh_tw.js");
    println!("cargo:rerun-if-changed=src/zh_tw.js");

    let raw = std::fs::read(&src).expect("failed to read src/zh_tw.js");
    let start = Instant::now();

    let params = BrotliEncoderParams {
        quality: 11,
        lgwin: 22,
        mode: BrotliEncoderMode::BROTLI_MODE_TEXT,
        size_hint: raw.len(),
        ..Default::default()
    };
    let mut compressed = Vec::new();
    brotli::BrotliCompress(&mut Cursor::new(&raw), &mut compressed, &params)
        .expect("failed to Brotli-compress src/zh_tw.js");

    // Verify lossless roundtrip at build time so a corrupt payload never ships.
    let mut roundtrip = Vec::with_capacity(raw.len());
    brotli::BrotliDecompress(&mut Cursor::new(&compressed), &mut roundtrip)
        .expect("failed to decompress Brotli-compressed zh_tw.js for verification");
    assert_eq!(roundtrip, raw, "Brotli roundtrip mismatch for zh_tw.js");

    std::fs::write(out_dir.join("zh_tw.js.br"), &compressed)
        .expect("failed to write zh_tw.js.br to OUT_DIR");

    println!(
        "cargo:warning=zh_tw.js brotli(q11,lgwin22): {} -> {} bytes in {:.1}s",
        raw.len(),
        compressed.len(),
        start.elapsed().as_secs_f64()
    );
}
