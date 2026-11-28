// CSS colour parsing and conversion for Dynamic mode: every colour syntax a
// page's CSSOM can hand us (hex, named, rgb/rgba, hsl/hsla, oklab/oklch,
// color(srgb ...)), to and from HSL.
// Colour math follows Dark Reader's src/utils/color.ts; Copyright (c) 2026
// Dark Reader Ltd. MIT License, see LICENSE-darkreader. OKLab conversion is
// Björn Ottosson's published matrices.

use crate::detect::Rgba;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Hsla {
    pub h: f64, // degrees, 0..360
    pub s: f64, // 0..1
    pub l: f64, // 0..1
    pub a: f64,
}

/// The CSS named colours (CSS Color 4), lowercase.
const NAMED: &[(&str, u32)] = &[
    ("aliceblue", 0xf0f8ff), ("antiquewhite", 0xfaebd7), ("aqua", 0x00ffff), ("aquamarine", 0x7fffd4),
    ("azure", 0xf0ffff), ("beige", 0xf5f5dc), ("bisque", 0xffe4c4), ("black", 0x000000),
    ("blanchedalmond", 0xffebcd), ("blue", 0x0000ff), ("blueviolet", 0x8a2be2), ("brown", 0xa52a2a),
    ("burlywood", 0xdeb887), ("cadetblue", 0x5f9ea0), ("chartreuse", 0x7fff00), ("chocolate", 0xd2691e),
    ("coral", 0xff7f50), ("cornflowerblue", 0x6495ed), ("cornsilk", 0xfff8dc), ("crimson", 0xdc143c),
    ("cyan", 0x00ffff), ("darkblue", 0x00008b), ("darkcyan", 0x008b8b), ("darkgoldenrod", 0xb8860b),
    ("darkgray", 0xa9a9a9), ("darkgreen", 0x006400), ("darkgrey", 0xa9a9a9), ("darkkhaki", 0xbdb76b),
    ("darkmagenta", 0x8b008b), ("darkolivegreen", 0x556b2f), ("darkorange", 0xff8c00), ("darkorchid", 0x9932cc),
    ("darkred", 0x8b0000), ("darksalmon", 0xe9967a), ("darkseagreen", 0x8fbc8f), ("darkslateblue", 0x483d8b),
    ("darkslategray", 0x2f4f4f), ("darkslategrey", 0x2f4f4f), ("darkturquoise", 0x00ced1), ("darkviolet", 0x9400d3),
    ("deeppink", 0xff1493), ("deepskyblue", 0x00bfff), ("dimgray", 0x696969), ("dimgrey", 0x696969),
    ("dodgerblue", 0x1e90ff), ("firebrick", 0xb22222), ("floralwhite", 0xfffaf0), ("forestgreen", 0x228b22),
    ("fuchsia", 0xff00ff), ("gainsboro", 0xdcdcdc), ("ghostwhite", 0xf8f8ff), ("gold", 0xffd700),
    ("goldenrod", 0xdaa520), ("gray", 0x808080), ("green", 0x008000), ("greenyellow", 0xadff2f),
    ("grey", 0x808080), ("honeydew", 0xf0fff0), ("hotpink", 0xff69b4), ("indianred", 0xcd5c5c),
    ("indigo", 0x4b0082), ("ivory", 0xfffff0), ("khaki", 0xf0e68c), ("lavender", 0xe6e6fa),
    ("lavenderblush", 0xfff0f5), ("lawngreen", 0x7cfc00), ("lemonchiffon", 0xfffacd), ("lightblue", 0xadd8e6),
    ("lightcoral", 0xf08080), ("lightcyan", 0xe0ffff), ("lightgoldenrodyellow", 0xfafad2), ("lightgray", 0xd3d3d3),
    ("lightgreen", 0x90ee90), ("lightgrey", 0xd3d3d3), ("lightpink", 0xffb6c1), ("lightsalmon", 0xffa07a),
    ("lightseagreen", 0x20b2aa), ("lightskyblue", 0x87cefa), ("lightslategray", 0x778899), ("lightslategrey", 0x778899),
    ("lightsteelblue", 0xb0c4de), ("lightyellow", 0xffffe0), ("lime", 0x00ff00), ("limegreen", 0x32cd32),
    ("linen", 0xfaf0e6), ("magenta", 0xff00ff), ("maroon", 0x800000), ("mediumaquamarine", 0x66cdaa),
    ("mediumblue", 0x0000cd), ("mediumorchid", 0xba55d3), ("mediumpurple", 0x9370db), ("mediumseagreen", 0x3cb371),
    ("mediumslateblue", 0x7b68ee), ("mediumspringgreen", 0x00fa9a), ("mediumturquoise", 0x48d1cc), ("mediumvioletred", 0xc71585),
    ("midnightblue", 0x191970), ("mintcream", 0xf5fffa), ("mistyrose", 0xffe4e1), ("moccasin", 0xffe4b5),
    ("navajowhite", 0xffdead), ("navy", 0x000080), ("oldlace", 0xfdf5e6), ("olive", 0x808000),
    ("olivedrab", 0x6b8e23), ("orange", 0xffa500), ("orangered", 0xff4500), ("orchid", 0xda70d6),
    ("palegoldenrod", 0xeee8aa), ("palegreen", 0x98fb98), ("paleturquoise", 0xafeeee), ("palevioletred", 0xdb7093),
    ("papayawhip", 0xffefd5), ("peachpuff", 0xffdab9), ("peru", 0xcd853f), ("pink", 0xffc0cb),
    ("plum", 0xdda0dd), ("powderblue", 0xb0e0e6), ("purple", 0x800080), ("rebeccapurple", 0x663399),
    ("red", 0xff0000), ("rosybrown", 0xbc8f8f), ("royalblue", 0x4169e1), ("saddlebrown", 0x8b4513),
    ("salmon", 0xfa8072), ("sandybrown", 0xf4a460), ("seagreen", 0x2e8b57), ("seashell", 0xfff5ee),
    ("sienna", 0xa0522d), ("silver", 0xc0c0c0), ("skyblue", 0x87ceeb), ("slateblue", 0x6a5acd),
    ("slategray", 0x708090), ("slategrey", 0x708090), ("snow", 0xfffafa), ("springgreen", 0x00ff7f),
    ("steelblue", 0x4682b4), ("tan", 0xd2b48c), ("teal", 0x008080), ("thistle", 0xd8bfd8),
    ("tomato", 0xff6347), ("turquoise", 0x40e0d0), ("violet", 0xee82ee), ("wheat", 0xf5deb3),
    ("white", 0xffffff), ("whitesmoke", 0xf5f5f5), ("yellow", 0xffff00), ("yellowgreen", 0x9acd32),
];

