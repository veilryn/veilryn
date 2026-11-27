//! uBlock Origin presets (Veilryn-level, not uBO features).
//!
//! A preset is a filter-list selection handed to uBO through its supported
//! admin setting `toOverwrite.filterLists` (uBO js/storage.js,
//! restoreAdminSettings), which Firefox serves to uBO as managed storage from
//! the `3rdparty` enterprise policy: policies.json
//! `{"policies": {"3rdparty": {"Extensions": {"uBlock0@raymondhill.net": {...}}}}}`.
//! uBO reapplies `toOverwrite` at every start, so while a preset is active it
//! owns the list selection; "custom" removes it and leaves lists to the user.
//!
//! Nothing here enables advanced user mode, JavaScript blocking or dynamic
//! filtering: only filter lists change. List tokens are uBO's own ids from
//! its assets.json (checked against uBO 1.77.0).

use serde_json::{json, Value};

pub const UBLOCK_ID: &str = "uBlock0@raymondhill.net";

/// uBO's stock default selection (lists not marked "off" in assets.json).
const BASIC: &[&str] = &[
    "ublock-filters",
    "ublock-badware",
    "ublock-privacy",
    "ublock-unbreak",
    "ublock-quick-fixes",
    "easylist",
    "easyprivacy",
    "urlhaus-1",
    "plowe-0",
];

/// Basic plus low-breakage privacy and security lists.
const BALANCED_EXTRA: &[&str] = &[
    "adguard-spyware-url", // AdGuard/uBO – URL Tracking Protection
    "block-lan",           // Block Outsider Intrusion into LAN
    "curben-phishing",     // Phishing URL Blocklist
];

/// Balanced plus aggressive ad, social and annoyance lists.
const STRICT_EXTRA: &[&str] = &[
    "adguard-generic",          // AdGuard – Ads
    "fanboy-thirdparty_social", // Fanboy – Anti-Facebook
    "adguard-social",           // AdGuard – Social Widgets
    "fanboy-social",            // EasyList – Social Widgets
    "ublock-cookies-easylist",  // uBlock filters – Cookie Notices
    "ublock-annoyances",        // uBlock filters – Annoyances
    "easylist-annoyances",      // EasyList – Other Annoyances
];

pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// Shown before applying; applying requires confirmation when present.
    pub warning: Option<&'static str>,
}

pub const PRESETS: [Preset; 4] = [
    Preset { id: "basic", label: "Basic", description: "uBlock Origin's own default filter lists.", warning: None },
    Preset { id: "balanced", label: "Balanced", description: "Defaults plus URL tracking protection, phishing and local-network protection. Rarely breaks sites.", warning: None },
    Preset { id: "strict", label: "Strict", description: "Balanced plus aggressive ad, social-widget, cookie-notice and annoyance lists.", warning: Some("Strict can break parts of some websites (comment sections, embedded posts, logins). If a site misbehaves, switch it off with the uBlock site switch or choose Balanced.") },
    Preset { id: "custom", label: "Custom", description: "Your own filter lists, chosen in uBlock's dashboard. Veilryn doesn't touch them.", warning: None },
];

/// The filter lists for a preset; None for "custom" or an unknown id.
pub fn lists(id: &str) -> Option<Vec<&'static str>> {
    let mut v: Vec<&'static str> = BASIC.to_vec();
    match id {
        "basic" => {}
        "balanced" => v.extend_from_slice(BALANCED_EXTRA),
        "strict" => {
            v.extend_from_slice(BALANCED_EXTRA);
            v.extend_from_slice(STRICT_EXTRA);
        }
        _ => return None,
    }
    Some(v)
}

pub fn catalog() -> Value {
    Value::Array(
        PRESETS
            .iter()
            .map(|p| json!({ "id": p.id, "label": p.label, "description": p.description, "warning": p.warning }))
            .collect(),
    )
}

