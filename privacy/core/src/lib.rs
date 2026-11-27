//! Veilryn Privacy Panel core.
//!
//! Every decision the privacy panel makes lives here; the browser-side hub
//! (VeilrynPrivacy.sys.mjs) only gathers facts from Firefox, calls
//! `handle`, and carries out the answer with Firefox's own APIs.
//!
//! Interface: one JSON request in, one JSON response out.
//!   request:  { "op": "<name>", ...arguments }
//!   response: { "ok": true, "result": ... } or { "ok": false, "error": "..." }
//! Unknown operations and malformed arguments are rejected, never guessed.

pub mod canvas;
pub mod cleanup;
pub mod consent_prefs;
pub mod consent_rules;
pub mod darkmode;
pub mod permissions;
pub mod presets;
pub mod profiles;
pub mod shortcuts;
pub mod stats;
pub mod updates;
pub mod urlclean;

use serde_json::{json, Value};

fn str_arg<'a>(req: &'a Value, key: &str) -> Result<&'a str, String> {
    req.get(key).and_then(Value::as_str).ok_or_else(|| format!("missing string argument {key:?}"))
}

fn bool_arg(req: &Value, key: &str) -> Result<bool, String> {
    req.get(key).and_then(Value::as_bool).ok_or_else(|| format!("missing boolean argument {key:?}"))
}

fn dispatch(req: &Value) -> Result<Value, String> {
    match str_arg(req, "op")? {
        // Dashboard: Firefox's counts and uBO's, kept separate.
        "dashboard" => Ok(json!({
            "firefox": stats::firefox_counts(str_arg(req, "contentBlockingLog")?),
            "ublock": stats::ublock_count(str_arg(req, "ublockBadge")?),
            "protection": stats::protection(bool_arg(req, "etpApplies")?, bool_arg(req, "ublockActive")?),
        })),
        "presets" => Ok(presets::catalog()),
        "currentPreset" => Ok(json!(presets::current(str_arg(req, "policies")?))),
        "applyPreset" => Ok(json!({
            "policies": presets::apply(str_arg(req, "policies")?, str_arg(req, "preset")?)?,
        })),
        "shortcutFromEvent" => Ok(json!(shortcuts::from_event(req.get("event").ok_or("missing argument \"event\"")?))),
        "checkShortcut" => {
            let taken = req.get("taken").and_then(Value::as_array).cloned().unwrap_or_default();
            Ok(shortcuts::check(str_arg(req, "shortcut")?, &taken))
        }
        // Dark mode: per-site decision (manual choices win), toggle, tuning.
        "darkModeState" => Ok(darkmode::state(req)),
        "darkModeToggle" => darkmode::toggle(req),
        "darkModeForget" => Ok(darkmode::forget(req)),
        "darkModeTheme" => Ok(darkmode::theme(req)),
        // Site permissions: the Custom Permissions switch's saved copy.
        "permissionsSave" => Ok(json!(permissions::save(
            str_arg(req, "saved")?,
            str_arg(req, "origin")?,
            req.get("items").unwrap_or(&Value::Null),
        )?)),
        "permissionsRestore" => Ok(permissions::restore(str_arg(req, "saved")?, str_arg(req, "origin")?)),
        "permissionsIsSaved" => Ok(json!(permissions::is_saved(str_arg(req, "saved")?, str_arg(req, "origin")?))),
        "permissionsForget" => Ok(json!(permissions::forget(str_arg(req, "saved")?, str_arg(req, "origin")?))),
        // Clear Tracking Parameters (ClearURLs port).
        "cleanUrl" => Ok(urlclean::clean(str_arg(req, "url")?, str_arg(req, "host")?)),
        // Website Cleanup (Forget This Site).
        "cleanupDefaults" => Ok(cleanup::defaults(str_arg(req, "saved")?)),
        "cleanupPlan" => cleanup::plan(req),
        "cleanupResult" => Ok(cleanup::result(req)),
        // Cookie & Consent Management.
        "consentResolve" => Ok(consent_prefs::resolve(req)),
        "consentCategories" => Ok(consent_prefs::categories(req.get("categories").unwrap_or(&Value::Null))),
        "consentSiteSet" => Ok(json!(consent_prefs::site_set(req)?)),
        "consentSiteForget" => Ok(json!(consent_prefs::site_forget(str_arg(req, "sites")?, str_arg(req, "host")?))),
        // Per-site canvas fingerprinting choices.
        "canvasSiteSet" => canvas::set_site(str_arg(req, "overrides")?, str_arg(req, "domain")?, str_arg(req, "mode")?),
        "canvasSiteMode" => Ok(json!(canvas::site_mode(str_arg(req, "overrides")?, str_arg(req, "domain")?, str_arg(req, "permission")?))),
        "canvasSites" => Ok(canvas::sites(str_arg(req, "overrides")?)),
        // Privacy profiles and the user's saved presets.
        "profilesList" => Ok(profiles::list(str_arg(req, "custom")?)),
        "profileDetect" => Ok(json!(profiles::detect(req.get("current").unwrap_or(&Value::Null), str_arg(req, "custom")?))),
        "profileDiff" => profiles::diff(req.get("current").unwrap_or(&Value::Null), str_arg(req, "id")?, str_arg(req, "custom")?),
        "profileSave" => Ok(json!(profiles::save(str_arg(req, "custom")?, str_arg(req, "name")?, req.get("current").unwrap_or(&Value::Null))?)),
        "profileDelete" => Ok(json!(profiles::delete(str_arg(req, "custom")?, str_arg(req, "name")?))),
        // Opt-in "newer Veilryn available" check.
        "updateCheck" => updates::check(str_arg(req, "current")?, str_arg(req, "reply")?),
        other => Err(format!("unknown op {other:?}")),
    }
}

