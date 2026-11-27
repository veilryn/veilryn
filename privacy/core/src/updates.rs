//! "Is a newer Veilryn out?" from GitHub's latest-release reply.
//!
//! Veilryn versions are `<Firefox version>-<Veilryn release>`, e.g. 160.0.1-2,
//! and release tags are the same with an optional leading `v`. The reply comes
//! from the network, so only a well-formed tag and a link to Veilryn's own
//! releases page are accepted; anything else is an error, never a notice.

use serde_json::{json, Value};

/// Veilryn's releases page (also in privacy/modules/VeilrynUpdates.sys.mjs).
pub const RELEASES: &str = "https://github.com/veilryn/veilryn/releases/";

/// `160.0.1-2` -> ([160, 0, 1], 2). Firefox parts may also be like `160.0b3`
/// in betas; those aren't Veilryn releases and are rejected.
fn parse(v: &str) -> Option<(Vec<u32>, u32)> {
    let v = v.trim().trim_start_matches('v');
    let (ff, rel) = v.split_once('-')?;
    let parts: Option<Vec<u32>> = ff.split('.').map(|p| p.parse().ok()).collect();
    let parts = parts.filter(|p| !p.is_empty() && p.len() <= 4)?;
    Some((parts, rel.parse().ok()?))
}

fn newer(a: &(Vec<u32>, u32), b: &(Vec<u32>, u32)) -> bool {
    let len = a.0.len().max(b.0.len());
    let pad = |v: &Vec<u32>| (0..len).map(|i| v.get(i).copied().unwrap_or(0)).collect::<Vec<_>>();
    (pad(&a.0), a.1) > (pad(&b.0), b.1)
}

/// `current`: this build's version; `reply`: GitHub's JSON text.
/// Returns `{ newer, version, url }`.
pub fn check(current: &str, reply: &str) -> Result<Value, String> {
    let cur = parse(current).ok_or_else(|| format!("this build's version {current:?} isn't a Veilryn version"))?;
    let r: Value = serde_json::from_str(reply).map_err(|_| "GitHub's reply isn't JSON".to_string())?;
    let tag = r.get("tag_name").and_then(Value::as_str).ok_or("GitHub's reply has no release tag")?;
    let latest = parse(tag).ok_or_else(|| format!("the latest release tag {tag:?} isn't a Veilryn version"))?;
    let url = r.get("html_url").and_then(Value::as_str).unwrap_or("");
    if !url.starts_with(RELEASES) || url.chars().any(|c| c.is_whitespace() || c == '"' || c == '<') {
        return Err("GitHub's reply links somewhere other than Veilryn's releases page".into());
    }
    Ok(json!({ "newer": newer(&latest, &cur), "version": tag.trim_start_matches('v'), "url": url }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(tag: &str, url: &str) -> String {
        json!({ "tag_name": tag, "html_url": url }).to_string()
    }

    #[test]
    fn compares_versions() {
        let url = &format!("{RELEASES}tag/v160.0.1-2");
        assert_eq!(check("160.0.1-1", &reply("v160.0.1-2", url)).unwrap()["newer"], true);
        assert_eq!(check("160.0.1-2", &reply("v160.0.1-2", url)).unwrap()["newer"], false);
        assert_eq!(check("160.0.1-3", &reply("160.0.1-2", url)).unwrap()["newer"], false);
        assert_eq!(check("160.0.1-5", &reply("v161.0-1", url)).unwrap()["newer"], true);
        assert_eq!(check("161.0-1", &reply("v160.0.1-9", url)).unwrap()["newer"], false);
        assert_eq!(check("160.0.1-1", &reply("v160.0.1-2", url)).unwrap()["version"], "160.0.1-2");
    }

    #[test]
    fn rejects_bad_replies() {
        let url = &format!("{RELEASES}tag/x");
        assert!(check("160.0.1-1", "not json").is_err());
        assert!(check("160.0.1-1", "{}").is_err());
        assert!(check("160.0.1-1", &reply("v160.0b3", url)).is_err());
        assert!(check("160.0.1-1", &reply("v161.0-1", "https://evil.example/releases/")).is_err());
        assert!(check("160.0.1-1", &reply("v161.0-1", &RELEASES.replace("/veilryn/", "/veilryn-fake/"))).is_err());
        assert!(check("nope", &reply("v161.0-1", url)).is_err());
    }
}
