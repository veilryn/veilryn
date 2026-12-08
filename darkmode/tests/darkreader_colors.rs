// Written by gen_darkreader_colors.mjs: expected values computed by running Dark Reader 4.9.135's own functions
// (src/inject/dynamic-theme/modify-colors.ts, utils/color.ts, utils/math.ts,
// generators/utils/matrix.ts; MIT, Copyright (c) 2026 Dark Reader Ltd.) on each sample.
// Columns: input, background, text, border.

use veilryn_dark_mode::{color, dynamic::{Adjust, Painter, Role}};

const DEFAULT: &[(&str, &str, &str, &str)] = &[
    ("#ffffff", "#181a1b", "#e8e6e3", "#303436"),
    ("#000000", "#000000", "#e8e6e3", "#8c8273"),
    ("#f7f9f9", "#192222", "#e4e1de", "#323638"),
    ("#eff3f4", "#1b2528", "#dfddd9", "#34383a"),
    ("#cfd9de", "#2f3335", "#cecac4", "#3b4043"),
    ("#536471", "#42505a", "#aaa398", "#6c6458"),
    ("#0f1419", "#0c1014", "#dbd8d4", "#857c6e"),
    ("#1d9bf0", "#0c72b7", "#31a4f1", "#0b66a3"),
    ("#1a73e8", "#125ab8", "#3092ea", "#104fa1"),
    ("#0000ee", "#0000be", "#3d84ff", "#0000b8"),
    ("#0645ad", "#05378a", "#66b1fa", "#074ec3"),
    ("#ff0000", "#cc0000", "#ff1a1a", "#b30000"),
    ("#00ff00", "#33cc00", "#1aff1a", "#00b300"),
    ("#ffff00", "#999900", "#ffff1a", "#b3b300"),
    ("#fafad2", "#373706", "#f6f6b2", "#69690c"),
    ("#e8f5e9", "#15311e", "#cbe9ce", "#224e25"),
    ("#e3f2fd", "#202325", "#bce0fa", "#073f68"),
    ("#fff3e0", "#462b00", "#ffe3b6", "#6f4400"),
    ("#ff9800", "#cc7a00", "#ffa21a", "#b36a00"),
    ("#4caf50", "#3d8c40", "#61ba65", "#367d39"),
    ("#9c27b0", "#7d1f8d", "#c85ada", "#8a239c"),
    ("#808080", "#60686c", "#988f81", "#545b5e"),
    ("#333333", "#262a2b", "#c8c3bc", "#7b7265"),
    ("#eeeeee", "#222426", "#dddad6", "#35393b"),
    ("#202122", "#191b1c", "#d3cfca", "#81786a"),
    ("#a2a9b1", "#484e51", "#b2aba1", "#484e51"),
    ("#f8f9fa", "#1b1e1f", "#e4e2de", "#323638"),
    ("#c8ccd1", "#35393b", "#c8c3bc", "#3e4346"),
    ("#d33333", "#a42323", "#d74646", "#911f1f"),
    ("#00bcd4", "#0096aa", "#38e8ff", "#00aabf"),
    ("#ffc0cb", "#590010", "#ffa0b1", "#790015"),
    ("#123456", "#0e2a45", "#a1caeb", "#2770b9"),
    ("#abcdef", "#34393b", "#99c7ec", "#15426f"),
    ("#7f8081", "#60686c", "#988f81", "#545b5e"),
    ("rgba(255, 255, 255, 0.5)", "rgba(24, 26, 27, 0.5)", "rgba(232, 230, 227, 0.5)", "rgba(48, 52, 54, 0.5)"),
    ("rgba(0, 0, 0, 0.1)", "rgba(0, 0, 0, 0.1)", "rgba(232, 230, 227, 0.1)", "rgba(140, 130, 115, 0.1)"),
    ("rgba(29, 155, 240, 0.2)", "rgba(12, 114, 183, 0.2)", "rgba(49, 164, 241, 0.2)", "rgba(11, 102, 163, 0.2)"),
];

