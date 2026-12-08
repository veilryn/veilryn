// Writes darkreader_colors.rs. Usage: node gen_darkreader_colors.mjs <Dark Reader checkout>
import {readFileSync, writeFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
const src = (f) => stripTypeScriptTypes(readFileSync(`${process.argv[2]}/src/${f}`, "utf8"))
  .replace(/^import[\s\S]*?from\s+'[^']*';/gm, "").replace(/^export /gm, "");
const mc = src("inject/dynamic-theme/modify-colors.ts");
const pick = (name) => { const i = mc.indexOf(`function ${name}(`); let j = mc.indexOf("\n}\n", i); return mc.slice(i, j + 3); };
const color = src("utils/color.ts");
const fn = (name) => { const i = color.indexOf(`function ${name}(`); const j = color.indexOf("\n}\n", i); return color.slice(i, j + 3); };
const code = [src("utils/math.ts"), src("generators/utils/matrix.ts"),
  fn("hslToRGB"), fn("rgbToHSL"), fn("toFixed"), fn("rgbToString"), fn("rgbToHexString"),
  "const MAX_BG_LIGHTNESS = 0.4; const MIN_FG_LIGHTNESS = 0.55;",
  pick("modifyBgHSL"), pick("modifyBlueFgHue"), pick("modifyFgHSL"), pick("modifyBorderHSL")].join("\n");
const M = new Function(code + "; return {createFilterMatrix, applyColorMatrix, hslToRGB, rgbToHSL, rgbToString, rgbToHexString, modifyBgHSL, modifyFgHSL, modifyBorderHSL};")();
const bgPole = M.rgbToHSL({r: 24, g: 26, b: 27}), fgPole = M.rgbToHSL({r: 232, g: 230, b: 227});
const modify = (rgb, role, adj) => {
  const hsl = M.rgbToHSL(rgb);
  const mod = role === "bg" ? M.modifyBgHSL(hsl, bgPole) : role === "text" ? M.modifyFgHSL(hsl, fgPole) : M.modifyBorderHSL(hsl, fgPole, bgPole);
  const {r, g, b, a} = M.hslToRGB(mod);
  const [rf, gf, bf] = M.applyColorMatrix([r, g, b], M.createFilterMatrix({mode: 0, ...adj}));
  return a === 1 ? M.rgbToHexString({r: rf, g: gf, b: bf}) : M.rgbToString({r: rf, g: gf, b: bf, a});
};
const samples = ["ffffff","000000","f7f9f9","eff3f4","cfd9de","536471","0f1419","1d9bf0","1a73e8","0000ee","0645ad","ff0000","00ff00","ffff00","fafad2","e8f5e9","e3f2fd","fff3e0","ff9800","4caf50","9c27b0","808080","333333","eeeeee","202122","a2a9b1","f8f9fa","c8ccd1","d33333","00bcd4","ffc0cb","123456","abcdef","7f8081"];
const rows = [];
const def = {brightness: 100, contrast: 100, grayscale: 0, sepia: 0};
const adj = {brightness: 90, contrast: 110, grayscale: 20, sepia: 10};
for (const [name, a] of [["DEFAULT", def], ["ADJUSTED", adj]]) {
  const out = [];
  for (const hex of samples) {
    const n = parseInt(hex, 16), rgb = {r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1};
    out.push(`    ("#${hex}", "${modify(rgb, "bg", a)}", "${modify(rgb, "text", a)}", "${modify(rgb, "border", a)}"),`);
  }
  for (const [r, g, b, al] of [[255,255,255,0.5],[0,0,0,0.1],[29,155,240,0.2]]) {
    const rgb = {r, g, b, a: al};
    out.push(`    ("rgba(${r}, ${g}, ${b}, ${al})", "${modify(rgb, "bg", a)}", "${modify(rgb, "text", a)}", "${modify(rgb, "border", a)}"),`);
  }
  rows.push(`const ${name}: &[(&str, &str, &str, &str)] = &[\n${out.join("\n")}\n];`);
}
writeFileSync(new URL("darkreader_colors.rs", import.meta.url), `// Written by gen_darkreader_colors.mjs: expected values computed by running Dark Reader 4.9.135's own functions
// (src/inject/dynamic-theme/modify-colors.ts, utils/color.ts, utils/math.ts,
// generators/utils/matrix.ts; MIT, Copyright (c) 2026 Dark Reader Ltd.) on each sample.
// Columns: input, background, text, border.

use veilryn_dark_mode::{color, dynamic::{Adjust, Painter, Role}};

${rows.join("\n\n")}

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
    assert!(wrong.is_empty(), "{} differ:\n{}", wrong.len(), wrong.join("\n"));
}

#[test]
fn default_theme_matches_dark_reader() {
    check(&Painter::new(Adjust::default()), DEFAULT);
}

#[test]
fn adjusted_theme_matches_dark_reader() {
    check(&Painter::new(Adjust { brightness: 90.0, contrast: 110.0, grayscale: 20.0, sepia: 10.0 }), ADJUSTED);
}
`);
console.log("written");