pub fn named(name: &str) -> Option<Rgba> {
    let lower = name.to_ascii_lowercase();
    NAMED.iter().find(|(n, _)| *n == lower).map(|&(_, v)| Rgba {
        r: ((v >> 16) & 255) as f64,
        g: ((v >> 8) & 255) as f64,
        b: (v & 255) as f64,
        a: 1.0,
    })
}

fn hex(s: &str) -> Option<Rgba> {
    let h = s.strip_prefix('#')?;
    if !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let d = |i: usize, n: usize| u32::from_str_radix(&h[i..i + n], 16).ok();
    let x = |v: u32, n: usize| if n == 1 { (v * 17) as f64 } else { v as f64 };
    let (n, count) = match h.len() {
        3 => (1, 3),
        4 => (1, 4),
        6 => (2, 3),
        8 => (2, 4),
        _ => return None,
    };
    let r = x(d(0, n)?, n);
    let g = x(d(n, n)?, n);
    let b = x(d(2 * n, n)?, n);
    let a = if count == 4 { x(d(3 * n, n)?, n) / 255.0 } else { 1.0 };
    Some(Rgba { r, g, b, a })
}

/// The arguments of a colour function, whichever separator style was used
/// ("1, 2, 3, .5", "1 2 3 / 50%"). The alpha, if any, comes last.
fn args(inner: &str) -> Vec<String> {
    let mut out = Vec::new();
    for part in inner.split(|c: char| c == ',' || c == '/' || c.is_whitespace()) {
        if !part.is_empty() {
            out.push(part.to_ascii_lowercase());
        }
    }
    out
}

/// A number, a percentage scaled to `pct_of` (so "50%" with pct_of 255 is 127.5), or "none" (0).
fn num(s: &str, pct_of: f64) -> Option<f64> {
    if s == "none" {
        return Some(0.0);
    }
    if let Some(p) = s.strip_suffix('%') {
        return p.parse::<f64>().ok().map(|v| v / 100.0 * pct_of);
    }
    s.parse::<f64>().ok()
}

fn alpha(s: Option<&String>) -> Option<f64> {
    match s {
        None => Some(1.0),
        Some(v) => num(v, 1.0).map(|a| a.clamp(0.0, 1.0)),
    }
}

