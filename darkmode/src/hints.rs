// Dark-theme detection hints and the list of sites that are dark already, for Automatic mode.
// The data is Dark Reader's detector-hints.config and dark-sites.config (extension/, MIT
// License, see LICENSE-darkreader); parsing follows src/generators/detector-hints.ts and
// src/generators/utils/parse.ts (parseSitesFixesConfig), and their use follows
// src/inject/detector.ts (runDarkThemeDetector) and src/utils/url.ts (isURLEnabled, the dark list).
//
// detector-hints.config: sections separated by lines of "=" signs; each section is one or more
// URL templates, then commands:
//   TARGET         the element to watch (a selector)
//   MATCH          selectors; the site is dark once TARGET matches one of them
//   NO DARK THEME  the site has no dark theme: never switch dark mode off
//   SYSTEM THEME   the site follows the system's colour scheme
//   IFRAME         frames of the site run the detector too
// dark-sites.config: one URL template per line; those sites are dark, dark mode leaves them alone.

use crate::url::{is_url_in_list, PageUrl};

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Hint {
    pub urls: Vec<String>,
    pub target: String,
    pub matches: Vec<String>,
    pub no_dark_theme: bool,
    pub system_theme: bool,
    pub iframe: bool,
}

const COMMANDS: &[&str] = &["TARGET", "MATCH", "NO DARK THEME", "SYSTEM THEME", "IFRAME"];

/// A command line as Dark Reader recognises one: /^[A-Z]+(\s[A-Z]+){0,2}$/.
fn is_command(line: &str) -> bool {
    let words: Vec<&str> = line.split(char::is_whitespace).collect();
    words.len() <= 3 && words.iter().all(|w| !w.is_empty() && w.bytes().all(|b| b.is_ascii_uppercase()))
}

fn is_separator(line: &str) -> bool {
    let t = line.trim();
    t.len() >= 2 && t.chars().all(|c| c == '=')
}

pub fn parse(text: &str) -> Vec<Hint> {
    let text = text.replace('\r', "");
    let lines: Vec<&str> = text.split('\n').collect();
    let mut out = Vec::new();
    for block in lines.split(|l| is_separator(l)) {
        let commands: Vec<usize> = (0..block.len()).filter(|&i| is_command(block[i])).collect();
        let Some(&first) = commands.first() else { continue };
        let mut hint = Hint { urls: array(&block[..first]), ..Hint::default() };
        for (n, &at) in commands.iter().enumerate() {
            let end = commands.get(n + 1).copied().unwrap_or(block.len());
            let values = &block[at + 1..end];
            match block[at].trim() {
                "TARGET" => hint.target = values.join("\n").trim().to_string(),
                "MATCH" => hint.matches = array(values),
                "NO DARK THEME" => hint.no_dark_theme = true,
                "SYSTEM THEME" => hint.system_theme = true,
                // Dark Reader parses IFRAME's (empty) value as an array, which is truthy.
                "IFRAME" => hint.iframe = true,
                c => debug_assert!(!COMMANDS.contains(&c)),
            }
        }
        out.push(hint);
    }
    out
}

/// Dark Reader's parseArray: trimmed, non-empty lines.
fn array(lines: &[&str]) -> Vec<String> {
    lines.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).map(String::from).collect()
}

/// The hints for a frame's URL, the common one ("*") first (getSitesFixesFor).
pub fn for_url<'a>(url: &PageUrl, hints: &'a [Hint]) -> Vec<&'a Hint> {
    let mut found: Vec<&Hint> = hints.iter().filter(|h| is_url_in_list(url, &h.urls)).collect();
    if let Some(i) = found.iter().position(|h| h.urls.first().map(String::as_str) == Some("*")) {
        let common = found.remove(i);
        found.insert(0, common);
    }
    found
}