const ADJUSTED: &[(&str, &str, &str, &str)] = &[
    ("#ffffff", "#0c0d0e", "#e0dbd4", "#252728"),
    ("#000000", "#000000", "#e0dbd4", "#7f7769"),
    ("#f7f9f9", "#0f1514", "#dcd6cf", "#27292a"),
    ("#eff3f4", "#111819", "#d7d2ca", "#292b2c"),
    ("#cfd9de", "#242627", "#c5bfb6", "#313334"),
    ("#536471", "#3a4349", "#9f988c", "#5f584d"),
    ("#0f1419", "#000306", "#d2cdc5", "#797064"),
    ("#1d9bf0", "#196190", "#4393c6", "#15557f"),
    ("#1a73e8", "#194b8d", "#3e82be", "#15417a"),
    ("#0000ee", "#00007f", "#4677cb", "#00007b"),
    ("#0645ad", "#062963", "#6fa3d3", "#0e4092"),
    ("#ff0000", "#930100", "#c21d1b", "#800000"),
    ("#00ff00", "#45b11c", "#3dde37", "#189614"),
    ("#ffff00", "#8b8919", "#f1ee45", "#a5a31f"),
    ("#fafad2", "#2a2905", "#edeab3", "#5c5a16"),
    ("#e8f5e9", "#0e2214", "#c9dbc3", "#1f3e1f"),
    ("#e3f2fd", "#141617", "#bdd3e1", "#08304c"),
    ("#fff3e0", "#331f00", "#f0d9b3", "#583907"),
    ("#ff9800", "#ad7117", "#de9934", "#966012"),
    ("#4caf50", "#427940", "#69a666", "#396a38"),
    ("#9c27b0", "#601c69", "#a959b1", "#6b2176"),
    ("#808080", "#575c5c", "#8c8476", "#4b4e4f"),
    ("#333333", "#1b1d1d", "#beb8ae", "#6e665a"),
    ("#eeeeee", "#161718", "#d4cfc7", "#2a2c2d"),
    ("#202122", "#0d0e0f", "#cac4bc", "#746c60"),
    ("#a2a9b1", "#3e4142", "#a7a095", "#3e4142"),
    ("#f8f9fa", "#0f1111", "#dcd7cf", "#27292a"),
    ("#c8ccd1", "#2a2c2d", "#beb8ae", "#343637"),
    ("#d33333", "#7c1f1e", "#ad4441", "#6c1a19"),
    ("#00bcd4", "#17808c", "#57d2dd", "#1c939f"),
    ("#ffc0cb", "#390005", "#e29ca3", "#53000a"),
    ("#123456", "#091c2f", "#a2bdd0", "#2e6193"),
    ("#abcdef", "#292c2d", "#9cbacf", "#143453"),
    ("#7f8081", "#575c5c", "#8c8476", "#4b4e4f"),
    ("rgba(255, 255, 255, 0.5)", "rgba(12, 13, 14, 0.5)", "rgba(224, 219, 212, 0.5)", "rgba(37, 39, 40, 0.5)"),
    ("rgba(0, 0, 0, 0.1)", "rgba(0, 0, 0, 0.1)", "rgba(224, 219, 212, 0.1)", "rgba(127, 119, 105, 0.1)"),
    ("rgba(29, 155, 240, 0.2)", "rgba(25, 97, 144, 0.2)", "rgba(67, 147, 198, 0.2)", "rgba(21, 85, 127, 0.2)"),
];

fn check(p: &Painter, table: &[(&str, &str, &str, &str)]) {
    let mut wrong = Vec::new();
    for &(input, bg, text, border) in table {
        let c = color::parse(input).unwrap();
        for (role, want) in [(Role::Bg, bg), (Role::Text, text), (Role::Border, border)] {
            let got = p.css(c, role);
            if got != want {
                wrong.push(format!("{input} {role:?}: Dark Reader {want}, ours {got}"));
            }
        }
    }
    assert!(wrong.is_empty(), "{} differ:
{}", wrong.len(), wrong.join("
"));
}

#[test]
fn default_theme_matches_dark_reader() {
    check(&Painter::new(Adjust::default()), DEFAULT);
}

#[test]
fn adjusted_theme_matches_dark_reader() {
    check(&Painter::new(Adjust { brightness: 90.0, contrast: 110.0, grayscale: 20.0, sepia: 10.0 }), ADJUSTED);
}