fn hue(s: &str) -> Option<f64> {
    let (v, k) = if let Some(v) = s.strip_suffix("deg") {
        (v, 1.0)
    } else if let Some(v) = s.strip_suffix("grad") {
        (v, 0.9)
    } else if let Some(v) = s.strip_suffix("rad") {
        (v, 180.0 / std::f64::consts::PI)
    } else if let Some(v) = s.strip_suffix("turn") {
        (v, 360.0)
    } else {
        (s, 1.0)
    };
    if v == "none" {
        return Some(0.0);
    }
    v.parse::<f64>().ok().map(|h| (h * k).rem_euclid(360.0))
}

fn srgb_encode(x: f64) -> f64 {
    let v = if x <= 0.0031308 { 12.92 * x } else { 1.055 * x.powf(1.0 / 2.4) - 0.055 };
    (v.clamp(0.0, 1.0) * 255.0).round()
}

fn oklab_to_rgb(l: f64, a: f64, b: f64, alpha: f64) -> Rgba {
    let l_ = l + 0.396_337_777_4 * a + 0.215_803_757_3 * b;
    let m_ = l - 0.105_561_345_8 * a - 0.063_854_172_8 * b;
    let s_ = l - 0.089_484_177_5 * a - 1.291_485_548 * b;
    let (l3, m3, s3) = (l_.powi(3), m_.powi(3), s_.powi(3));
    Rgba {
        r: srgb_encode(4.076_741_662_1 * l3 - 3.307_711_591_3 * m3 + 0.230_969_929_2 * s3),
        g: srgb_encode(-1.268_438_004_6 * l3 + 2.609_757_401_1 * m3 - 0.341_319_396_5 * s3),
        b: srgb_encode(-0.004_196_086_3 * l3 - 0.703_418_614_7 * m3 + 1.707_614_701 * s3),
        a: alpha,
    }
}

/// Any single CSS colour value, or None (keywords like currentcolor, other
/// colour spaces, or anything containing var()).
pub fn parse(s: &str) -> Option<Rgba> {
    let s = s.trim();
    if s.starts_with('#') {
        return hex(s);
    }
    let lower = s.to_ascii_lowercase();
    if lower == "transparent" {
        return Some(Rgba { r: 0.0, g: 0.0, b: 0.0, a: 0.0 });
    }
    let Some(open) = lower.find('(') else {
        return named(&lower);
    };
    if !lower.ends_with(')') || lower.contains("var(") {
        return None;
    }
    let name = &lower[..open];
    let a = args(&lower[open + 1..lower.len() - 1]);
    match name {
        "rgb" | "rgba" if a.len() == 3 || a.len() == 4 => Some(Rgba {
            r: num(&a[0], 255.0)?.clamp(0.0, 255.0),
            g: num(&a[1], 255.0)?.clamp(0.0, 255.0),
            b: num(&a[2], 255.0)?.clamp(0.0, 255.0),
            a: alpha(a.get(3))?,
        }),
        "hsl" | "hsla" if a.len() == 3 || a.len() == 4 => {
            // Modern syntax allows plain numbers for s and l (0..100).
            let pct = |v: &str| num(v, 100.0).map(|x| (x / 100.0).clamp(0.0, 1.0));
            Some(hsl_to_rgb(Hsla { h: hue(&a[0])?, s: pct(&a[1])?, l: pct(&a[2])?, a: alpha(a.get(3))? }))
        }
        "oklab" if a.len() == 3 || a.len() == 4 => Some(oklab_to_rgb(
            num(&a[0], 1.0)?,
            num(&a[1], 0.4)?,
            num(&a[2], 0.4)?,
            alpha(a.get(3))?,
        )),
        "oklch" if a.len() == 3 || a.len() == 4 => {
            let c = num(&a[1], 0.4)?;
            let h = hue(&a[2])?.to_radians();
            Some(oklab_to_rgb(num(&a[0], 1.0)?, c * h.cos(), c * h.sin(), alpha(a.get(3))?))
        }
        "color" if (a.len() == 4 || a.len() == 5) && a[0] == "srgb" => Some(Rgba {
            r: (num(&a[1], 1.0)?.clamp(0.0, 1.0) * 255.0).round(),
            g: (num(&a[2], 1.0)?.clamp(0.0, 1.0) * 255.0).round(),
            b: (num(&a[3], 1.0)?.clamp(0.0, 1.0) * 255.0).round(),
            a: alpha(a.get(4))?,
        }),
        _ => None,
    }
}

