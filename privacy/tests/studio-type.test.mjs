// Tests for fonts and toolbar icons (privacy/modules/VeilrynStudioFonts and VeilrynStudioIcons). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AREAS, cleanFamily, parseFonts, fontRules } from "../modules/VeilrynStudioFonts.sys.mjs";
import { BUTTONS, STYLES, MAX_BYTES, iconUri, forbiddenText, rebuildSvg, cleanSvgText, parseIcons, buildIconSheet } from "../modules/VeilrynStudioIcons.sys.mjs";
import { buildSheet, parseMotion } from "../modules/VeilrynStudio.sys.mjs";
import { parseAnimations } from "../modules/VeilrynStudioAnimations.sys.mjs";
import { parseLayout } from "../modules/VeilrynStudioLayout.sys.mjs";

const sheet = fonts => buildSheet({}, parseMotion(), parseAnimations(), parseLayout(), fonts);
const ftl = readFileSync(new URL("../../branding/firefox/locales/en-US/veilryn-studio.ftl", import.meta.url), "utf8");

test("no font, no rules", () => {
  assert.equal(sheet(parseFonts()), "");
  assert.deepEqual(fontRules(parseFonts("nope")), { ui: [], settings: [], pages: [] });
});

test("a family name cannot leave its CSS string", () => {
  for (const good of ["Georgia", "Segoe UI Variable", "Noto Sans CJK JP", "MS Gothic", "游ゴシック", "Source-Code_Pro 2.0", ".SystemFont"]) assert.equal(cleanFamily(good), good);
  for (const bad of ['a"b', "a'b", "a\\b", "a;b", "a{b}", "a}@import", "a<b", "a\nb", "a\u202eb", "a(b)", "a,b", "a/*", " Georgia", "Georgia ", "", "x".repeat(65), 5, null]) assert.equal(cleanFamily(bad), null, JSON.stringify(bad));
  const css = sheet(parseFonts(JSON.stringify({ ui: { family: 'x"; } * { display: none } "', weight: "1; }", spacing: 1e9 } })));
  assert.doesNotMatch(css, /display/);
  assert.match(css, /letter-spacing: 2px/);
});

test("fonts reach browser windows and Veilryn's pages, never websites or the developer tools", () => {
  const all = Object.fromEntries(Object.entries(AREAS).map(([area, names]) => [area, Object.fromEntries(names.map(n => [n, n == "family" ? "Georgia" : 15]))]));
  const parsed = parseFonts(JSON.stringify(all));
  assert.equal(parsed.ui.weight, 300);
  const css = sheet(parsed);
  for (const block of css.trim().split("\n")) {
    assert.match(block, /^@-moz-document url(-prefix)?\("(chrome:\/\/(browser\/|global\/)?|about:)/);
    assert.equal(block.split("{").length, block.split("}").length);
    if (block.includes("font-family")) assert.doesNotMatch(block.split("{")[0], /url-prefix\("chrome:\/\/"\)|neterror|certerror/);
  }
  assert.match(css, /"Georgia", monospace/);
});

// A hand-built stand-in for a parsed document: what rebuildSvg is given.
const SVG = "http://www.w3.org/2000/svg";
const node = (localName, attributes = {}, children = [], namespaceURI = SVG) => ({ localName, namespaceURI, attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })), children });
const svg = (children, attributes = { viewBox: "0 0 16 16" }) => node("svg", attributes, children);

