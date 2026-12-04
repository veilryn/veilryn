// Tests for the Customization Studio engine's pure parts (privacy/modules/VeilrynStudio.sys.mjs).
// Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeColor, parseColors, resolveTokens, buildSheet, PALETTES, SLOTS } from "../modules/VeilrynStudio.sys.mjs";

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
  // Exactly two blocks, each opened and closed once: nothing can escape the scope.
  assert.equal((css.match(/\{/g) || []).length, 4);
  assert.equal((css.match(/\}/g) || []).length, 4);
});
