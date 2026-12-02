// Site fixes for Dynamic mode: per-site selectors to invert, extra CSS, and
// elements whose inline style must be left alone. The data is Dark Reader's
// dynamic-theme-fixes.config (extension/dynamic-theme-fixes.config, MIT License, see
// LICENSE-darkreader); its format and use follow Dark Reader's
// src/generators/dynamic-theme.ts and src/inject/dynamic-theme/index.ts.
//
// Format: sections separated by lines of "=" signs; each section is one or
// more URL templates, then commands (INVERT, CSS, IGNORE INLINE STYLE, ...),
// each followed by its values. The first section ("*") applies everywhere.
// In CSS, ${colour} means "this colour, adapted to the dark theme".

use crate::color;
use crate::dynamic::{role_for, Painter, Role};
use crate::url::{is_url_in_list, PageUrl};

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Fix {
    pub urls: Vec<String>,
    pub invert: Vec<String>,
    pub css: String,
    pub ignore_inline: Vec<String>,
    pub ignore_images: Vec<String>,
}

pub fn parse(text: &str) -> Vec<Fix> {
    let mut out = Vec::new();
    for block in text.split('\n').collect::<Vec<_>>().split(|l| l.trim().len() >= 3 && l.trim().chars().all(|c| c == '=')) {
        let mut fix = Fix::default();
        let mut command: Option<&str> = None;
        let mut css = Vec::new();
        for raw in block {
            let line = raw.trim_end_matches('\r');
            let t = line.trim();
            match t {
                "INVERT" | "CSS" | "IGNORE INLINE STYLE" | "IGNORE IMAGE ANALYSIS" | "IGNORE CSS URL" => {
                    command = Some(t);
                    continue;
                }
                _ => {}
            }
            match command {
                None if !t.is_empty() => fix.urls.push(t.to_string()),
                Some("CSS") => css.push(line),
                Some(_) if t.is_empty() => {}
                Some("INVERT") => fix.invert.push(t.trim_end_matches(',').to_string()),
                Some("IGNORE INLINE STYLE") => fix.ignore_inline.push(t.trim_end_matches(',').to_string()),
                Some("IGNORE IMAGE ANALYSIS") => fix.ignore_images.push(t.trim_end_matches(',').to_string()),
                _ => {}
            }
        }
        fix.css = css.join("\n").trim().to_string();
        if !fix.urls.is_empty() {
            out.push(fix);
        }
    }
    out
}

/// The common fix plus every site fix matching `url`.
pub fn for_url(url: &PageUrl, fixes: &[Fix]) -> Fix {
    let mut merged = Fix::default();
    for f in fixes {
        let common = f.urls.len() == 1 && f.urls[0] == "*";
        if common || is_url_in_list(url, &f.urls) {
            merged.invert.extend(f.invert.iter().cloned());
            merged.ignore_inline.extend(f.ignore_inline.iter().cloned());
            merged.ignore_images.extend(f.ignore_images.iter().cloned());
            if !f.css.is_empty() {
                if !merged.css.is_empty() {
                    merged.css.push('\n');
                }
                merged.css.push_str(&f.css);
            }
        }
    }
    merged
}

/// Replaces each ${colour} with its dark counterpart, in the role of the
/// property it appears in.
pub fn resolve_templates(p: &Painter, css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(start) = rest.find("${") {
        let Some(len) = rest[start..].find('}') else { break };
        out.push_str(&rest[..start]);
        let inner = &rest[start + 2..start + len];
        // The property this value belongs to: text since the last ';' or '{', up to ':'.
        let before = out.rfind(|c| c == ';' || c == '{').map_or(out.as_str(), |i| &out[i + 1..]);
        let prop = before.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
        let role = role_for(&prop, false).unwrap_or(Role::Text);
        match color::parse(inner) {
            Some(rgb) => out.push_str(&p.css(rgb, role)),
            None => out.push_str(inner),
        }
        rest = &rest[start + len + 1..];
    }
    out.push_str(rest);
    out
}

/// The site's CSS of a page's fixes. Its INVERT selectors go to the content script, which
/// joins them with the elements images want inverted (image::filter_css), as Dark Reader does.
pub fn stylesheet(p: &Painter, fix: &Fix) -> String {
    resolve_templates(p, &fix.css)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dynamic::Adjust;

    const SAMPLE: &str = "*\n\nINVERT\n.icon-common\n\n================================\n\nexample.com\n\nINVERT\n.logo\n\nCSS\n.box {\n    background-color: ${#fff} !important;\n    color: ${black};\n}\n\nIGNORE INLINE STYLE\n.chart *\n\nIGNORE IMAGE ANALYSIS\n.hero\n^.banner\n\n================================\n\nother.org\n\nINVERT\n.x\n";

    #[test]
    fn parses_and_merges_for_a_site() {
        let fixes = parse(SAMPLE);
        assert_eq!(fixes.len(), 3);
        let url = PageUrl { host: "www.example.com", path: "/a", protocol: "https:", port: "" };
        let f = for_url(&url, &fixes);
        assert_eq!(f.invert, vec![".icon-common", ".logo"]);
        assert_eq!(f.ignore_inline, vec![".chart *"]);
        assert_eq!(f.ignore_images, vec![".hero", "^.banner"]);
        let p = Painter::new(Adjust::default());
        let css = stylesheet(&p, &f);
        assert!(css.starts_with(".box {"));
        assert!(css.contains("background-color: #181a1b !important;"));
        assert!(css.contains("color: #e8e6e3;"));
    }

    #[test]
    fn the_bundled_config_parses() {
        let fixes = parse(include_str!("../extension/dynamic-theme-fixes.config"));
        assert!(fixes.len() > 1000, "{}", fixes.len());
        assert_eq!(fixes[0].urls, vec!["*"]);
    }
}
