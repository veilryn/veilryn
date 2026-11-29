//! Privacy profiles: Veilryn's built-in Balanced and Strict configurations,
//! plus presets the user saves under their own names.
//!
//! A profile is a set of values for the prefs in `PREFS` (Firefox's own
//! prefs plus Veilryn's). Nothing stores "the current profile": it's detected
//! by comparing the browser's current values with each profile, so it can never
//! claim a profile that isn't really in effect.
//!
//! User presets are the pref `veilryn.profiles.custom`:
//! `[{ "name": "...", "prefs": { pref: value } }]`. Everything read from it is
//! validated: known prefs only, the right type, a sensible name.

use serde_json::{json, Map, Value};

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Bool,
    Int,
    Str,
}

/// Every pref a profile sets, its type, and how the confirmation lists it.
const PREFS: &[(&str, Kind, &str)] = &[
    ("privacy.resistFingerprinting", Kind::Bool, "resistFingerprinting"),
    ("privacy.resistFingerprinting.pbmode", Kind::Bool, "resistFingerprinting in private windows"),
    ("privacy.resistFingerprinting.veilryn.blockCanvasExtraction", Kind::Bool, "Block canvas image reading"),
    ("privacy.resistFingerprinting.letterboxing", Kind::Bool, "Letterboxing"),
    ("privacy.fingerprintingProtection.overrides", Kind::Str, "Fingerprinting protection details (incl. dark mode visibility)"),
    ("media.peerconnection.ice.default_address_only", Kind::Bool, "WebRTC: main network route only"),
    ("media.peerconnection.ice.no_host", Kind::Bool, "WebRTC: no local addresses"),
    ("media.peerconnection.ice.proxy_only_if_behind_proxy", Kind::Bool, "WebRTC: stay on proxy"),
    ("network.http.referer.XOriginTrimmingPolicy", Kind::Int, "Referrer trimming to other sites"),
    ("network.http.referer.XOriginPolicy", Kind::Int, "Referrer sent to other sites"),
    ("privacy.bounceTrackingProtection.mode", Kind::Int, "Bounce tracking protection"),
    ("privacy.globalprivacycontrol.enabled", Kind::Bool, "Global Privacy Control"),
    ("dom.security.https_only_mode", Kind::Bool, "HTTPS-Only Mode"),
    ("browser.search.suggest.enabled", Kind::Bool, "Search suggestions from the search engine"),
    ("network.cookie.cookieBehavior", Kind::Int, "Cookie isolation (5 = Total Cookie Protection)"),
    ("veilryn.urlclean.enabled", Kind::Bool, "Clear Tracking Parameters"),
    ("veilryn.consent.enabled", Kind::Bool, "Automatic Consent Management"),
];

const FPP: &str = "+AllTargets,-CanvasImageExtractionPrompt,-CanvasExtractionBeforeUserInputIsBlocked,-EfficientCanvasRandomization";
const MAX_PRESETS: usize = 30;
const MAX_NAME: usize = 40;

fn balanced() -> Map<String, Value> {
    let v = json!({
        "privacy.resistFingerprinting": true,
        "privacy.resistFingerprinting.pbmode": true,
        "privacy.resistFingerprinting.veilryn.blockCanvasExtraction": true,
        "privacy.resistFingerprinting.letterboxing": true,
        "privacy.fingerprintingProtection.overrides": FPP,
        "media.peerconnection.ice.default_address_only": true,
        "media.peerconnection.ice.no_host": false,
        "media.peerconnection.ice.proxy_only_if_behind_proxy": false,
        "network.http.referer.XOriginTrimmingPolicy": 0,
        "network.http.referer.XOriginPolicy": 0,
        "privacy.bounceTrackingProtection.mode": 1,
        "privacy.globalprivacycontrol.enabled": true,
        "dom.security.https_only_mode": true,
        "browser.search.suggest.enabled": false,
        "network.cookie.cookieBehavior": 5,
        "veilryn.urlclean.enabled": true,
        "veilryn.consent.enabled": true,
    });
    v.as_object().cloned().unwrap_or_default()
}

fn strict() -> Map<String, Value> {
    let mut p = balanced();
    p.insert("privacy.resistFingerprinting.letterboxing".into(), json!(true));
    p.insert("media.peerconnection.ice.no_host".into(), json!(true));
    p.insert("media.peerconnection.ice.proxy_only_if_behind_proxy".into(), json!(true));
    p.insert("network.http.referer.XOriginTrimmingPolicy".into(), json!(2));
    p
}

fn kind_of(pref: &str) -> Option<Kind> {
    PREFS.iter().find(|(p, ..)| *p == pref).map(|(_, k, _)| *k)
}