/// Handles one request (JSON text) and returns the response (JSON text).
pub fn handle_json(request: &str) -> String {
    let response = match serde_json::from_str::<Value>(request) {
        Ok(req) => match dispatch(&req) {
            Ok(result) => json!({ "ok": true, "result": result }),
            Err(error) => json!({ "ok": false, "error": error }),
        },
        Err(e) => json!({ "ok": false, "error": format!("request is not JSON: {e}") }),
    };
    response.to_string()
}

// --- Low-level interface ----------------------------------------------------------
// Built for wasm32 and then converted to plain JavaScript with Binaryen's
// wasm2js (Firefox blocks WebAssembly in its parent process; see
// docs/privacy-panel-plan.md). Only 32-bit values cross the boundary, which
// wasm2js maps directly. JS calls `alloc`, writes the UTF-8 request, calls
// `handle` (returns the response pointer) and `response_len`, reads the
// response, then frees both buffers with `dealloc`.

static mut RESPONSE_LEN: u32 = 0;

#[no_mangle]
pub extern "C" fn response_len() -> u32 {
    // SAFETY: single-threaded (wasm32 without threads); set by `handle`.
    unsafe { RESPONSE_LEN }
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr`/`len` must come from `alloc` or a value returned by `handle`.
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

/// # Safety
/// `ptr`/`len` must describe a buffer from `alloc` holding UTF-8 text.
#[no_mangle]
pub unsafe extern "C" fn handle(ptr: *const u8, len: usize) -> *mut u8 {
    let request = std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).unwrap_or("");
    let out = handle_json(request).into_bytes().into_boxed_slice();
    RESPONSE_LEN = out.len() as u32;
    Box::into_raw(out) as *mut u8
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(req: Value) -> Value {
        serde_json::from_str(&handle_json(&req.to_string())).unwrap()
    }

    #[test]
    fn dashboard_round_trip() {
        let r = call(json!({
            "op": "dashboard",
            "contentBlockingLog": r#"{"https://t.example":[[4096,true,1]]}"#,
            "ublockBadge": "23",
            "etpApplies": true,
            "ublockActive": true,
        }));
        assert_eq!(r["ok"], true);
        assert_eq!(r["result"]["firefox"]["trackers"], 1);
        assert_eq!(r["result"]["ublock"]["value"], 23);
        assert_eq!(r["result"]["protection"], "full");
    }

    #[test]
    fn rejects_unknown_ops_and_bad_arguments() {
        assert_eq!(call(json!({ "op": "grantEverything" }))["ok"], false);
        assert_eq!(call(json!({ "op": "dashboard" }))["ok"], false);
        let bad: Value = serde_json::from_str(&handle_json("nope")).unwrap();
        assert_eq!(bad["ok"], false);
    }
}
