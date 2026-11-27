//! Website Cleanup ("Forget This Site"): which categories to clear, and an
//! honest per-category result.
//!
//! Firefox's clear-data flags are passed in by the hub (from
//! `Ci.nsIClearDataService`), so they never drift from Gecko's values. A few
//! categories aren't clear-data flags (`HUB_CATEGORIES`): the hub removes them
//! itself (saved logins through the login manager, Veilryn's own per-site
//! settings) and reports each outcome separately.

use serde_json::{json, Map, Value};

/// Category ids in display order, with their default selection. The first
/// five keep their ids for the Settings > Veilryn defaults switches.
pub const CATEGORIES: &[(&str, bool)] = &[
    ("cookies", true),
    ("storage", true),
    ("history", false),
    ("cache", true),
    ("permissions", false),
    // Cookies and site storage
    ("push", true),
    ("access", true),
    // Caches
    ("conn", false),
    // History
    ("downloads", false),
    ("records", false),
    // Permissions and settings
    ("prefs", false),
    ("devices", false),
    ("veilryn", false),
    // Security and sign-in
    ("hsts", false),
    ("certs", false),
    ("clientcert", false),
    ("auth", false),
    ("creds", false),
    ("mls", false),
    ("shutdown", false),
    ("logins", false),
    // Media and protection state
    ("eme", true),
    ("fpp", false),
    ("bounce", false),
    ("reports", true),
];

/// Categories the hub clears itself (no clear-data flags).
pub const HUB_CATEGORIES: &[&str] = &["logins", "veilryn"];

/// The selection defaults (pref `veilryn.cleanup.defaults`), known ids only.
/// Saved logins can't be pre-selected: they're always opt-in per run.
pub fn defaults(text: &str) -> Value {
    let saved = serde_json::from_str::<Value>(text).unwrap_or(Value::Null);
    let mut out = Map::new();
    for (id, default) in CATEGORIES {
        let on = *id != "logins" && saved.get(*id).and_then(Value::as_bool).unwrap_or(*default);
        out.insert(id.to_string(), json!(on));
    }
    Value::Object(out)
}

/// `selected`: category ids; `flags`: `{ id: clear-data flags }` for every
/// category but the hub's. Returns `{ flags, logins, veilryn, categories }`.
pub fn plan(req: &Value) -> Result<Value, String> {
    let selected: Vec<&str> = req.get("selected").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let flags = req.get("flags").and_then(Value::as_object).ok_or("missing flags")?;
    let mut total: u64 = 0;
    let mut cats = Vec::new();
    for id in &selected {
        if !CATEGORIES.iter().any(|(c, _)| c == id) {
            return Err(format!("unknown cleanup category {id:?}"));
        }
        if !HUB_CATEGORIES.contains(id) {
            total |= flags.get(*id).and_then(Value::as_u64).ok_or(format!("no flags for {id}"))?;
        }
        if !cats.contains(id) {
            cats.push(*id);
        }
    }
    if cats.is_empty() {
        return Err("nothing selected".into());
    }
    if !matches!(req.get("scope").and_then(Value::as_str), Some("origin" | "site")) {
        return Err("scope must be origin or site".into());
    }
    if total > u32::MAX as u64 {
        return Err("invalid flags".into());
    }
    Ok(json!({ "flags": total, "logins": cats.contains(&"logins"), "veilryn": cats.contains(&"veilryn"), "categories": cats }))
}

/// Maps Firefox's failed flags (and the hub's own outcomes, `hub: { id: ok }`)
/// back to categories: a category is "removed" only if none of its flags failed.
pub fn result(req: &Value) -> Value {
    let failed = req.get("failedFlags").and_then(Value::as_u64).unwrap_or(u64::MAX);
    let flags = req.get("flags").and_then(Value::as_object).cloned().unwrap_or_default();
    let hub = req.get("hub").and_then(Value::as_object).cloned().unwrap_or_default();
    let mut out = Vec::new();
    for id in req.get("categories").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        let ok = if HUB_CATEGORIES.contains(&id) {
            hub.get(id).and_then(Value::as_bool).unwrap_or(false)
        } else {
            flags.get(id).and_then(Value::as_u64).map_or(false, |f| f & failed == 0)
        };
        out.push(json!({ "id": id, "ok": ok }));
    }
    Value::Array(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flags() -> Value {
        json!({ "cookies": 1, "storage": 2 | 4, "history": 8, "cache": 16, "permissions": 32, "hsts": 64 })
    }

    #[test]
    fn defaults_and_logins_never_preselected() {
        let d = defaults("");
        assert_eq!(d.as_object().unwrap().len(), CATEGORIES.len());
        assert_eq!((d["cookies"].clone(), d["cache"].clone(), d["history"].clone(), d["hsts"].clone(), d["logins"].clone()),
            (json!(true), json!(true), json!(false), json!(false), json!(false)));
        let d = defaults(r#"{"history":true,"cookies":"x","logins":true}"#);
        assert_eq!((d["history"].clone(), d["cookies"].clone(), d["logins"].clone()), (json!(true), json!(true), json!(false)));
    }

    #[test]
    fn plan_combines_flags_and_validates() {
        let p = plan(&json!({ "selected": ["cookies", "storage", "logins", "veilryn", "hsts"], "flags": flags(), "scope": "site" })).unwrap();
        assert_eq!((p["flags"].clone(), p["logins"].clone(), p["veilryn"].clone()), (json!(71), json!(true), json!(true)));
        assert!(plan(&json!({ "selected": [], "flags": flags(), "scope": "site" })).is_err());
        assert!(plan(&json!({ "selected": ["everything"], "flags": flags(), "scope": "site" })).is_err());
        assert!(plan(&json!({ "selected": ["downloads"], "flags": flags(), "scope": "site" })).is_err(), "a category needs its flags");
        assert!(plan(&json!({ "selected": ["cookies"], "flags": flags(), "scope": "everything" })).is_err());
    }

    #[test]
    fn every_category_has_a_flag_or_is_the_hubs() {
        // The hub must pass flags for exactly the non-hub categories.
        let ids: Vec<&str> = CATEGORIES.iter().map(|(id, _)| *id).collect();
        for h in HUB_CATEGORIES {
            assert!(ids.contains(h));
        }
        let mut seen = std::collections::HashSet::new();
        assert!(ids.iter().all(|id| seen.insert(id)), "ids are unique");
    }

    #[test]
    fn result_reports_failures_per_category() {
        let r = result(&json!({ "failedFlags": 4, "flags": flags(), "hub": { "logins": false, "veilryn": true }, "categories": ["cookies", "storage", "logins", "veilryn"] }));
        assert_eq!(r, json!([{ "id": "cookies", "ok": true }, { "id": "storage", "ok": false }, { "id": "logins", "ok": false }, { "id": "veilryn", "ok": true }]));
        // No callback value at all means nothing can be claimed.
        assert_eq!(result(&json!({ "flags": flags(), "categories": ["cookies"] }))[0]["ok"], false);
    }
}
