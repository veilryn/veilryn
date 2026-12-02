// Detects pages that already have a dark theme, so dark mode leaves them alone
// (inverting them would turn them light).
// Ported from Dark Reader: src/inject/detector.ts (hasBuiltInDarkTheme,
// getDeclaredDarkTheme) and src/utils/color.ts (getSRGBLightness).
// Copyright (c) 2026 Dark Reader Ltd. MIT License, see LICENSE-darkreader.
//
// The content script gathers the page's computed styles (it has the DOM);
// every decision is made here.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rgba {
    pub r: f64,
    pub g: f64,
    pub b: f64,
    pub a: f64,
}

/// Computed colours as Firefox serialises them: "rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)",
/// or "transparent". Anything else (e.g. colours in other colour spaces) is None,
/// which Dark Reader also treats as "can't tell".
pub fn parse_color(s: &str) -> Option<Rgba> {
    let s = s.trim();
    if s == "transparent" {
        return Some(Rgba { r: 0.0, g: 0.0, b: 0.0, a: 0.0 });
    }
    let inner = s
        .strip_prefix("rgba(")
        .or_else(|| s.strip_prefix("rgb("))?
        .strip_suffix(')')?;
    let parts: Vec<f64> = inner
        .split(|c| c == ',' || c == '/' || c == ' ')
        .filter(|p| !p.is_empty())
        .map(|p| p.parse::<f64>())
        .collect::<Result<_, _>>()
        .ok()?;
    match parts[..] {
        [r, g, b] => Some(Rgba { r, g, b, a: 1.0 }),
        [r, g, b, a] => Some(Rgba { r, g, b, a }),
        _ => None,
    }
}

pub fn srgb_lightness(c: &Rgba) -> f64 {
    (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255.0
}

/// What the content script reports about the page (with dark mode's own
/// stylesheet switched off while it measures).
#[derive(Debug, Default)]
pub struct PageStyle<'a> {
    /// `<meta name="color-scheme">` content, "" if absent.
    pub meta_color_scheme: &'a str,
    /// html.dark, body.dark or html[data-theme=dark].
    pub dark_class: bool,
    pub root_filter: &'a str,
    pub root_color_scheme: &'a str,
    pub root_background: &'a str,
    pub root_color: &'a str,
    /// "" when there is no body.
    pub body_background: &'a str,
    /// (background, text colour) of elements sampled across the viewport.
    pub samples: Vec<(&'a str, &'a str)>,
}

fn declared_dark_theme(p: &PageStyle) -> Option<bool> {
    match p.meta_color_scheme.trim().to_ascii_lowercase().as_str() {
        "dark" | "only dark" => return Some(true),
        "light" | "only light" => return Some(false),
        _ => {}
    }
    if p.dark_class { Some(true) } else { None }
}

fn has_built_in_dark_theme(p: &PageStyle) -> bool {
    if p.root_filter.contains("invert(1)") || p.root_color_scheme == "dark" {
        return true;
    }
    for (bg, fg) in &p.samples {
        let Some(bg) = parse_color(bg) else { return false };
        // Dark mode's own page colour (#181a1b): its styles were still applied while measuring
        // (Firefox doesn't always apply a sheet's `disabled` synchronously). Not the page's own
        // theme. (Dark Reader: detector.ts, hasBuiltInDarkTheme.)
        if bg.r == 24.0 && bg.g == 26.0 && bg.b == 27.0 {
            return false;
        }
        if bg.a == 1.0 {
            if srgb_lightness(&bg) > 0.6 {
                return false;
            }
        } else {
            let Some(text) = parse_color(fg) else { return false };
            if srgb_lightness(&text) < 0.4 {
                return false;
            }
        }
    }
    let Some(root) = parse_color(p.root_background) else { return false };
    let body = if p.body_background.is_empty() {
        Rgba { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }
    } else {
        match parse_color(p.body_background) {
            Some(c) => c,
            None => return false,
        }
    };
    if root.a == 0.0 && body.a == 0.0 {
        if let Some(text) = parse_color(p.root_color) {
            return srgb_lightness(&text) > 0.5;
        }
    }
    let root_l = (1.0 - root.a) + root.a * srgb_lightness(&root);
    let final_l = (1.0 - body.a) * root_l + body.a * srgb_lightness(&body);
    final_l < 0.5
}

