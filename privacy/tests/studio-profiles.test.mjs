// Tests for style profiles (privacy/modules/VeilrynStudioProfiles.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkProfile, parseProfileFile, parseList, PRESETS, MAX_PROFILES } from "../modules/VeilrynStudioProfiles.sys.mjs";

// A complete, valid profile, with overrides for the test to break.
const good = (prefs = {}) => ({
  format: "veilryn-style-profile",
  schema: 1,
  id: "p-test",
  name: "Test",
  prefs: {
    "veilryn.studio.palette": "crimson",
    "veilryn.accent": "cyan",
    "veilryn.density.compact": true,
    "veilryn.tabs.square": false,
    "veilryn.font.chakra": true,
    "veilryn.studio.colors": { accent: "#00ff00" },
    ...prefs,
  },
});

test("a complete profile is accepted and comes back clean", () => {
  const clean = checkProfile(good());
  assert.equal(clean.name, "Test");
  assert.deepEqual(clean.prefs["veilryn.studio.colors"], { accent: "#00ff00" });
});

test("only appearance settings are allowed: privacy, security, network and extension prefs are refused", () => {
  for (const pref of [
    "network.proxy.type",
    "privacy.resistFingerprinting",
    "privacy.fingerprintingProtection",
    "signon.rememberSignons",
    "extensions.autoDisableScopes",
    "veilryn.studio.css.enabled",
    "veilryn.studio.css.profiles",
    "dom.webgpu.enabled",
    "__proto__",
    "constructor",
  ]) {
    assert.throws(() => checkProfile(good({ [pref]: true })), /not a setting a style profile can hold/, pref);
  }
});

test("values must be the right type and a known choice", () => {
  assert.throws(() => checkProfile(good({ "veilryn.studio.palette": "nope" })), /invalid value/);
  assert.throws(() => checkProfile(good({ "veilryn.studio.palette": ["crimson"] })), /invalid value/);
  assert.throws(() => checkProfile(good({ "veilryn.accent": "red" })), /invalid value/);
  assert.throws(() => checkProfile(good({ "veilryn.density.compact": "yes" })), /invalid value/);
  // A colour that the engine would drop is an error, not a silent gap.
  assert.throws(() => checkProfile(good({ "veilryn.studio.colors": { accent: "red", "text-primary": "#fff" } })), /invalid value/);
  assert.throws(() => checkProfile(good({ "veilryn.studio.colors": { accent: "url(https://x.test)" } })), /invalid value/);
  assert.throws(() => checkProfile(good({ "veilryn.studio.colors": [] })), /invalid value/);
});

test("every setting must be present, and the header must be right", () => {
  const missing = good();
  delete missing.prefs["veilryn.tabs.square"];
  assert.throws(() => checkProfile(missing), /missing/);
  assert.throws(() => checkProfile({ ...good(), format: "other" }), /Not a valid/);
  assert.throws(() => checkProfile({ ...good(), schema: 2 }), /Not a valid/);
  assert.throws(() => checkProfile({ ...good(), id: "../../x" }), /Not a valid/);
  assert.throws(() => checkProfile({ ...good(), name: "   " }), /Not a valid/);
  assert.throws(() => checkProfile(null), /Not a valid/);
});

test("a file is size-limited and must parse", () => {
  assert.throws(() => parseProfileFile("x".repeat(70 * 1024)), /Not a valid/);
  assert.throws(() => parseProfileFile("{not json"), SyntaxError);
  assert.equal(parseProfileFile(JSON.stringify(good())).id, "p-test");
});

test("round trip: a saved profile reads back exactly", () => {
  const clean = checkProfile(good());
  const again = parseProfileFile(JSON.stringify(clean, null, 2));
  assert.deepEqual(again.prefs, clean.prefs);
  assert.equal(again.name, clean.name);
});

test("the built-in profiles are all valid", () => {
  assert.equal(PRESETS.length, 8);
  for (const p of PRESETS) {
    assert.doesNotThrow(() => checkProfile({ format: "veilryn-style-profile", schema: 1, id: p.id, name: p.name, prefs: p.prefs }), p.id);
  }
});

test("the saved list is parsed as untrusted", () => {
  const list = parseList(JSON.stringify([
    { id: "p-a", name: " One " },
    { id: "p-a", name: "duplicate" },
    { id: "../x", name: "path" },
    { id: "p-b", name: "" },
    { id: "p-c" },
    7,
  ]));
  assert.deepEqual(list, [{ id: "p-a", name: "One" }]);
  assert.equal(parseList(JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ id: `p-${i}`, name: "a" })))).length, MAX_PROFILES);
  assert.deepEqual(parseList("nope"), []);
});
