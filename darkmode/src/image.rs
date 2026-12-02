// Background images in Dynamic mode: what to do with each image a rule's
// background-image or list-style-image shows. Ported from Dark Reader:
// src/inject/dynamic-theme/modify-css.ts (getBgImageModifier, getBgImageValue,
// shouldIgnoreImage, isSafeToInvert), image.ts (getFilteredImageURL,
// getSolidColorImageURL), selectors.ts (addFilterSelector, isSelectorWithin),
// index.ts (getInversionStyleValue), src/generators/svg-filter.ts and
// css-filter.ts (getSVGFilterMatrixValue, getCSSFilterValue).
// Copyright (c) 2026 Dark Reader Ltd. MIT License, see LICENSE-darkreader.
//
// The content script fetches and measures each image (it has canvas and the
// network); every decision is made here, from what it measured:
//   large light opaque image  -> removed (the page's dark surface shows instead)
//   small light opaque image  -> one solid colour: that colour, darkened;
//                                otherwise the image, inverted
//   dark transparent image    -> inverted (dark icons on a now-dark page)
//   anything else             -> left as it is
// Images from another origin can't be redrawn (Dark Reader only redraws same-origin
// and data: images); those get a CSS filter on the rule's elements instead,
// where that is safe (one untiled, unstretched image).

use crate::detect::Rgba;
use crate::dynamic::{filter_matrix, multiply, Adjust, Matrix, Painter, Role};

/// What the content script measured (image.ts analyzeImage).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Image {
    pub dark: bool,
    pub light: bool,
    pub transparent: bool,
    pub large: bool,
    pub width: f64,
    pub height: f64,
    /// An SVG sized only by its viewBox.
    pub view_box: bool,
    /// Every pixel opaque and of nearly the same lightness: their average colour.
    pub solid: Option<Rgba>,
    /// Same-origin or data: the image can be redrawn through an SVG filter.
    pub filterable: bool,
    /// The image as a data: URL; empty for large images (Dark Reader drops those).
    pub data_url: String,
}

/// One "I" line of a stylesheet request: url, flags, width, height, solid colour, data URL.
/// Flags: d dark, l light, t transparent, L large, v viewBox, f filterable; "x" alone means
/// the image couldn't be loaded or measured (it is then left as it is).
pub fn parse_line(f: &[&str]) -> Option<(String, Option<Image>)> {
    let url = f.get(1)?.to_string();
    let flags = f.get(2).copied().unwrap_or("x");
    if flags.contains('x') {
        return Some((url, None));
    }
    let num = |i: usize| f.get(i).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
    let solid = f.get(5).and_then(|s| {
        let c: Vec<f64> = s.split(',').filter_map(|x| x.trim().parse().ok()).collect();
        (c.len() == 3).then(|| Rgba { r: c[0], g: c[1], b: c[2], a: 1.0 })
    });
    Some((
        url,
        Some(Image {
            dark: flags.contains('d'),
            light: flags.contains('l'),
            transparent: flags.contains('t'),
            large: flags.contains('L'),
            width: num(3),
            height: num(4),
            view_box: flags.contains('v'),
            solid,
            filterable: flags.contains('f'),
            data_url: f.get(6).unwrap_or(&"").to_string(),
        }),
    ))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Filter {
    Invert,
    Dim,
    None,
}

impl Filter {
    pub fn tag(self) -> &'static str {
        match self {
            Filter::Invert => "invert",
            Filter::Dim => "dim",
            Filter::None => "none",
        }
    }
    fn from_tag(t: &str) -> Option<Filter> {
        match t {
            "invert" => Some(Filter::Invert),
            "dim" => Some(Filter::Dim),
            "none" => Some(Filter::None),
            _ => None,
        }
    }
}

/// What happens to one image: a new url()/none in place of it, and/or a filter on the rule's elements.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Decision {
    pub value: Option<String>,
    pub filter: Option<Filter>,
}

