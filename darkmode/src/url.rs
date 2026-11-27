// URL template matching ("google.*", "*.example.com/path", "^exact.org$").
// Ported from Dark Reader: src/utils/url.ts (isURLInList, isURLMatched,
// preparePattern, matchPreparedURLPattern).
// Copyright (c) 2026 Dark Reader Ltd. MIT License, see LICENSE-darkreader.
//
// The page URL arrives already split by the browser (host, path, protocol,
// port), so no URL parser is needed here.

/// A page location as the browser reports it (`location.hostname` etc.).
/// `protocol` includes the colon, e.g. "https:"; `port` is "" when default.
pub struct PageUrl<'a> {
    pub host: &'a str,
    pub path: &'a str,
    pub protocol: &'a str,
    pub port: &'a str,
}

struct Prepared<'a> {
    host_parts: Vec<&'a str>,
    path_parts: Vec<&'a str>,
    port: &'a str,
    protocol: &'a str,
    exact_start: bool,
    exact_end: bool,
}

fn split_path(path: &str) -> Vec<&str> {
    let mut parts: Vec<&str> = path.split('/').collect();
    if parts.last() == Some(&"") {
        parts.pop();
    }
    parts
}

fn prepare_pattern(mut pattern: &str) -> Option<Prepared<'_>> {
    if pattern.is_empty() {
        return None;
    }
    let exact_start = pattern.starts_with('^');
    let exact_end = pattern.ends_with('$');
    if exact_start {
        pattern = &pattern[1..];
    }
    if exact_end {
        pattern = &pattern[..pattern.len() - 1];
    }
    let mut protocol = "";
    if let Some(i) = pattern.find("://").filter(|&i| i > 0) {
        protocol = &pattern[..i + 1];
        pattern = &pattern[i + 3..];
    }
    let (host, path) = match pattern.find('/') {
        Some(i) => (&pattern[..i], &pattern[i + 1..]),
        None => (pattern, ""),
    };
    // shortcut: no IPv6 literal hosts ([::1]); none of the bundled fixes use them.
    let (host_name, port) = match host.rfind(':') {
        Some(i) => (&host[..i], &host[i + 1..]),
        None => (host, "*"),
    };
    Some(Prepared {
        host_parts: host_name.split('.').rev().collect(),
        path_parts: split_path(path),
        port,
        protocol,
        exact_start,
        exact_end,
    })
}

pub fn is_url_matched(url: &PageUrl, template: &str) -> bool {
    // shortcut: "/regex/" templates aren't supported; the bundled inversion
    // fixes contain none. Add a regex engine when the dynamic fixes need it.
    if template.len() > 2 && template.starts_with('/') && template.ends_with('/') {
        return false;
    }
    let Some(p) = prepare_pattern(template) else { return false };
    let host = url.host.to_ascii_lowercase();
    let u_host: Vec<&str> = host.split('.').rev().collect();
    let u_path = split_path(url.path.strip_prefix('/').unwrap_or(url.path));

    if p.host_parts.len() > u_host.len()
        || (p.exact_start && p.host_parts.len() != u_host.len())
        || (p.exact_end && p.path_parts.len() != u_path.len())
        || (p.port != "*" && p.port != url.port)
        || (!p.protocol.is_empty() && p.protocol != url.protocol)
    {
        return false;
    }
    for (pp, up) in p.host_parts.iter().zip(&u_host) {
        if *pp != "*" && pp != up {
            return false;
        }
    }
    // "example.com" matches www.example.com but not other subdomains.
    if p.host_parts.len() >= 2
        && p.host_parts.last() != Some(&"*")
        && (p.host_parts.len() + 1 < u_host.len()
            || (p.host_parts.len() + 1 == u_host.len() && u_host.last() != Some(&"www")))
    {
        return false;
    }
    if p.path_parts.is_empty() {
        return true;
    }
    if p.path_parts.len() > u_path.len() {
        return false;
    }
    p.path_parts.iter().zip(&u_path).all(|(pp, up)| *pp == "*" || pp == up)
}

pub fn is_url_in_list(url: &PageUrl, list: &[String]) -> bool {
    list.iter().any(|t| is_url_matched(url, t))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u<'a>(host: &'a str, path: &'a str) -> PageUrl<'a> {
        PageUrl { host, path, protocol: "https:", port: "" }
    }

    /// Splits "https://host/path" the way the browser hands it over (test only).
    fn m(url: &str, template: &str) -> bool {
        let rest = url.strip_prefix("https://").unwrap();
        let (host, path) = rest.split_at(rest.find('/').unwrap_or(rest.len()));
        is_url_matched(&u(host, if path.is_empty() { "/" } else { path }), template)
    }

    // Copied from Dark Reader's tests/inject/utils/url.tests.ts (lines 290-312),
    // minus the regex and IPv6 cases, which this port doesn't support yet.
    #[test]
    fn dark_reader_test_cases() {
        assert!(m("https://example.com/abc", "example.com"));
        assert!(m("https://www.example.com/abc", "example.com"));
        assert!(!m("https://a.example.com/abc", "example.com"));
        assert!(!m("https://example.com/abc", "a.example.com"));
        assert!(!m("https://a.example.com/abc", "b.example.com"));
        assert!(!m("https://example.com/abc", "example.com/abc/*"));
        assert!(!m("https://example.com/abcd", "example.com/abc/*"));
        assert!(m("https://example.com/abc/def", "example.com/*/def"));
        assert!(!m("https://example.com/abcd/ef", "example.com/*/def"));
        assert!(m("https://example.com/abc", "example.com/*"));
        assert!(m("https://example.com/abc", "example.*/abc"));
        assert!(m("https://example.com/abc", "example.*"));
        assert!(!m("https://example.com/abc", "example.*abc"));
        assert!(m("https://a.example.com/abc", "*.example.com"));
        assert!(!m("https://a.example.com/abc", "*.example.com/abc/*"));
        assert!(m("https://a.example.com/abc/def/ghi", "a.example.com/*/def/*"));
        assert!(!m("https://a.example.com/abc/def/ghi", "a.example.com/*/abc/*"));
    }

    #[test]
    fn protocol_and_port() {
        let http = PageUrl { host: "example.com", path: "/", protocol: "http:", port: "8080" };
        assert!(is_url_matched(&http, "example.com:8080"));
        assert!(!is_url_matched(&http, "example.com:9000"));
        assert!(is_url_matched(&http, "http://example.com"));
        assert!(!is_url_matched(&http, "https://example.com"));
    }
}
