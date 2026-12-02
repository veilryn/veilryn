//! Veilryn Dark Mode engine, compiled to WebAssembly and run by the built-in
//! extension's content script (extension/content.js).
//!
//! Contains code ported from Dark Reader (https://github.com/darkreader/darkreader),
//! Copyright (c) 2026 Dark Reader Ltd., MIT License; see LICENSE-darkreader.
//! Each ported module names its Dark Reader source file.
//!
//! The JavaScript side walks the page's styles and moves text in and out of
//! WebAssembly memory; every colour decision is made here.

pub mod color;
pub mod detect;
pub mod dynamic;
pub mod fixes;
pub mod hints;
pub mod image;
pub mod url;

use std::cell::RefCell;

thread_local! {
    // Loaded once by the background page (load_fixes); content scripts never load them.
    static FIXES: RefCell<Vec<fixes::Fix>> = const { RefCell::new(Vec::new()) };
    // Likewise the detector hints and the dark sites (load_hints, load_dark_sites).
    static HINTS: RefCell<Vec<hints::Hint>> = const { RefCell::new(Vec::new()) };
    static DARK_SITES: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

/// Request: theme line, host, path, protocol, port. Answer, in four parts separated by lines
/// holding only U+0001: the site-fix stylesheet, then one selector per line for INVERT,
/// IGNORE INLINE STYLE and IGNORE IMAGE ANALYSIS.
pub fn site_fixes(request: &str) -> String {
    let mut l = request.split('\n');
    let p = dynamic::painter_from(l.next().unwrap_or(""));
    let mut next = || l.next().unwrap_or("");
    let url = url::PageUrl { host: next(), path: next(), protocol: next(), port: next() };
    let fix = FIXES.with(|f| fixes::for_url(&url, &f.borrow()));
    [fixes::stylesheet(&p, &fix), fix.invert.join("\n"), fix.ignore_inline.join("\n"), fix.ignore_images.join("\n")]
        .join("\n\u{1}\n")
}

fn page_url(request: &str) -> url::PageUrl<'_> {
    let mut l = request.split('\n');
    let mut next = || l.next().unwrap_or("");
    url::PageUrl { host: next(), path: next(), protocol: next(), port: next() }
}

/// Request: host, path, protocol, port of a frame. Answer: its detector hints (hints::format).
pub fn detector_hints_for(request: &str) -> String {
    HINTS.with(|h| hints::format(&hints::for_url(&page_url(request), &h.borrow())))
}

/// Request: host, path, protocol, port of a tab's page. True when it is in the dark-sites list.
pub fn dark_site(request: &str) -> bool {
    DARK_SITES.with(|d| hints::is_dark_site(&page_url(request), &d.borrow()))
}

// --- WebAssembly interface ----------------------------------------------------
// Strings cross as UTF-8 bytes in linear memory. JS calls `alloc`, writes the
// request, calls an export, reads the result from the returned (ptr << 32 | len),
// then frees both buffers with `dealloc`.

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr`/`len` must come from `alloc` or a value returned by a text export.
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

unsafe fn text_in<'a>(ptr: *const u8, len: usize) -> &'a str {
    std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).unwrap_or("")
}

fn text_out(s: String) -> u64 {
    let out = s.into_bytes().into_boxed_slice();
    let out_len = out.len();
    let out_ptr = Box::into_raw(out) as *mut u8;
    ((out_ptr as u64) << 32) | out_len as u64
}

/// Override stylesheet for a batch of the page's rules (see dynamic::stylesheet).
///
/// # Safety
/// `ptr`/`len` must describe a buffer from `alloc` holding UTF-8 text.
#[no_mangle]
pub unsafe extern "C" fn dynamic_css(ptr: *const u8, len: usize) -> u64 {
    text_out(dynamic::stylesheet(text_in(ptr, len)))
}

/// The page-wide base style (see dynamic::base).
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn base_css(ptr: *const u8, len: usize) -> u64 {
    text_out(dynamic::base(text_in(ptr, len)))
}

/// The style shown until the page's own styles are processed (see dynamic::fallback).
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn fallback_css(ptr: *const u8, len: usize) -> u64 {
    text_out(dynamic::fallback(text_in(ptr, len)))
}

/// Parses the site-fix data (extension/dynamic-theme-fixes.config) and keeps it;
/// returns how many sections it has.
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn load_fixes(ptr: *const u8, len: usize) -> u32 {
    let parsed = fixes::parse(text_in(ptr, len));
    let n = parsed.len() as u32;
    FIXES.with(|f| *f.borrow_mut() = parsed);
    n
}

/// The fixes for one page (see `site_fixes`).
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn fixes_css(ptr: *const u8, len: usize) -> u64 {
    text_out(site_fixes(text_in(ptr, len)))
}

/// 1 if the page described by `ptr`/`len` (see detect::parse_request) already
/// has a dark theme, 0 otherwise.
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn page_is_dark(ptr: *const u8, len: usize) -> u32 {
    detect::is_dark(&detect::parse_request(text_in(ptr, len))) as u32
}

/// The theme the page declares in markup (only the first two request lines are read):
/// 1 dark, 0 light, 2 not declared.
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn declared_theme(ptr: *const u8, len: usize) -> u32 {
    match detect::declared(&detect::parse_request(text_in(ptr, len))) {
        Some(true) => 1,
        Some(false) => 0,
        None => 2,
    }
}

/// The filter style for inverted elements (see image::filter_css).
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn filter_css(ptr: *const u8, len: usize) -> u64 {
    text_out(image::filter_css(text_in(ptr, len)))
}

/// Sets the page's IGNORE IMAGE ANALYSIS selectors, one per line (content scripts).
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn set_ignore_images(ptr: *const u8, len: usize) {
    dynamic::set_ignore_images(text_in(ptr, len));
}

/// Parses and keeps extension/detector-hints.config; returns how many sections it has.
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn load_hints(ptr: *const u8, len: usize) -> u32 {
    let parsed = hints::parse(text_in(ptr, len));
    let n = parsed.len() as u32;
    HINTS.with(|h| *h.borrow_mut() = parsed);
    n
}

/// Parses and keeps extension/dark-sites.config; returns how many sites it lists.
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn load_dark_sites(ptr: *const u8, len: usize) -> u32 {
    let parsed = hints::parse_dark_sites(text_in(ptr, len));
    let n = parsed.len() as u32;
    DARK_SITES.with(|d| *d.borrow_mut() = parsed);
    n
}

/// A frame's detector hints (see `detector_hints_for`).
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn detector_hints(ptr: *const u8, len: usize) -> u64 {
    text_out(detector_hints_for(text_in(ptr, len)))
}

/// 1 if the page (see `dark_site`) is listed as dark already, 0 otherwise.
///
/// # Safety
/// As `dynamic_css`.
#[no_mangle]
pub unsafe extern "C" fn is_dark_site(ptr: *const u8, len: usize) -> u32 {
    dark_site(text_in(ptr, len)) as u32
}