/// getBgImageValue for the dark theme. `safe_to_invert`: the rule neither tiles nor stretches
/// its background (isSafeToInvert), so filtering its elements affects only this image.
pub fn decide(p: &Painter, img: &Image, safe_to_invert: bool) -> Decision {
    let adj = p.adjust();
    let mut d = Decision::default();
    if img.large && img.light && !img.transparent {
        d.value = Some("none".into());
    } else if img.dark && img.transparent && img.width > 2.0 {
        if img.filterable {
            let sepia = Adjust { sepia: (adj.sepia + 10.0).clamp(0.0, 100.0), ..adj };
            d.value = Some(format!("url(\"{}\")", filtered_url(img, &sepia)));
        } else if safe_to_invert {
            d.filter = Some(Filter::Invert);
        }
    } else if img.light && !img.transparent {
        if let Some(solid) = img.solid {
            let colour = p.css(solid, Role::Bg);
            d.value = Some(format!("url(\"{}\")", solid_url(img, &colour)));
        } else if img.filterable {
            d.value = Some(format!("url(\"{}\")", filtered_url(img, &adj)));
        } else if safe_to_invert {
            d.filter = Some(Filter::Invert);
        }
    } else if !img.filterable {
        d.filter = Some(Filter::None);
    }
    d
}

/// Dark Reader's Matrix.invertNHue: invert, then turn the hue back half a circle.
const INVERT_N_HUE: Matrix = [
    [0.333, -0.667, -0.667, 0.0, 1.0],
    [-0.667, 0.333, -0.667, 0.0, 1.0],
    [-0.667, -0.667, 0.333, 0.0, 1.0],
    [0.0, 0.0, 0.0, 1.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 1.0],
];

/// getSVGFilterMatrixValue for the dark theme: the first four rows, three decimals each.
pub fn svg_matrix(adj: &Adjust) -> String {
    let m = multiply(&filter_matrix(adj), &INVERT_N_HUE);
    m[..4]
        .iter()
        .flat_map(|row| row.iter().map(|v| format!("{:.3}", v + 0.0).replace("-0.000", "0.000")))
        .collect::<Vec<_>>()
        .join(" ")
}

fn svg_size(img: &Image) -> String {
    if img.view_box {
        format!("viewBox=\"0 0 {} {}\"", img.width, img.height)
    } else {
        format!("width=\"{}\" height=\"{}\"", img.width, img.height)
    }
}

/// getFilteredImageURL: the image inside an SVG that runs it through the theme's colour matrix.
pub fn filtered_url(img: &Image, adj: &Adjust) -> String {
    let svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" {}>\
<defs><filter id=\"darkreader-image-filter\"><feColorMatrix type=\"matrix\" values=\"{}\" /></filter></defs>\
<image width=\"{}\" height=\"{}\" filter=\"url(#darkreader-image-filter)\" xlink:href=\"{}\" /></svg>",
        svg_size(img),
        svg_matrix(adj),
        img.width,
        img.height,
        escape_xml(&img.data_url)
    );
    format!("data:image/svg+xml;base64,{}", base64(svg.as_bytes()))
}

/// getSolidColorImageURL: an SVG of the image's size filled with one colour.
pub fn solid_url(img: &Image, colour: &str) -> String {
    let svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" {}>\
<rect width=\"100%\" height=\"100%\" fill=\"{}\" /></svg>",
        svg_size(img),
        escape_xml(colour)
    );
    format!("data:image/svg+xml;base64,{}", base64(svg.as_bytes()))
}

