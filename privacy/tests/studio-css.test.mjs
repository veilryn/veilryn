// Tests for the custom CSS validator (privacy/modules/VeilrynStudioCSS.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCss, parseProfiles, MAX_CSS, MAX_PROFILES } from "../modules/VeilrynStudioCSS.sys.mjs";

const ok = css => assert.deepEqual(validateCss(css), [], css);
const bad = css => assert.notEqual(validateCss(css).length, 0, css);

test("ordinary interface CSS is accepted", () => {
  ok("");
  ok("#nav-bar { background: #123456 !important; }\n.tabbrowser-tab { min-height: 40px }");
  ok("@media (prefers-reduced-motion: no-preference) { #nav-bar { transition: 1s } }");
  ok("@keyframes a { to { opacity: .5 } } @font-face { font-family: x; src: local('Segoe UI'); }");
  ok('#a { background: url("data:image/png;base64,iVBORw0KGgo=") }');
  ok("#a { background: url(data:image/gif;base64,R0lGOD) } #b { background: url('chrome://branding/content/icon32.png') }");
  ok("/* url(https://example.com) in a comment is ignored */ #a { content: 'see @import' }");
  ok("#a { scroll-behavior: smooth; border-image-source: none }");
});

test("nothing that could load from outside gets through", () => {
  for (const css of [
    "#a { background: url(https://x.test/a) }",
    '#a { background: URL("http://x.test/a") }',
    "#a { background: url( '//x.test/a' ) }",
    "#a { background: url(file:///c:/a.png) }",
    "#a { background: url(moz-extension://abc/a.png) }",
    "#a { background: url(data:text/css,a) }",
    "#a { background: url(data:text/html;base64,AAAA) }",
    "#a { background: url(chrome://browser/skin/a.svg) }",
    "#a { background: url(chrome://branding/content/../../x) }",
    "#a { background: url(#frag) }",
    '#urlbar-input[value^="a"] { list-style-image: url("https://x.test/?k=a") }',
    '@import "https://x.test/a.css";',
    "@IMPORT url(data:image/png,x);",
    "@namespace svg url(data:image/png,x);",
    "@-moz-document url-prefix(https://) { a { color: red } }",
    "@document url(data:image/png,x) {}",
    "@charset 'utf-8';",
    '#a { background: image-set("https://x.test/a.png" 1x) }',
    "#a { --u: 'https://x.test/a'; background: -webkit-image-set(var(--u) 1x) }",
    "#a { background: cross-fade(url(data:image/png,a), url(data:image/png,b), 50%) }",
    "#a { background: -moz-element(#b) }",
    "#a { background: image('https://x.test/a.png') }",
    "@font-face { font-family: x; src: url(https://x.test/f.woff2) }",
    "#a { --x: url(https://x.test/a) }",
    "#a { -moz-binding: none }",
    "#a { behavior: x }",
    "#urlbar-input { background-image: attr(value url) }",
    "#a { content: attr(title) }",
  ]) {
    bad(css);
  }
});

test("disguises do not get through", () => {
  for (const css of [
    "#a { background: u\\72l(https://x.test) }",
    "@\\69mport 'x';",
    '#a { background: url("htt\\70s://x.test") }',
    // An unquoted url() is a single token: "/*" inside it must not hide what follows.
    "#a { background: url(data:image/png,/*) } #b { background: url(https://x.test) } /* */",
    "#a { background: url(data:image/png,x') } #b { background: url(https://x.test) } #c { content: ')' }",
    "/* a */ #b { background: url(https://x.test) } /* b */",
    "#a { content: '/*' } #b { background: url(https://x.test) } #c { content: '*/' }",
    "#a { content: 'unclosed } #b { color: red }",
    "/* unclosed",
    "#a { color: red }\u0000",
    // Emoji are two UTF-16 units: counting code points would shift the blanking and hide the url( below.
    "/*" + "\u{1F642}".repeat(40) + "*/ #a{content:'" + "z".repeat(60) + "'}#b{background:url(https://x.test/a)}",
    "#a { content: '" + "\u{1F642}".repeat(30) + "' } #b { background: url(https://x.test/a) }",
  ]) {
    bad(css);
  }
});

test("errors carry line numbers and string ids, and size and count are limited", () => {
  assert.deepEqual(validateCss("a {}\n\n@import 'x';"), [{ line: 3, id: "at-rule", args: { name: "@import" } }]);
  assert.deepEqual(validateCss("a { b: u\\72l(x) }").map(e => e.id), ["escape"]);
  assert.deepEqual(validateCss("a { b: url(https://x) }").map(e => e.id), ["url"]);
  assert.deepEqual(validateCss("a { b: image-set('x' 1x) }")[0].args, { name: "image-set()" });
  assert.equal(validateCss("@import 'x';\n".repeat(100)).length, 20);
  assert.equal(validateCss("a".repeat(MAX_CSS + 1)).length, 1);
  assert.equal(validateCss(null).length, 1);
});

test("blocks must be balanced, because stylesheets are joined", () => {
  assert.deepEqual(validateCss("a { color: red;\n\nb { }").map(e => [e.id, e.line]), [["brace-open", 1]]);
  assert.deepEqual(validateCss("a { }\n}").map(e => [e.id, e.line]), [["brace-close", 2]]);
  ok("a { content: '}' } /* { */ b { background: url(data:image/png;base64,{) }");
  ok("@media (min-width: 1px) { a { b: c } }");
});

test("the stylesheet list is parsed as untrusted", () => {
  const list = parseProfiles(JSON.stringify([
    { id: "custom", name: " My\n sheet ", enabled: true },
    { id: "custom", name: "duplicate", enabled: true },
    { id: "../../evil", name: "path", enabled: true },
    { id: "Upper", name: "case", enabled: true },
    { id: "ok-2", name: "", enabled: true },
    { id: "ok-3", name: "off", enabled: "yes" },
    7,
  ]));
  assert.deepEqual(list, [{ id: "custom", name: "My sheet", enabled: true }, { id: "ok-3", name: "off", enabled: false }]);
  assert.equal(parseProfiles(JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ id: `s${i}`, name: "a" })))).length, MAX_PROFILES);
  assert.deepEqual(parseProfiles("nope"), []);
  assert.deepEqual(parseProfiles("{}"), []);
});

test("enabled stylesheets may add up to more than one stylesheet's limit", () => {
  const sheet = "#nav-bar { padding: 1px !important }\n".repeat(Math.floor((150 * 1024) / 38));
  assert.deepEqual(validateCss(sheet), []);
  const joined = [sheet, sheet].join("\n");
  assert.equal(validateCss(joined)[0].id, "size", "one stylesheet's limit");
  assert.deepEqual(validateCss(joined, MAX_CSS * MAX_PROFILES), []);
});