/// Which preset a policies.json currently applies: matches the exact list
/// selection, "custom" when uBO has no Veilryn-managed lists.
pub fn current(policies_json: &str) -> &'static str {
    let doc: Value = serde_json::from_str(policies_json).unwrap_or(Value::Null);
    let lists_now = doc
        .pointer(&format!("/policies/3rdparty/Extensions/{}/toOverwrite/filterLists", UBLOCK_ID))
        .and_then(Value::as_array);
    let Some(arr) = lists_now else { return "custom" };
    let mut now: Vec<&str> = arr.iter().filter_map(Value::as_str).collect();
    now.sort_unstable();
    for p in &PRESETS {
        if let Some(mut l) = lists(p.id) {
            l.sort_unstable();
            if l == now {
                return p.id;
            }
        }
    }
    "custom"
}

/// Returns policies.json with the preset applied, leaving every other policy
/// exactly as it was. "custom" removes Veilryn's uBO entry (and empty parents).
pub fn apply(policies_json: &str, preset: &str) -> Result<String, String> {
    if !PRESETS.iter().any(|p| p.id == preset) {
        return Err(format!("unknown preset {preset:?}"));
    }
    let mut doc: Value = if policies_json.trim().is_empty() {
        json!({ "policies": {} })
    } else {
        serde_json::from_str(policies_json).map_err(|e| format!("policies.json is not valid JSON: {e}"))?
    };
    let policies = doc
        .as_object_mut()
        .ok_or("policies.json must be an object")?
        .entry("policies")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or("\"policies\" must be an object")?;

    match lists(preset) {
        Some(l) => {
            let ext = policies
                .entry("3rdparty")
                .or_insert_with(|| json!({}))
                .as_object_mut()
                .ok_or("\"3rdparty\" must be an object")?
                .entry("Extensions")
                .or_insert_with(|| json!({}))
                .as_object_mut()
                .ok_or("\"3rdparty.Extensions\" must be an object")?;
            ext.insert(UBLOCK_ID.into(), json!({ "toOverwrite": { "filterLists": l } }));
        }
        None => {
            if let Some(third) = policies.get_mut("3rdparty").and_then(Value::as_object_mut) {
                if let Some(ext) = third.get_mut("Extensions").and_then(Value::as_object_mut) {
                    ext.remove(UBLOCK_ID);
                    if ext.is_empty() {
                        third.remove("Extensions");
                    }
                }
                if third.is_empty() {
                    policies.remove("3rdparty");
                }
            }
        }
    }
    let mut out = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    out.push('\n');
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const VEILRYN_POLICIES: &str = r#"{"policies":{"ExtensionSettings":{"uBlock0@raymondhill.net":{"installation_mode":"normal_installed"}},"SearchEngines":{"Default":"DuckDuckGo"}}}"#;

    #[test]
    fn presets_nest_and_never_overlap_wrongly() {
        let b = lists("basic").unwrap();
        let bal = lists("balanced").unwrap();
        let s = lists("strict").unwrap();
        assert!(b.iter().all(|x| bal.contains(x)) && bal.iter().all(|x| s.contains(x)));
        assert!(s.len() > bal.len() && bal.len() > b.len());
        let mut dedup = s.clone();
        dedup.sort_unstable();
        dedup.dedup();
        assert_eq!(dedup.len(), s.len(), "no list twice");
        assert!(lists("custom").is_none());
    }

    #[test]
    fn apply_keeps_other_policies_and_round_trips() {
        let out = apply(VEILRYN_POLICIES, "balanced").unwrap();
        let v: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["policies"]["SearchEngines"]["Default"], "DuckDuckGo");
        assert_eq!(v["policies"]["ExtensionSettings"][UBLOCK_ID]["installation_mode"], "normal_installed");
        assert_eq!(current(&out), "balanced");
        let strict = apply(&out, "strict").unwrap();
        assert_eq!(current(&strict), "strict");
    }

    #[test]
    fn custom_removes_only_veilryns_entry() {
        let with = apply(VEILRYN_POLICIES, "strict").unwrap();
        let back = apply(&with, "custom").unwrap();
        let v: Value = serde_json::from_str(&back).unwrap();
        assert!(v["policies"].get("3rdparty").is_none());
        assert_eq!(v["policies"]["SearchEngines"]["Default"], "DuckDuckGo");
        assert_eq!(current(&back), "custom");
    }

    #[test]
    fn rejects_bad_input() {
        assert!(apply(VEILRYN_POLICIES, "ultra").is_err());
        assert!(apply("{not json", "basic").is_err());
        assert_eq!(current("{}"), "custom");
    }
}
