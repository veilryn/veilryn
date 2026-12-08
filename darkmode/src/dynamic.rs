// Dynamic mode: instead of inverting the whole page (filter mode), every
// colour in the page's CSS is replaced by a dark-theme counterpart chosen by
// its role (background, text or border), so photos, brand colours, icons and
// gradients keep their character.
//
// The colour transforms follow Dark Reader's dynamic theme:
// src/inject/dynamic-theme/modify-colors.ts (background/foreground/border
// lightness mapping, neutral colours taking the theme's hue) and
// src/generators/utils/matrix.ts (brightness/contrast/grayscale/sepia), and
// the CSS handling follows modify-css.ts and variables.ts (which properties
// carry colours, CSS variables rewritten per role). Copyright (c) 2026 Dark
// Reader Ltd. MIT License, see LICENSE-darkreader.
//
// The content script walks the CSSOM and sends the declarations here; this
// module decides every colour and writes the override stylesheet.

use crate::color::{self, Hsla};
use crate::detect::Rgba;
use crate::image;
use std::cell::RefCell;
use std::collections::HashMap;

// Dark Reader's default dark-scheme colours.
const BG_POLE: Rgba = Rgba { r: 24.0, g: 26.0, b: 27.0, a: 1.0 }; // #181a1b
const FG_POLE: Rgba = Rgba { r: 232.0, g: 230.0, b: 227.0, a: 1.0 }; // #e8e6e3
const MAX_BG_LIGHTNESS: f64 = 0.4;
const MIN_FG_LIGHTNESS: f64 = 0.55;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Role {
    Bg,
    Text,
    Border,
}

impl Role {
    fn tag(self) -> &'static str {
        match self {
            Role::Bg => "bg",
            Role::Text => "text",
            Role::Border => "border",
        }
    }
    const ALL: [Role; 3] = [Role::Bg, Role::Text, Role::Border];
}

/// Brightness, contrast, grayscale, sepia in percent (Veilryn's dark mode settings).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Adjust {
    pub brightness: f64,
    pub contrast: f64,
    pub grayscale: f64,
    pub sepia: f64,
}

impl Default for Adjust {
    fn default() -> Self {
        Adjust { brightness: 100.0, contrast: 100.0, grayscale: 0.0, sepia: 0.0 }
    }
}

fn scale(x: f64, in_lo: f64, in_hi: f64, out_lo: f64, out_hi: f64) -> f64 {
    (x - in_lo) * (out_hi - out_lo) / (in_hi - in_lo) + out_lo
}

fn bg_hsl(c: Hsla, pole: Hsla) -> Hsla {
    let Hsla { h, s, l, a } = c;
    let is_blue = h > 200.0 && h < 280.0;
    let neutral = s < 0.12 || (l > 0.8 && is_blue);
    if l < 0.5 {
        let lx = scale(l, 0.0, 0.5, 0.0, MAX_BG_LIGHTNESS);
        return if neutral { Hsla { h: pole.h, s: pole.s, l: lx, a } } else { Hsla { h, s, l: lx, a } };
    }
    let mut lx = scale(l, 0.5, 1.0, MAX_BG_LIGHTNESS, pole.l);
    if neutral {
        return Hsla { h: pole.h, s: pole.s, l: lx, a };
    }
    // Light yellows and greens darken into muddy olive; shift them away.
    let mut hx = h;
    if h > 60.0 && h < 180.0 {
        hx = if h > 120.0 { scale(h, 120.0, 180.0, 135.0, 180.0) } else { scale(h, 60.0, 120.0, 60.0, 105.0) };
    }
    if hx > 40.0 && hx < 80.0 {
        lx *= 0.75;
    }
    Hsla { h: hx, s, l: lx, a }
}

fn fg_hsl(c: Hsla, pole: Hsla) -> Hsla {
    let Hsla { h, s, l, a } = c;
    let neutral = l < 0.2 || s < 0.24;
    let is_blue = !neutral && h > 205.0 && h < 245.0;
    // Pure blue links are hard to read on dark grey: pull them towards sky blue.
    let blue_hue = |h: f64| scale(h, 205.0, 245.0, 205.0, 220.0);
    if l > 0.5 {
        let lx = scale(l, 0.5, 1.0, MIN_FG_LIGHTNESS, pole.l);
        if neutral {
            return Hsla { h: pole.h, s: pole.s, l: lx, a };
        }
        return Hsla { h: if is_blue { blue_hue(h) } else { h }, s, l: lx, a };
    }
    if neutral {
        return Hsla { h: pole.h, s: pole.s, l: scale(l, 0.0, 0.5, pole.l, MIN_FG_LIGHTNESS), a };
    }
    if is_blue {
        return Hsla { h: blue_hue(h), s, l: scale(l, 0.0, 0.5, pole.l, (MIN_FG_LIGHTNESS + 0.05).min(1.0)), a };
    }
    Hsla { h, s, l: scale(l, 0.0, 0.5, pole.l, MIN_FG_LIGHTNESS), a }
}

fn border_hsl(c: Hsla, fg_pole: Hsla, bg_pole: Hsla) -> Hsla {
    let Hsla { h, s, l, a } = c;
    let neutral = l < 0.2 || s < 0.24;
    let (hx, sx) = match (neutral, l < 0.5) {
        (true, true) => (fg_pole.h, fg_pole.s),
        (true, false) => (bg_pole.h, bg_pole.s),
        _ => (h, s),
    };
    Hsla { h: hx, s: sx, l: scale(l, 0.0, 1.0, 0.5, 0.2), a }
}

// --- brightness / contrast / grayscale / sepia as one 5x5 colour matrix -----

pub(crate) type Matrix = [[f64; 5]; 5];

fn identity() -> Matrix {
    let mut m = [[0.0; 5]; 5];
    for (i, row) in m.iter_mut().enumerate() {
        row[i] = 1.0;
    }
    m
}

