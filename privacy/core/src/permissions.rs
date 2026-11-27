//! Site permissions: bookkeeping for the "Custom Permissions" switch.
//!
//! Firefox's permission manager stays the only store of real permissions.
//! Switching Custom Permissions off removes the site's own choices (it never
//! grants anything: the site falls back to the browser's defaults) and keeps
//! a copy here so switching it back on restores exactly those choices.
//!
//! `saved` is the pref `veilryn.permissions.saved`: `{ origin: [{id, state}] }`.

use serde_json::{json, Map, Value};

fn parse(saved: &str) -> Map<String, Value> {
    serde_json::from_str::<Value>(saved).ok().and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

/// Only well-formed `{id: string, state: integer}` entries are kept.
fn clean_items(items: &Value) -> Vec<Value> {
    items
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|i| Some(json!({ "id": i.get("id")?.as_str()?, "state": i.get("state")?.as_i64()? })))
                .collect()
        })
        .unwrap_or_default()
}

/// Custom Permissions off: remember the site's choices. Returns the new pref text.
pub fn save(saved: &str, origin: &str, items: &Value) -> Result<String, String> {
    if origin.is_empty() {
        return Err("missing origin".into());
    }
    let mut map = parse(saved);
    let items = clean_items(items);
    if items.is_empty() {
        map.remove(origin);
    } else {
        map.insert(origin.to_string(), Value::Array(items));
    }
    Ok(Value::Object(map).to_string())
}

/// Custom Permissions on: the choices to put back, and the pref without them.
pub fn restore(saved: &str, origin: &str) -> Value {
    let mut map = parse(saved);
    let items = map.remove(origin).map(|v| clean_items(&v)).unwrap_or_default();
    json!({ "items": items, "saved": Value::Object(map).to_string() })
}

/// Whether the site's choices are currently switched off (saved here).
pub fn is_saved(saved: &str, origin: &str) -> bool {
    parse(saved).contains_key(origin)
}

/// Reset site: drop the saved copy. Returns the new pref text.
pub fn forget(saved: &str, origin: &str) -> String {
    let mut map = parse(saved);
    map.remove(origin);
    Value::Object(map).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_restore_round_trip() {
        let items = json!([{ "id": "camera", "state": 1 }, { "id": "bad" }, { "id": "geo", "state": 2 }]);
        let saved = save("{}", "https://a.com", &items).unwrap();
        assert!(is_saved(&saved, "https://a.com"));
        let r = restore(&saved, "https://a.com");
        assert_eq!(r["items"], json!([{ "id": "camera", "state": 1 }, { "id": "geo", "state": 2 }]));
        assert_eq!(r["saved"], "{}");
        assert!(!is_saved(r["saved"].as_str().unwrap(), "https://a.com"));
    }

    #[test]
    fn bad_pref_text_and_forget() {
        assert_eq!(restore("not json", "https://a.com")["items"], json!([]));
        let saved = save("{}", "https://a.com", &json!([{ "id": "geo", "state": 2 }])).unwrap();
        assert_eq!(forget(&saved, "https://a.com"), "{}");
        assert!(save("{}", "", &json!([])).is_err());
    }
}
