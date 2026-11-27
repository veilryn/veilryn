//! Cookie & Consent Management preferences.
//!
//! Veilryn's six categories map onto Consent-O-Matic's consent types
//! (https://github.com/cavi-au/Consent-O-Matic, `GDPRConfig.js`):
//!   A Preferences and Functionality      <- functional
//!   B Performance and Analytics          <- analytics
//!   D Information Storage and Access     <- advertising (device storage, mostly for ads)
//!   E Content selection and delivery     <- personalization
//!   F Ad selection, delivery, reporting  <- advertising
//!   X Other purposes                     <- social (social media and third-party)
//! Strictly necessary is always accepted and isn't a Consent-O-Matic type:
//! its rules never touch strictly necessary toggles. Every optional category
//! is rejected by default.
//!
//! `sites` is the pref `veilryn.consent.sites`:
//! `{ host: { "off": true } | { "categories": { functional: bool, ... } } }`.

use serde_json::{json, Map, Value};

pub const CATEGORIES: &[(&str, &[&str])] = &[
    ("functional", &["A"]),
    ("analytics", &["B"]),
    ("advertising", &["F", "D"]),
    ("personalization", &["E"]),
    ("social", &["X"]),
];

fn norm(host: &str) -> String {
    host.trim().trim_end_matches('.').to_ascii_lowercase()
}

fn object(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

fn parse(text: &str) -> Map<String, Value> {
    serde_json::from_str::<Value>(text).ok().map(|v| object(&v)).unwrap_or_default()
}

/// Known categories only, booleans only, rejected unless set to true.
pub fn categories(v: &Value) -> Value {
    let mut out = Map::new();
    for (name, _) in CATEGORIES {
        out.insert(name.to_string(), json!(v.get(*name).and_then(Value::as_bool).unwrap_or(false)));
    }
    Value::Object(out)
}

/// Consent-O-Matic's `{A, B, D, E, F, X}` values for a set of categories.
pub fn consent_types(cats: &Value) -> Value {
    let mut out = Map::new();
    for (name, types) in CATEGORIES {
        let accept = cats.get(*name).and_then(Value::as_bool).unwrap_or(false);
        for t in *types {
            out.insert(t.to_string(), json!(accept));
        }
    }
    Value::Object(out)
}

/// What applies to a site: `{ active, reason: on|off|site-off, source: global|site,
/// categories, consentTypes }`.
pub fn resolve(req: &Value) -> Value {
    let host = norm(req.get("host").and_then(Value::as_str).unwrap_or(""));
    let enabled = req.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    let global = categories(req.get("categories").unwrap_or(&Value::Null));
    let sites = parse(req.get("sites").and_then(Value::as_str).unwrap_or("{}"));
    let site = if host.is_empty() { None } else { sites.get(&host) };
    let site_off = site.and_then(|s| s.get("off")).and_then(Value::as_bool).unwrap_or(false);
    let (cats, source) = match site.and_then(|s| s.get("categories")) {
        Some(c) if c.is_object() => (categories(c), "site"),
        _ => (global, "global"),
    };
    let reason = if !enabled { "off" } else if site_off { "site-off" } else { "on" };
    json!({
        "active": reason == "on",
        "reason": reason,
        "source": source,
        "categories": cats,
        "consentTypes": consent_types(&cats),
    })
}

/// Sets a site's entry: `off` and/or override `categories` (null removes the
/// override). An entry with neither is removed. Returns the new pref text.
pub fn site_set(req: &Value) -> Result<String, String> {
    let host = norm(req.get("host").and_then(Value::as_str).unwrap_or(""));
    if host.is_empty() {
        return Err("consent settings can only be set for a website".into());
    }
    let mut sites = parse(req.get("sites").and_then(Value::as_str).unwrap_or("{}"));
    let mut entry = sites.get(&host).map(object).unwrap_or_default();
    if let Some(off) = req.get("off").and_then(Value::as_bool) {
        if off { entry.insert("off".into(), json!(true)); } else { entry.remove("off"); }
    }
    match req.get("categories") {
        Some(Value::Null) => { entry.remove("categories"); }
        Some(c) if c.is_object() => { entry.insert("categories".into(), categories(c)); }
        _ => {}
    }
    entry.retain(|k, _| k == "off" || k == "categories");
    if entry.is_empty() { sites.remove(&host); } else { sites.insert(host, Value::Object(entry)); }
    Ok(Value::Object(sites).to_string())
}

/// Reset a site's consent settings. Returns the new pref text.
pub fn site_forget(sites: &str, host: &str) -> String {
    let mut map = parse(sites);
    map.remove(&norm(host));
    Value::Object(map).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_reject_every_optional_category() {
        let r = resolve(&json!({ "host": "a.com", "enabled": true, "categories": {}, "sites": "{}" }));
        assert_eq!(r["active"], true);
        assert_eq!(r["consentTypes"], json!({ "A": false, "B": false, "D": false, "E": false, "F": false, "X": false }));
    }

    #[test]
    fn mapping_and_unknown_values() {
        let c = categories(&json!({ "advertising": true, "analytics": "yes", "bogus": true }));
        assert_eq!(c["analytics"], false);
        assert!(c.get("bogus").is_none());
        let t = consent_types(&c);
        assert_eq!((t["F"].clone(), t["D"].clone(), t["B"].clone()), (json!(true), json!(true), json!(false)));
    }

    #[test]
    fn site_override_off_and_reset() {
        let sites = site_set(&json!({ "sites": "{}", "host": "A.com", "categories": { "functional": true } })).unwrap();
        let r = resolve(&json!({ "host": "a.com", "enabled": true, "categories": {}, "sites": sites }));
        assert_eq!((r["source"].clone(), r["consentTypes"]["A"].clone()), (json!("site"), json!(true)));
        let sites = site_set(&json!({ "sites": sites, "host": "a.com", "off": true })).unwrap();
        assert_eq!(resolve(&json!({ "host": "a.com", "enabled": true, "sites": sites }))["reason"], "site-off");
        assert_eq!(resolve(&json!({ "host": "a.com", "enabled": false, "sites": sites }))["reason"], "off");
        let sites = site_set(&json!({ "sites": sites, "host": "a.com", "off": false, "categories": null })).unwrap();
        assert_eq!(sites, "{}");
        assert_eq!(site_forget(r#"{"a.com":{"off":true}}"#, "A.com"), "{}");
        assert!(site_set(&json!({ "sites": "{}", "host": "" })).is_err());
    }
}