test("an icon is written again from allowed parts only", () => {
  const out = rebuildSvg(
    svg(
      [
        node("script", {}, []),
        node("foreignObject", {}, [node("body", {}, [], "http://www.w3.org/1999/xhtml")]),
        node("image", { href: "https://example.com/x.png" }),
        node("use", { href: "#a" }),
        node("animate", { attributeName: "href" }),
        node("set"),
        node("style"),
        node("a", { href: "javascript:alert(1)" }),
        node("path", { d: "M0 0h16v16z", onclick: "alert(1)", href: "https://example.com", "xlink:href": "javascript:x", "xml:base": "https://example.com/", filter: "url(#f)", class: "a", fill: "url(https://example.com/#a)", stroke: "url(#ok)" }),
      ],
      { viewBox: "0 0 16 16", onload: "alert(1)", width: "9000", height: "9000" }
    )
  );
  assert.equal(out.svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><path d="M0 0h16v16z" stroke="url(#ok)"></path></svg>');
  for (const name of ["<script>", "<foreignObject>", "<image>", "<use>", "onclick", "onload", "href", "filter", "fill"]) assert.ok(out.dropped.includes(name), name);
});

test("values are checked, and editor style attributes keep only allowed paint", () => {
  const bad = rebuildSvg(svg([node("path", { d: 'M0"/><script>', transform: "url(x)", "stroke-width": "1;x", id: 'a"b', style: "fill:#ff0000; stroke : url(https://example.com/a) ; filter:blur(2px); opacity:.5" })]));
  assert.match(bad.svg, /<path fill="#ff0000" opacity="\.5"><\/path>/);
  assert.ok(bad.dropped.includes("style filter"));
  const good = rebuildSvg(svg([node("defs", {}, [node("linearGradient", { id: "g", gradientUnits: "userSpaceOnUse" }, [node("stop", { offset: "0", "stop-color": "context-fill" })])]), node("rect", { x: "1", y: "1", width: "4", height: "4", fill: "url(#g)", transform: "rotate(45 8 8) translate(1,1)" })]));
  assert.deepEqual(good.dropped, []);
});

test("no value can stall the check", () => {
  const hostile = ["rotate()" + " ".repeat(60000) + "!", "rotate(1) ".repeat(60) + "!", "rotate(1)" + " , ".repeat(300) + "!", "rotate(" + "1 ".repeat(450) + "!"];
  const start = performance.now();
  for (const value of hostile) {
    for (const name of ["transform", "gradientTransform", "d", "points", "stroke-width", "fill", "viewBox", "preserveAspectRatio"]) {
      rebuildSvg(svg([node("path", { [name]: value })]));
    }
    rebuildSvg(svg([node("path", { style: value })]));
  }
  assert.ok(performance.now() - start < 500, `${performance.now() - start} ms`);
  assert.match(rebuildSvg(svg([node("path", { transform: " translate(1, 2) ,rotate( 45 ) " })])).svg, /transform="translate\(1, 2\) ,rotate\( 45 \)"/);
});

test("not an icon: wrong root, nothing to draw, no size, too deep, too many", () => {
  assert.equal(rebuildSvg(node("html", {}, [], "http://www.w3.org/1999/xhtml")), null);
  assert.equal(rebuildSvg(node("svg", {}, [], "urn:x")), null);
  assert.equal(rebuildSvg(svg([node("script")])), null);
  assert.equal(rebuildSvg(svg([node("path")], {})), null);
  assert.match(rebuildSvg(svg([node("path")], { width: "24px", height: "24" })).svg, /viewBox="0 0 24 24"/);
  let deep = node("path");
  for (let i = 0; i < 30; i++) deep = node("g", {}, [deep]);
  assert.equal(rebuildSvg(svg([deep])), null);
  assert.equal(rebuildSvg(svg(Array.from({ length: 2001 }, () => node("path")))), null);
});

test("entity definitions, stylesheets and oversized files are refused before parsing", () => {
  let parsed = 0;
  const parse = () => (parsed++, { documentElement: svg([node("path")]) });
  for (const text of ['<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg/>', '<?xml-stylesheet href="https://example.com/x.css"?><svg/>', "<!entity x><svg/>", "x".repeat(MAX_BYTES + 1), 5]) {
    assert.equal(cleanSvgText(text, parse), null);
  }
  assert.equal(parsed, 0);
  assert.ok(forbiddenText("<!doctype svg>"));
  assert.ok(cleanSvgText("<svg/>", parse));
  assert.equal(cleanSvgText("junk", () => ({ documentElement: node("parsererror", {}, [], "urn:x") })), null);
});

// The built-in icons are tiny and regular: enough of a parser to hand them to the same check.
function miniParse(text) {
  const root = { children: [] };
  const stack = [root];
  for (const [, close, tag, attributes] of text.matchAll(/<(\/?)(\w+)([^>]*)>/g)) {
    if (close) stack.pop();
    else {
      const item = node(tag, Object.fromEntries([...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m => [m[1], m[2]])));
      stack.at(-1).children.push(item);
      stack.push(item);
    }
  }
  return { documentElement: root.children[0] };
}

test("every built-in icon passes the check unchanged in substance, for every button", () => {
  assert.deepEqual(Object.keys(STYLES.line), Object.keys(BUTTONS));
  for (const [button, text] of Object.entries(STYLES.line)) {
    const out = cleanSvgText(text, miniParse);
    assert.ok(out, button);
    assert.deepEqual(out.dropped, [], button);
  }
});

test("icon settings and sheet", () => {
  assert.deepEqual(parseIcons('{"style":"x","custom":{"back":"../../a","home":"ico-1-a","evil":"ico-1-b"}}'), { style: "veilryn", custom: { home: "ico-1-a" } });
  assert.equal(buildIconSheet(parseIcons("{}")), "");
  const css = buildIconSheet(parseIcons('{"style":"line"}'));
  assert.ok(css.startsWith('@-moz-document url("chrome://browser/content/browser.xhtml") { @media not (forced-colors) {'));
  assert.equal(css.match(/list-style-image: url\("data:image\/svg\+xml,[^"]*"\)/g).length, Object.keys(BUTTONS).length);
});

test("theme paints become the palette's colour, and nothing else can be slipped in as one", () => {
  const svg = '<svg fill="context-fill" stroke="currentColor" fill-opacity="context-fill-opacity"></svg>';
  const out = decodeURIComponent(iconUri(svg, "#123456"));
  assert.match(out, /fill="#123456" stroke="#123456" fill-opacity="1"/);
  assert.doesNotMatch(decodeURIComponent(iconUri(svg, '"><script>')), /script/);
  assert.doesNotMatch(decodeURIComponent(buildIconSheet(parseIcons('{"style":"line"}'), {}, "rgb(1,2,3)")), /context-fill/);
});

test("every area, setting, button and style has a label", () => {
  const ids = [
    ...Object.entries(AREAS).flatMap(([area, names]) => [`type-${area}`, `type-${area}-keywords`, ...names.map(n => `type-${n}`)]),
    ...Object.keys(BUTTONS).map(b => `icon-${b}`),
    ...Object.keys(STYLES).map(s => `icon-style-${s}`),
  ];
  for (const id of ids) assert.match(ftl, new RegExp(`\\nveilryn-studio-${id} =`), id);
});
