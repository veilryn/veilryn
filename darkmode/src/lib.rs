//! Veilryn Dark Mode engine, compiled to WebAssembly and run by the built-in
//! extension's content script (extension/content.js).
//!
//! Contains code ported from Dark Reader (https://github.com/darkreader/darkreader,
//! commit 1467e99), Copyright (c) 2026 Dark Reader Ltd., MIT License; see
//! LICENSE-darkreader. Each ported module names its Dark Reader source file.
//!
//! The JavaScript side only moves text in and out of WebAssembly memory and
//! attaches the resulting stylesheet; all decisions are made here.

pub mod detect;
pub mod filter;
pub mod fixes;
pub mod url;

use std::sync::OnceLock;

/// Display settings, same meaning and defaults as Dark Reader's Theme.
#[derive(Debug, Clone, PartialEq)]
pub struct Theme {
    pub dark: bool,
    pub brightness: f64,
    pub contrast: f64,
    pub grayscale: f64,
    pub sepia: f64,
}

impl Default for Theme {
    fn default() -> Self {
        Theme { dark: true, brightness: 100.0, contrast: 100.0, grayscale: 0.0, sepia: 0.0 }
    }
}

static INVERSION_FIXES: OnceLock<Vec<fixes::InversionFix>> = OnceLock::new();

fn inversion_fixes() -> &'static [fixes::InversionFix] {
    INVERSION_FIXES.get_or_init(|| fixes::parse_inversion_fixes(include_str!("../data/inversion-fixes.config")))
}

/// Stylesheet for one frame. `request` is newline-separated:
/// host, path, protocol, port, top-frame ("1"/"0"), then optionally
/// brightness, contrast, grayscale, sepia.
pub fn filter_css_for(request: &str) -> String {
    let f: Vec<&str> = request.split('\n').collect();
    let get = |i: usize| f.get(i).copied().unwrap_or("");
    let num = |i: usize, d: f64| get(i).parse::<f64>().unwrap_or(d);
    let url = url::PageUrl { host: get(0), path: get(1), protocol: get(2), port: get(3) };
    let d = Theme::default();
    let theme = Theme {
        dark: true,
        brightness: num(5, d.brightness),
        contrast: num(6, d.contrast),
        grayscale: num(7, d.grayscale),
        sepia: num(8, d.sepia),
    };
    let fix = fixes::fixes_for(&url, inversion_fixes());
    filter::stylesheet(&theme, &fix, get(4) == "1")
}

// --- WebAssembly interface ----------------------------------------------------
// Strings cross as UTF-8 bytes in linear memory. JS calls `alloc`, writes the
// request, calls `filter_css`, reads the result from the returned (ptr << 32 | len),
// then frees both buffers with `dealloc`.

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr`/`len` must come from `alloc` or a value returned by `filter_css`.
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

/// # Safety
/// `ptr`/`len` must describe a buffer from `alloc` holding UTF-8 text.
#[no_mangle]
pub unsafe extern "C" fn filter_css(ptr: *const u8, len: usize) -> u64 {
    let request = std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).unwrap_or("");
    let out = filter_css_for(request).into_bytes().into_boxed_slice();
    let out_len = out.len();
    let out_ptr = Box::into_raw(out) as *mut u8;
    ((out_ptr as u64) << 32) | out_len as u64
}

/// 1 if the page described by `ptr`/`len` (see detect::parse_request) already
/// has a dark theme, 0 otherwise.
///
/// # Safety
/// `ptr`/`len` must describe a buffer from `alloc` holding UTF-8 text.
#[no_mangle]
pub unsafe extern "C" fn page_is_dark(ptr: *const u8, len: usize) -> u32 {
    let request = std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).unwrap_or("");
    detect::is_dark(&detect::parse_request(request)) as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn site_specific_fix_is_applied() {
        // inversion-fixes.config has a block for this site's logo etc.; any
        // site falls back to the common rules, which always invert images.
        let css = filter_css_for("example.com\n/\nhttps:\n\n1");
        assert!(css.starts_with("@media screen {"));
        assert!(css.contains("html {\n  filter: invert(100%) hue-rotate(180deg) !important;"));
        assert!(css.contains("img,\nvideo"));
    }

    #[test]
    fn user_settings_reach_the_filter() {
        let css = filter_css_for("example.com\n/\nhttps:\n\n1\n90\n110\n0\n0");
        assert!(css.contains("invert(100%) hue-rotate(180deg) brightness(90%) contrast(110%)"));
    }
}
