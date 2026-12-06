// Tests for size and shape settings (privacy/modules/VeilrynStudioLayout.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GROUPS, parseGroup, parseLayout, layoutRules } from "../modules/VeilrynStudioLayout.sys.mjs";
import { buildSheet, parseMotion } from "../modules/VeilrynStudio.sys.mjs";
import { parseAnimations } from "../modules/VeilrynStudioAnimations.sys.mjs";

test("nothing is written until something is set", () => {
  assert.deepEqual(layoutRules(parseLayout()), []);
  assert.deepEqual(layoutRules(parseLayout("{}", "nope")), []);
  assert.equal(buildSheet({}), "");
});

test("settings are untrusted: numbers clamped, other values dropped, nothing copied into the sheet", () => {
  const bad = parseGroup("tabs", JSON.stringify({ height: 1e9, font: -3, spacing: "4px; } body {", close: "} * {", layout: "icons", extra: 1 }));
  assert.deepEqual([bad.height, bad.font, bad.spacing, bad.close, bad.layout, bad.extra], [48, 9, null, "default", "icons", undefined]);
  assert.match(layoutRules(parseLayout('{"minWidth":200,"maxWidth":100}'))[0], /--veil-tab-max-width: 200px/);
});

test("every setting alone makes balanced CSS for browser windows only", () => {
  for (const [group, { numbers, choices }] of Object.entries(GROUPS)) {
    const settings = [...Object.entries(numbers).flatMap(([n, range]) => range.map(v => [n, v])), ...Object.entries(choices).flatMap(([n, list]) => list.slice(1).map(v => [n, v]))];
    for (const [name, value] of settings) {
      const json = JSON.stringify({ [name]: value });
      const layout = group == "tabs" ? parseLayout(json) : parseLayout("{}", json);
      const sheet = buildSheet({}, parseMotion(), parseAnimations(), layout);
      assert.ok(sheet.startsWith('@-moz-document url-prefix("chrome://")'), `${name}=${value}`);
      // Everything is in the first block, the browser windows' one; the other holds an empty :root only.
      for (const other of sheet.trim().split("\n").slice(1)) assert.match(other, /\{ :root \{\s+\} \}$/, `${name}=${value}`);
      assert.equal(sheet.split("{").length, sheet.split("}").length, `${name}=${value}`);
      assert.doesNotMatch(sheet, /NaN|undefined|null/, `${name}=${value}`);
    }
  }
});

test("closing tabs can still shrink, and the address bar keeps a focus ring", () => {
  const icons = layoutRules(parseLayout('{"layout":"icons"}')).find(r => r.includes("min-width: 46px"));
  assert.match(icons, /\[fadein\]/);
  for (const urlFocus of GROUPS.chrome.choices.urlFocus.slice(1)) {
    assert.match(layoutRules(parseLayout("{}", JSON.stringify({ urlFocus }))).join(), /box-shadow: 0 0 0 1px/);
  }
});

test("every setting and choice has a label", () => {
  const ftl = readFileSync(new URL("../../branding/firefox/locales/en-US/veilryn-studio.ftl", import.meta.url), "utf8");
  for (const { numbers, choices } of Object.values(GROUPS)) {
    for (const name of [...Object.keys(numbers), ...Object.keys(choices)]) assert.ok(ftl.includes(`veilryn-studio-look-${name} = `), name);
    for (const [name, list] of Object.entries(choices)) for (const v of list) assert.ok(ftl.includes(`veilryn-studio-look-${name}-${v} = `), `${name}-${v}`);
  }
});
