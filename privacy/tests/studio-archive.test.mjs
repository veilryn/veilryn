// Tests for .veilryn files (privacy/modules/VeilrynStudioArchive.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KINDS, MAX_TOTAL, MAX_ENTRIES, PACK_PREFS, THEMES_PREF, forbiddenName, planEntries, parseManifest, packInfo, cleanText, lookPrefs, readProfile, prepare, buildEntries, parseThemes } from "../modules/VeilrynStudioArchive.sys.mjs";
import { PRESETS } from "../modules/VeilrynStudioProfiles.sys.mjs";
import { parseBackgrounds } from "../modules/VeilrynStudioBackgrounds.sys.mjs";
import { parseSoundSettings, parseKeyboardSettings, EVENTS } from "../modules/VeilrynStudioSounds.sys.mjs";
import { BUTTONS } from "../modules/VeilrynStudioIcons.sys.mjs";

const bytes = value => new TextEncoder().encode(typeof value == "string" ? value : JSON.stringify(value));
const entry = (name, size = 10) => ({ name, size, directory: false });
const manifest = (kind, extra = {}) => ["manifest.json", bytes({ format: "veilryn-export", schema: 1, kind, name: "x", ...extra })];
const archive = (kind, files = {}, extra) => ({ files: new Map([manifest(kind, extra), ...Object.entries(files).map(([n, v]) => [n, v instanceof Uint8Array ? v : bytes(v)])]), skipped: [] });
const have = { palettes: [], sheets: 0, profiles: 0, images: 0, customSounds: [], customIcons: [] };
const convert = { wallpaper: async b => b, sound: async b => b, preview: async b => (b.length > 1 ? b : null), icon: text => (text.includes("<svg") ? { svg: text, dropped: [] } : null) };
const refused = (promise, code) => assert.rejects(promise, e => e.code == code, code);

test("entry names that could be paths or run code refuse the whole file", () => {
  for (const name of ["../x.css", "css/../x.css", "/abs.css", "C:/x", "a\\b", "x.js", "css/x.MJS", "a.html", "a.xhtml", "run.exe", "icons/x.svgz", "./a", "a\u0000b", "a\u202eb", "", "x".repeat(101)]) {
    assert.ok(forbiddenName(name), JSON.stringify(name));
    assert.throws(() => planEntries([entry(name)]), e => e.code == "name", JSON.stringify(name));
  }
  const folder = (name, size = 0) => ({ name, size, directory: true });
  assert.deepEqual(planEntries([folder("css/"), entry("css/0.css")]).wanted.map(w => w.name), ["css/0.css"]);
  for (const bad of [folder("../"), folder("css/", 5), folder("css/0.css"), folder("x.js/"), folder("/")]) {
    assert.throws(() => planEntries([bad]), e => e.code == "name", bad.name);
  }
  assert.throws(() => planEntries([entry("css/0.css"), entry("CSS/0.css")]), e => e.code == "duplicate");
});

test("limits: entry count, each entry, and the whole", () => {
  assert.throws(() => planEntries(Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => entry(`n${i}.txt`))), e => e.code == "too-many");
  assert.throws(() => planEntries([entry("manifest.json", 70000)]), e => e.code == "too-large");
  assert.throws(() => planEntries([entry("a.bin", MAX_TOTAL / 2 + 1), entry("b.bin", MAX_TOTAL / 2)]), e => e.code == "too-large");
  assert.throws(() => planEntries([entry("a.bin", -1)]), e => e.code == "too-large");
  const plan = planEntries([entry("manifest.json"), entry("css/0.css"), entry("notes.txt")]);
  assert.deepEqual([plan.wanted.map(w => w.name), plan.skipped], [["manifest.json", "css/0.css"], ["notes.txt"]]);
});

test("the manifest has to say what the file is", () => {
  assert.throws(() => parseManifest(new Map()), e => e.code == "manifest");
  for (const bad of ["nope", "[]", { format: "other", schema: 1, kind: "css" }, { format: "veilryn-export", schema: "1", kind: "css" }]) {
    assert.throws(() => parseManifest(new Map([["manifest.json", bytes(bad)]])), e => e.code == "manifest");
  }
  assert.throws(() => parseManifest(new Map([manifest("__proto__")])), e => e.code == "kind");
  assert.deepEqual(parseManifest(new Map([manifest("css", { name: "a\u202eb", veilrynMin: "<x>" })])), { kind: "css", name: "a b", schema: 1, veilrynMin: null, info: packInfo({}) });
});