fn escape_xml(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '&' => out.push_str("&amp;"),
            '\'' => out.push_str("&apos;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
    out
}

pub fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// shouldIgnoreImage: the site fixes' IGNORE IMAGE ANALYSIS selectors. "*" matches every
/// rule, "^x" a selector starting with x, "x$" one ending with x, anything else the whole selector.
pub fn ignored(selector_text: &str, ignore: &[String]) -> bool {
    if selector_text.is_empty() || ignore.is_empty() {
        return false;
    }
    if ignore.iter().any(|s| s == "*") {
        return true;
    }
    let rule: Vec<&str> = split_selectors(selector_text).into_iter().map(str::trim_start).collect();
    ignore.iter().any(|ig| {
        if let Some(start) = ig.strip_prefix('^') {
            rule.iter().any(|s| s.starts_with(start))
        } else if let Some(end) = ig.strip_suffix('$') {
            rule.iter().any(|s| s.ends_with(end))
        } else {
            rule.iter().any(|s| s == ig)
        }
    })
}

// --- Filters on elements whose image can't be redrawn ------------------------------

/// A selector list's selectors: split at commas outside strings, brackets and parentheses
/// (Dark Reader splits at every comma, which cuts `[title="a,b"]` or `:is(.a, .b)` apart).
pub fn split_selectors(list: &str) -> Vec<&str> {
    let b = list.as_bytes();
    let (mut out, mut start, mut depth, mut quote) = (Vec::new(), 0usize, 0i32, None::<u8>);
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        match quote {
            Some(q) => {
                if c == b'\\' {
                    i += 1;
                } else if c == q {
                    quote = None;
                }
            }
            None => match c {
                b'"' | b'\'' => quote = Some(c),
                b'\\' => i += 1,
                b'(' | b'[' => depth += 1,
                b')' | b']' => depth -= 1,
                b',' if depth == 0 => {
                    out.push(&list[start..i]);
                    start = i + 1;
                }
                _ => {}
            },
        }
        i += 1;
    }
    out.push(&list[start..]);
    out
}

/// isSelectorWithin: `sub` selects only elements `parent` selects (".a.b" within ".a").
fn is_selector_within(sub: &str, parent: &str) -> bool {
    if sub.len() < parent.len() || !sub.starts_with(parent) {
        return false;
    }
    if sub.len() == parent.len() {
        return true;
    }
    let b = sub.as_bytes();
    let mut i = parent.len();
    let c = b[i];
    if matches!(c, b'.' | b':' | b'#' | b'[' | b'>') {
        return true;
    }
    if c != b' ' {
        return false;
    }
    while i < b.len() && b[i] == b' ' {
        i += 1;
    }
    !(i < b.len() && (b[i] == b'+' || b[i] == b'~'))
}

#[derive(Default)]
struct Group {
    media: String,
    invert: Vec<String>,
    dim: Vec<String>,
    none: Vec<String>,
}

/// addFilterSelector: each selector of the list once, without ones another already covers.
fn add_selectors(list: &mut Vec<String>, selector: &str) {
    for part in split_selectors(selector) {
        let s = part.trim();
        if s.is_empty() || list.iter().any(|e| e == s) || list.iter().any(|e| is_selector_within(s, e)) {
            continue;
        }
        list.retain(|e| !is_selector_within(e, s));
        list.push(s.to_string());
    }
}

/// getCSSFilterValue for the dark theme.
fn css_filter(adj: &Adjust) -> String {
    let mut f = vec!["invert(100%) hue-rotate(180deg)".to_string()];
    if adj.brightness != 100.0 {
        f.push(format!("brightness({}%)", adj.brightness));
    }
    if adj.contrast != 100.0 {
        f.push(format!("contrast({}%)", adj.contrast));
    }
    if adj.grayscale != 0.0 {
        f.push(format!("grayscale({}%)", adj.grayscale));
    }
    if adj.sepia != 0.0 {
        f.push(format!("sepia({}%)", adj.sepia));
    }
    f.join(" ")
}

/// The filter Dark Reader gives inverted elements (site fixes' INVERT and dark icons).
pub fn invert_filter(adj: &Adjust) -> String {
    css_filter(&Adjust { contrast: (adj.contrast - 10.0).clamp(0.0, 100.0), ..*adj })
}