pub fn rgb_to_hsl(c: Rgba) -> Hsla {
    let (r, g, b) = (c.r / 255.0, c.g / 255.0, c.b / 255.0);
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let d = max - min;
    let l = (max + min) / 2.0;
    if d == 0.0 {
        return Hsla { h: 0.0, s: 0.0, l, a: c.a };
    }
    let mut h = if max == r {
        ((g - b) / d).rem_euclid(6.0)
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    } * 60.0;
    if h < 0.0 {
        h += 360.0;
    }
    let s = d / (1.0 - (2.0 * l - 1.0).abs());
    Hsla { h, s, l, a: c.a }
}

pub fn hsl_to_rgb(c: Hsla) -> Rgba {
    let Hsla { h, s, l, a } = c;
    if s == 0.0 {
        let v = (l * 255.0).round();
        return Rgba { r: v, g: v, b: v, a };
    }
    let k = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let x = k * (1.0 - ((h / 60.0).rem_euclid(2.0) - 1.0).abs());
    let m = l - k / 2.0;
    let (r, g, b) = match (h.rem_euclid(360.0) / 60.0) as u32 {
        0 => (k, x, 0.0),
        1 => (x, k, 0.0),
        2 => (0.0, k, x),
        3 => (0.0, x, k),
        4 => (x, 0.0, k),
        _ => (k, 0.0, x),
    };
    Rgba { r: ((r + m) * 255.0).round(), g: ((g + m) * 255.0).round(), b: ((b + m) * 255.0).round(), a }
}

/// "#rrggbb" when opaque, "rgba(r, g, b, a)" otherwise.
pub fn to_css(c: Rgba) -> String {
    let ch = |v: f64| v.round().clamp(0.0, 255.0) as u8;
    if c.a >= 1.0 {
        format!("#{:02x}{:02x}{:02x}", ch(c.r), ch(c.g), ch(c.b))
    } else {
        let a = (c.a * 1000.0).round() / 1000.0;
        format!("rgba({}, {}, {}, {})", ch(c.r), ch(c.g), ch(c.b), a)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rgb(s: &str) -> (u8, u8, u8, f64) {
        let c = parse(s).unwrap_or_else(|| panic!("no parse: {s}"));
        (c.r as u8, c.g as u8, c.b as u8, c.a)
    }

    #[test]
    fn parses_the_syntaxes_pages_use() {
        assert_eq!(rgb("#fff"), (255, 255, 255, 1.0));
        assert_eq!(rgb("#11223380").3, 128.0 / 255.0);
        assert_eq!(rgb("White"), (255, 255, 255, 1.0));
        assert_eq!(rgb("rgb(1, 2, 3)"), (1, 2, 3, 1.0));
        assert_eq!(rgb("rgba(1, 2, 3, 0.5)"), (1, 2, 3, 0.5));
        assert_eq!(rgb("rgb(1 2 3 / 50%)"), (1, 2, 3, 0.5));
        assert_eq!(rgb("hsl(0, 100%, 50%)"), (255, 0, 0, 1.0));
        assert_eq!(rgb("hsl(120deg 100% 25%)"), (0, 128, 0, 1.0));
        assert_eq!(rgb("transparent").3, 0.0);
        assert_eq!(rgb("color(srgb 1 0 0)"), (255, 0, 0, 1.0));
        // Tailwind v4's white and black.
        assert_eq!(rgb("oklch(100% 0 0)"), (255, 255, 255, 1.0));
        assert_eq!(rgb("oklch(0% 0 0)"), (0, 0, 0, 1.0));
        let (r, g, b, _) = rgb("oklch(62.8% 0.2577 29.23)"); // sRGB red
        assert!(r > 250 && g < 5 && b < 5, "{r} {g} {b}");
        assert!(parse("currentcolor").is_none());
        assert!(parse("rgb(var(--x))").is_none());
        assert!(parse("lab(50% 0 0)").is_none());
    }

    #[test]
    fn hsl_round_trip() {
        for c in ["#3366cc", "#ffcc00", "#808080", "#000000", "#ff00ff"] {
            let x = parse(c).unwrap();
            assert_eq!(to_css(hsl_to_rgb(rgb_to_hsl(x))), c);
        }
    }

    #[test]
    fn css_output() {
        assert_eq!(to_css(Rgba { r: 24.0, g: 26.0, b: 27.0, a: 1.0 }), "#181a1b");
        assert_eq!(to_css(Rgba { r: 0.0, g: 0.0, b: 0.0, a: 0.25 }), "rgba(0, 0, 0, 0.25)");
    }
}
