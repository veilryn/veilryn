// Per-site inversion fixes (data/inversion-fixes.config).
// Ported from Dark Reader: src/generators/utils/parse.ts (parseSitesFixesConfig)
// and src/generators/css-filter.ts (parseInversionFixes, getInversionFixesFor).
// Copyright (c) 2026 Dark Reader Ltd. MIT License, see LICENSE-darkreader.

use crate::url::{is_url_in_list, PageUrl};

#[derive(Debug, Default, Clone, PartialEq)]
pub struct InversionFix {
    pub url: Vec<String>,
    pub invert: Vec<String>,
    pub noinvert: Vec<String>,
    pub removebg: Vec<String>,
    pub css: String,
}

/// Command lines are 1-3 upper-case words, e.g. "NO INVERT" (Dark Reader's
/// /^[A-Z]+(\s[A-Z]+){0,2}$/).
fn is_command(line: &str) -> bool {
    let words: Vec<&str> = line.split(' ').collect();
    words.len() <= 3
        && words.iter().all(|w| !w.is_empty() && w.bytes().all(|b| b.is_ascii_uppercase()))
}

/// Blocks are separated by lines of two or more "=" (Dark Reader's /^\s*={2,}\s*$/m).
fn is_delimiter(line: &str) -> bool {
    let t = line.trim();
    t.len() >= 2 && t.bytes().all(|b| b == b'=')
}

fn parse_array(lines: &[&str]) -> Vec<String> {
    lines.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).map(String::from).collect()
}

fn parse_block(lines: &[&str]) -> Option<InversionFix> {
    let commands: Vec<usize> = (0..lines.len()).filter(|&i| is_command(lines[i])).collect();
    let first = *commands.first()?;
    let mut fix = InversionFix { url: parse_array(&lines[..first]), ..Default::default() };
    for (n, &ci) in commands.iter().enumerate() {
        let end = commands.get(n + 1).copied().unwrap_or(lines.len());
        let value = &lines[ci + 1..end];
        match lines[ci].trim() {
            "INVERT" => fix.invert = parse_array(value),
            "NO INVERT" => fix.noinvert = parse_array(value),
            "REMOVE BG" => fix.removebg = parse_array(value),
            "CSS" => fix.css = value.join("\n").trim().to_string(),
            _ => {}
        }
    }
    Some(fix)
}

pub fn parse_inversion_fixes(text: &str) -> Vec<InversionFix> {
    let text = text.replace('\r', "");
    let mut fixes = Vec::new();
    let mut block: Vec<&str> = Vec::new();
    for line in text.split('\n') {
        if is_delimiter(line) {
            fixes.extend(parse_block(&block));
            block.clear();
        } else {
            block.push(line);
        }
    }
    fixes.extend(parse_block(&block));
    fixes
}

/// The "*" block applies everywhere; the most specific matching site block
/// (longest first URL pattern) is added on top, as in Dark Reader.
// shortcut: linear scan instead of Dark Reader's URL trie index; fine for the
// 42 KB inversion list, revisit for the 825 KB dynamic-theme list.
pub fn fixes_for(url: &PageUrl, fixes: &[InversionFix]) -> InversionFix {
    let common = fixes
        .iter()
        .find(|f| f.url.first().map(String::as_str) == Some("*"))
        .cloned()
        .unwrap_or_default();
    let best = fixes
        .iter()
        .filter(|f| f.url.first().map(String::as_str) != Some("*") && is_url_in_list(url, &f.url))
        .max_by_key(|f| f.url[0].len());
    match best {
        None => common,
        Some(found) => InversionFix {
            url: found.url.clone(),
            invert: [common.invert, found.invert.clone()].concat(),
            noinvert: [common.noinvert, found.noinvert.clone()].concat(),
            removebg: [common.removebg, found.removebg.clone()].concat(),
            css: [common.css, found.css.clone()]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("\n"),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "*\n\nINVERT\nimg\nvideo\n\nNO INVERT\ninput\n\n================================\n\nexample.com\nwww.example.org\n\nINVERT\n.logo\n\nCSS\n.a { color: red; }\n\n================================\n\nexample.com/docs\n\nREMOVE BG\n.banner\n";

    #[test]
    fn parses_blocks_and_commands() {
        let f = parse_inversion_fixes(SAMPLE);
        assert_eq!(f.len(), 3);
        assert_eq!(f[0].url, ["*"]);
        assert_eq!(f[0].invert, ["img", "video"]);
        assert_eq!(f[0].noinvert, ["input"]);
        assert_eq!(f[1].url, ["example.com", "www.example.org"]);
        assert_eq!(f[1].css, ".a { color: red; }");
    }

    #[test]
    fn merges_common_with_most_specific_site() {
        let f = parse_inversion_fixes(SAMPLE);
        let url = PageUrl { host: "example.com", path: "/docs/x", protocol: "https:", port: "" };
        let fix = fixes_for(&url, &f);
        assert_eq!(fix.url, ["example.com/docs"]);
        assert_eq!(fix.invert, ["img", "video"]);
        assert_eq!(fix.removebg, [".banner"]);
        let other = PageUrl { host: "nothing.net", path: "/", protocol: "https:", port: "" };
        assert_eq!(fixes_for(&other, &f).url, ["*"]);
    }

    #[test]
    fn bundled_fixes_parse() {
        let f = parse_inversion_fixes(include_str!("../data/inversion-fixes.config"));
        assert!(f.len() > 200, "parsed {} blocks", f.len());
        assert_eq!(f[0].url, ["*"]);
        assert!(f[0].invert.iter().any(|s| s == "img"));
    }
}