fn type_ok(kind: Kind, v: &Value) -> bool {
    match kind {
        Kind::Bool => v.is_boolean(),
        Kind::Int => v.as_i64().map_or(false, |n| (i32::MIN as i64..=i32::MAX as i64).contains(&n)),
        Kind::Str => v.as_str().map_or(false, |s| s.len() <= 2048),
    }
}

/// Known prefs with the right type only.
fn clean_prefs(v: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    if let Some(o) = v.as_object() {
        for (k, val) in o {
            if kind_of(k).map_or(false, |kind| type_ok(kind, val)) {
                out.insert(k.clone(), val.clone());
            }
        }
    }
    out
}

fn clean_name(name: &str) -> Result<String, String> {
    let n: String = name.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
    if n.is_empty() || n.chars().count() > MAX_NAME {
        return Err(format!("A preset name needs 1 to {MAX_NAME} characters."));
    }
    if ["balanced", "strict", "custom"].contains(&n.to_lowercase().as_str()) {
        return Err("That name belongs to a built-in profile.".into());
    }
    Ok(n)
}

/// The user's presets, validated; damaged entries are skipped.
fn presets(text: &str) -> Vec<(String, Map<String, Value>)> {
    let parsed: Value = serde_json::from_str(text).unwrap_or(Value::Null);
    let mut out: Vec<(String, Map<String, Value>)> = Vec::new();
    for p in parsed.as_array().into_iter().flatten().take(MAX_PRESETS) {
        let Ok(name) = clean_name(p.get("name").and_then(Value::as_str).unwrap_or("")) else { continue };
        let prefs = clean_prefs(p.get("prefs").unwrap_or(&Value::Null));
        if !prefs.is_empty() && !out.iter().any(|(n, _)| n.eq_ignore_ascii_case(&name)) {
            out.push((name, prefs));
        }
    }
    out
}

fn to_text(list: &[(String, Map<String, Value>)]) -> String {
    Value::Array(list.iter().map(|(n, p)| json!({ "name": n, "prefs": p })).collect()).to_string()
}

/// Built-ins and the user's presets: `[{ id, label, builtin, warning, prefs }]`,
/// plus the pref table (`prefs: [{ pref, kind }]`) the caller reads values for.
pub fn list(custom: &str) -> Value {
    let mut profiles = vec![
        json!({ "id": "balanced", "label": "Balanced", "builtin": true, "warning": null,
                "description": "Strong privacy with few broken sites (Veilryn's defaults).", "prefs": balanced() }),
        json!({ "id": "strict", "label": "Strict", "builtin": true,
                "description": "Adds stricter WebRTC and trimmed referrers (letterboxing is already on in Balanced).",
                "warning": "Strict can break some sites: video calls behind proxies, sites that need the full referrer, and window-size-sensitive layouts.",
                "prefs": strict() }),
    ];
    for (name, prefs) in presets(custom) {
        profiles.push(json!({ "id": format!("custom:{name}"), "label": name, "builtin": false, "warning": null, "description": "Your saved preset.", "prefs": prefs }));
    }
    let table: Vec<Value> = PREFS.iter().map(|(p, k, label)| json!({ "pref": p, "label": label,
        "kind": match k { Kind::Bool => "bool", Kind::Int => "int", Kind::Str => "string" } })).collect();
    json!({ "profiles": profiles, "prefs": table })
}

fn matches(current: &Map<String, Value>, prefs: &Map<String, Value>) -> bool {
    prefs.iter().all(|(k, v)| current.get(k) == Some(v))
}

/// The profile the current values match: "balanced", "strict",
/// "custom:<name>", or "custom" (unsaved) when none match.
pub fn detect(current: &Value, custom: &str) -> String {
    let current = clean_prefs(current);
    if matches(&current, &balanced()) {
        return "balanced".into();
    }
    if matches(&current, &strict()) {
        return "strict".into();
    }
    for (name, prefs) in presets(custom) {
        if matches(&current, &prefs) {
            return format!("custom:{name}");
        }
    }
    "custom".into()
}

fn target(id: &str, custom: &str) -> Option<Map<String, Value>> {
    match id {
        "balanced" => Some(balanced()),
        "strict" => Some(strict()),
        _ => {
            let name = id.strip_prefix("custom:")?;
            presets(custom).into_iter().find(|(n, _)| n == name).map(|(_, p)| p)
        }
    }
}

