use std::path::{Path, PathBuf};
use std::process::Command;

const EMBEDDED_JS: &[(&str, &str)] = &[
    ("src/inject.js", "inject.js"),
    ("src/perf.js", "perf.js"),
    ("src/menu/menu.js", "menu.js"),
    ("src/pipeline/sw.js", "sw.js"),
];

fn minify_embedded_js(manifest_dir: &Path, out_dir: &Path) {
    let target = out_dir.join("rks_min");
    std::fs::create_dir_all(&target).expect("failed to create rks_min output directory");

    let release = std::env::var("PROFILE").as_deref() == Ok("release");
    println!("cargo:rerun-if-env-changed=PROFILE");

    let terser = PathBuf::from(manifest_dir)
        .parent()
        .expect("missing project root")
        .join("node_modules/terser/bin/terser");

    for (src_rel, out_name) in EMBEDDED_JS {
        let src = manifest_dir.join(src_rel);
        let dst = target.join(out_name);
        println!("cargo:rerun-if-changed={}", src.display());

        if !release {
            std::fs::copy(&src, &dst)
                .unwrap_or_else(|e| panic!("failed to copy {}: {e}", src.display()));
            continue;
        }

        assert!(
            terser.is_file(),
            "project-local terser not found at {}; run `pnpm install`",
            terser.display()
        );

        let output = Command::new("node")
            .arg(&terser)
            .arg(&src)
            .args(["-c", "passes=2,drop_console,drop_debugger", "-m", "--format", "comments=false"])
            .arg("-o")
            .arg(&dst)
            .output()
            .unwrap_or_else(|e| panic!("failed to run project-local terser: {e}"));

        assert!(
            output.status.success(),
            "terser failed on {}:\n{}",
            src.display(),
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

fn main() {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    minify_embedded_js(&manifest_dir, &out_dir);
    tauri_build::build();
}