test("look settings become prefs only through their parsers", () => {
  const { strings, bools } = lookPrefs({ palette: "evil", accent: "url(x)", colors: { accent: "red; }" }, motion: "custom; }", fonts: { ui: { family: 'a"}' } }, switches: { "veilryn.density.compact": true, "network.proxy.type": 1, "veilryn.font.chakra": "yes" } });
  assert.equal(strings["veilryn.studio.palette"], "veilryn");
  assert.equal(strings["veilryn.accent"], "silver");
  assert.equal(strings["veilryn.studio.colors"], "{}");
  assert.equal(strings["veilryn.studio.motion"], "default");
  assert.deepEqual(bools, { "veilryn.density.compact": true });
  for (const name of [...Object.keys(strings), ...Object.keys(bools)]) assert.match(name, /^veilryn\./);
  assert.doesNotMatch(JSON.stringify(strings), /network|url\(|a\\"/);
});

test("a profile may not carry other settings; a newer file's extra ones are left out and named", () => {
  const prefs = { ...PRESETS[0].prefs, "network.proxy.type": 1 };
  assert.throws(() => readProfile({ name: "p", prefs }, 1, []), e => e.code == "part");
  const skipped = [];
  assert.equal(readProfile({ name: "p", prefs }, 3, skipped).prefs["network.proxy.type"], undefined);
  assert.deepEqual(skipped, ["network.proxy.type"]);
});

test("nothing is accepted unless every part passes", async () => {
  await refused(prepare(archive("palette"), have, convert), "empty");
  await refused(prepare(archive("palette", { "palette.json": { format: "veilryn-palette", schema: 1, name: "x", colors: { accent: "red;}" } } }), have, convert), "part");
  await refused(prepare(archive("css", { "css.json": { sheets: [{ name: "a" }] }, "css/0.css": '@import url("https://example.com/x.css");' }), have, convert), "part");
  await refused(prepare(archive("css", { "css.json": { sheets: [{ name: "a" }] } }), have, convert), "part");
  await refused(prepare(archive("palette", { "look.json": {} }), have, convert), "part");
  await refused(prepare(archive("icons", { "icons.json": {}, "icons/back.svg": "junk" }), have, convert), "part");
  await refused(prepare(archive("wallpapers", { "wallpapers.json": {}, "wallpapers/0.webp": "x" }), have, { ...convert, wallpaper: async () => { throw new Error("bad"); } }), "part");
  await refused(prepare({ ...archive("css"), skipped: ["notes.txt"] }, have, convert), "name");
});

test("the changes are named, imported CSS is counted against the limit, and switches are not touched", async () => {
  const palette = { "palette.json": { format: "veilryn-palette", schema: 1, name: "Sea", colors: { accent: "#123456" } } };
  assert.deepEqual((await prepare(archive("palette", palette), have, convert)).changes, [{ action: "add", what: "palette", name: "Sea" }]);
  assert.equal((await prepare(archive("palette", palette), { ...have, palettes: ["Sea"] }, convert)).changes[0].action, "replace");
  const css = { "css.json": { sheets: [{ name: "a" }, { name: "b" }] }, "css/0.css": "#nav-bar { color: red; }", "css/1.css": "#nav-bar { color: blue; }" };
  const out = await prepare(archive("css", css), { ...have, sheets: 19 }, convert);
  assert.deepEqual([out.ready.css.length, out.skipped], [1, ["b"]]);
  const sounds = await prepare(archive("sounds", { "sounds.json": { interface: { events: { "tab-open": { custom: "snd-evil" } } }, enabled: true }, "sounds/tab-close.wav": "w", "sounds/nope.wav": "w" }), { ...have, customSounds: ["startup"] }, convert);
  assert.equal(sounds.ready.sounds.interface.events["tab-open"].custom, null);
  assert.deepEqual(sounds.changes.slice(1).map(c => `${c.action} ${c.name}`), ["remove startup", "add tab-close"]);
  const icons = await prepare(archive("icons", { "icons.json": {}, "icons/back.svg": "<svg/>" }), { ...have, customIcons: ["back", "home"] }, convert);
  assert.deepEqual(icons.changes.slice(1).map(c => `${c.action} ${c.name}`), ["replace back", "remove home", ]);
  const again = await prepare(archive("css", css), { ...have, sheets: 1, sheetKeys: ["a\0#nav-bar { color: red; }"] }, convert);
  assert.deepEqual([again.ready.css.map(s => s.name), again.skipped], [["b"], ["a (already there)"]]);
  assert.deepEqual(sounds.skipped, ["sounds/nope.wav"]);
});

test("what is exported reads back", async () => {
  const wallpapers = parseBackgrounds(JSON.stringify({ same: true, all: { source: "upload:wp-abc" } }));
  const data = {
    look: { palette: "crimson", switches: {} },
    css: [{ name: "mine", text: "#nav-bar { color: red; }" }],
    sounds: { interface: parseSoundSettings("{}"), keyboard: parseKeyboardSettings("{}"), clips: { "tab-open": bytes("w") } },
    wallpapers: { settings: wallpapers, images: [["wp-abc", bytes("img")]] },
    icons: { style: "line", icons: { back: "<svg/>" } },
  };
  const entries = buildEntries("theme", "Mine", data, "161.0-4", "now");
  assert.equal(planEntries(entries.map(([name, value]) => entry(name, value.length))).skipped.length, 0);
  const out = await prepare({ files: new Map(entries), skipped: [] }, have, convert);
  assert.equal(out.ready.look.strings["veilryn.studio.palette"], "crimson");
  assert.equal(out.ready.wallpapers.settings.all.source, "upload:0");
  assert.equal(out.ready.icons.style, "line");
  assert.deepEqual(out.skipped, []);
  assert.equal(buildEntries("css", "x", {}, "1", "now").length, 1);
});

test("a newer file says so, and an old Veilryn is still told what it can do", async () => {
  const out = await prepare(archive("palette", { "palette.json": { format: "veilryn-palette", schema: 1, name: "n", colors: { accent: "#123456" } } }, { schema: 3 }), have, convert);
  assert.equal(out.newer, true);
});

test("every kind, change, part and error has a label", () => {
  const ftl = readFileSync(new URL("../../branding/firefox/locales/en-US/veilryn-studio.ftl", import.meta.url), "utf8");
  const source = readFileSync(new URL("../modules/VeilrynStudioArchive.sys.mjs", import.meta.url), "utf8");
  const ids = [...Object.keys(KINDS).map(k => `kind-${k}`), ...KINDS.theme.map(p => `part-${p}`)];
  for (const [, action, what] of source.matchAll(/change\("(add|replace)", "([a-z-]+)"/g)) ids.push(`${action}-${what}`);
  for (const [, what] of source.matchAll(/change\([\w.]+ \? "replace" : "add", "([a-z-]+)"/g)) ids.push(`add-${what}`);
  for (const what of ["palette", "sound", "icon"]) ids.push(`add-${what}`, `replace-${what}`);
  ids.push("remove-sound", "remove-icon", "replace-css", "remove-pack-images");
  for (const [, code] of source.matchAll(/fail\("([a-z-]+)"/g)) ids.push(`error-${code}`);
  assert.ok(ids.length > 25);
  for (const id of ids) assert.match(ftl, new RegExp(`\\nveilryn-studio-transfer-${id} =`), id);
  for (const slot of Object.keys(EVENTS)) assert.match(ftl, new RegExp(`veilryn-studio-sound-event-${slot} =`));
  for (const button of Object.keys(BUTTONS)) assert.match(ftl, new RegExp(`veilryn-studio-icon-${button} =`));
});

// ---- Theme packs (stage 13) ----

test("what a pack says about itself is cleaned text, and its source is never more than a stored https address", () => {
  const info = packInfo({
    author: "Veilryn\u202e Official\u0000<b>x</b>",
    version: "1.0; drop",
    description: "line one\nline two\u2028" + "x".repeat(900),
    licence: 5,
    veilrynMax: "999.0-1",
    source: "javascript:alert(1)",
  });
  assert.equal(info.author, "Veilryn Official <b>x</b>");
  assert.equal(info.version, null);
  assert.equal([...info.description].length, 500);
  assert.doesNotMatch(info.description, /\n/);
  assert.deepEqual([info.licence, info.veilrynMax, info.source], [null, "999.0-1", null]);
  for (const source of ["http://example.com/", "data:text/html,x", "https://user:pw@example.com/", "file:///c:/", "https://" + "x".repeat(300)]) assert.equal(packInfo({ source }).source, null, source);
  assert.equal(packInfo({ source: "https://example.com/pack" }).source, "https://example.com/pack");
  assert.equal(cleanText("\u200f\u2066 ", 10), null);
});

test("a pack can only write the settings on the list, and nothing outside Customization Studio is on it", () => {
  const { strings, bools } = lookPrefs({ switches: { "veilryn.density.compact": true, "veilryn.tabs.square": true, "veilryn.font.chakra": true } });
  for (const name of [...Object.keys(strings), ...Object.keys(bools)]) assert.ok(PACK_PREFS.has(name), name);
  for (const name of PACK_PREFS) assert.match(name, /^veilryn\.(studio\.|accent$|density\.compact$|tabs\.square$|font\.chakra$)/, name);
  assert.ok(PACK_PREFS.has(THEMES_PREF));
  // Every write in the module goes through the one guarded function.
  const source = readFileSync(new URL("../modules/VeilrynStudioArchive.sys.mjs", import.meta.url), "utf8");
  assert.equal(source.match(/Services\.prefs\.set\w+Pref\(/g).length, 2);
  assert.match(source, /function write\(name, value\) \{\n\s+if \(!PACK_PREFS\.has\(name\)\)/);
});

test("a preview is only for theme packs, and is re-made or the pack is refused", async () => {
  const look = { "look.json": { palette: "crimson" } };
  const out = await prepare(archive("theme", { ...look, "preview.webp": "img" }), have, convert);
  assert.ok(out.ready.preview);
  await refused(prepare(archive("theme", { ...look, "preview.webp": "x" }), have, convert), "part");
  await refused(prepare(archive("palette", { "palette.json": { format: "veilryn-palette", schema: 1, name: "n", colors: { accent: "#123456" } }, "preview.webp": "img" }), have, convert), "part");
  // A preview alone changes nothing.
  await refused(prepare(archive("theme", { "preview.webp": "img" }), have, convert), "empty");
});

test("outside its range a pack is still allowed, and says so", async () => {
  const compare = (a, b) => Number(a) - Number(b);
  const file = extra => archive("theme", { "look.json": {} }, extra);
  assert.deepEqual(Object.values(await prepare(file({ veilrynMax: "5" }), have, convert, "6", compare)).length > 0, true);
  const older = await prepare(file({ veilrynMax: "5" }), have, convert, "6", compare);
  const newer = await prepare(file({ veilrynMin: "7" }), have, convert, "6", compare);
  const fits = await prepare(file({ veilrynMin: "5", veilrynMax: "7" }), have, convert, "6", compare);
  assert.deepEqual([older.older, older.newer, newer.newer, newer.older, fits.newer, fits.older], [true, false, true, false, false, false]);
});

test("an exported pack carries only what was typed, cleaned", () => {
  const [, manifest] = buildEntries("theme", "Mine", { look: { palette: "veilryn" } }, "161.0-4", "2026-12-06", { author: " Me\u202e ", description: "", source: "https://example.com/", extra: "x" })[0];
  const parsed = JSON.parse(new TextDecoder().decode(manifest));
  assert.deepEqual(Object.keys(parsed).sort(), ["author", "created", "format", "kind", "name", "schema", "veilrynMin"]);
  assert.equal(parsed.author, "Me");
  const [, css] = buildEntries("css", "x", {}, "1", "d", { author: "Me" })[0];
  assert.equal(JSON.parse(new TextDecoder().decode(css)).author, undefined);
});

test("the installed list is cleaned on every read", () => {
  const good = { id: "th-abc-1", name: "Sea", info: { author: "a\u202eb" }, sheets: ["css-1-a", "../x"], images: ["wp-1-a", 5], preview: true };
  const list = parseThemes(JSON.stringify([good, { ...good }, { id: "../../x" }, { id: "th-z", name: "<b>" }, null]));
  assert.deepEqual(list.map(t => t.id), ["th-abc-1", "th-z"]);
  assert.deepEqual([list[0].info.author, list[0].sheets, list[0].images, list[0].preview], ["a b", ["css-1-a"], ["wp-1-a"], true]);
  assert.equal(parseThemes(JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ id: `th-${i}` })))).length, 20);
  assert.deepEqual(parseThemes("nope"), []);
});

test("bytes from another realm are written as bytes", async () => {
  const { runInNewContext } = await import("node:vm");
  const foreign = runInNewContext("new Uint8Array([82, 73, 70, 70])");
  assert.ok(!(foreign instanceof Uint8Array));
  const entries = buildEntries("theme", "x", { look: {}, preview: foreign }, "1", "d");
  assert.deepEqual([...entries.find(([name]) => name == "preview.webp")[1]], [82, 73, 70, 70]);
});

test("a pack applied again says it replaces its own stylesheets and pictures", async () => {
  const css = { "css.json": { sheets: [{ name: "mine" }] }, "css/0.css": "#nav-bar { color: red; }", "wallpapers.json": {}, "look.json": {} };
  const out = await prepare(archive("theme", css), { ...have, sheets: 0, ownSheets: ["mine"], ownImages: 2 }, convert);
  assert.deepEqual(out.changes.filter(c => c.what == "css" || c.what == "pack-images").map(c => `${c.action} ${c.what} ${c.name}`), ["replace css mine", "remove pack-images 2"]);
});