/// What applying profile `id` would change: `{ changes: [{ pref, label, from, to }], warning }`.
pub fn diff(current: &Value, id: &str, custom: &str) -> Result<Value, String> {
    let prefs = target(id, custom).ok_or_else(|| format!("unknown profile {id:?}"))?;
    let current = clean_prefs(current);
    let mut changes = Vec::new();
    for (pref, _, label) in PREFS {
        if let Some(to) = prefs.get(*pref) {
            let from = current.get(*pref).cloned().unwrap_or(Value::Null);
            if &from != to {
                changes.push(json!({ "pref": pref, "label": label, "from": from, "to": to }));
            }
        }
    }
    let loosens = changes.iter().any(|c| {
        let (f, t) = (&c["from"], &c["to"]);
        (f == &json!(true) && t == &json!(false) && c["pref"] != "browser.search.suggest.enabled")
            || (c["pref"] == "browser.search.suggest.enabled" && t == &json!(true))
    });
    let warning = if id == "strict" {
        json!("Strict can break some sites: video calls behind proxies, sites that need the full referrer, and window-size-sensitive layouts.")
    } else if loosens {
        json!("This turns some protections off.")
    } else {
        Value::Null
    };
    Ok(json!({ "changes": changes, "prefs": prefs, "warning": warning }))
}

/// Saves the current values as preset `name` (replacing one of the same name).
/// Returns the new pref text.
pub fn save(custom: &str, name: &str, current: &Value) -> Result<String, String> {
    let name = clean_name(name)?;
    let prefs = clean_prefs(current);
    if prefs.len() != PREFS.len() {
        return Err("Couldn't read every setting to save.".into());
    }
    let mut list = presets(custom);
    list.retain(|(n, _)| !n.eq_ignore_ascii_case(&name));
    if list.len() >= MAX_PRESETS {
        return Err(format!("You can keep up to {MAX_PRESETS} presets."));
    }
    list.push((name, prefs));
    Ok(to_text(&list))
}

/// Deletes preset `name`. Returns the new pref text.
pub fn delete(custom: &str, name: &str) -> String {
    let mut list = presets(custom);
    list.retain(|(n, _)| n != name);
    to_text(&list)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn current_balanced() -> Value {
        Value::Object(balanced())
    }

    #[test]
    fn detects_builtins_and_custom() {
        assert_eq!(detect(&current_balanced(), "[]"), "balanced");
        assert_eq!(detect(&Value::Object(strict()), "[]"), "strict");
        let mut c = balanced();
        c.insert("dom.security.https_only_mode".into(), json!(false));
        assert_eq!(detect(&Value::Object(c.clone()), "[]"), "custom");
        let saved = save("[]", "  Work  ", &Value::Object(c.clone())).unwrap();
        assert_eq!(detect(&Value::Object(c), &saved), "custom:Work");
    }

    #[test]
    fn diff_lists_only_changes_and_warns() {
        let d = diff(&current_balanced(), "strict", "[]").unwrap();
        let prefs: Vec<&str> = d["changes"].as_array().unwrap().iter().map(|c| c["pref"].as_str().unwrap()).collect();
        // Letterboxing is on in Balanced now, so Strict changes only WebRTC and referrers.
        assert_eq!(prefs.len(), 3);
        assert!(prefs.contains(&"network.http.referer.XOriginTrimmingPolicy"));
        assert!(!prefs.contains(&"privacy.resistFingerprinting.letterboxing"));
        assert!(d["warning"].is_string());
        assert_eq!(diff(&current_balanced(), "balanced", "[]").unwrap()["changes"], json!([]));
        let mut loose = balanced();
        loose.insert("privacy.resistFingerprinting".into(), json!(false));
        let saved = save("[]", "Loose", &Value::Object(loose)).unwrap();
        assert!(diff(&current_balanced(), "custom:Loose", &saved).unwrap()["warning"].is_string());
        assert!(diff(&current_balanced(), "nope", "[]").is_err());
    }

    #[test]
    fn presets_are_validated() {
        assert!(save("[]", "", &current_balanced()).is_err());
        assert!(save("[]", "Strict", &current_balanced()).is_err());
        assert!(save("[]", &"x".repeat(41), &current_balanced()).is_err());
        assert!(save("[]", "Partial", &json!({ "dom.security.https_only_mode": true })).is_err());
        // Unknown prefs and wrong types never get through.
        let text = r#"[{"name":"Evil","prefs":{"browser.startup.homepage":"x","dom.security.https_only_mode":"yes","network.cookie.cookieBehavior":5}}]"#;
        let l = list(text);
        let evil = &l["profiles"][2];
        assert_eq!(evil["prefs"], json!({ "network.cookie.cookieBehavior": 5 }));
        let saved = save("[]", "Work", &current_balanced()).unwrap();
        let saved = save(&saved, "work", &current_balanced()).unwrap(); // replaces, case-insensitive
        assert_eq!(list(&saved)["profiles"].as_array().unwrap().len(), 3);
        assert_eq!(delete(&saved, "work"), "[]");
    }
}
