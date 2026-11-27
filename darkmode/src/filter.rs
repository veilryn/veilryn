// Filter mode: invert the whole page, then re-invert media so photos and
// video keep their real colours.
// Ported from Dark Reader: src/generators/css-filter.ts
// (createCSSFilterStyleSheet, cssFilterStyleSheetTemplate, getCSSFilterValue,
// createLeadingRule, createReverseRule).
// Copyright (c) 2026 Dark Reader Ltd. MIT License, see LICENSE-darkreader.
//
// Veilryn targets Firefox 102+ only, so the page background is always plain
// white before the filter (Dark Reader's "new root behaviour" branch), and
// the -webkit- prefixes are dropped.

use crate::fixes::InversionFix;
use crate::Theme;

const REVERSE_FILTER: &str = "invert(100%) hue-rotate(180deg)";

fn fmt(v: f64) -> String {
    // Matches JS number formatting for the values the UI produces (integers).
    if v.fract() == 0.0 { format!("{}", v as i64) } else { format!("{v}") }
}

pub fn filter_value(t: &Theme) -> Option<String> {
    let mut f = Vec::new();
    if t.dark {
        f.push(REVERSE_FILTER.to_string());
    }
    if t.brightness != 100.0 {
        f.push(format!("brightness({}%)", fmt(t.brightness)));
    }
    if t.contrast != 100.0 {
        f.push(format!("contrast({}%)", fmt(t.contrast)));
    }
    if t.grayscale != 0.0 {
        f.push(format!("grayscale({}%)", fmt(t.grayscale)));
    }
    if t.sepia != 0.0 {
        f.push(format!("sepia({}%)", fmt(t.sepia)));
    }
    if f.is_empty() { None } else { Some(f.join(" ")) }
}

fn join_selectors(s: &[String]) -> String {
    s.iter().map(|x| x.trim_end_matches(',')).collect::<Vec<_>>().join(",\n")
}

fn reverse_rule(fix: &InversionFix) -> String {
    let mut l = Vec::new();
    if !fix.invert.is_empty() {
        l.push(format!("{} {{\n  filter: {REVERSE_FILTER} !important;\n}}", join_selectors(&fix.invert)));
    }
    if !fix.noinvert.is_empty() {
        l.push(format!("{} {{\n  filter: none !important;\n}}", join_selectors(&fix.noinvert)));
    }
    if !fix.removebg.is_empty() {
        l.push(format!("{} {{\n  background: white !important;\n}}", join_selectors(&fix.removebg)));
    }
    l.join("\n")
}

pub fn stylesheet(t: &Theme, fix: &InversionFix, top_frame: bool) -> String {
    let mut l: Vec<String> = vec!["@media screen {".into()];
    if let (Some(v), true) = (filter_value(t), top_frame) {
        l.push(format!("\n/* Leading rule */\nhtml {{\n  filter: {v} !important;\n}}"));
    }
    if t.dark {
        l.push(format!("\n/* Reverse rule */\n{}", reverse_rule(fix)));
    }
    l.push("\n/* Full screen */".into());
    for fs in [":-moz-full-screen", ":fullscreen"] {
        l.push(format!("{fs}, {fs} * {{\n  filter: none !important;\n}}"));
    }
    if top_frame {
        l.push("\n/* Page background */\nhtml {\n  background: rgb(255,255,255) !important;\n}".into());
    }
    if t.dark && !fix.css.is_empty() {
        l.push(format!("\n/* Custom rules */\n{}", fix.css));
    }
    l.push("\n}".into());
    l.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_value_like_dark_reader() {
        assert_eq!(filter_value(&Theme::default()).unwrap(), "invert(100%) hue-rotate(180deg)");
        let t = Theme { brightness: 110.0, contrast: 90.0, sepia: 10.0, ..Theme::default() };
        assert_eq!(
            filter_value(&t).unwrap(),
            "invert(100%) hue-rotate(180deg) brightness(110%) contrast(90%) sepia(10%)"
        );
        assert!(filter_value(&Theme { dark: false, ..Theme::default() }).is_none());
    }

    #[test]
    fn iframes_get_no_leading_rule() {
        let fix = InversionFix { invert: vec!["img".into()], ..Default::default() };
        let top = stylesheet(&Theme::default(), &fix, true);
        let sub = stylesheet(&Theme::default(), &fix, false);
        assert!(top.contains("html {\n  filter: invert(100%)"));
        assert!(!sub.contains("Leading rule"));
        assert!(sub.contains("img {\n  filter: invert(100%) hue-rotate(180deg) !important;"));
    }
}