/// getInversionStyleValue. Request: theme line, then
///   "C\t<selector>"                     a site fix's INVERT selector
///   "F\t<invert|dim|none>\t<media>\t<selectors>"  an element filter an image asked for
pub fn filter_css(request: &str) -> String {
    let mut lines = request.split('\n');
    let p = crate::dynamic::painter_from(lines.next().unwrap_or(""));
    let adj = p.adjust();
    let mut config: Vec<String> = Vec::new();
    let mut groups: Vec<Group> = vec![Group::default()];
    for line in lines {
        let f: Vec<&str> = line.split('\t').collect();
        match (f[0], f.len()) {
            ("C", 2..) if !f[1].trim().is_empty() => config.push(f[1].trim().to_string()),
            ("F", 4..) => {
                let Some(kind) = Filter::from_tag(f[1]) else { continue };
                let g = match groups.iter().position(|g| g.media == f[2]) {
                    Some(i) => &mut groups[i],
                    None => {
                        groups.push(Group { media: f[2].to_string(), ..Group::default() });
                        groups.last_mut().expect("just pushed")
                    }
                };
                let list = match kind {
                    Filter::Invert => &mut g.invert,
                    Filter::Dim => &mut g.dim,
                    Filter::None => &mut g.none,
                };
                add_selectors(list, f[3]);
            }
            _ => {}
        }
    }
    let invert = invert_filter(&adj);
    let rule = |sel: &[String], filter: &str| format!("{} {{\n    filter: {filter} !important;\n}}", sel.join(", "));
    let children = |sel: &[String]| sel.iter().map(|s| format!("{s} > *")).collect::<Vec<_>>().join(", ");
    let mut out = Vec::new();
    for g in &groups {
        let mut group: Vec<String> = Vec::new();
        let configs: &[String] = if g.media.is_empty() { &config } else { &[] };
        if !configs.is_empty() || !g.invert.is_empty() {
            let all: Vec<String> = configs.iter().chain(&g.invert).cloned().collect();
            group.push(rule(&all, &invert));
            if !g.invert.is_empty() {
                // The element's text and children are inverted back.
                group.push(format!(
                    "{} {{\n    color: black !important;\n}}\n{} {{\n    filter: invert(100%) hue-rotate(180deg) !important;\n}}",
                    g.invert.join(", "),
                    children(&g.invert)
                ));
            }
            if !g.none.is_empty() {
                group.push(format!(
                    "{} {{\n    filter: none !important;\n    color: var(--darkreader-neutral-text) !important;\n}}\n{} {{\n    filter: none !important;\n}}",
                    g.none.join(", "),
                    children(&g.none)
                ));
                let nested: Vec<String> =
                    g.none.iter().flat_map(|parent| g.invert.iter().map(move |child| format!("{parent} > {child}"))).collect();
                if !nested.is_empty() {
                    group.push(rule(&nested, &invert));
                }
            }
        }
        if !g.dim.is_empty() {
            let dim = css_filter(&Adjust {
                brightness: (adj.brightness - 10.0).clamp(5.0, 200.0),
                sepia: (adj.sepia + 10.0).clamp(0.0, 100.0),
                ..adj
            });
            group.push(rule(&g.dim, &dim));
        }
        if group.is_empty() {
            continue;
        }
        if g.media.is_empty() {
            out.extend(group);
        } else {
            out.push(format!("@media {} {{\n{}\n}}", g.media, group.join("\n")));
        }
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn img(flags: &str, w: f64) -> Image {
        let line = format!("I\thttps://a.test/x.png\t{flags}\t{w}\t{w}\t\tdata:image/png;base64,AAAA");
        parse_line(&line.split('\t').collect::<Vec<_>>()).unwrap().1.unwrap()
    }
    fn p() -> Painter {
        Painter::new(Adjust::default())
    }
    fn svg_of(value: &str) -> String {
        let b64 = value.trim_start_matches("url(\"data:image/svg+xml;base64,").trim_end_matches("\")");
        decode64(b64)
    }
    fn decode64(s: &str) -> String {
        const T: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut bits = 0u32;
        let mut n = 0;
        let mut out = Vec::new();
        for c in s.chars().filter(|&c| c != '=') {
            bits = bits << 6 | T.find(c).unwrap() as u32;
            n += 6;
            if n >= 8 {
                n -= 8;
                out.push((bits >> n & 255) as u8);
            }
        }
        String::from_utf8(out).unwrap()
    }

    #[test]
    fn base64_matches_btoa() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"<svg/>"), "PHN2Zy8+");
    }

    #[test]
    fn parses_measurements() {
        let line = "I\thttps://a.test/i.svg\tdtvf\t24\t16\t\tdata:x";
        let (url, i) = parse_line(&line.split('\t').collect::<Vec<_>>()).unwrap();
        let i = i.unwrap();
        assert_eq!(url, "https://a.test/i.svg");
        assert!(i.dark && i.transparent && i.view_box && i.filterable && !i.light && !i.large);
        assert_eq!((i.width, i.height), (24.0, 16.0));
        let failed = parse_line(&["I", "https://a.test/y.png", "x"]).unwrap();
        assert_eq!(failed.1, None);
        let solid = parse_line(&["I", "u", "lf", "4", "4", "250,250,250", ""]).unwrap().1.unwrap();
        assert_eq!(solid.solid, Some(Rgba { r: 250.0, g: 250.0, b: 250.0, a: 1.0 }));
    }

    #[test]
    fn large_light_opaque_images_are_removed() {
        let d = decide(&p(), &img("lLf", 1000.0), true);
        assert_eq!(d, Decision { value: Some("none".into()), filter: None });
        // Cross-origin too: nothing to redraw.
        assert_eq!(decide(&p(), &img("lL", 1000.0), true).value.as_deref(), Some("none"));
    }

    #[test]
    fn dark_transparent_icons_are_inverted() {
        let d = decide(&p(), &img("dtf", 24.0), true);
        let svg = svg_of(d.value.as_deref().unwrap());
        assert!(svg.contains("width=\"24\" height=\"24\""), "{svg}");
        assert!(svg.contains("xlink:href=\"data:image/png;base64,AAAA\""));
        // sepia +10 on top of the inversion.
        assert!(svg.contains(&format!("values=\"{}\"", svg_matrix(&Adjust { sepia: 10.0, ..Adjust::default() }))));
        // Not redrawable: the elements are inverted instead, when that is safe.
        assert_eq!(decide(&p(), &img("dt", 24.0), true).filter, Some(Filter::Invert));
        assert_eq!(decide(&p(), &img("dt", 24.0), false), Decision::default());
        // A 1-2px wide image is a spacer or a line, not an icon.
        assert_eq!(decide(&p(), &img("dtf", 2.0), true), Decision::default());
    }

    #[test]
    fn small_light_images_are_inverted_or_filled() {
        let d = decide(&p(), &img("lf", 100.0), true);
        assert!(svg_of(d.value.as_deref().unwrap()).contains(&svg_matrix(&Adjust::default())));
        let mut solid = img("lf", 100.0);
        solid.solid = Some(Rgba { r: 255.0, g: 255.0, b: 255.0, a: 1.0 });
        let svg = svg_of(decide(&p(), &solid, true).value.as_deref().unwrap());
        assert!(svg.contains("<rect width=\"100%\" height=\"100%\" fill=\"#181a1b\" />"), "{svg}");
        assert_eq!(decide(&p(), &img("l", 100.0), true).filter, Some(Filter::Invert));
    }

    #[test]
    fn other_images_are_left_alone() {
        assert_eq!(decide(&p(), &img("df", 300.0), true), Decision::default());
        assert_eq!(decide(&p(), &img("lt", 300.0), true).filter, Some(Filter::None));
    }

    #[test]
    fn matrix_inverts() {
        // Default theme: plain invert-and-rotate-hue (Dark Reader prints this exact string).
        assert_eq!(
            svg_matrix(&Adjust::default()),
            "0.333 -0.667 -0.667 0.000 1.000 -0.667 0.333 -0.667 0.000 1.000 -0.667 -0.667 0.333 0.000 1.000 0.000 0.000 0.000 1.000 0.000"
        );
    }

    #[test]
    fn view_box_svgs_keep_their_view_box() {
        let mut i = img("dtfv", 16.0);
        i.data_url = "data:image/svg+xml;base64,PHN2Zy8+".into();
        let svg = svg_of(decide(&p(), &i, true).value.as_deref().unwrap());
        assert!(svg.contains("viewBox=\"0 0 16 16\""));
    }

    #[test]
    fn data_urls_are_escaped_inside_the_svg() {
        let mut i = img("dtf", 16.0);
        i.data_url = "data:image/svg+xml,<svg a='1'/>".into();
        let svg = svg_of(decide(&p(), &i, true).value.as_deref().unwrap());
        assert!(svg.contains("xlink:href=\"data:image/svg+xml,&lt;svg a=&apos;1&apos;/&gt;\""), "{svg}");
    }

    #[test]
    fn ignore_image_analysis_selectors() {
        let ig = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(ignored(".a, .logo", &ig(&[".logo"])));
        assert!(!ignored(".a .logo", &ig(&[".logo"])));
        assert!(ignored(".x", &ig(&["*"])));
        assert!(ignored(".header .icon", &ig(&["^.header"])));
        assert!(ignored(".header .icon", &ig(&[".icon$"])));
        assert!(!ignored("", &ig(&["*"])));
    }

    #[test]
    fn selector_lists_split_only_between_selectors() {
        assert_eq!(split_selectors(".a, .b"), vec![".a", " .b"]);
        assert_eq!(split_selectors("[title=\"a,b\"], :is(.c, .d) > e"), vec!["[title=\"a,b\"]", " :is(.c, .d) > e"]);
        assert_eq!(split_selectors(".x\\,y, .z"), vec![".x\\,y", " .z"]);
        let css = filter_css("100 100 0 0\nF\tinvert\t\t[title=\"a,b\"], :is(.c, .d)");
        assert!(css.starts_with("[title=\"a,b\"], :is(.c, .d) {"), "{css}");
    }

    #[test]
    fn selectors_within() {
        assert!(is_selector_within(".a.b", ".a"));
        assert!(is_selector_within(".a > .b", ".a"));
        assert!(is_selector_within(".a .b", ".a"));
        assert!(!is_selector_within(".a + .b", ".a"));
        assert!(!is_selector_within(".ab", ".a"));
        assert!(is_selector_within(".a", ".a"));
    }

    #[test]
    fn filter_style() {
        let css = filter_css("100 100 0 0\nC\t.logo\nF\tinvert\t\t.icon, .icon.big\nF\tnone\t\t.photo\nF\tinvert\t(max-width: 600px)\t.m");
        assert_eq!(
            css,
            ".logo, .icon {\n    filter: invert(100%) hue-rotate(180deg) contrast(90%) !important;\n}\n\
.icon {\n    color: black !important;\n}\n.icon > * {\n    filter: invert(100%) hue-rotate(180deg) !important;\n}\n\
.photo {\n    filter: none !important;\n    color: var(--darkreader-neutral-text) !important;\n}\n.photo > * {\n    filter: none !important;\n}\n\
.photo > .icon {\n    filter: invert(100%) hue-rotate(180deg) contrast(90%) !important;\n}\n\
@media (max-width: 600px) {\n.m {\n    filter: invert(100%) hue-rotate(180deg) contrast(90%) !important;\n}\n.m {\n    color: black !important;\n}\n.m > * {\n    filter: invert(100%) hue-rotate(180deg) !important;\n}\n}"
        );
        assert_eq!(filter_css("100 100 0 0"), "");
        // A "none" alone (no inversion in its media) adds nothing, as in Dark Reader.
        assert_eq!(filter_css("100 100 0 0\nF\tnone\t\t.photo"), "");
    }
}