pub(crate) fn multiply(a: &Matrix, b: &Matrix) -> Matrix {
    let mut m = [[0.0; 5]; 5];
    for i in 0..5 {
        for j in 0..5 {
            m[i][j] = (0..5).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    m
}

pub(crate) fn filter_matrix(adj: &Adjust) -> Matrix {
    let mut m = identity();
    if adj.sepia != 0.0 {
        let v = adj.sepia / 100.0;
        let s = [
            [0.393 + 0.607 * (1.0 - v), 0.769 - 0.769 * (1.0 - v), 0.189 - 0.189 * (1.0 - v), 0.0, 0.0],
            [0.349 - 0.349 * (1.0 - v), 0.686 + 0.314 * (1.0 - v), 0.168 - 0.168 * (1.0 - v), 0.0, 0.0],
            [0.272 - 0.272 * (1.0 - v), 0.534 - 0.534 * (1.0 - v), 0.131 + 0.869 * (1.0 - v), 0.0, 0.0],
            [0.0, 0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 0.0, 1.0],
        ];
        m = multiply(&m, &s);
    }
    if adj.grayscale != 0.0 {
        let v = adj.grayscale / 100.0;
        let g = [
            [0.2126 + 0.7874 * (1.0 - v), 0.7152 - 0.7152 * (1.0 - v), 0.0722 - 0.0722 * (1.0 - v), 0.0, 0.0],
            [0.2126 - 0.2126 * (1.0 - v), 0.7152 + 0.2848 * (1.0 - v), 0.0722 - 0.0722 * (1.0 - v), 0.0, 0.0],
            [0.2126 - 0.2126 * (1.0 - v), 0.7152 - 0.7152 * (1.0 - v), 0.0722 + 0.9278 * (1.0 - v), 0.0, 0.0],
            [0.0, 0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 0.0, 1.0],
        ];
        m = multiply(&m, &g);
    }
    if adj.contrast != 100.0 {
        let v = adj.contrast / 100.0;
        let t = (1.0 - v) / 2.0;
        let c = [
            [v, 0.0, 0.0, 0.0, t],
            [0.0, v, 0.0, 0.0, t],
            [0.0, 0.0, v, 0.0, t],
            [0.0, 0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 0.0, 1.0],
        ];
        m = multiply(&m, &c);
    }
    if adj.brightness != 100.0 {
        let v = adj.brightness / 100.0;
        let b = [
            [v, 0.0, 0.0, 0.0, 0.0],
            [0.0, v, 0.0, 0.0, 0.0],
            [0.0, 0.0, v, 0.0, 0.0],
            [0.0, 0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 0.0, 1.0],
        ];
        m = multiply(&m, &b);
    }
    m
}

/// Colour decisions for one theme, with a cache: pages repeat the same few
/// colours thousands of times.
pub struct Painter {
    adjust: Adjust,
    matrix: Option<Matrix>,
    bg_pole: Hsla,
    fg_pole: Hsla,
    cache: RefCell<HashMap<(Role, [u64; 4]), String>>,
}

impl Painter {
    pub fn new(adjust: Adjust) -> Self {
        let matrix = (adjust != Adjust::default()).then(|| filter_matrix(&adjust));
        Painter {
            adjust,
            matrix,
            bg_pole: color::rgb_to_hsl(BG_POLE),
            fg_pole: color::rgb_to_hsl(FG_POLE),
            cache: RefCell::new(HashMap::new()),
        }
    }

    pub fn rgba(&self, c: Rgba, role: Role) -> Rgba {
        let hsl = color::rgb_to_hsl(c);
        let out = match role {
            Role::Bg => bg_hsl(hsl, self.bg_pole),
            Role::Text => fg_hsl(hsl, self.fg_pole),
            Role::Border => border_hsl(hsl, self.fg_pole, self.bg_pole),
        };
        let mut rgb = color::hsl_to_rgb(out);
        if let Some(m) = &self.matrix {
            let v = [rgb.r / 255.0, rgb.g / 255.0, rgb.b / 255.0, 1.0, 1.0];
            let ch = |i: usize| ((0..5).map(|k| m[i][k] * v[k]).sum::<f64>().clamp(0.0, 1.0) * 255.0).round();
            rgb = Rgba { r: ch(0), g: ch(1), b: ch(2), a: rgb.a };
        }
        rgb
    }

    pub fn css(&self, c: Rgba, role: Role) -> String {
        let key = (role, [c.r.to_bits(), c.g.to_bits(), c.b.to_bits(), c.a.to_bits()]);
        if let Some(v) = self.cache.borrow().get(&key) {
            return v.clone();
        }
        let v = color::to_css(self.rgba(c, role));
        self.cache.borrow_mut().insert(key, v.clone());
        v
    }

    pub fn adjust(&self) -> Adjust {
        self.adjust
    }
}

// --- Rewriting CSS values ----------------------------------------------------

/// Name of the per-role copy of a page variable: --x -> --vr-bg--x.
/// `kind` is "" for whole colours, "-rgb" / "-hsl" for colour-component
/// variables used as rgb(var(--x)) / hsl(var(--x)).
fn variant(role: Role, kind: &str, name: &str) -> String {
    format!("--vr-{}{}{}", role.tag(), kind, name)
}

/// Index just past the `)` matching the `(` at `open`, skipping strings.
fn close_paren(s: &str, open: usize) -> Option<usize> {
    let b = s.as_bytes();
    let mut depth = 0usize;
    let mut i = open;
    let mut quote: Option<u8> = None;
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
                b'(' => depth += 1,
                b')' => {
                    depth -= 1;
                    if depth == 0 {
                        return Some(i + 1);
                    }
                }
                _ => {}
            },
        }
        i += 1;
    }
    None
}