/// One line per hint for the content script: target, match selectors joined with ", ",
/// then flags (n no dark theme, s system theme, i iframe), separated by tabs.
pub fn format(hints: &[&Hint]) -> String {
    let clean = |s: &str| s.replace(['\t', '\n'], " ");
    hints
        .iter()
        .map(|h| {
            let mut flags = String::new();
            if h.no_dark_theme {
                flags.push('n');
            }
            if h.system_theme {
                flags.push('s');
            }
            if h.iframe {
                flags.push('i');
            }
            format!("{}\t{}\t{flags}", clean(&h.target), clean(&h.matches.join(", ")))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// dark-sites.config: one template per line.
pub fn parse_dark_sites(text: &str) -> Vec<String> {
    array(&text.replace('\r', "").split('\n').collect::<Vec<_>>())
}

pub fn is_dark_site(url: &PageUrl, sites: &[String]) -> bool {
    is_url_in_list(url, sites)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(host: &str) -> PageUrl<'_> {
        PageUrl { host, path: "/en-US/docs/Web", protocol: "https:", port: "" }
    }

    const SAMPLE: &str = "*.arxiv.org\narxiv.org\n\nNO DARK THEME\n\n================================\n\n\
developer.mozilla.org\n\nTARGET\nhtml\n\nMATCH\n[data-theme*=\"dark\"]\n.dark\n\n================================\n\n\
office.com\n\nTARGET\nbody\n\nMATCH\n.UxDarkMode\n\nIFRAME\n\n================================\n\n\
github.com\n\nSYSTEM THEME\n\nTARGET\nhtml\n\nMATCH\n[data-color-mode=\"dark\"]\n";

    #[test]
    fn parses_every_command() {
        let h = parse(SAMPLE);
        assert_eq!(h.len(), 4);
        assert_eq!(h[0].urls, vec!["*.arxiv.org", "arxiv.org"]);
        assert!(h[0].no_dark_theme && !h[0].system_theme && h[0].target.is_empty());
        assert_eq!(h[1].target, "html");
        assert_eq!(h[1].matches, vec!["[data-theme*=\"dark\"]", ".dark"]);
        assert!(h[2].iframe && !h[1].iframe);
        assert!(h[3].system_theme);
    }

    #[test]
    fn finds_and_formats_the_hints_for_a_url() {
        let h = parse(SAMPLE);
        let mdn = for_url(&u("developer.mozilla.org"), &h);
        assert_eq!(format(&mdn), "html\t[data-theme*=\"dark\"], .dark\t");
        assert_eq!(format(&for_url(&u("www.arxiv.org"), &h)), "\t\tn");
        assert!(for_url(&u("example.org"), &h).is_empty());
    }

    #[test]
    fn dark_sites() {
        let sites = parse_dark_sites("*.newgrounds.com\r\n\n  taylorswift.com \n");
        assert_eq!(sites, vec!["*.newgrounds.com", "taylorswift.com"]);
        assert!(is_dark_site(&u("www.newgrounds.com"), &sites));
        assert!(is_dark_site(&u("taylorswift.com"), &sites));
        assert!(!is_dark_site(&u("example.com"), &sites));
    }

    #[test]
    fn the_bundled_lists_parse() {
        let hints = parse(include_str!("../extension/detector-hints.config"));
        assert!(hints.len() > 100, "{}", hints.len());
        assert!(hints.iter().all(|h| !h.urls.is_empty()));
        // Every hint either says what to watch or what the site is.
        assert!(hints.iter().all(|h| h.no_dark_theme || h.system_theme || (!h.target.is_empty() && !h.matches.is_empty())));
        let euronews = for_url(&u("www.euronews.com"), &hints);
        assert_eq!(euronews.len(), 1);
        assert_eq!(euronews[0].target, "body");
        // Removed from Dark Reader's list: MDN's default is data-theme="light dark" (follow the
        // system), which [data-theme*="dark"] matched although the page renders light whenever
        // the browser reports a light preference (resistFingerprinting always does). Without a
        // hint, an explicit data-theme="dark" is read as a declared theme and "light dark" is
        // measured, which is right either way.
        assert!(for_url(&u("developer.mozilla.org"), &hints).is_empty());
        let sites = parse_dark_sites(include_str!("../extension/dark-sites.config"));
        assert!(sites.len() > 1000, "{}", sites.len());
    }
}
