//! Dark mode rules: whether a site gets dark mode, and the site toggle.
//!
//! Dark Reader's settings model (`enabledFor` / `disabledFor` site lists,
//! `automation.mode = system`) with Veilryn's decision B: a manual per-site
//! choice always wins over Automatic Dark Mode.
//!
//! Hosts are compared exactly (lowercase, without a trailing dot), which is
//! what Dark Reader's site toggle stores.

use serde_json::{json, Value};

fn norm(host: &str) -> String {
    host.trim().trim_end_matches('.').to_ascii_lowercase()
}

fn list(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a| a.iter().filter_map(Value::as_str).map(norm).filter(|h| !h.is_empty()).collect())
        .unwrap_or_default()
}

/// Where a site's dark mode state comes from.
fn decide(host: &str, automatic: bool, system_dark: bool, enabled_for: &[String], disabled_for: &[String]) -> (bool, &'static str) {
    let host = norm(host);
    if !host.is_empty() && disabled_for.contains(&host) {
        return (false, "site");
    }
    if !host.is_empty() && enabled_for.contains(&host) {
        return (true, "site");
    }
    if automatic {
        (system_dark, "automatic")
    } else {
        (true, "default")
    }
}

/// `{ enabled, source: site|automatic|default, forced }`. `forced` (a manual
/// "on") skips the already-dark-site detection, as the user asked for it.
pub fn state(req: &Value) -> Value {
    let host = req.get("host").and_then(Value::as_str).unwrap_or("");
    let automatic = req.get("automatic").and_then(Value::as_bool).unwrap_or(false);
    let system_dark = req.get("systemDark").and_then(Value::as_bool).unwrap_or(false);
    let (enabled, source) = decide(
        host,
        automatic,
        system_dark,
        &list(req.get("enabledFor").unwrap_or(&Value::Null)),
        &list(req.get("disabledFor").unwrap_or(&Value::Null)),
    );
    json!({ "enabled": enabled, "source": source, "forced": enabled && source == "site" })
}

/// Flips the site: stores the opposite of its current state as a manual
/// choice. Returns the new `{ enabledFor, disabledFor }`.
pub fn toggle(req: &Value) -> Result<Value, String> {
    let host = norm(req.get("host").and_then(Value::as_str).unwrap_or(""));
    if host.is_empty() {
        return Err("dark mode can only be switched for a website".into());
    }
    let now = state(req)["enabled"].as_bool().unwrap_or(true);
    let mut on = list(req.get("enabledFor").unwrap_or(&Value::Null));
    let mut off = list(req.get("disabledFor").unwrap_or(&Value::Null));
    on.retain(|h| *h != host);
    off.retain(|h| *h != host);
    if now { off.push(host) } else { on.push(host) }
    Ok(json!({ "enabledFor": on, "disabledFor": off }))
}

/// Dark Reader's filter adjustments, clamped to its slider ranges.
/// Missing or non-numeric values fall back to Dark Reader's defaults.
pub fn theme(req: &Value) -> Value {
    let get = |k: &str, default: f64, lo: f64, hi: f64| {
        req.get(k).and_then(Value::as_f64).unwrap_or(default).round().clamp(lo, hi) as i64
    };
    json!({
        "brightness": get("brightness", 100.0, 50.0, 150.0),
        "contrast": get("contrast", 100.0, 50.0, 150.0),
        "grayscale": get("grayscale", 0.0, 0.0, 100.0),
        "sepia": get("sepia", 0.0, 0.0, 100.0),
    })
}

/// Removes the site's manual choice (Reset site).
pub fn forget(req: &Value) -> Value {
    let host = norm(req.get("host").and_then(Value::as_str).unwrap_or(""));
    let mut on = list(req.get("enabledFor").unwrap_or(&Value::Null));
    let mut off = list(req.get("disabledFor").unwrap_or(&Value::Null));
    on.retain(|h| *h != host);
    off.retain(|h| *h != host);
    json!({ "enabledFor": on, "disabledFor": off })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(host: &str, automatic: bool, dark: bool, on: &[&str], off: &[&str]) -> Value {
        json!({ "host": host, "automatic": automatic, "systemDark": dark, "enabledFor": on, "disabledFor": off })
    }

    #[test]
    fn default_is_on_and_automatic_follows_the_system() {
        assert_eq!(state(&req("a.com", false, false, &[], &[]))["enabled"], true);
        assert_eq!(state(&req("a.com", true, false, &[], &[]))["enabled"], false);
        assert_eq!(state(&req("a.com", true, true, &[], &[]))["enabled"], true);
    }

    #[test]
    fn manual_choices_win_over_automatic() {
        let s = state(&req("A.com.", true, false, &["a.com"], &[]));
        assert_eq!(s["enabled"], true);
        assert_eq!(s["forced"], true);
        assert_eq!(state(&req("a.com", true, true, &[], &["a.com"]))["enabled"], false);
        assert_eq!(state(&req("a.com", false, true, &[], &["a.com"]))["source"], "site");
    }

    #[test]
    fn toggle_flips_and_forget_clears() {
        let r = toggle(&req("a.com", false, false, &[], &[])).unwrap();
        assert_eq!(r, json!({ "enabledFor": [], "disabledFor": ["a.com"] }));
        let r = toggle(&req("a.com", false, false, &[], &["a.com"])).unwrap();
        assert_eq!(r, json!({ "enabledFor": ["a.com"], "disabledFor": [] }));
        assert_eq!(forget(&req("a.com", false, false, &["a.com", "b.com"], &[])), json!({ "enabledFor": ["b.com"], "disabledFor": [] }));
        assert!(toggle(&req("", false, false, &[], &[])).is_err());
    }

    #[test]
    fn theme_is_clamped() {
        assert_eq!(theme(&json!({ "brightness": 400, "contrast": "x", "sepia": -3, "grayscale": 12.6 })),
            json!({ "brightness": 150, "contrast": 100, "grayscale": 13, "sepia": 0 }));
    }
}
