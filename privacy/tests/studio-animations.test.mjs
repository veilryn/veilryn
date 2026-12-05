// Tests for per-moment animation styles (privacy/modules/VeilrynStudioAnimations.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EVENTS, STYLES, LOOPS, SETS, LENGTH, stylesFor, framesFor, parseAnimations, animationRules, mark } from "../modules/VeilrynStudioAnimations.sys.mjs";
import { buildSheet, parseMotion } from "../modules/VeilrynStudio.sys.mjs";

const everything = style => parseAnimations(JSON.stringify(Object.fromEntries(Object.keys(EVENTS).map(e => [e, { style: EVENTS[e].loop ? "pulse" : style }]))));

test("nothing is written until a style is chosen", () => {
  assert.deepEqual(animationRules(parseAnimations("{}")), { chrome: [], newtab: [] });
  assert.equal(buildSheet({}, parseMotion(), parseAnimations("{}")), "");
});

test("one-shot styles end at rest, repeating ones end where they start; strength 0 is still", () => {
  const rest = { opacity: 1, transform: "none", filter: "none" };
  for (const style of Object.keys(STYLES)) {
    const frames = framesFor("tab-open", style, 100);
    assert.equal(frames[0].offset, 0, style);
    assert.deepEqual(frames.at(-1), { offset: 1, ...rest }, style);
    assert.ok(frames.every((f, i) => !i || f.offset > frames[i - 1].offset), style);
    assert.ok(framesFor("tab-open", style, 0).every(f => f.opacity === 1), style);
  }
  for (const style of Object.keys(LOOPS)) {
    const frames = framesFor("loading", style, 100);
    const { offset: a, ...first } = frames[0];
    const { offset: b, ...last } = frames.at(-1);
    assert.deepEqual([a, b], [0, 1], style);
    if (style != "rainbow") assert.deepEqual(first, last, style);
  }
});

test("settings are untrusted: unknown styles and moments are dropped, numbers clamped", () => {
  const bad = parseAnimations(JSON.stringify({ "tab-open": { style: "x; } body {", length: 1e9, strength: "50" }, loading: { style: "fade" }, "tab-close": { style: "__proto__", length: -4 }, evil: { style: "fade" } }));
  assert.deepEqual(bad["tab-open"], { style: "default", length: LENGTH[1], strength: 60 });
  assert.equal(bad.loading.style, "default");
  assert.deepEqual([bad["tab-close"].style, bad["tab-close"].length], ["default", LENGTH[0]]);
  assert.equal(bad.evil, undefined);
  assert.deepEqual(parseAnimations("nope"), parseAnimations());
});

test("every style of every moment makes plain CSS that yields to reduced motion and stays out of websites", () => {
  for (const [event, { loop }] of Object.entries(EVENTS)) {
    for (const style of stylesFor(event).slice(1)) {
      const rules = animationRules(parseAnimations(JSON.stringify({ [event]: { style, strength: 100 } })));
      const list = event == "newtab" ? rules.newtab : rules.chrome;
      assert.equal(list.length, 1, `${event}/${style}`);
      assert.match(list[0], /^@media \(prefers-reduced-motion: no-preference\) \{ @keyframes veil-/);
      assert.doesNotMatch(list[0], /NaN|undefined|Infinity|url\(/, `${event}/${style}`);
      assert.equal(list[0].split("{").length, list[0].split("}").length);
      assert.equal(/infinite/.test(list[0]), Boolean(loop));
    }
  }
  const sheet = buildSheet({}, parseMotion(), everything("glitch"));
  for (const block of sheet.trim().split("\n")) {
    assert.match(block, /^@-moz-document (url-prefix\("chrome:\/\/"\)|url\("about:newtab"\))/);
  }
});

test("a closing tab is shown for as long as its removal takes", () => {
  const [rule] = animationRules(parseAnimations('{"tab-close":{"style":"spin","length":400}}')).chrome;
  assert.match(rule, /reverse forwards/);
  assert.match(rule, /visibility: visible !important; transition: min-width max\(1ms, min\(1500ms, calc\(400ms/);
});

test("the motion preset none switches the moments off; themed sets are valid", () => {
  assert.equal(buildSheet({}, parseMotion("none"), everything("pop")), "");
  for (const [name, chosen] of Object.entries(SETS)) {
    const parsed = parseAnimations(JSON.stringify(chosen));
    for (const [event, value] of Object.entries(chosen)) assert.deepEqual(parsed[event], value, `${name}/${event}`);
  }
});

test("open menus are marked, but never a website's list of options", () => {
  const popup = (localName, inSelect) => {
    const marks = new Set();
    return { localName, marks, closest: selector => (inSelect && selector == "#ContentSelectDropdown" ? {} : null), toggleAttribute: (name, on) => (on ? marks.add(name) : marks.delete(name)) };
  };
  const menu = popup("menupopup", false);
  const select = popup("menupopup", true);
  const panel = popup("panel", false);
  for (const target of [menu, select, panel]) mark({ target, type: "popupshowing" });
  assert.deepEqual([menu.marks.size, select.marks.size, panel.marks.size], [1, 0, 0]);
  mark({ target: menu, type: "popuphidden" });
  assert.equal(menu.marks.size, 0);
});

test("every moment and style has a label", () => {
  const ftl = readFileSync(new URL("../../branding/firefox/locales/en-US/veilryn-studio.ftl", import.meta.url), "utf8");
  for (const event of Object.keys(EVENTS)) assert.ok(ftl.includes(`veilryn-studio-anim-${event} = `), event);
  for (const style of ["default", ...Object.keys(STYLES), ...Object.keys(LOOPS)]) assert.ok(ftl.includes(`veilryn-studio-anim-style-${style} = `), style);
  for (const name of Object.keys(SETS)) assert.ok(ftl.includes(`veilryn-studio-anim-set-${name} = `), name);
});
