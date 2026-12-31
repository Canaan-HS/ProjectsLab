//! Same-origin Service Worker delivery for cooperative pipeline patching.
//!
//! WebView2 serves `/rks-sw.js` directly from the wrapper (no local paths and
//! no extra HTTP client dependency). The worker patches the game's formats
//! chunk so synchronous PNG decoding yields to the UI thread on every main
//! window switch and in-window option/list switch.

#![cfg(windows)]

use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{HSTRING, Interface, PWSTR},
    Win32::{Foundation::E_FAIL, UI::Shell::SHCreateMemStream},
};

const SW_URL: &str = "https://kartweb.app/rks-sw.js";
const SW_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/sw.js"));
const SW_LOCALE_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/rks_min/sw-locale.js"));

pub unsafe fn install(webview: &ICoreWebView2, env: &ICoreWebView2Environment) {
    let filter = HSTRING::from(SW_URL);
    let registered = webview
        .cast::<ICoreWebView2_22>()
        .and_then(|w22| {
            w22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                &filter,
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )
        })
        .or_else(|_| {
            webview.AddWebResourceRequestedFilter(
                &filter,
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            )
        });
    if registered.is_err() {
        return;
    }

    let env = env.clone();
    let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()); };
        let request = args.Request()?;
        let mut uri = PWSTR::null();
        request.Uri(&mut uri)?;
        if take_pwstr(uri) != SW_URL {
            return Ok(());
        }
        let body = format!("{SW_JS}\n;\n{SW_LOCALE_JS}\n");
        let stream = SHCreateMemStream(Some(body.as_bytes()))
            .ok_or_else(|| windows::core::Error::from(E_FAIL))?;
        let headers = HSTRING::from(
            "Content-Type: text/javascript; charset=utf-8\r\n\
             Cache-Control: no-store\r\n\
             Access-Control-Allow-Origin: *\r\n",
        );
        let response = env.CreateWebResourceResponse(
            Some(&stream),
            200,
            &HSTRING::from("OK"),
            &headers,
        )?;
        args.SetResponse(&response)?;
        Ok(())
    }));
    let _ = webview.add_WebResourceRequested(&handler, std::ptr::null_mut());
}
