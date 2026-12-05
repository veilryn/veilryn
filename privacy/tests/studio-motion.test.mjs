// Tests for animations and effects (privacy/modules/VeilrynStudio.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MOTION_PRESETS, SHADOW_MEDIA, parseMotion, motionRules, buildSheet } from "../modules/VeilrynStudio.sys.mjs";

const css = name => readFileSync(new URL(`../../branding/firefox/content/${name}`, import.meta.url), "utf8");

test("the default motion writes nothing", () => {
  assert.equal(buildSheet({}, parseMotion()), "");
  assert.equal(buildSheet({}), "");
  for (const preset of MOTION_PRESETS.filter(p => p != "custom")) {
    assert.deepEqual(motionRules(parseMotion(preset)), { chrome: [], content: [] }, preset);
  }
});

test("custom values and effects are numbers in range; nothing a pref holds is copied into the sheet", () => {
  const bad = parseMotion(
    "custom; } body {",
    JSON.stringify({ speed: "1s; } body {", travel: 1e9, easing: "ease; } * { display: none" }),
    JSON.stringify({ glow: null, shadow: -5, hover: "url(https://example.com)" })
  );
  assert.deepEqual(bad, { preset: "default", speed: 100, travel: 16, easing: "standard", glow: 0, shadow: 0, hover: 0 });
  assert.deepEqual(parseMotion("custom", "nope", "[1]"), { ...parseMotion("custom"), travel: 4 });
  assert.deepEqual([parseMotion("custom", '{"speed":-1}').speed, parseMotion("custom", '{"speed":9999}').speed, parseMotion("custom", '{"speed":1e999}').speed], [0, 300, 100]);
  const sheet = buildSheet({}, parseMotion("custom", '{"speed":250,"travel":9,"easing":"spring"}', '{"glow":50,"shadow":100,"hover":100}'));
  assert.match(sheet, /--veil-motion-scale: 2\.5;/);
  assert.match(sheet, /--veil-motion-travel: -9px/);
  assert.doesNotMatch(sheet, /example|NaN|Infinity|undefined/);
});

test("custom motion yields to reduced motion; effects never reach websites", () => {
  const rules = motionRules(parseMotion("custom", "{}", '{"glow":10,"shadow":10,"hover":10}'));
  for (const list of [rules.chrome, rules.content]) {
    assert.match(list[0], /^@media \(prefers-reduced-motion: no-preference\)/);
  }
  assert.equal(rules.content.length, 1);
  const sheet = buildSheet({}, parseMotion("custom"));
  for (const block of sheet.trim().split("\n")) {
    assert.match(block, /^@-moz-document url(-prefix)?\(/);
  }
  assert.doesNotMatch(sheet, /@-moz-document[^{]*(http|data|file):/);
});

test("the menu shadow only where Firefox draws shadows in CSS", () => {
  const rules = motionRules(parseMotion("default", "{}", '{"shadow":50}')).chrome;
  assert.equal(rules.length, 1);
  assert.ok(rules[0].startsWith(`@media ${SHADOW_MEDIA} {`), rules[0]);
  assert.match(SHADOW_MEDIA, /not \(-moz-platform: macos\)/);
  assert.match(SHADOW_MEDIA, /-moz-gtk-csd-transparency-available/);
});

test("both Veilryn sheets hold the same presets, one for each preset but default and custom", () => {
  const presets = text => text.split("\n").map(l => l.trim()).filter(l => l.startsWith('@media -moz-pref("veilryn.studio.motion"') && l.includes("--veil-motion-scale:"));
  const chrome = presets(css("veilryn-chrome.css"));
  assert.deepEqual(chrome, presets(css("veilryn-content.css")));
  assert.deepEqual(chrome.map(l => /"veilryn\.studio\.motion", "([a-z]+)"/.exec(l)[1]), MOTION_PRESETS.filter(p => p != "default" && p != "custom"));
});

test("no motion override can reach zero length, which would never end", () => {
  const section = css("veilryn-chrome.css").split("8b. MOTION PRESETS")[1];
  const timed = section.split("\n").filter(l => /duration[a-z-]*:|--veil-transition:|--tab-width-transition:/.test(l) && !l.includes("/*"));
  assert.ok(timed.length >= 11);
  for (const line of timed) {
    assert.match(line, /max\(1ms, calc\(\d+ms \* var\(--veil-motion-scale, 1\)\)\)/, line);
  }
});