/// The theme the page declares in its markup: Some(true) dark, Some(false) light, None undeclared.
/// Read without layout, so it can be checked before the page's stylesheets have loaded.
pub fn declared(p: &PageStyle) -> Option<bool> {
    declared_dark_theme(p)
}

/// True when the page already has a dark theme.
pub fn is_dark(p: &PageStyle) -> bool {
    declared_dark_theme(p).unwrap_or_else(|| has_built_in_dark_theme(p))
}

/// Parses the content script's report: one value per line in PageStyle's field
/// order, then one "background<TAB>colour" line per sample.
pub fn parse_request(req: &str) -> PageStyle<'_> {
    let mut lines = req.split('\n');
    let mut next = || lines.next().unwrap_or("");
    let mut p = PageStyle {
        meta_color_scheme: next(),
        dark_class: next() == "1",
        root_filter: next(),
        root_color_scheme: next(),
        root_background: next(),
        root_color: next(),
        body_background: next(),
        samples: Vec::new(),
    };
    p.samples = lines.filter_map(|l| l.split_once('\t')).collect();
    p
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(root_bg: &'static str, body_bg: &'static str, samples: Vec<(&'static str, &'static str)>) -> PageStyle<'static> {
        PageStyle {
            root_background: root_bg,
            root_color: "rgb(0, 0, 0)",
            body_background: body_bg,
            samples,
            ..Default::default()
        }
    }

    #[test]
    fn parses_computed_colours() {
        assert_eq!(parse_color("rgb(255, 0, 10)"), Some(Rgba { r: 255.0, g: 0.0, b: 10.0, a: 1.0 }));
        assert_eq!(parse_color("rgba(0, 0, 0, 0)").unwrap().a, 0.0);
        assert_eq!(parse_color("rgb(1 2 3 / 0.5)").unwrap().a, 0.5);
        assert!(parse_color("oklch(0.5 0.1 200)").is_none());
    }

    #[test]
    fn light_page_is_not_dark() {
        let p = page("rgb(255, 255, 255)", "rgba(0, 0, 0, 0)", vec![("rgb(255, 255, 255)", "rgb(17, 17, 17)")]);
        assert!(!is_dark(&p));
    }

    #[test]
    fn dark_page_is_dark() {
        let p = page("rgb(14, 17, 19)", "rgb(14, 17, 19)", vec![("rgb(14, 17, 19)", "rgb(230, 230, 230)"), ("rgba(0, 0, 0, 0)", "rgb(240, 240, 240)")]);
        assert!(is_dark(&p));
    }

    #[test]
    fn one_light_panel_means_not_dark() {
        let p = page("rgb(0, 0, 0)", "rgb(0, 0, 0)", vec![("rgb(0, 0, 0)", "rgb(255, 255, 255)"), ("rgb(250, 250, 250)", "rgb(0, 0, 0)")]);
        assert!(!is_dark(&p));
    }

    #[test]
    fn own_dark_colour_is_not_a_dark_theme() {
        let p = page("rgb(24, 26, 27)", "rgb(24, 26, 27)", vec![("rgb(24, 26, 27)", "rgb(232, 230, 227)")]);
        assert!(!is_dark(&p));
    }

    #[test]
    fn declared_theme_wins() {
        let mut p = page("rgb(255, 255, 255)", "", vec![]);
        p.meta_color_scheme = "only dark";
        assert!(is_dark(&p));
        p.meta_color_scheme = "light";
        p.dark_class = true;
        assert!(!is_dark(&p));
    }

    #[test]
    fn transparent_page_uses_text_colour() {
        let mut p = page("rgba(0, 0, 0, 0)", "", vec![]);
        p.root_color = "rgb(230, 230, 230)";
        assert!(is_dark(&p));
    }

    #[test]
    fn request_round_trip() {
        let p = parse_request("\n0\nnone\nnormal\nrgb(0, 0, 0)\nrgb(255, 255, 255)\n\nrgb(0, 0, 0)\trgb(255, 255, 255)");
        assert_eq!(p.samples.len(), 1);
        assert!(is_dark(&p));
    }
}
