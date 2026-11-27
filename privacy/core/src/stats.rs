//! Protection statistics for the Privacy Dashboard.
//!
//! Two sources, never mixed:
//! * Firefox's content-blocking log for the tab (what Veilryn's built-in
//!   protections blocked), counted the way Firefox's own protections panel
//!   counts it: distinct origins per category.
//! * uBlock Origin's badge text for the tab, as uBO formats it
//!   (`µb.formatCount` in uBO's js/utils.js): exact below 1000, then
//!   abbreviated (">1k", "12k", "123k", "1M"), which can only be shown as a
//!   lower bound.

use serde_json::{json, Value};
use std::collections::BTreeSet;

// nsIWebProgressListener state flags (uriloader/base/nsIWebProgressListener.idl).
const BLOCKED_TRACKING: u64 = 1 << 12;
const BLOCKED_FINGERPRINTING: u64 = 1 << 6;
const BLOCKED_CRYPTOMINING: u64 = 1 << 11;
const BLOCKED_SOCIALTRACKING: u64 = 1 << 16;
const BLOCKED_EMAILTRACKING: u64 = 1 << 22;
const COOKIES_BLOCKED_TRACKER: u64 = 1 << 29;
const COOKIES_BLOCKED_SOCIALTRACKER: u64 = 1 << 24;
const PURGED_BOUNCETRACKER: u64 = 1 << 3;

const CATEGORIES: [(&str, u64); 7] = [
    ("trackers", BLOCKED_TRACKING),
    ("social", BLOCKED_SOCIALTRACKING),
    ("fingerprinters", BLOCKED_FINGERPRINTING),
    ("cryptominers", BLOCKED_CRYPTOMINING),
    ("email", BLOCKED_EMAILTRACKING),
    ("cookies", COOKIES_BLOCKED_TRACKER | COOKIES_BLOCKED_SOCIALTRACKER),
    ("bounce", PURGED_BOUNCETRACKER),
];

/// Distinct blocked origins per category, plus the distinct total.
/// `log` is the JSON from `browser.getContentBlockingLog()`:
/// `{ "<origin>": [[type, blocked, repeatCount, reason?], ...], ... }`.
pub fn firefox_counts(log: &str) -> Value {
    let mut sets: Vec<BTreeSet<&str>> = vec![BTreeSet::new(); CATEGORIES.len()];
    let mut all: BTreeSet<&str> = BTreeSet::new();
    let parsed: Value = serde_json::from_str(log).unwrap_or(Value::Null);
    if let Some(origins) = parsed.as_object() {
        for (origin, entries) in origins {
            for entry in entries.as_array().into_iter().flatten() {
                let Some(e) = entry.as_array() else { continue };
                let (Some(ty), Some(blocked)) = (e.first().and_then(Value::as_u64), e.get(1).and_then(Value::as_bool)) else {
                    continue;
                };
                if !blocked {
                    continue;
                }
                for (i, (_, mask)) in CATEGORIES.iter().enumerate() {
                    if ty & mask != 0 {
                        sets[i].insert(origin.as_str());
                        all.insert(origin.as_str());
                    }
                }
            }
        }
    }
    let mut out = serde_json::Map::new();
    for (i, (name, _)) in CATEGORIES.iter().enumerate() {
        out.insert((*name).into(), json!(sets[i].len()));
    }
    out.insert("total".into(), json!(all.len()));
    Value::Object(out)
}

/// uBO's badge text, kept exactly as reported. `kind` is "exact",
/// "atLeast" (abbreviated) or "unavailable" (badge off, uBO off, or no count).
pub fn ublock_count(badge: &str) -> Value {
    let t = badge.trim();
    if let Ok(n) = t.parse::<u64>() {
        return json!({ "kind": "exact", "value": n, "text": t });
    }
    let lower = if let Some(d) = t.strip_prefix('>').and_then(|s| s.strip_suffix('k')) {
        d.parse::<u64>().ok().map(|n| n * 1000)
    } else if let Some(d) = t.strip_suffix('k') {
        d.parse::<u64>().ok().map(|n| n * 1000)
    } else if let Some(d) = t.strip_suffix('M') {
        d.parse::<u64>().ok().map(|n| n * 1_000_000)
    } else {
        None
    };
    match lower {
        Some(n) => json!({ "kind": "atLeast", "value": n, "text": t }),
        None => json!({ "kind": "unavailable", "value": null, "text": "" }),
    }
}

/// Overall protection for the site: "full" when Veilryn's protections apply
/// and uBO is running, "partial" when only one does, "off" when neither.
pub fn protection(etp_applies: bool, ublock_active: bool) -> &'static str {
    match (etp_applies, ublock_active) {
        (true, true) => "full",
        (false, false) => "off",
        _ => "partial",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_distinct_blocked_origins_per_category() {
        let log = r#"{
            "https://tracker.example": [[4096, true, 3], [4096, true, 1]],
            "https://fp.example": [[64, true, 2]],
            "https://both.example": [[4096, true, 1], [536870912, true, 1]],
            "https://allowed.example": [[4096, false, 5]],
            "https://social.example": [[65536, true, 1]]
        }"#;
        let c = firefox_counts(log);
        assert_eq!(c["trackers"], 2);
        assert_eq!(c["fingerprinters"], 1);
        assert_eq!(c["cookies"], 1);
        assert_eq!(c["social"], 1);
        assert_eq!(c["total"], 4); // allowed.example doesn't count
    }

    #[test]
    fn empty_or_invalid_log_is_zero() {
        assert_eq!(firefox_counts("{}")["total"], 0);
        assert_eq!(firefox_counts("not json")["total"], 0);
    }

    #[test]
    fn ublock_badge_formats() {
        assert_eq!(ublock_count("17")["kind"], "exact");
        assert_eq!(ublock_count("17")["value"], 17);
        assert_eq!(ublock_count(">1k")["kind"], "atLeast");
        assert_eq!(ublock_count(">1k")["value"], 1000);
        assert_eq!(ublock_count("12k")["value"], 12000);
        assert_eq!(ublock_count("3M")["value"], 3_000_000);
        assert_eq!(ublock_count("")["kind"], "unavailable");
        assert_eq!(ublock_count("off")["kind"], "unavailable");
    }

    #[test]
    fn protection_levels() {
        assert_eq!(protection(true, true), "full");
        assert_eq!(protection(true, false), "partial");
        assert_eq!(protection(false, false), "off");
    }
}
