// SPDX-License-Identifier: LGPL-3.0-or-later
//
// Clear Tracking Parameters: a Rust port of the query cleaning in ClearURLs
// (https://github.com/ClearURLs/Addon, clearurls.js `removeFieldsFormURL`,
// commit 5fdc21e), Copyright (c) 2017-2021 Kevin Röbert, LGPL-3.0-or-later.
// The rule catalog (data/clearurls-rules.json) is the ClearURLs catalog,
// LGPL-3.0-or-later. Licence text: privacy/LICENSE-clearurls.
//
// Ported: providers' `urlPattern`, `exceptions`, `rules` and
// `referralMarketing` (removed by default, as in ClearURLs), matched against
// each query field's form-decoded name; untouched fields keep their exact
// original bytes and order.
//
// Not ported, by Veilryn's "safe cleaning only" rule: `rawRules` (they edit
// the path), fragment cleaning, `redirections` (they change the destination),
// `completeProvider` (domain blocking is uBlock Origin's job).
//
// Veilryn's safety layer on top: only http(s); never local hosts; a URL that
// carries auth, payment, signature or download parameters, or that is an
// auth/payment endpoint, is left whole (removing anything from a signed URL
// breaks it).

use regex_lite::Regex;
use serde_json::{json, Value};
use std::sync::OnceLock;

const CATALOG: &str = include_str!("../data/clearurls-rules.json");

struct Provider {
    url_pattern: Regex,
    exceptions: Vec<Regex>,
    rules: Vec<Regex>,
}

/// Parameter names that make a URL off limits (lowercase, exact).
const PROTECTED: &[&str] = &[
    "signature", "sig", "hmac", "token", "access_token", "id_token", "refresh_token", "auth",
    "authorization", "code", "state", "nonce", "ticket", "otp", "sessionid", "session_id",
    "session_token", "expires", "policy", "key-pair-id", "response-content-disposition",
    "response-content-type", "download", "dl", "payment_intent", "payment_intent_client_secret",
    "setup_intent", "checkout_session_id", "payerid", "paymentid", "payment_id", "token_ws",
    // Azure shared access signatures.
    "sv", "se", "sp", "sr", "st", "skoid", "sktid",
];
const PROTECTED_PREFIXES: &[&str] = &["x-amz-", "x-goog-", "x-ms-", "oauth_", "saml"];
/// Auth and payment endpoints (path, lowercase).
const PROTECTED_PATHS: &[&str] = &[
    "/oauth", "/authorize", "/callback", "/saml", "/sso", "/checkout", "/payment", "/pay/", "/login", "/signin",
];

/// ClearURLs' patterns are JavaScript regular expressions. They use no
/// lookaround or backreferences; the one JS-only spelling is `\/`.
fn compile(pattern: &str) -> Option<Regex> {
    let mut out = String::with_capacity(pattern.len() + 4);
    out.push_str("(?i)");
    let mut chars = pattern.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('/') => out.push('/'),
                Some(n) => {
                    out.push('\\');
                    out.push(n);
                }
                None => out.push_str("\\\\"),
            }
        } else {
            out.push(c);
        }
    }
    Regex::new(&out).ok()
}

fn strings(v: Option<&Value>) -> Vec<&str> {
    v.and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default()
}

fn providers() -> &'static Vec<Provider> {
    static PROVIDERS: OnceLock<Vec<Provider>> = OnceLock::new();
    PROVIDERS.get_or_init(|| {
        let catalog: Value = serde_json::from_str(CATALOG).unwrap_or(Value::Null);
        let mut out = Vec::new();
        if let Some(map) = catalog.get("providers").and_then(Value::as_object) {
            for p in map.values() {
                // A provider whose own pattern doesn't compile is skipped whole.
                let Some(url_pattern) = p.get("urlPattern").and_then(Value::as_str).and_then(compile) else { continue };
                let exceptions = strings(p.get("exceptions")).into_iter().filter_map(compile).collect();
                let rules = strings(p.get("rules"))
                    .into_iter()
                    .chain(strings(p.get("referralMarketing")))
                    .filter_map(|r| compile(&format!("^{r}$")))
                    .collect();
                out.push(Provider { url_pattern, exceptions, rules });
            }
        }
        out
    })
}