/// Splits at top-level commas.
fn split_top(s: &str) -> Vec<&str> {
    let b = s.as_bytes();
    let mut out = Vec::new();
    let (mut depth, mut start) = (0i32, 0usize);
    for (i, &c) in b.iter().enumerate() {
        match c {
            b'(' => depth += 1,
            b')' => depth -= 1,
            b',' if depth == 0 => {
                out.push(&s[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    out.push(&s[start..]);
    out
}

fn is_ident_char(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'-' || c == b'_' || c >= 0x80
}

pub struct Rewrite {
    pub text: String,
    pub changed: bool,
}

impl Painter {
    /// Replaces every colour in a CSS value with its dark counterpart for
    /// `role`, and every var(--x) with the per-role copy of --x (falling back
    /// to --x itself where the copy doesn't exist, e.g. --x isn't a colour).
    pub fn rewrite(&self, value: &str, role: Role) -> Rewrite {
        let mut out = String::with_capacity(value.len() + 16);
        let mut changed = false;
        let b = value.as_bytes();
        let mut i = 0;
        while i < b.len() {
            let c = b[i];
            if c == b'"' || c == b'\'' {
                let mut j = i + 1;
                while j < b.len() && b[j] != c {
                    j += if b[j] == b'\\' { 2 } else { 1 };
                }
                let end = (j + 1).min(b.len());
                out.push_str(&value[i..end]);
                i = end;
            } else if c == b'#' {
                let mut j = i + 1;
                while j < b.len() && b[j].is_ascii_hexdigit() {
                    j += 1;
                }
                let boundary = j == b.len() || !is_ident_char(b[j]);
                match color::parse(&value[i..j]).filter(|_| boundary) {
                    Some(rgb) => {
                        out.push_str(&self.css(rgb, role));
                        changed = true;
                    }
                    None => out.push_str(&value[i..j]),
                }
                i = j.max(i + 1);
            } else if c.is_ascii_alphabetic() || c == b'-' || c == b'_' {
                let mut j = i;
                while j < b.len() && is_ident_char(b[j]) {
                    j += 1;
                }
                let ident = &value[i..j];
                if j < b.len() && b[j] == b'(' {
                    let Some(end) = close_paren(value, j) else {
                        out.push_str(&value[i..]);
                        break;
                    };
                    let inner = &value[j + 1..end - 1];
                    let r = self.function(ident, inner, &value[i..end], role);
                    out.push_str(&r.text);
                    changed |= r.changed;
                    i = end;
                } else {
                    match (ident.starts_with('-'), color::named(ident)) {
                        (false, Some(rgb)) => {
                            out.push_str(&self.css(rgb, role));
                            changed = true;
                        }
                        _ => out.push_str(ident),
                    }
                    i = j;
                }
            } else {
                // Copy one whole UTF-8 character.
                let len = value[i..].chars().next().map_or(1, char::len_utf8);
                out.push_str(&value[i..i + len]);
                i += len;
            }
        }
        Rewrite { text: out, changed }
    }

    fn function(&self, name: &str, inner: &str, whole: &str, role: Role) -> Rewrite {
        let lower = name.to_ascii_lowercase();
        match lower.as_str() {
            "var" => self.var(inner, role, ""),
            "url" | "lab" | "lch" | "hwb" | "env" | "attr" => Rewrite { text: whole.to_string(), changed: false },
            "rgb" | "rgba" | "hsl" | "hsla" if inner.contains("var(") => self.constructed(&lower, inner, whole, role),
            "rgb" | "rgba" | "hsl" | "hsla" | "oklab" | "oklch" | "color" if !inner.contains("var(") => {
                match color::parse(whole) {
                    Some(rgb) => Rewrite { text: self.css(rgb, role), changed: true },
                    None => Rewrite { text: whole.to_string(), changed: false },
                }
            }
            _ => {
                let r = self.rewrite(inner, role);
                Rewrite { text: format!("{name}({})", r.text), changed: r.changed }
            }
        }
    }

    /// var(--x[, fallback]) -> var(--vr-<role><kind>--x, var(--x[, fallback']))
    fn var(&self, inner: &str, role: Role, kind: &str) -> Rewrite {
        let parts = split_top(inner);
        let name = parts[0].trim();
        if !name.starts_with("--") {
            return Rewrite { text: format!("var({inner})"), changed: false };
        }
        let fallback = (parts.len() > 1).then(|| {
            let fb = &inner[parts[0].len() + 1..];
            if kind.is_empty() {
                return self.rewrite(fb, role).text;
            }
            // Channel copies (-rgb/-hsl): a fallback that is itself a variable chains to its copy too.
            let t = fb.trim();
            if t.starts_with("var(") && close_paren(t, 3) == Some(t.len()) {
                let lead = &fb[..fb.len() - fb.trim_start().len()];
                format!("{lead}{}", self.var(&t[4..t.len() - 1], role, kind).text)
            } else {
                fb.to_string()
            }
        });
        let original = match fallback {
            Some(fb) => format!("var({name},{fb})"),
            None => format!("var({name})"),
        };
        Rewrite { text: format!("var({}, {original})", variant(role, kind, name)), changed: true }
    }

    /// rgb()/hsl() built from variables: Tailwind's rgb(255 255 255 / var(--tw-bg-opacity)),
    /// shadcn's hsl(var(--background)), Bootstrap's rgba(var(--bs-body-color-rgb), .5).
    fn constructed(&self, name: &str, inner: &str, whole: &str, role: Role) -> Rewrite {
        let t = inner.trim();
        let kind = if name.starts_with("rgb") { "-rgb" } else { "-hsl" };
        // The colour channels are one variable: swap it for its per-role copy.
        if t.starts_with("var(") {
            if let Some(end) = close_paren(t, 3) {
                let r = self.var(&t[4..end - 1], role, kind);
                return Rewrite { text: format!("{name}({}{})", r.text, &t[end..]), changed: true };
            }
        }
        // Literal channels, variable alpha: modify the channels, keep the alpha.
        let (channels, alpha) = match t.find('/') {
            Some(p) => (&t[..p], Some(t[p + 1..].trim())),
            None => {
                let parts = split_top(t);
                if parts.len() == 4 {
                    let cut = parts[0].len() + parts[1].len() + parts[2].len() + 2;
                    (&t[..cut], Some(parts[3].trim()))
                } else {
                    (t, None)
                }
            }
        };
        if !channels.contains("var(") {
            if let (Some(rgb), Some(alpha)) = (color::parse(&format!("{name}({channels})")), alpha) {
                let m = self.rgba(Rgba { a: 1.0, ..rgb }, role);
                return Rewrite {
                    text: format!("rgb({} {} {} / {alpha})", m.r as u8, m.g as u8, m.b as u8),
                    changed: true,
                };
            }
        }
        let _ = whole;
        let r = self.rewrite(inner, role);
        Rewrite { text: format!("{name}({})", r.text), changed: r.changed }
    }
}

// --- Which properties carry colours, and in which role ----------------------

const SHORTHANDS: &[&str] = &[
    "background", "border", "border-top", "border-right", "border-bottom", "border-left",
    "border-block", "border-inline", "border-block-start", "border-block-end", "border-inline-start",
    "border-inline-end", "border-color", "outline", "text-decoration", "column-rule",
];

/// Properties with "color" in the name that aren't colours.
const NOT_COLORS: &[&str] = &[
    "color-scheme", "color-interpolation", "color-interpolation-filters", "color-rendering",
    "forced-color-adjust", "print-color-adjust", "-webkit-print-color-adjust", "color-adjust",
];

pub fn role_for(prop: &str, has_mask: bool) -> Option<Role> {
    if NOT_COLORS.contains(&prop) {
        return None;
    }
    let colorish = prop.ends_with("color")
        || SHORTHANDS.contains(&prop)
        || matches!(prop, "background-image" | "box-shadow" | "text-shadow" | "fill" | "stroke");
    if !colorish {
        return None;
    }
    Some(if prop.contains("background") {
        // An icon drawn with mask-image shows its background colour as the
        // icon itself: it's text-like, not a surface.
        if has_mask { Role::Text } else { Role::Bg }
    } else if prop.contains("shadow") {
        Role::Bg
    } else if prop.contains("border") || prop.contains("outline") {
        Role::Border
    } else {
        Role::Text
    })
}

const KEEP: &[&str] = &[
    "inherit", "initial", "unset", "revert", "revert-layer", "transparent", "currentcolor", "none", "auto",
];

/// Overrides for one declaration (zero, one, or for variables several).
pub fn declaration(p: &Painter, prop: &str, value: &str, has_mask: bool) -> Vec<(String, String)> {
    declaration_in(p, prop, value, &RuleCtx { mask: has_mask, ..RuleCtx::default() }, &mut Ctx::default())
}

/// The rule a declaration belongs to, as far as images need it.
#[derive(Default)]
pub struct RuleCtx<'a> {
    pub selector: &'a str,
    /// Enclosing @media conditions, joined with " and " (getRuleMediaText).
    pub media: String,
    pub mask: bool,
    /// Its background tiles or stretches (isSafeToInvert is false): no filters on its elements.
    pub unsafe_to_invert: bool,
    /// An inline style: Dark Reader filters no elements for those.
    pub inline: bool,
}

/// State shared by one stylesheet request: the images the content script has measured, and
/// what the answer asks of it.
#[derive(Default)]
pub struct Ctx {
    /// Absolute URL -> measurements; None: couldn't be measured.
    pub images: HashMap<String, Option<image::Image>>,
    /// IGNORE IMAGE ANALYSIS selectors of the page's site fixes.
    pub ignore_images: Vec<String>,
    /// Images to measure: (url, the rule's selector).
    pub needs: Vec<(String, String)>,
    /// Filters on elements: (kind, media, selector).
    pub filters: Vec<(image::Filter, String, String)>,
}

const IMAGE_PROPS: &[&str] = &["background-image", "list-style-image"];

/// Splits a value into text and url("...") parts. The content script hands every url() over
/// as an absolute URL in double quotes with no quote, backslash or line break inside; anything
/// else is refused (None).
fn url_parts(v: &str) -> Option<Vec<(bool, &str)>> {
    let lower = v.to_ascii_lowercase();
    let mut parts = Vec::new();
    let mut i = 0;
    while let Some(off) = lower[i..].find("url(") {
        let start = i + off;
        if start > 0 && is_ident_char(lower.as_bytes()[start - 1]) {
            return None; // some-url(...): not ours to read
        }
        let rest = &v[start + 4..];
        let body = rest.trim_start();
        let body = body.strip_prefix('"')?;
        let end = body.find('"')?;
        let url = &body[..end];
        let after = body[end + 1..].trim_start();
        let after = after.strip_prefix(')')?;
        if url.contains(['\\', '\n', '\r']) {
            return None;
        }
        parts.push((false, &v[i..start]));
        parts.push((true, url));
        i = v.len() - after.len();
    }
    parts.push((false, &v[i..]));
    Some(parts)
}

/// background-image / list-style-image with images: each image decided from its measurements
/// (image.rs), gradients beside it adapted like any background. While an image hasn't been
/// measured the page's own value stays (nothing is written), as Dark Reader writes an image
/// declaration only once it is ready.
fn image_declaration(p: &Painter, prop: &str, v: &str, rule: &RuleCtx, ctx: &mut Ctx) -> Vec<(String, String)> {
    let lower = v.to_ascii_lowercase();
    if lower.contains("var(") || lower.contains("image-set(") || lower.contains("element(") || lower.contains("cross-fade(") {
        return vec![];
    }
    let Some(parts) = url_parts(v) else { return vec![] };
    if parts.iter().any(|(is_url, text)| !is_url && text.contains(['{', '}', ';', '<', '\\', '"', '\''])) {
        return vec![];
    }
    let quoted = |u: &str| format!("url(\"{u}\")");
    if image::ignored(rule.selector, &ctx.ignore_images) {
        let text: String = parts.iter().map(|&(is_url, t)| if is_url { quoted(t) } else { t.to_string() }).collect();
        return vec![(prop.into(), text)];
    }
    let mut out = String::with_capacity(v.len());
    let mut missing = false;
    for &(is_url, text) in &parts {
        if !is_url {
            out.push_str(&p.rewrite(text, Role::Bg).text);
            continue;
        }
        if text.is_empty() {
            out.push_str("url('')");
            continue;
        }
        match ctx.images.get(text) {
            None => {
                missing = true;
                if !ctx.needs.iter().any(|(u, s)| u == text && s == rule.selector) {
                    ctx.needs.push((text.to_string(), rule.selector.to_string()));
                }
            }
            Some(None) => out.push_str(&quoted(text)),
            Some(Some(img)) => {
                let d = image::decide(p, img, !rule.unsafe_to_invert);
                out.push_str(&d.value.unwrap_or_else(|| quoted(text)));
                if let Some(kind) = d.filter {
                    if !rule.inline && !rule.selector.is_empty() && !rule.selector.contains('&') {
                        ctx.filters.push((kind, rule.media.clone(), rule.selector.to_string()));
                    }
                }
            }
        }
    }
    if missing {
        return vec![];
    }
    // A value the browser computed for a shorthand can end in ", initial" (Dark Reader strips it).
    let out = out.strip_suffix(", initial").map(str::to_string).unwrap_or(out);
    vec![(prop.into(), out)]
}

fn declaration_in(p: &Painter, prop: &str, value: &str, rule: &RuleCtx, ctx: &mut Ctx) -> Vec<(String, String)> {
    let v = value.trim();
    // Dark Reader treats only literal colours of a mask icon as text (getColorModifier); a var()
    // takes its background copy, which its site fixes count on (Wikipedia's icons).
    let has_mask = rule.mask && !v.contains("var(");
    if IMAGE_PROPS.contains(&prop) && v.to_ascii_lowercase().contains("url(") {
        return image_declaration(p, prop, v, rule, ctx);
    }
    // Never let a value close the rule or open another (values can come from raw page text).
    if v.contains(['{', '}', ';', '<', '\\']) || !prop.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return vec![];
    }
    if let Some(name) = prop.strip_prefix("--").map(|_| prop) {
        return variable(p, name, v);
    }
    if prop == "color-scheme" {
        return vec![(prop.into(), "dark".into())];
    }
    let Some(role) = role_for(prop, has_mask) else {
        return vec![];
    };
    let lower = v.to_ascii_lowercase();
    if prop == "color" && lower == "initial" {
        return vec![(prop.into(), p.css(Rgba { r: 0.0, g: 0.0, b: 0.0, a: 1.0 }, role))];
    }
    if KEEP.contains(&lower.as_str()) {
        // Unchanged, but still repeated so the overrides keep the page's cascade order.
        return vec![(prop.into(), v.into())];
    }
    // Other images (in a shorthand, a variable, image-set()) are left to the page.
    if lower.contains("url(")|| lower.contains("image-set(") || lower.contains("element(") {
        return vec![];
    }
    vec![(prop.into(), p.rewrite(v, role).text)]
}

/// "255, 255, 255" / "255 255 255": colour channels for rgb(var(--x)).
fn rgb_triplet(v: &str) -> Option<(Rgba, bool)> {
    let commas = v.contains(',');
    let parts: Vec<&str> = v.split(|c: char| c == ',' || c.is_whitespace()).filter(|s| !s.is_empty()).collect();
    if parts.len() != 3 || parts.iter().any(|p| p.ends_with('%')) {
        return None;
    }
    let n: Vec<f64> = parts.iter().map(|p| p.parse::<f64>()).collect::<Result<_, _>>().ok()?;
    if n.iter().any(|&x| !(0.0..=255.0).contains(&x)) {
        return None;
    }
    Some((Rgba { r: n[0], g: n[1], b: n[2], a: 1.0 }, commas))
}

/// "210 40% 96%": hue, saturation, lightness for hsl(var(--x)) (shadcn/ui).
fn hsl_triplet(v: &str) -> Option<(Rgba, bool)> {
    let commas = v.contains(',');
    let parts: Vec<&str> = v.split(|c: char| c == ',' || c.is_whitespace()).filter(|s| !s.is_empty()).collect();
    if parts.len() != 3 || !parts[1].ends_with('%') || !parts[2].ends_with('%') {
        return None;
    }
    let rgb = color::parse(&format!("hsl({} {} {})", parts[0], parts[1], parts[2]))?;
    Some((rgb, commas))
}

fn variable(p: &Painter, name: &str, v: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let t = v.trim();
    if let Some((rgb, commas)) = rgb_triplet(t) {
        for role in Role::ALL {
            let m = p.rgba(rgb, role);
            let sep = if commas { ", " } else { " " };
            out.push((variant(role, "-rgb", name), format!("{}{sep}{}{sep}{}", m.r as u8, m.g as u8, m.b as u8)));
        }
        return out;
    }
    if let Some((rgb, commas)) = hsl_triplet(t) {
        for role in Role::ALL {
            let h = color::rgb_to_hsl(p.rgba(rgb, role));
            let sep = if commas { ", " } else { " " };
            out.push((
                variant(role, "-hsl", name),
                format!("{:.1}{sep}{:.1}%{sep}{:.1}%", h.h, h.s * 100.0, h.l * 100.0),
            ));
        }
        return out;
    }
    // A variable that is just another variable: forward every kind of copy. Its fallback is
    // converted too (var(--a, var(--b))): when --a is undefined the page uses --b, so the copy
    // must use --b's copy, not the light original.
    if t.starts_with("var(") && close_paren(t, 3) == Some(t.len()) {
        let target = split_top(&t[4..t.len() - 1])[0].trim();
        if target.starts_with("--") {
            for role in Role::ALL {
                for kind in ["", "-rgb", "-hsl"] {
                    out.push((variant(role, kind, name), p.var(&t[4..t.len() - 1], role, kind).text));
                }
            }
            return out;
        }
    }
    if t.contains("url(") {
        return out;
    }
    for role in Role::ALL {
        let r = p.rewrite(t, role);
        if !r.changed {
            return Vec::new(); // not a colour: the page's own value is used everywhere
        }
        out.push((variant(role, "", name), r.text));
    }
    out
}

// --- Building the override stylesheet ----------------------------------------
//
// Request, one item per line (fields separated by tabs):
//   theme line:  brightness contrast grayscale sepia
//   "@\t<at-rule prelude>"        opens a group (@media, @supports, @layer, @container)
//   "R\t<selector>\t<flags>"      opens a style rule; flags: m = has mask-image,
//                                  i = make every declaration !important (inline styles),
//                                  u = its background tiles or
//                                  stretches (no filters on its elements for its images)
//   "I\t<url>\t<measurements>"    a measured image (image::parse_line)
//   "D\t<property>\t<value>\t<1 if !important>"
//   "}"                           closes the innermost open group or rule
// Groups and rules that end up empty are left out.

struct Block {
    head: String,
    body: Vec<String>,
    mask: bool,
    force_important: bool,
    /// Its background tiles or stretches (flag u).
    unsafe_to_invert: bool,
}

pub fn painter_from(line: &str) -> Painter {
    let n: Vec<f64> = line.split_whitespace().filter_map(|x| x.parse().ok()).collect();
    let d = Adjust::default();
    let get = |i: usize, dv: f64| n.get(i).copied().unwrap_or(dv);
    Painter::new(Adjust {
        brightness: get(0, d.brightness),
        contrast: get(1, d.contrast),
        grayscale: get(2, d.grayscale),
        sepia: get(3, d.sepia),
    })
}

thread_local! {
    // The page's IGNORE IMAGE ANALYSIS selectors (set_ignore_images), for every request after.
    static IGNORE_IMAGES: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

/// One selector per line.
pub fn set_ignore_images(text: &str) {
    let list = text.split('\n').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect();
    IGNORE_IMAGES.with(|i| *i.borrow_mut() = list);
}

/// The override stylesheet; when images need measuring or elements need a filter, followed by a
/// line holding only U+0001 and one line per request to the content script:
///   "N\t<url>\t<selector>"            measure this image (wanted by rules with this selector)
///   "F\t<kind>\t<media>\t<selector>"  give these elements a filter (see image::filter_css)
/// Request lines as above, plus "I\t<url>\t..." lines with measured images (image::parse_line)
/// anywhere before the declarations that show them.
pub fn stylesheet(request: &str) -> String {
    let mut lines = request.split('\n');
    let p = painter_from(lines.next().unwrap_or(""));
    let mut ctx = Ctx { ignore_images: IGNORE_IMAGES.with(|i| i.borrow().clone()), ..Ctx::default() };
    let css = sheet_with(&p, lines, &mut ctx);
    if ctx.needs.is_empty() && ctx.filters.is_empty() {
        return css;
    }
    let mut out = vec![css, "\u{1}".to_string()];
    out.extend(ctx.needs.iter().map(|(u, s)| format!("N\t{u}\t{s}")));
    out.extend(ctx.filters.iter().map(|(k, m, s)| format!("F\t{}\t{m}\t{s}", k.tag())));
    out.join("\n")
}

fn sheet_with<'a>(p: &Painter, lines: impl Iterator<Item = &'a str>, ctx: &mut Ctx) -> String {
    let block = |head: &str, flags: &str| Block {
        head: head.to_string(),
        body: Vec::new(),
        mask: flags.contains('m'),
        force_important: flags.contains('i'),
        unsafe_to_invert: flags.contains('u'),
    };
    let mut stack: Vec<Block> = vec![block("", "")];
    for line in lines {
        let f: Vec<&str> = line.split('\t').collect();
        match f[0] {
            "@" => stack.push(block(f.get(1).unwrap_or(&""), "")),
            "R" => stack.push(block(f.get(1).unwrap_or(&""), f.get(2).copied().unwrap_or(""))),
            "I" => {
                if let Some((url, img)) = image::parse_line(&f) {
                    ctx.images.insert(url, img);
                }
            }
            "D" if f.len() >= 3 => {
                let media = stack
                    .iter()
                    .filter_map(|b| b.head.strip_prefix("@media "))
                    .collect::<Vec<_>>()
                    .join(" and ");
                let top = stack.last_mut().expect("root block");
                let important = top.force_important || f.get(3) == Some(&"1");
                let rule = RuleCtx {
                    selector: &top.head,
                    media,
                    mask: top.mask,
                    unsafe_to_invert: top.unsafe_to_invert,
                    inline: top.force_important,
                };
                let decls = declaration_in(p, f[1], f[2], &rule, ctx);
                for (prop, value) in decls {
                    let imp = if important { " !important" } else { "" };
                    top.body.push(format!("  {prop}: {value}{imp};"));
                }
            }
            "}" if stack.len() > 1 => {
                let b = stack.pop().expect("open block");
                if !b.body.is_empty() {
                    let text = format!("{} {{\n{}\n}}", b.head, b.body.join("\n"));
                    stack.last_mut().expect("parent").body.push(text);
                }
            }
            _ => {}
        }
    }
    // Close anything left open (a truncated request).
    while stack.len() > 1 {
        let b = stack.pop().expect("open block");
        if !b.body.is_empty() {
            let text = format!("{} {{\n{}\n}}", b.head, b.body.join("\n"));
            stack.last_mut().expect("parent").body.push(text);
        }
    }
    stack.pop().map(|b| b.body.join("\n")).unwrap_or_default()
}

/// The page-wide base: dark canvas, default text/link/form colours, selection
/// and scrollbars; what a page gets for everything its own CSS leaves to the
/// browser. Request: theme line, then "1" for the top frame.
pub fn base(request: &str) -> String {
    let mut lines = request.split('\n');
    let p = painter_from(lines.next().unwrap_or(""));
    let top = lines.next() == Some("1");
    let c = |r: f64, g: f64, b: f64, role: Role| p.css(Rgba { r, g, b, a: 1.0 }, role);
    let white_bg = c(255.0, 255.0, 255.0, Role::Bg);
    let black_fg = c(0.0, 0.0, 0.0, Role::Text);
    let mut l = Vec::new();
    // Names Dark Reader's site fixes (fixes.rs) refer to.
    let plain = Painter::new(Adjust { grayscale: 0.0, ..p.adjust() });
    let sel_bg = plain.css(Rgba { r: 0.0, g: 96.0, b: 212.0, a: 1.0 }, Role::Bg);
    let sel_fg = plain.css(Rgba { r: 255.0, g: 255.0, b: 255.0, a: 1.0 }, Role::Text);
    l.push(format!(
        ":root {{\n  --darkreader-neutral-background: {white_bg};\n  --darkreader-neutral-text: {black_fg};\n  --darkreader-selection-background: {sel_bg};\n  --darkreader-selection-text: {sel_fg};\n}}"
    ));
    if top {
        l.push(format!("html {{\n  background-color: {white_bg} !important;\n}}"));
    }
    l.push("html {\n  color-scheme: dark !important;\n}\niframe {\n  color-scheme: dark !important;\n}".into());
    // Form controls and scrollbars stay native (dark through color-scheme), as Dark Reader's
    // Firefox defaults: styleSystemControls false, no scrollbarColor.
    if top {
        l.push(format!("html, body {{\n  background-color: {white_bg};\n}}"));
    }
    l.push(format!(
        "html, body {{\n  border-color: {};\n  color: {black_fg};\n}}",
        c(76.0, 76.0, 76.0, Role::Border)
    ));
    l.push(format!("a {{\n  color: {};\n}}", c(0.0, 64.0, 255.0, Role::Text)));
    l.push(format!("table {{\n  border-color: {};\n}}", c(128.0, 128.0, 128.0, Role::Border)));
    l.push(format!("mark {{\n  color: {black_fg};\n}}"));
    l.push(format!("::placeholder {{\n  color: {};\n}}", c(169.0, 169.0, 169.0, Role::Text)));
    l.push(format!(
        "input:autofill, textarea:autofill, select:autofill {{\n  background-color: {} !important;\n  color: {black_fg} !important;\n}}",
        c(250.0, 255.0, 189.0, Role::Bg)
    ));
    l.push(format!("::selection {{\n  background-color: {sel_bg} !important;\n  color: {sel_fg} !important;\n}}"));
    // In a layer, so any rule of the page's own wins (Dark Reader's @layer darkreader).
    format!("@layer veilryn-dark {{\n{}\n}}", l.join("\n"))
}

/// Shown until the page's own styles have been processed, so nothing flashes white.
pub fn fallback(request: &str) -> String {
    let p = painter_from(request.split('\n').next().unwrap_or(""));
    format!(
        "html, body, body > :not(iframe) {{\n  background-color: {} !important;\n  border-color: {} !important;\n  color: {} !important;\n}}",
        p.css(Rgba { r: 255.0, g: 255.0, b: 255.0, a: 1.0 }, Role::Bg),
        p.css(Rgba { r: 64.0, g: 64.0, b: 64.0, a: 1.0 }, Role::Border),
        p.css(Rgba { r: 0.0, g: 0.0, b: 0.0, a: 1.0 }, Role::Text)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p() -> Painter {
        Painter::new(Adjust::default())
    }
    fn l(css: &str) -> f64 {
        color::rgb_to_hsl(color::parse(css).unwrap()).l
    }

    #[test]
    fn white_surfaces_go_dark_and_black_text_goes_light() {
        let p = p();
        assert_eq!(p.css(color::parse("#fff").unwrap(), Role::Bg), "#181a1b");
        assert_eq!(p.css(color::parse("#000").unwrap(), Role::Text), "#e8e6e3");
        assert!(l(&p.css(color::parse("#ddd").unwrap(), Role::Bg)) < 0.3);
        assert!(l(&p.css(color::parse("#333").unwrap(), Role::Text)) > 0.6);
        // Already-dark backgrounds stay dark; saturated colours keep their hue.
        let red = color::rgb_to_hsl(color::parse(&p.css(color::parse("#d00").unwrap(), Role::Bg)).unwrap());
        assert!(red.h < 5.0 || red.h > 355.0, "{red:?}");
        assert_eq!(p.css(color::parse("rgba(255,255,255,.5)").unwrap(), Role::Bg), "rgba(24, 26, 27, 0.5)");
    }

    #[test]
    fn variable_chains_convert_their_fallbacks() {
        // Stack Overflow: --_ta-bg: var(--theme-tag-background-color, var(--black-150))
        let p = p();
        let out = declaration(&p, "--_ta-bg", "var(--theme-tag-background-color, var(--black-150))", false);
        let bg = &out.iter().find(|(k, _)| k == "--vr-bg--_ta-bg").unwrap().1;
        assert_eq!(
            bg,
            "var(--vr-bg--theme-tag-background-color, var(--theme-tag-background-color, \
             var(--vr-bg--black-150, var(--black-150))))"
        );
        // Channel copies chain the same way, and keep a literal fallback as it is.
        let rgb = &out.iter().find(|(k, _)| k == "--vr-bg-rgb--_ta-bg").unwrap().1;
        assert_eq!(
            rgb,
            "var(--vr-bg-rgb--theme-tag-background-color, var(--theme-tag-background-color, \
             var(--vr-bg-rgb--black-150, var(--black-150))))"
        );
        let lit = declaration(&p, "--a", "var(--b, 255 255 255)", false);
        assert_eq!(lit.iter().find(|(k, _)| k == "--vr-bg-rgb--a").unwrap().1, "var(--vr-bg-rgb--b, var(--b, 255 255 255))");
        // A literal colour fallback in a plain copy is converted.
        let c = declaration(&p, "--a", "var(--b, #fff)", false);
        assert_eq!(c.iter().find(|(k, _)| k == "--vr-bg--a").unwrap().1, "var(--vr-bg--b, var(--b, #181a1b))");
    }

    #[test]
    fn values_with_several_colours() {
        let p = p();
        assert_eq!(
            p.rewrite("linear-gradient(to right, #fff 0%, rgb(0, 0, 0) 100%)", Role::Bg).text,
            "linear-gradient(to right, #181a1b 0%, #000000 100%)"
        );
        assert_eq!(p.rewrite("0 1px 2px rgba(0, 0, 0, 0.3)", Role::Bg).text, "0 1px 2px rgba(0, 0, 0, 0.3)");
        assert_eq!(p.rewrite("1px solid White", Role::Border).text.starts_with("1px solid #"), true);
        // Words that aren't colours, and colours inside url() or strings, are kept.
        assert_eq!(p.rewrite("url(\"red.png\") no-repeat", Role::Bg).text, "url(\"red.png\") no-repeat");
        assert!(!p.rewrite("to right", Role::Bg).changed);
    }

    #[test]
    fn variables_get_per_role_copies() {
        let p = p();
        assert_eq!(
            p.rewrite("var(--bg)", Role::Bg).text,
            "var(--vr-bg--bg, var(--bg))"
        );
        assert_eq!(
            p.rewrite("var(--c, #fff)", Role::Text).text,
            format!("var(--vr-text--c, var(--c, {}))", p.css(color::parse("#fff").unwrap(), Role::Text))
        );
        let decls = declaration(&p, "--main", "#ffffff", false);
        assert_eq!(decls.len(), 3);
        assert_eq!(decls[0], ("--vr-bg--main".into(), "#181a1b".into()));
        // Not a colour: no copies, so var() falls back to the page's value.
        assert!(declaration(&p, "--gap", "12px", false).is_empty());
        assert!(declaration(&p, "--font", "Inter, sans-serif", false).is_empty());
    }

    #[test]
    fn frameworks_that_build_colours_from_variables() {
        let p = p();
        // Bootstrap: --bs-body-bg-rgb: 255, 255, 255; rgba(var(--bs-body-bg-rgb), .5)
        let d = declaration(&p, "--bs-body-bg-rgb", "255, 255, 255", false);
        assert_eq!(d[0], ("--vr-bg-rgb--bs-body-bg-rgb".into(), "24, 26, 27".into()));
        assert_eq!(
            p.rewrite("rgba(var(--bs-body-bg-rgb), .5)", Role::Bg).text,
            "rgba(var(--vr-bg-rgb--bs-body-bg-rgb, var(--bs-body-bg-rgb)), .5)"
        );
        // shadcn/ui: --background: 0 0% 100%; hsl(var(--background))
        let d = declaration(&p, "--background", "0 0% 100%", false);
        assert_eq!(d[0].0, "--vr-bg-hsl--background");
        assert!(p.rewrite("hsl(var(--background))", Role::Bg).text.starts_with("hsl(var(--vr-bg-hsl--background,"));
        // Tailwind v3: literal channels, variable alpha.
        assert_eq!(
            p.rewrite("rgb(255 255 255 / var(--tw-bg-opacity))", Role::Bg).text,
            "rgb(24 26 27 / var(--tw-bg-opacity))"
        );
        // Tailwind v4: oklch variables and color-mix.
        assert_eq!(declaration(&p, "--color-white", "#fff", false)[0].1, "#181a1b");
        assert!(p.rewrite("color-mix(in oklab, var(--color-black) 50%, transparent)", Role::Text).text
            .contains("var(--vr-text--color-black, var(--color-black))"));
    }

    #[test]
    fn stylesheet_keeps_structure_and_drops_empty_rules() {
        let req = "100 100 0 0\n@\t@media (min-width: 600px)\nR\t.a\t\nD\tbackground-color\trgb(255, 255, 255)\t1\nD\tmargin\t0\t0\n}\nR\t.b\t\nD\tpadding\t1px\t0\n}\n}\nR\t.c\ti\nD\tcolor\tblack\t0\n}";
        let css = stylesheet(req);
        assert_eq!(
            css,
            "@media (min-width: 600px) {\n.a {\n  background-color: #181a1b !important;\n}\n}\n.c {\n  color: #e8e6e3 !important;\n}"
        );
    }

    #[test]
    fn values_cannot_break_out_of_their_rule() {
        let p = p();
        assert!(declaration(&p, "color", "red} body { background: url(//x)", false).is_empty());
        assert!(declaration(&p, "color", "red; background: red", false).is_empty());
        assert!(declaration(&p, "co}lor", "red", false).is_empty());
        assert_eq!(declaration(&p, "color", "red", false).len(), 1);
    }

    #[test]
    fn images_wait_for_their_measurements() {
        // Not measured yet: nothing written (the page's own image stays), and the image is asked for.
        let req = "100 100 0 0\nR\t.hero\t\nD\tbackground-image\turl(\"https://a.test/bg.jpg\")\t0\n}";
        let out = stylesheet(req);
        assert_eq!(out, "\n\u{1}\nN\thttps://a.test/bg.jpg\t.hero");
        // Measured: large, light, opaque -> removed.
        let req = "100 100 0 0\nI\thttps://a.test/bg.jpg\tlL\t1920\t1080\t\t\nR\t.hero\t\nD\tbackground-image\turl(\"https://a.test/bg.jpg\")\t0\n}";
        assert_eq!(stylesheet(req), ".hero {\n  background-image: none;\n}");
        // Couldn't be measured: kept, with its absolute URL.
        let req = "100 100 0 0\nI\thttps://a.test/bg.jpg\tx\nR\t.hero\t\nD\tbackground-image\turl(\"https://a.test/bg.jpg\")\t1\n}";
        assert_eq!(stylesheet(req), ".hero {\n  background-image: url(\"https://a.test/bg.jpg\") !important;\n}");
    }

    #[test]
    fn gradients_beside_images_are_adapted() {
        let req = "100 100 0 0\nI\thttps://a.test/i.png\tdf\t300\t300\t\t\nR\t.a\t\n\
D\tbackground-image\tlinear-gradient(rgb(255, 255, 255), rgba(255, 255, 255, 0)), url(\"https://a.test/i.png\")\t0\n}";
        assert_eq!(
            stylesheet(req),
            ".a {\n  background-image: linear-gradient(#181a1b, rgba(24, 26, 27, 0)), url(\"https://a.test/i.png\");\n}"
        );
    }

    #[test]
    fn cross_origin_icons_get_element_filters() {
        let req = "100 100 0 0\nI\thttps://cdn.test/i.png\tdt\t24\t24\t\t\n@\t@media (min-width: 600px)\n\
R\t.icon, .btn::before\t\nD\tbackground-image\turl(\"https://cdn.test/i.png\")\t0\n}\n}\n\
R\t.tile\tu\nD\tbackground-image\turl(\"https://cdn.test/i.png\")\t0\n}\n\
R\t[data-vr-inline=\"1\"]\ti\nD\tbackground-image\turl(\"https://cdn.test/i.png\")\t0\n}";
        let out = stylesheet(req);
        let extras = out.split("\n\u{1}\n").nth(1).unwrap();
        // Tiled (u) and inline rules get no filter, as in Dark Reader.
        assert_eq!(extras, "F\tinvert\t(min-width: 600px)\t.icon, .btn::before");
    }

    #[test]
    fn image_values_cannot_break_out_either() {
        let p = p();
        let mut ctx = Ctx::default();
        ctx.images.insert("https://a.test/x.png".into(), None);
        let rule = RuleCtx { selector: ".a", ..RuleCtx::default() };
        let d = |v: &str, ctx: &mut Ctx| declaration_in(&p, "background-image", v, &rule, ctx);
        assert_eq!(d("url(\"https://a.test/x.png\")", &mut ctx).len(), 1);
        assert!(d("url(\"https://a.test/x.png\") ; color: red", &mut ctx).is_empty());
        assert!(d("url(https://a.test/x.png)", &mut ctx).is_empty()); // not in the form the script sends
        assert!(d("url(\"a\\\"b\")", &mut ctx).is_empty());
        assert!(d("url(\"x\") } body {", &mut ctx).is_empty());
        assert!(d("image-set(url(\"https://a.test/x.png\") 1x)", &mut ctx).is_empty());
    }

    #[test]
    fn ignored_images_keep_the_page_value() {
        let p = p();
        let mut ctx = Ctx { ignore_images: vec![".logo".into()], ..Ctx::default() };
        let rule = RuleCtx { selector: ".logo", ..RuleCtx::default() };
        let out = declaration_in(&p, "background-image", "url(\"https://a.test/l.png\")", &rule, &mut ctx);
        assert_eq!(out, vec![("background-image".into(), "url(\"https://a.test/l.png\")".into())]);
        assert!(ctx.needs.is_empty());
    }

    #[test]
    fn mask_icons_use_text_colours() {
        let p = p();
        let as_bg = declaration(&p, "background-color", "#000", false);
        let as_icon = declaration(&p, "background-color", "#000", true);
        assert!(l(&as_bg[0].1) < 0.2 && l(&as_icon[0].1) > 0.8);
        let var = declaration(&p, "background-color", "var(--c, #000)", true);
        assert_eq!(var[0].1, "var(--vr-bg--c, var(--c, #000000))");
    }

    #[test]
    fn base_leaves_controls_native_and_yields_to_the_page() {
        let css = base("100 100 0 0\n1");
        assert!(css.starts_with("@layer veilryn-dark {") && css.ends_with('}'));
        assert!(css.contains("html, body {\n  background-color: #181a1b;"));
        assert!(!css.contains("button") && !css.contains("scrollbar"));
    }

    #[test]
    fn settings_reach_the_colours() {
        let dim = Painter::new(Adjust { brightness: 50.0, ..Adjust::default() });
        assert!(l(&dim.css(color::parse("#000").unwrap(), Role::Text)) < 0.5);
    }
}
