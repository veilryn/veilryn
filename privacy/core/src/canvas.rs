//! Per-site canvas fingerprinting choices.
//!
//! Gecko's own mechanisms are the source of truth (no JavaScript wrappers):
//!  - `privacy.fingerprintingProtection.granularOverrides`: per-site target
//!    overrides. Veilryn's engine patch makes the three canvas-blocking rules
//!    follow a site's entry under resistFingerprinting too.
//!  - the site's `canvas` permission: Allow = unmodified readouts, Deny = blocked.
//!
//! Veilryn's entries carry the id `veilryn-canvas:<domain>` and always spell
//! out all three canvas-blocking rules; other entries are left untouched.

use serde_json::{json, Value};

const PROMPT: &str = "CanvasImageExtractionPrompt";
const BEFORE_INPUT: &str = "CanvasExtractionBeforeUserInputIsBlocked";
const THIRD_PARTY: &str = "CanvasExtractionFromThirdPartiesIsBlocked";

/// Override text for an entry that blocks / prompts, or that allows with noise.
fn rules(prompt: bool) -> String {
    format!("{}{PROMPT},-{BEFORE_INPUT},-{THIRD_PARTY}", if prompt { "+" } else { "-" })
}

const MODES: &[&str] = &["default", "noise", "unmodified", "block", "ask"];

fn entries(text: &str) -> Vec<Value> {
    serde_json::from_str::<Value>(text).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default()
}

fn our_id(domain: &str) -> String {
    format!("veilryn-canvas:{domain}")
}

fn norm(domain: &str) -> String {
    domain.trim().trim_end_matches('.').to_ascii_lowercase()
}

/// Sets `domain`'s mode. Returns `{ overrides: <new pref text>, permission:
/// "allow" | "deny" | "unset" }` for the caller to apply to the site.
pub fn set_site(text: &str, domain: &str, mode: &str) -> Result<Value, String> {
    let domain = norm(domain);
    if domain.is_empty() || domain.contains(',') || domain.contains(' ') {
        return Err("canvas settings need a website".into());
    }
    if !MODES.contains(&mode) {
        return Err(format!("unknown canvas mode {mode:?}"));
    }
    let id = our_id(&domain);
    let mut list: Vec<Value> = entries(text).into_iter().filter(|e| e.get("id").and_then(Value::as_str) != Some(id.as_str())).collect();
    let (entry, permission) = match mode {
        "noise" => (Some(rules(false)), "unset"),
        "unmodified" => (None, "allow"),
        "block" => (Some(rules(true)), "deny"),
        "ask" => (Some(rules(true)), "unset"),
        _ => (None, "unset"),
    };
    if let Some(overrides) = entry {
        list.push(json!({ "id": id, "last_modified": 0, "firstPartyDomain": domain, "overrides": overrides }));
    }
    Ok(json!({ "overrides": Value::Array(list).to_string(), "permission": permission }))
}

/// The mode currently in effect for `domain`, from Veilryn's entry and the
/// site's `canvas` permission ("allow" | "deny" | "unset").
pub fn site_mode(text: &str, domain: &str, permission: &str) -> &'static str {
    match permission {
        "allow" => return "unmodified",
        "deny" => return "block",
        _ => {}
    }
    let id = our_id(&norm(domain));
    let entry = entries(text).into_iter().find(|e| e.get("id").and_then(Value::as_str) == Some(id.as_str()));
    match entry.and_then(|e| e.get("overrides").and_then(Value::as_str).map(String::from)) {
        Some(o) if o.starts_with(&format!("+{PROMPT}")) => "ask",
        Some(_) => "noise",
        None => "default",
    }
}

/// Domains with a Veilryn canvas entry (for Settings' exception list).
pub fn sites(text: &str) -> Value {
    let list: Vec<Value> = entries(text)
        .into_iter()
        .filter_map(|e| e.get("id")?.as_str()?.strip_prefix("veilryn-canvas:").map(|d| json!(d)))
        .collect();
    Value::Array(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modes_round_trip() {
        let other = r#"[{"id":"x","firstPartyDomain":"other.com","overrides":"-WindowOuterSize"}]"#;
        for mode in ["noise", "ask", "block"] {
            let r = set_site(other, "Example.com.", mode).unwrap();
            let text = r["overrides"].as_str().unwrap();
            assert_eq!(entries(text).len(), 2, "keeps other entries");
            assert_eq!(site_mode(text, "example.com", r["permission"].as_str().unwrap()), mode);
        }
        let r = set_site(other, "example.com", "unmodified").unwrap();
        assert_eq!(entries(r["overrides"].as_str().unwrap()), entries(other), "unmodified adds no entry");
        assert_eq!(r["permission"], "allow");
        assert_eq!(site_mode(other, "example.com", "allow"), "unmodified");
    }

    #[test]
    fn reset_and_validation() {
        let r = set_site("[]", "a.com", "noise").unwrap();
        let text = r["overrides"].as_str().unwrap().to_string();
        assert_eq!(sites(&text), json!(["a.com"]));
        let back = set_site(&text, "a.com", "default").unwrap();
        assert_eq!(back["overrides"], "[]");
        assert_eq!(site_mode("[]", "a.com", "unset"), "default");
        assert!(set_site("[]", "", "noise").is_err());
        assert!(set_site("[]", "a.com,b.com", "noise").is_err());
        assert!(set_site("[]", "a.com", "everything").is_err());
        assert_eq!(set_site("not json", "a.com", "default").unwrap()["overrides"], "[]");
        assert_eq!(rules(false), "-CanvasImageExtractionPrompt,-CanvasExtractionBeforeUserInputIsBlocked,-CanvasExtractionFromThirdPartiesIsBlocked");
    }
}