/// application/x-www-form-urlencoded name decoding, like URLSearchParams.
fn form_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < b.len() => {
                let hex = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok());
                match hex {
                    Some(v) => {
                        out.push(v);
                        i += 3;
                        continue;
                    }
                    None => out.push(b'%'),
                }
            }
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_local(host: &str) -> bool {
    let h = host.trim_matches(|c| c == '[' || c == ']').to_ascii_lowercase();
    if h == "localhost" || h.ends_with(".localhost") || h.ends_with(".local") || h.ends_with(".internal") || h == "::1" {
        return true;
    }
    let parts: Vec<u8> = h.split('.').filter_map(|p| p.parse().ok()).collect();
    if parts.len() == 4 && h.split('.').count() == 4 {
        return matches!(parts[..], [127, ..] | [10, ..] | [192, 168, ..] | [169, 254, ..] | [0, ..])
            || (parts[0] == 172 && (16..=31).contains(&parts[1]));
    }
    h.starts_with("fc") || h.starts_with("fd") || h.starts_with("fe80:")
}

fn is_protected(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    PROTECTED.contains(&n.as_str()) || PROTECTED_PREFIXES.iter().any(|p| n.starts_with(p))
}

/// Cleans `url` (a top-level page address). `host` is Firefox's parsed host.
/// Returns `{ url, removed }`: `url` is null when nothing changes.
pub fn clean(url: &str, host: &str) -> Value {
    let unchanged = json!({ "url": Value::Null, "removed": [] });
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) || is_local(host) {
        return unchanged;
    }
    let (before_hash, fragment) = match url.find('#') {
        Some(i) => (&url[..i], Some(&url[i + 1..])),
        None => (url, None),
    };
    let Some(q) = before_hash.find('?') else { return unchanged };
    let (base, query) = (&before_hash[..q], &before_hash[q + 1..]);
    let path_lower = base.to_ascii_lowercase();
    let path = path_lower.splitn(4, '/').nth(3).map(|p| format!("/{p}")).unwrap_or_default();
    if PROTECTED_PATHS.iter().any(|p| path.contains(p)) {
        return unchanged;
    }

    let segments: Vec<&str> = query.split('&').collect();
    let names: Vec<String> = segments.iter().map(|s| form_decode(s.split('=').next().unwrap_or(""))).collect();
    if segments.iter().zip(&names).any(|(s, n)| !s.is_empty() && is_protected(n)) {
        return unchanged;
    }

    let mut keep = vec![true; segments.len()];
    let mut removed = Vec::new();
    for provider in providers() {
        if !provider.url_pattern.is_match(url) || provider.exceptions.iter().any(|e| e.is_match(url)) {
            continue;
        }
        for (i, seg) in segments.iter().enumerate() {
            // URLSearchParams skips empty segments; ClearURLs keeps them as they are.
            if !keep[i] || seg.is_empty() {
                continue;
            }
            if provider.rules.iter().any(|r| r.is_match(&names[i])) {
                keep[i] = false;
                removed.push(names[i].clone());
            }
        }
    }
    if removed.is_empty() {
        return unchanged;
    }
    let retained: Vec<&str> = segments.iter().zip(&keep).filter(|(_, k)| **k).map(|(s, _)| *s).collect();
    let mut out = base.to_string();
    if !retained.is_empty() {
        out.push('?');
        out.push_str(&retained.join("&"));
    }
    if let Some(f) = fragment {
        out.push('#');
        out.push_str(f);
    }
    json!({ "url": out, "removed": removed })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(url: &str) -> Option<String> {
        let host = url.split("://").nth(1).and_then(|r| r.split(['/', '?', '#', ':']).next()).unwrap_or("");
        clean(url, host)["url"].as_str().map(String::from)
    }

    #[test]
    fn every_catalog_pattern_compiles() {
        let catalog: Value = serde_json::from_str(CATALOG).unwrap();
        let mut failed = Vec::new();
        for p in catalog["providers"].as_object().unwrap().values() {
            let mut all: Vec<String> = p.get("urlPattern").and_then(Value::as_str).map(String::from).into_iter().collect();
            all.extend(strings(p.get("exceptions")).into_iter().map(String::from));
            all.extend(strings(p.get("rules")).into_iter().map(|r| format!("^{r}$")));
            all.extend(strings(p.get("referralMarketing")).into_iter().map(|r| format!("^{r}$")));
            for pat in all {
                if compile(&pat).is_none() {
                    failed.push(pat);
                }
            }
        }
        assert!(failed.is_empty(), "patterns that don't compile: {failed:?}");
        assert_eq!(providers().len(), 206);
    }

    // Ported from ClearURLs tests/query-cleaning.test.cjs (cases that don't
    // involve parameters Veilryn protects).
    #[test]
    fn clearurls_query_cases() {
        for retained in [
            "a%26b=c", "a%23b=c", "a%3Db=c", "a%2Bb=c", "keywords=usb%D7%AA%B4%AE%BF%DA", "q=a+b", "q=a%20b",
            "q=a%2fb", "empty=&bare", "id=1&id=1&b=2&id=3", "?field=value", "=value", "bad%FF=value", "&&",
        ] {
            let input = format!("https://example.com/?utm_source=x&{retained}");
            let expected = format!("https://example.com/?{retained}");
            assert_eq!(c(&input).as_deref(), Some(expected.as_str()), "{input}");
            assert_eq!(c(&expected), None, "{expected}");
        }
        assert_eq!(
            c("https://example.com/?&utm_source=x&utm_medium=y&a=1&&b=2&").as_deref(),
            Some("https://example.com/?&a=1&&b=2&")
        );
        assert_eq!(
            c("https://example.com/?%75tm_source=x&%2575tm_source=y").as_deref(),
            Some("https://example.com/?%2575tm_source=y")
        );
    }

    #[test]
    fn fragment_and_path_are_kept() {
        assert_eq!(
            c("https://example.com/a/b?utm_source=x&q=1#utm_medium=y").as_deref(),
            Some("https://example.com/a/b?q=1#utm_medium=y")
        );
        assert_eq!(c("https://example.com/?fbclid=abc").as_deref(), Some("https://example.com/"));
        assert_eq!(c("https://example.com/?fbclid=abc#top").as_deref(), Some("https://example.com/#top"));
        assert_eq!(c("https://example.com/page#utm_source=x"), None);
    }

    #[test]
    fn provider_rules_and_exceptions() {
        let r = clean("https://www.amazon.com/dp/B000?qid=1&tag=aff-20&th=1&keep=1", "www.amazon.com");
        assert_eq!(r["url"], "https://www.amazon.com/dp/B000?keep=1");
        assert_eq!(r["removed"], json!(["qid", "tag", "th"]));
        // A ClearURLs exception for Amazon review widgets.
        assert_eq!(c("https://www.amazon.com/hz/reviews-render/ajax/x?th=1&qid=2"), None);
        // Other providers still apply where one provider has an exception.
        assert_eq!(c("https://www.amazon.com/s?k=usb&qid=1").as_deref(), Some("https://www.amazon.com/s?k=usb"));
    }

    #[test]
    fn safety_layer() {
        // Signed and auth URLs stay whole.
        assert_eq!(c("https://bucket.s3.amazonaws.com/f?X-Amz-Signature=1&utm_source=x"), None);
        assert_eq!(c("https://example.com/?token=abc==&utm_source=x"), None);
        assert_eq!(c("https://a.blob.core.windows.net/f?sv=1&sig=2&utm_source=x"), None);
        assert_eq!(c("https://example.com/oauth/authorize?client_id=1&utm_source=x"), None);
        assert_eq!(c("https://shop.example/checkout?utm_source=x"), None);
        // Local hosts and other schemes are never touched.
        assert_eq!(c("http://localhost:8080/?utm_source=x"), None);
        assert_eq!(c("http://192.168.1.4/?utm_source=x"), None);
        assert_eq!(c("ftp://example.com/?utm_source=x"), None);
        // Unknown parameters stay.
        assert_eq!(c("https://example.com/?q=1&page=2"), None);
    }
}
