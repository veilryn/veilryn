// Tests for the Customization Studio engine's pure parts (privacy/modules/VeilrynStudio.sys.mjs).
// Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  sanitizeColor, sanitizeGradient, sanitizeName, parseColors, parseUserPalettes, parsePaletteFile, paletteFile,
  colorChannels, channelsToHex, contrastRatio, resolveTokens, buildSheet,
  PALETTES, SLOTS, SHADES, RULES, GRADIENT_TARGETS, MAX_USER_PALETTES,
} from "../modules/VeilrynStudio.sys.mjs";

const CHROME_CSS = readFileSync(new URL("../../branding/firefox/content/veilryn-chrome.css", import.meta.url), "utf8");
const CONTENT_CSS = readFileSync(new URL("../../branding/firefox/content/veilryn-content.css", import.meta.url), "utf8");

// Every line is one @-moz-document block for chrome or Veilryn's own pages, with balanced braces, so nothing escapes.
function assertScoped(css) {
  for (const line of css.trim().split("\n")) {
    assert.match(line, /^@-moz-document (url(-prefix)?\("(chrome:\/\/|about:[a-z]+)"\)(, )?)+ \{ /);
    let depth = 0;
    for (const [i, c] of [...line].entries()) {
      depth += c == "{" ? 1 : c == "}" ? -1 : 0;
      assert.ok(depth > 0 || c != "}" || i == line.length - 1, `block closed early: ${line}`);
      assert.ok(depth >= 0);
    }
    assert.equal(depth, 0);
  }
}

test("sanitizeColor accepts hex and numeric rgb only", () => {
  for (let ok of ["#000", "#0a0B", "#112233", "#11223344", "rgb(1, 2, 3)", "rgba(10,20,30,0.5)", "rgb(10% 20% 30% / 40%)"]) {
    assert.equal(sanitizeColor(ok), ok);
  }
  for (let bad of ["red", "#12", "#1234567", "url(https://x)", "#000;}", "#000 } body { color: red", "rgb(1,2,3);x", "var(--a)", "", null, 5, "rgb(1,2)"]) {
    assert.equal(sanitizeColor(bad), null, String(bad));
  }
});

test("parseColors drops unknown slots, bad values and bad JSON", () => {
  assert.deepEqual(parseColors('{"accent":"#ff0000","nope":"#fff","border":"red"}'), { accent: "#ff0000" });
  assert.deepEqual(parseColors("not json"), {});
  assert.deepEqual(parseColors("[1,2]"), {});
  assert.deepEqual(parseColors('{"__proto__":"#fff"}'), {});
  assert.deepEqual(parseColors("x".repeat(20000)), {});
});

test("palettes are complete and valid", () => {
  for (let [id, p] of Object.entries(PALETTES)) {
    for (let [slot, value] of Object.entries(p.colors)) {
      assert.ok(SLOTS.some(s => s.id == slot), `${id}: unknown slot ${slot}`);
      assert.ok(sanitizeColor(value), `${id}: bad ${slot}`);
    }
  }
  assert.equal(Object.keys(PALETTES).length, 11);
});

test("buildSheet: default makes no sheet; overrides stay inside the scopes", () => {
  assert.equal(buildSheet(resolveTokens("veilryn", {})), "");
  assert.equal(buildSheet(resolveTokens("unknown-id", {})), "");
  let css = buildSheet(resolveTokens("crimson", { accent: "#00ff00", "urlbar-bg": "#010203" }));
  assert.match(css, /^@-moz-document url-prefix\("chrome:\/\/"\) \{ :root \{ /);
  assert.match(css, /--veil-accent: #00ff00;/);
  // urlbar-bg is chrome-only: it must not be in the about: pages block.
  let contentBlock = css.split("\n")[1];
  assert.doesNotMatch(contentBlock, /urlbar-bg/);
  assert.match(contentBlock, /--veil-accent: #00ff00;/);
  assertScoped(css);
});

test("every shade the sheets use is defined, and the engine derives the same set", () => {
  let used = (text) => new Set([...text.matchAll(/var\(--veil-shade-([a-z-]+)\)/g)].map(m => m[1]));
  let defined = (text) => new Set([...text.matchAll(/--veil-shade-([a-z-]+):\s*#[0-9A-Fa-f]{6};/g)].map(m => m[1]));
  let chromeIds = SHADES.filter(s => s.scope == "chrome").map(s => s.id).sort();
  let contentIds = SHADES.filter(s => s.scope == "content").map(s => s.id).sort();
  // Each sheet defines exactly its scope's shades (defaults), and uses only those.
  assert.deepEqual([...defined(CHROME_CSS)].sort(), chromeIds);
  assert.deepEqual([...defined(CONTENT_CSS)].sort(), contentIds);
  for (let id of used(CHROME_CSS)) assert.ok(defined(CHROME_CSS).has(id), `chrome: ${id} used but not defined`);
  for (let id of used(CONTENT_CSS)) assert.ok(defined(CONTENT_CSS).has(id), `content: ${id} used but not defined`);
});

test("a palette derives shades in both scopes; no override means no sheet at all", () => {
  let css = buildSheet(resolveTokens("synthwave", {}));
  for (let s of SHADES) {
    assert.ok(css.includes(`--veil-shade-${s.id}: ${s.expr};`), s.id);
  }
  assert.equal(buildSheet(resolveTokens("veilryn", {})), "");
});

test("sanitizeGradient rebuilds valid linear gradients and rejects everything else", () => {
  assert.equal(sanitizeGradient("linear-gradient( 90deg , #000 0% , rgba(1, 2, 3, 0.5) 100% )"), "linear-gradient(90deg, #000 0%, rgba(1, 2, 3, 0.5) 100%)");
  for (const bad of [
    "linear-gradient(400deg, #000 0%, #fff 100%)", "linear-gradient(90deg, #000 0%)", "radial-gradient(#000 0%, #fff 100%)",
    "linear-gradient(90deg, #000 0%, #fff 101%)", "linear-gradient(90deg, url(x) 0%, #fff 100%)",
    "linear-gradient(90deg, #000 0%, #fff 100%); } body { color: red", "linear-gradient(90deg, #000 0%, #fff 100%), url(https://x)",
    "linear-gradient(90deg, #000 0%, #111 1%, #222 2%, #333 3%, #444 4%, #555 5%)", null,
  ]) {
    assert.equal(sanitizeGradient(bad), null, String(bad));
  }
  const g = "linear-gradient(90deg, #000 0%, #fff 100%)";
  assert.deepEqual(parseColors(JSON.stringify({ "tabbar-bg": g, accent: g })), { "tabbar-bg": g }, "only gradient slots");
});

test("slots without a default act only through their rule, and only once set", () => {
  const ids = new Set(SLOTS.map(s => s.id));
  for (const rule of RULES) {
    for (const id of rule.slots) {
      assert.ok(ids.has(id), id);
      if (rule.scopes.some(s => s != "chrome")) assert.ok(SLOTS.find(s => s.id == id).content, `${id} must be declared on about: pages`);
    }
    assert.equal((rule.css.match(/\{/g) || []).length, (rule.css.match(/\}/g) || []).length);
  }
  for (const id of Object.keys(GRADIENT_TARGETS)) assert.ok(SLOTS.find(s => s.id == id).gradient, id);
  // Every slot without a default in the sheets has a rule.
  for (const { id } of SLOTS) {
    if (!new RegExp(`--veil-${id}:`).test(CHROME_CSS + CONTENT_CSS)) assert.ok(RULES.some(r => r.slots.includes(id)), `${id} does nothing`);
  }
  const css = buildSheet({ selection: "#123456" });
  assert.match(css, /::selection \{ background-color: var\(--veil-selection\) !important; \}/);
  assert.doesNotMatch(css, /veil-shade|TabsToolbar|vp-root/, "one extra colour leaves the rest of the default look alone");
  assertScoped(css);
});

test("a gradient is only ever a background image", () => {
  const g = "linear-gradient(10deg, #000 0%, #fff 100%)";
  const css = buildSheet({ "tabbar-bg": g, "settings-bg": g });
  assert.match(css, /#TabsToolbar \{ background-image: linear-gradient\(10deg, #000 0%, #fff 100%\) !important; \}/);
  assert.doesNotMatch(css, /--veil-tabbar-bg:|var\(--veil-tabbar-bg\)/);
  assertScoped(css);
  assertScoped(buildSheet(Object.fromEntries(SLOTS.map(s => [s.id, "#010203"]))));
});

test("saved and imported palettes are validated", () => {
  const list = parseUserPalettes(JSON.stringify([{ name: " My\n  palette ", colors: { accent: "#fff", bad: "#000" } }, { name: "", colors: {} }, 5]));
  assert.deepEqual(list, [{ name: "My palette", colors: { accent: "#fff" } }]);
  assert.equal(parseUserPalettes(JSON.stringify(Array(80).fill({ name: "a", colors: {} }))).length, MAX_USER_PALETTES);
  assert.deepEqual(parseUserPalettes("{}"), []);
  assert.equal(sanitizeName("x".repeat(100)).length, 40);
  assert.deepEqual(parsePaletteFile(paletteFile("A", { accent: "#abcdef" })), { name: "A", colors: { accent: "#abcdef" } });
  for (const bad of ["nope", "{}", JSON.stringify({ format: "veilryn-palette", schema: 2, name: "A", colors: { accent: "#fff" } }),
    JSON.stringify({ format: "veilryn-palette", schema: 1, name: "A", colors: { accent: "url(x)" } }), "x".repeat(70000)]) {
    assert.throws(() => parsePaletteFile(bad));
  }
});

test("colour channels, hex and contrast", () => {
  assert.deepEqual(colorChannels("#f00"), [255, 0, 0, 1]);
  assert.deepEqual(colorChannels("rgb(0% 100% 0% / 50%)"), [0, 255, 0, 0.5]);
  assert.equal(channelsToHex([255, 0, 128, 0.5]), "#FF008080");
  assert.equal(channelsToHex([1, 2, 3, 1]), "#010203");
  assert.equal(Math.round(contrastRatio("#000", "#fff")), 21);
  assert.equal(contrastRatio("#777", "#777"), 1);
  assert.equal(contrastRatio("red", "#fff"), null);
});
