/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio, stage 12: .veilryn files (zip) to take customisations out of a profile and bring them back.
 * Theme packs (stage 13) build on this reader. Parent process only.
 *
 * An archive is untrusted. It is never extracted: entries are read into memory, each under its own size limit, and
 * their names only pick a slot (they never become paths). Every part then goes through the same check as a direct
 * upload. Importing happens in two steps: prepare() validates all of it and says what would change, apply() writes.
 *
 * Theme packs (stage 13) are files of the theme kind with a description and a preview. Installing one is importing
 * it; a copy is kept so it can be applied again, and every time it is, it is checked again in full. Whatever a file
 * says about itself, it can only ever write the settings in PACK_PREFS.
 */

import { PALETTES, PALETTE_PREF, COLORS_PREF, USER_PALETTES_PREF, MOTION_PREF, MOTION_CUSTOM_PREF, EFFECTS_PREF, MAX_USER_PALETTES, PALETTE_FILE_LIMIT, sanitizeName, parseColors, parseUserPalettes, parsePaletteFile, paletteFile, parseMotion, CUSTOM_RANGES, EFFECT_RANGES } from "./VeilrynStudio.sys.mjs";
import { ANIMATIONS_PREF, parseAnimations } from "./VeilrynStudioAnimations.sys.mjs";
import { TABS_PREF, CHROME_PREF, parseGroup } from "./VeilrynStudioLayout.sys.mjs";
import { FONTS_PREF, parseFonts } from "./VeilrynStudioFonts.sys.mjs";
import { BUTTONS, ICONS_PREF, MAX_BYTES as MAX_ICON, parseIcons } from "./VeilrynStudioIcons.sys.mjs";
import { EVENTS, KEY_SHAPES, SETTINGS_PREF, KEY_SETTINGS_PREF, MAX_SOUNDS, parseSoundSettings, parseKeyboardSettings } from "./VeilrynStudioSounds.sys.mjs";
import { BACKGROUNDS_PREF, MAX_IMAGES, SURFACES, parseBackgrounds } from "./VeilrynStudioBackgrounds.sys.mjs";
import { CSS_ENABLED_PREF, MAX_CSS, MAX_PROFILES as MAX_SHEETS, PROFILES_PREF as SHEETS_PREF, validateCss } from "./VeilrynStudioCSS.sys.mjs";
import { checkProfile, MAX_PROFILES, PROFILE_LIST_PREF } from "./VeilrynStudioProfiles.sys.mjs";
import { compareVersions } from "./VeilrynUpdateVerify.sys.mjs";

export const FORMAT = "veilryn-export";
// 2: theme packs (description, preview). A reader of schema 1 skips what it doesn't know and says so.
export const SCHEMA = 2;
export const MAX_TOTAL = 50 * 1024 * 1024;
export const MAX_ENTRIES = 500;
const JSON_LIMIT = 64 * 1024;
const ACCENTS = ["silver", "crimson", "cyan", "violet", "amber", "white"];
const SWITCHES = ["veilryn.density.compact", "veilryn.tabs.square", "veilryn.font.chakra"];
// Zip times are the writer's local clock time, and cannot be before 1980. This is the instant at which that clock reads
// 1980-01-02 00:00 wherever the file is written, so it says nothing about the time zone. In microseconds.
const FIXED_TIME = (Date.UTC(1980, 0, 2) + new Date(1980, 0, 2).getTimezoneOffset() * 60000) * 1000;
const SOUND_SLOTS = [...Object.keys(EVENTS), ...Object.keys(KEY_SHAPES).map(k => `key-${k}`)];

/** The entries an archive may hold, each with the largest it may be and the part it belongs to. */
const ENTRIES = [
  [/^manifest\.json$/, JSON_LIMIT, null],
  [/^palette\.json$/, PALETTE_FILE_LIMIT, "palette"],
  [/^profile\.json$/, JSON_LIMIT, "profile"],
  [/^look\.json$/, JSON_LIMIT, "look"],
  [/^css\.json$/, JSON_LIMIT, "css"],
  [/^css\/\d{1,2}\.css$/, 4 * MAX_CSS, "css"],
  [/^sounds\.json$/, JSON_LIMIT, "sounds"],
  [/^sounds\/[a-z-]{1,30}\.wav$/, 2 * 1024 * 1024, "sounds"],
  [/^wallpapers\.json$/, JSON_LIMIT, "wallpapers"],
  [/^wallpapers\/\d{1,2}\.webp$/, 8 * 1024 * 1024, "wallpapers"],
  [/^icons\.json$/, JSON_LIMIT, "icons"],
  [/^icons\/[a-z]{1,20}\.svg$/, MAX_ICON, "icons"],
  [/^preview\.webp$/, 4 * 1024 * 1024, "preview"],
];

/** kind -> the parts it carries. */
export const KINDS = {
  "style-profile": ["profile"],
  palette: ["palette"],
  css: ["css"],
  sounds: ["sounds"],
  wallpapers: ["wallpapers"],
  icons: ["icons"],
  theme: ["look", "css", "sounds", "wallpapers", "icons", "preview"],
};

export class ArchiveError extends Error {
  constructor(code, detail = "") {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}
const fail = (code, detail) => {
  throw new ArchiveError(code, detail);
};

/** An entry name that tries to be a path, or runs code: the whole archive is refused. */
export function forbiddenName(name) {
  return (
    typeof name != "string" ||
    !name ||
    name.length > 100 ||
    /[\\\p{Cc}\p{Cf}:]/u.test(name) ||
    name.startsWith("/") ||
    name.split("/").some(part => part == ".." || part == ".") ||
    /\.(m?js|jsm|x?html?|svgz|exe|dll|bat|cmd|ps1|sh)$/i.test(name)
  );
}

/** Checks the list of entries [{name, size, directory}] before anything is read. Returns [{name, limit, part}] and the skipped names. */
export function planEntries(entries) {
  if (entries.length > MAX_ENTRIES) {
    fail("too-many");
  }
  const seen = new Set();
  let total = 0;
  const wanted = [];
  const skipped = [];
  for (const { name, size, directory } of entries) {
    // Zip writers add entries for folders. They hold nothing, but their names are checked like any other.
    if (directory ? !String(name).endsWith("/") || size !== 0 || forbiddenName(String(name).slice(0, -1)) : forbiddenName(name)) {
      fail("name", String(name).slice(0, 60));
    }
    if (directory) {
      continue;
    }
    if (seen.has(name.toLowerCase())) {
      fail("duplicate", name);
    }
    seen.add(name.toLowerCase());
    if (!Number.isInteger(size) || size < 0 || (total += size) > MAX_TOTAL) {
      fail("too-large");
    }
    const known = ENTRIES.find(([pattern]) => pattern.test(name));
    if (!known) {
      skipped.push(name);
    } else if (size > known[1]) {
      fail("too-large", name);
    } else {
      wanted.push({ name, limit: known[1], part: known[2] });
    }
  }
  return { wanted, skipped };
}

const decode = bytes => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
function json(files, name) {
  const bytes = files.get(name);
  if (!bytes || bytes.length > JSON_LIMIT) {
    fail("part", name);
  }
  try {
    const value = JSON.parse(decode(bytes));
    return value && typeof value == "object" ? value : fail("part", name);
  } catch (e) {
    return fail("part", name);
  }
}

/** One line of text from a file: no control or direction characters, at most `max` characters, or null. */
export function cleanText(value, max) {
  if (typeof value != "string") {
    return null;
  }
  const text = [...value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");
  return text || null;
}

const VERSION = /^[0-9][0-9a-z.+-]{0,30}$/i;
const version = value => (typeof value == "string" && VERSION.test(value) ? value : null);

/** What a pack says about itself. Shown as plain text only; none of it is trusted or followed. */
export function packInfo(raw) {
  let source = null;
  try {
    const url = typeof raw?.source == "string" && raw.source.length <= 300 ? new URL(raw.source) : null;
    // Kept for a future catalogue; never fetched, never shown as a link.
    source = url?.protocol == "https:" && !url.username && !url.password ? url.href : null;
  } catch (e) {}
  return {
    author: cleanText(raw?.author, 60),
    version: version(raw?.version),
    description: cleanText(raw?.description, 500),
    licence: cleanText(raw?.licence, 60),
    veilrynMax: version(raw?.veilrynMax),
    source,
  };
}

/** {kind, name, schema, veilrynMin, info} from manifest.json, which must be there and say what it is. */
export function parseManifest(files) {
  let raw;
  try {
    raw = json(files, "manifest.json");
  } catch (e) {
    fail("manifest");
  }
  if (raw.format != FORMAT || !Number.isInteger(raw.schema) || raw.schema < 1) {
    fail("manifest");
  }
  if (!Object.hasOwn(KINDS, raw.kind)) {
    fail("kind", String(raw.kind).slice(0, 30));
  }
  const veilrynMin = version(raw.veilrynMin);
  return { kind: raw.kind, name: sanitizeName(raw.name) ?? raw.kind, schema: raw.schema, veilrynMin, info: packInfo(raw) };
}

/** The look's settings as the prefs they become, each through its own parser. */
export function lookPrefs(raw) {
  const text = value => JSON.stringify(value ?? {});
  const motion = parseMotion(raw?.motion, text(raw?.motionCustom), text(raw?.effects));
  const pick = ranges => Object.fromEntries(Object.keys(ranges).map(name => [name, motion[name]]));
  const strings = {
    [PALETTE_PREF]: Object.hasOwn(PALETTES, raw?.palette) ? raw.palette : "veilryn",
    "veilryn.accent": ACCENTS.includes(raw?.accent) ? raw.accent : "silver",
    [COLORS_PREF]: JSON.stringify(parseColors(text(raw?.colors))),
    [FONTS_PREF]: JSON.stringify(parseFonts(text(raw?.fonts))),
    [TABS_PREF]: JSON.stringify(parseGroup("tabs", text(raw?.tabs))),
    [CHROME_PREF]: JSON.stringify(parseGroup("chrome", text(raw?.chrome))),
    [MOTION_PREF]: motion.preset,
    [MOTION_CUSTOM_PREF]: JSON.stringify({ ...pick(CUSTOM_RANGES), easing: motion.easing }),
    [EFFECTS_PREF]: JSON.stringify(pick(EFFECT_RANGES)),
    [ANIMATIONS_PREF]: JSON.stringify(parseAnimations(text(raw?.animations))),
  };
  const bools = Object.fromEntries(SWITCHES.filter(name => typeof raw?.switches?.[name] == "boolean").map(name => [name, raw.switches[name]]));
  return { strings, bools };
}

/**
 * Every setting an import may write, theme packs included; apply() refuses any other. Settings outside Customization
 * Studio (privacy, network, proxy, Tor, certificates, permissions, extensions) can never be in a file's reach.
 */
export const THEMES_PREF = "veilryn.studio.themes";
export const PACK_PREFS = new Set([
  PALETTE_PREF, "veilryn.accent", COLORS_PREF, FONTS_PREF, TABS_PREF, CHROME_PREF, MOTION_PREF, MOTION_CUSTOM_PREF, EFFECTS_PREF,
  ANIMATIONS_PREF, ...SWITCHES, USER_PALETTES_PREF, SETTINGS_PREF, KEY_SETTINGS_PREF, BACKGROUNDS_PREF, ICONS_PREF, THEMES_PREF,
  // Written by the Studio's own code when a stylesheet or profile is added.
  SHEETS_PREF, PROFILE_LIST_PREF,
  // Only when the user ticks "Allow this pack's custom CSS": a file can't ask for it.
  CSS_ENABLED_PREF,
]);

function write(name, value) {
  if (!PACK_PREFS.has(name)) {
    throw new Error(`An import may not change ${name}`);
  }
  if (typeof value == "boolean") {
    Services.prefs.setBoolPref(name, value);
  } else {
    Services.prefs.setStringPref(name, value);
  }
}

const PROFILE_ID = "user-import";

/** A profile from an archive. A newer Veilryn may have added settings: those are left out and listed. */
export function readProfile(raw, schema, skipped) {
  let prefs = raw?.prefs;
  if (schema > SCHEMA && prefs && typeof prefs == "object") {
    const probe = name => name == PALETTE_PREF || name == COLORS_PREF || name == "veilryn.accent" || SWITCHES.includes(name);
    skipped.push(...Object.keys(prefs).filter(name => !probe(name)));
    prefs = Object.fromEntries(Object.entries(prefs).filter(([name]) => probe(name)));
  }
  try {
    return checkProfile({ format: "veilryn-style-profile", schema: 1, id: PROFILE_ID, name: raw?.name, prefs });
  } catch (e) {
    return fail("part", "profile.json");
  }
}

/**
 * Validates every part of a read archive and says what importing it would change. Nothing is written.
 * `have` describes the profile now: {palettes: [names], sheets: count, profiles: count, images: count, customSounds:
 * [slots], customIcons: [buttons]}. `convert` re-makes media from untrusted bytes: {wallpaper(bytes), sound(bytes),
 * icon(text) -> {svg, dropped}}; each throws or returns null for a bad file.
 */
export async function prepare({ files, skipped: unknown }, have, convert, running = null, compare = compareVersions) {
  const manifest = parseManifest(files);
  const parts = KINDS[manifest.kind];
  const skipped = [...unknown];
  if (unknown.length && manifest.schema <= SCHEMA) {
    fail("name", unknown[0]);
  }
  for (const name of files.keys()) {
    const part = ENTRIES.find(([pattern]) => pattern.test(name))?.[2];
    if (part && !parts.includes(part)) {
      fail("part", name);
    }
  }
  const out = { manifest, skipped, changes: [], ready: {} };
  const change = (action, what, name = "") => out.changes.push({ action, what, name });
  out.newer = manifest.schema > SCHEMA;
  // Appearance only: outside its range a pack may look wrong, but it is still allowed.
  const compared = (a, b) => {
    try {
      return a && b ? compare(a, b) : 0;
    } catch (e) {
      return 0;
    }
  };
  out.newer ||= compared(manifest.veilrynMin, running) > 0;
  out.older = compared(running, manifest.info.veilrynMax) > 0;
  const media = async (name, make) => {
    try {
      return (await make(files.get(name))) || fail("part", name);
    } catch (e) {
      return e instanceof ArchiveError ? Promise.reject(e) : fail("part", name);
    }
  };

  if (files.has("palette.json")) {
    let entry;
    try {
      entry = parsePaletteFile(decode(files.get("palette.json")));
    } catch (e) {
      fail("part", "palette.json");
    }
    const replaces = have.palettes.includes(entry.name);
    if (!replaces && have.palettes.length >= MAX_USER_PALETTES) {
      fail("full", "palettes");
    }
    out.ready.palette = entry;
    change(replaces ? "replace" : "add", "palette", entry.name);
  }

  if (files.has("profile.json")) {
    if (have.profiles >= MAX_PROFILES) {
      fail("full", "profiles");
    }
    out.ready.profile = readProfile(json(files, "profile.json"), manifest.schema, skipped);
    change("add", "profile", out.ready.profile.name);
  }

  if (files.has("look.json")) {
    out.ready.look = lookPrefs(json(files, "look.json"));
    change("replace", "look");
  }

  if (files.has("css.json")) {
    const list = json(files, "css.json").sheets;
    if (!Array.isArray(list)) {
      fail("part", "css.json");
    }
    out.ready.css = [];
    for (const [i, entry] of list.slice(0, MAX_SHEETS).entries()) {
      const file = `css/${i}.css`;
      const text = await media(file, bytes => decode(bytes));
      if (validateCss(text).length) {
        fail("part", file);
      }
      const name = sanitizeName(entry?.name) ?? "Imported";
      // A pack applied again replaces its own stylesheets, edits and all.
      if (have.ownSheets?.includes(name)) {
        out.ready.css.push({ name, text });
        change("replace", "css", name);
        continue;
      }
      if (have.sheetKeys?.includes(`${name}\0${text}`)) {
        skipped.push(`${name} (already there)`);
        continue;
      }
      if (have.sheets + out.ready.css.length >= MAX_SHEETS) {
        skipped.push(name);
        continue;
      }
      out.ready.css.push({ name, text });
      change("add", "css", name);
    }
  }

  if (files.has("sounds.json")) {
    const raw = json(files, "sounds.json");
    const clips = {};
    for (const slot of SOUND_SLOTS) {
      const file = `sounds/${slot}.wav`;
      if (files.has(file)) {
        if (Object.keys(clips).length >= MAX_SOUNDS) {
          skipped.push(file);
          continue;
        }
        clips[slot] = await media(file, convert.sound);
      }
    }
    skipped.push(...[...files.keys()].filter(n => n.startsWith("sounds/") && !SOUND_SLOTS.includes(n.slice(7, -4))));
    // The file names say which sounds are the user's own; ids stored in the settings mean nothing here.
    const interfaceSettings = parseSoundSettings(JSON.stringify(raw.interface ?? {}));
    const keyboard = parseKeyboardSettings(JSON.stringify(raw.keyboard ?? {}));
    Object.values(interfaceSettings.events).forEach(e => (e.custom = null));
    Object.values(keyboard.keys).forEach(k => (k.custom = null));
    out.ready.sounds = { interface: interfaceSettings, keyboard, clips };
    change("replace", "sound-settings");
    // Importing sounds replaces them all: one the file doesn't carry goes back to the pack's sound.
    for (const slot of new Set([...have.customSounds, ...Object.keys(clips)])) {
      change(!have.customSounds.includes(slot) ? "add" : slot in clips ? "replace" : "remove", "sound", slot);
    }
  }

  if (files.has("wallpapers.json")) {
    const raw = json(files, "wallpapers.json");
    const images = {};
    for (let i = 0; i < 100; i++) {
      const file = `wallpapers/${i}.webp`;
      if (files.has(file)) {
        if (have.images + Object.keys(images).length >= MAX_IMAGES) {
          skipped.push(file);
          continue;
        }
        images[i] = await media(file, convert.wallpaper);
        change("add", "image", String(i + 1));
      }
    }
    out.ready.wallpapers = { settings: parseBackgrounds(JSON.stringify(raw.settings ?? {})), images };
    change("replace", "wallpaper-settings");
    if (have.ownImages) {
      change("remove", "pack-images", String(have.ownImages));
    }
  }

  if (files.has("icons.json")) {
    const { style } = parseIcons(JSON.stringify({ style: json(files, "icons.json").style }));
    const icons = {};
    for (const button of Object.keys(BUTTONS)) {
      const file = `icons/${button}.svg`;
      if (files.has(file)) {
        const clean = await media(file, bytes => convert.icon(decode(bytes)));
        icons[button] = clean.svg;
        skipped.push(...clean.dropped.map(part => `${file}: ${part}`));
      }
    }
    skipped.push(...[...files.keys()].filter(n => n.startsWith("icons/") && !Object.hasOwn(BUTTONS, n.slice(6, -4))));
    out.ready.icons = { style, icons };
    change("replace", "icon-style");
    for (const button of new Set([...have.customIcons, ...Object.keys(icons)])) {
      change(!have.customIcons.includes(button) ? "add" : button in icons ? "replace" : "remove", "icon", button);
    }
  }

  if (files.has("preview.webp")) {
    out.ready.preview = await media("preview.webp", convert.preview);
  }

  if (!out.changes.length) {
    fail("empty");
  }
  return out;
}

/** The entries of an export: manifest first, then one JSON and any files per part. `data` is as collect() gathers it. */
export function buildEntries(kind, name, data, version, created, info = {}) {
  const encode = value => new TextEncoder().encode(typeof value == "string" ? value : JSON.stringify(value, null, 2));
  // Only what the user typed, cleaned the way a reader cleans it; nothing is filled in from this computer.
  const about = kind == "theme" ? Object.fromEntries(Object.entries(packInfo(info)).filter(([key, value]) => value && key != "source")) : {};
  const entries = [["manifest.json", encode({ format: FORMAT, schema: SCHEMA, kind, name: sanitizeName(name) ?? kind, ...about, veilrynMin: version, created })]];
  // Bytes may come from a page (another realm), where instanceof Uint8Array is false.
  const add = (file, value) => entries.push([file, ArrayBuffer.isView(value) ? new Uint8Array(value) : encode(value)]);
  const has = part => KINDS[kind].includes(part) && data[part];
  if (has("palette")) {
    add("palette.json", paletteFile(data.palette.name, data.palette.colors));
  }
  if (has("profile")) {
    add("profile.json", { name: data.profile.name, prefs: data.profile.prefs });
  }
  if (has("look")) {
    add("look.json", data.look);
  }
  if (has("css")) {
    add("css.json", { sheets: data.css.map(({ name: sheet }) => ({ name: sheet })) });
    data.css.forEach((sheet, i) => add(`css/${i}.css`, sheet.text));
  }
  if (has("sounds")) {
    add("sounds.json", { interface: data.sounds.interface, keyboard: data.sounds.keyboard });
    for (const [slot, bytes] of Object.entries(data.sounds.clips)) {
      add(`sounds/${slot}.wav`, bytes);
    }
  }
  if (has("wallpapers")) {
    // Stored ids become the entry numbers.
    const settings = JSON.parse(JSON.stringify(data.wallpapers.settings));
    const number = new Map(data.wallpapers.images.map(([id], i) => [`upload:${id}`, `upload:${i}`]));
    for (const surface of [settings.all, ...SURFACES.map(s => settings[s])]) {
      if (surface.source.startsWith("upload:")) {
        surface.source = number.get(surface.source) ?? "none";
      }
    }
    add("wallpapers.json", { settings });
    data.wallpapers.images.forEach(([, bytes], i) => add(`wallpapers/${i}.webp`, bytes));
  }
  if (has("preview")) {
    add("preview.webp", data.preview);
  }
  if (has("icons")) {
    add("icons.json", { style: data.icons.style });
    for (const [button, svg] of Object.entries(data.icons.icons)) {
      add(`icons/${button}.svg`, svg);
    }
  }
  return entries;
}

// ---- The browser side. ----

const load = name => ChromeUtils.importESModule(`resource:///modules/${name}.sys.mjs`);
const pref = (name, fallback) => Services.prefs.getStringPref(name, fallback);

function zipFile(path) {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  return file;
}

/** Reads an archive into memory: {files: Map name -> bytes, skipped}. Throws ArchiveError. */
async function readArchive(path) {
  if ((await IOUtils.stat(path)).size > MAX_TOTAL) {
    fail("too-large");
  }
  const reader = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
  try {
    // No reader.test(): it inflates every entry in full, before any limit is looked at. The parts' own checks catch damage.
    reader.open(zipFile(path));
  } catch (e) {
    try {
      reader.close();
    } catch (ignored) {}
    fail("zip");
  }
  try {
    const names = [];
    for (const name of reader.findEntries(null)) {
      names.push(name);
      if (names.length > MAX_ENTRIES) {
        fail("too-many");
      }
    }
    const { wanted, skipped } = planEntries(names.map(name => ({ name, size: reader.getEntry(name).realSize, directory: reader.getEntry(name).isDirectory })));
    const files = new Map();
    for (const { name, limit } of wanted) {
      const stream = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
      stream.setInputStream(reader.getInputStream(name));
      const chunks = [];
      let length = 0;
      // The size in the zip's directory is only a claim: stop at the limit whatever it said.
      for (let n = stream.available(); n; n = stream.available()) {
        const chunk = new Uint8Array(stream.readByteArray(Math.min(n, 65536)));
        if ((length += chunk.length) > limit) {
          fail("too-large", name);
        }
        chunks.push(chunk);
      }
      stream.close();
      const bytes = new Uint8Array(length);
      chunks.reduce((at, chunk) => (bytes.set(chunk, at), at + chunk.length), 0);
      files.set(name, bytes);
    }
    return { files, skipped };
  } catch (e) {
    return e instanceof ArchiveError ? Promise.reject(e) : fail("zip");
  } finally {
    reader.close();
  }
}

function writeArchive(path, entries) {
  const writer = Cc["@mozilla.org/zipwriter;1"].createInstance(Ci.nsIZipWriter);
  // PR_RDWR | PR_CREATE_FILE | PR_TRUNCATE
  writer.open(zipFile(path), 0x04 | 0x08 | 0x20);
  try {
    for (const [name, bytes] of entries) {
      const stream = Cc["@mozilla.org/io/arraybuffer-input-stream;1"].createInstance(Ci.nsIArrayBufferInputStream);
      const copy = bytes.slice().buffer;
      stream.setData(copy, 0, copy.byteLength);
      // The same time for every entry: a file made to be shared must not tell the time zone of whoever made it.
      writer.addEntryStream(name, FIXED_TIME, Ci.nsIZipWriter.COMPRESSION_DEFAULT, stream, false);
    }
  } finally {
    writer.close();
  }
}

const inProfile = (...parts) => PathUtils.join(PathUtils.profileDir, "veilryn-studio", ...parts);

/** Gathers the chosen parts from this profile. `choice` is {palette: name, profile: id}. */
async function collect(parts, choice) {
  const data = {};
  const { VeilrynStudio, resolveTokens } = load("VeilrynStudio");
  if (parts.includes("palette")) {
    const saved = parseUserPalettes(pref(USER_PALETTES_PREF, "[]")).find(p => p.name == choice.palette);
    const colors = saved?.colors ?? resolveTokens(VeilrynStudio.paletteId, parseColors(pref(COLORS_PREF, "{}")));
    if (Object.keys(colors).length) {
      data.palette = { name: saved?.name ?? "My colours", colors };
    }
  }
  if (parts.includes("profile")) {
    data.profile = await load("VeilrynStudioProfiles").VeilrynStudioProfiles.get(choice.profile);
  }
  if (parts.includes("look")) {
    const object = name => {
      try {
        return JSON.parse(pref(name, "{}"));
      } catch (e) {
        return {};
      }
    };
    data.look = {
      palette: pref(PALETTE_PREF, "veilryn"),
      accent: pref("veilryn.accent", "silver"),
      colors: object(COLORS_PREF),
      fonts: object(FONTS_PREF),
      tabs: object(TABS_PREF),
      chrome: object(CHROME_PREF),
      motion: pref(MOTION_PREF, "default"),
      motionCustom: object(MOTION_CUSTOM_PREF),
      effects: object(EFFECTS_PREF),
      animations: object(ANIMATIONS_PREF),
      switches: Object.fromEntries(SWITCHES.map(name => [name, Services.prefs.getBoolPref(name, false)])),
    };
  }
  if (parts.includes("css")) {
    const { VeilrynStudioCSS } = load("VeilrynStudioCSS");
    const sheets = [];
    for (const { id, name } of VeilrynStudioCSS.list()) {
      const text = await VeilrynStudioCSS.read(id);
      if (text && !validateCss(text).length) {
        sheets.push({ name, text });
      }
    }
    if (sheets.length) {
      data.css = sheets;
    }
  }
  if (parts.includes("sounds")) {
    const interfaceSettings = parseSoundSettings(pref(SETTINGS_PREF, "{}"));
    const keyboard = parseKeyboardSettings(pref(KEY_SETTINGS_PREF, "{}"));
    const own = [...Object.entries(interfaceSettings.events).map(([slot, e]) => [slot, e.custom]), ...Object.entries(keyboard.keys).map(([k, v]) => [`key-${k}`, v.custom])];
    const clips = {};
    for (const [slot, id] of own) {
      if (id) {
        try {
          clips[slot] = await IOUtils.read(inProfile("sounds", `${id}.wav`));
        } catch (e) {
          console.error(e);
        }
      }
    }
    data.sounds = { interface: interfaceSettings, keyboard, clips };
  }
  if (parts.includes("wallpapers")) {
    const settings = parseBackgrounds(pref(BACKGROUNDS_PREF, "{}"));
    const images = [];
    // Only the pictures in use: stored ones nothing shows are the user's business.
    const used = new Set([settings.all, ...SURFACES.map(s => settings[s])].map(s => s.source).filter(s => s.startsWith("upload:")).map(s => s.slice(7)));
    for (const id of await load("VeilrynStudioBackgrounds").VeilrynStudioBackgrounds.images()) {
      if (used.has(id)) {
        images.push([id, await IOUtils.read(inProfile("wallpapers", `${id}.webp`))]);
      }
    }
    data.wallpapers = { settings, images };
  }
  if (parts.includes("icons")) {
    const { VeilrynStudioIcons } = load("VeilrynStudioIcons");
    const config = VeilrynStudioIcons.config();
    const icons = {};
    for (const [button, id] of Object.entries(config.custom)) {
      const svg = await VeilrynStudioIcons.read(id);
      if (svg) {
        icons[button] = svg;
      }
    }
    data.icons = { style: config.style, icons };
  }
  return data;
}

/** What this profile holds now, for prepare(). A pack being applied again doesn't count its own stylesheets. */
async function current(theme = null) {
  const { VeilrynStudioCSS } = load("VeilrynStudioCSS");
  const sounds = parseSoundSettings(pref(SETTINGS_PREF, "{}"));
  const keyboard = parseKeyboardSettings(pref(KEY_SETTINGS_PREF, "{}"));
  const all = VeilrynStudioCSS.list();
  const sheets = all.filter(({ id }) => !theme?.sheets.includes(id));
  const images = await load("VeilrynStudioBackgrounds").VeilrynStudioBackgrounds.images();
  return {
    ownSheets: all.filter(({ id }) => theme?.sheets.includes(id)).map(s => s.name),
    ownImages: images.filter(id => theme?.images.includes(id)).length,
    palettes: parseUserPalettes(pref(USER_PALETTES_PREF, "[]")).map(p => p.name),
    sheets: sheets.length,
    sheetKeys: await Promise.all(sheets.map(async ({ id, name }) => `${name}\0${await VeilrynStudioCSS.read(id)}`)),
    profiles: load("VeilrynStudioProfiles").VeilrynStudioProfiles.list().user.length,
    images: images.filter(id => !theme?.images.includes(id)).length,
    customSounds: [...Object.entries(sounds.events).filter(([, e]) => e.custom).map(([slot]) => slot), ...Object.entries(keyboard.keys).filter(([, k]) => k.custom).map(([k]) => `key-${k}`)],
    customIcons: Object.keys(load("VeilrynStudioIcons").VeilrynStudioIcons.config().custom),
  };
}

/**
 * Writes what prepare() accepted. Files first, the settings that point at them after. Returns the stylesheets and
 * pictures it added. `allowCss` switches imported stylesheets on; `theme` is an installed pack applied again, whose
 * earlier stylesheets and pictures are replaced rather than added to.
 */
async function apply({ ready }, { allowCss = false, theme = null } = {}) {
  const made = { sheets: [], images: [] };
  if (ready.palette) {
    const list = parseUserPalettes(pref(USER_PALETTES_PREF, "[]")).filter(p => p.name != ready.palette.name);
    write(USER_PALETTES_PREF, JSON.stringify([...list, ready.palette].slice(0, MAX_USER_PALETTES)));
  }
  if (ready.profile) {
    await load("VeilrynStudioProfiles").VeilrynStudioProfiles.create(ready.profile.name, ready.profile.prefs);
  }
  if (ready.css) {
    const { VeilrynStudioCSS } = load("VeilrynStudioCSS");
    for (const id of theme?.sheets ?? []) {
      await VeilrynStudioCSS.remove(id);
    }
    for (const { name, text } of ready.css) {
      const id = VeilrynStudioCSS.create(name);
      if (id) {
        // Someone else's CSS can restyle the address bar or hide indicators: off unless the user chose otherwise.
        VeilrynStudioCSS.setEnabled(id, allowCss === true);
        await VeilrynStudioCSS.save(id, text);
        made.sheets.push(id);
      }
    }
    if (allowCss === true && made.sheets.length) {
      // The user's choice: otherwise the stylesheets would be on but Custom CSS as a whole still off.
      write(CSS_ENABLED_PREF, true);
    }
  }
  if (ready.sounds) {
    const { VeilrynStudioSounds } = load("VeilrynStudioSounds");
    // The on/off switches stay as the user has them.
    write(SETTINGS_PREF, JSON.stringify(ready.sounds.interface));
    write(KEY_SETTINGS_PREF, JSON.stringify(ready.sounds.keyboard));
    await VeilrynStudioSounds.sweep();
    for (const [slot, wav] of Object.entries(ready.sounds.clips)) {
      await VeilrynStudioSounds.setCustom(slot, wav);
    }
  }
  if (ready.wallpapers) {
    const { VeilrynStudioBackgrounds } = load("VeilrynStudioBackgrounds");
    // Re-encoding changes the bytes, so the same pack's pictures would pile up: its earlier ones go first.
    for (const id of theme?.images ?? []) {
      await VeilrynStudioBackgrounds.removeImage(id);
    }
    const ids = new Map();
    for (const [number, webp] of Object.entries(ready.wallpapers.images)) {
      const id = await VeilrynStudioBackgrounds.addImage(webp);
      made.images.push(id);
      ids.set(`upload:${number}`, `upload:${id}`);
    }
    const { settings } = ready.wallpapers;
    for (const surface of [settings.all, ...SURFACES.map(s => settings[s])]) {
      if (surface.source.startsWith("upload:")) {
        surface.source = ids.get(surface.source) ?? "none";
      }
    }
    write(BACKGROUNDS_PREF, JSON.stringify(settings));
  }
  if (ready.icons) {
    const { VeilrynStudioIcons } = load("VeilrynStudioIcons");
    write(ICONS_PREF, JSON.stringify({ style: ready.icons.style, custom: {} }));
    await VeilrynStudioIcons.sweep();
    for (const [button, svg] of Object.entries(ready.icons.icons)) {
      await VeilrynStudioIcons.setCustom(button, svg);
    }
  }
  if (ready.look) {
    for (const [name, value] of [...Object.entries(ready.look.strings), ...Object.entries(ready.look.bools)]) {
      write(name, value);
    }
  }
  return made;
}

// ---- Installed theme packs. ----

export const MAX_THEMES = 20;
export const MAX_THEME_BYTES = 200 * 1024 * 1024;
const THEME_ID = /^th-[a-z0-9-]{1,40}$/;
const themesDir = () => inProfile("themes");
const themeFile = (id, ext) => {
  if (!THEME_ID.test(id)) {
    throw new Error("Bad theme id");
  }
  return PathUtils.join(themesDir(), `${id}.${ext}`);
};
const IMAGE_ID = /^[a-z0-9-]{1,40}$/;
const CSS_ID = /^[a-z0-9-]{1,60}$/;

/** The installed packs, [{id, name, kind, info, veilrynMin, sheets, images, preview}], cleaned again on every read. */
export function parseThemes(json) {
  let list = null;
  try {
    list = typeof json == "string" && json.length <= 256 * 1024 ? JSON.parse(json) : null;
  } catch (e) {}
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw?.id != "string" || !THEME_ID.test(raw.id) || seen.has(raw.id) || out.length >= MAX_THEMES) {
      continue;
    }
    seen.add(raw.id);
    const ids = (value, pattern) => (Array.isArray(value) ? value.filter(v => typeof v == "string" && pattern.test(v)).slice(0, 50) : []);
    out.push({
      id: raw.id,
      name: sanitizeName(raw.name) ?? "Theme",
      info: packInfo(raw.info),
      veilrynMin: version(raw.veilrynMin),
      sheets: ids(raw.sheets, CSS_ID),
      images: ids(raw.images, IMAGE_ID),
      preview: raw.preview === true,
    });
  }
  return out;
}

const readThemes = () => parseThemes(pref(THEMES_PREF, "[]"));

export const VeilrynStudioArchive = {
  /**
   * Saves a kind to a file. `parts` narrows a theme; `info` and `preview` (WebP bytes already re-made) describe a
   * theme pack. Returns the number of entries, or 0 when there is nothing to save.
   */
  async export(path, kind, { parts = KINDS[kind], palette = null, profile = null, name = kind, info = {}, preview = null } = {}) {
    const data = await collect(KINDS[kind].filter(p => parts.includes(p)), { palette, profile });
    if (preview && kind == "theme") {
      data.preview = new Uint8Array(preview);
    }
    const entries = buildEntries(kind, name, data, load("VeilrynUpdates").VeilrynUpdates.version, new Date().toISOString().slice(0, 10), info);
    if (entries.length < 2) {
      return 0;
    }
    writeArchive(path, entries);
    return entries.length;
  },

  /** Reads and checks a file; nothing changes. Returns what install() needs and the list of changes. */
  async inspect(path, convert, themeId = null) {
    const { cleanSvgText } = load("VeilrynStudioIcons");
    const theme = themeId ? readThemes().find(t => t.id == themeId) : null;
    const found = await prepare(await readArchive(path), await current(theme), { ...convert, icon: text => cleanSvgText(text) }, load("VeilrynUpdates").VeilrynUpdates.version);
    return { ...found, path, themeId: theme?.id ?? null };
  },

  /** Writes an inspected file. A theme pack is kept, so it can be applied again from the list of themes. */
  async install(found, { allowCss = false } = {}) {
    const themes = readThemes();
    const theme = found.themeId ? themes.find(t => t.id == found.themeId) : null;
    const isPack = found.manifest.kind == "theme";
    let size = 0;
    if (isPack && !theme) {
      if (themes.length >= MAX_THEMES) {
        fail("full", "themes");
      }
      for (const { id } of themes) {
        size += (await IOUtils.stat(themeFile(id, "veilryn")).catch(() => ({ size: 0 }))).size;
      }
      if (size + (await IOUtils.stat(found.path)).size > MAX_THEME_BYTES) {
        fail("full", "themes");
      }
    }
    const made = await apply(found, { allowCss, theme });
    if (!isPack) {
      return made;
    }
    const id = theme?.id ?? `th-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    await IOUtils.makeDirectory(themesDir(), { createAncestors: true, ignoreExisting: true });
    if (!theme) {
      await IOUtils.copy(found.path, themeFile(id, "veilryn"));
    }
    if (found.ready.preview) {
      await IOUtils.write(themeFile(id, "webp"), found.ready.preview);
    }
    const record = {
      id,
      name: found.manifest.name,
      info: found.manifest.info,
      veilrynMin: found.manifest.veilrynMin,
      // Applying again keeps what it didn't replace.
      sheets: found.ready.css ? made.sheets : (theme?.sheets ?? []),
      images: found.ready.wallpapers ? made.images : (theme?.images ?? []),
      preview: !!found.ready.preview || !!theme?.preview,
    };
    write(THEMES_PREF, JSON.stringify([...themes.filter(t => t.id != id), record]));
    return made;
  },

  themes: readThemes,

  /** Where an installed pack's own copy is, to inspect it again. */
  themePath(id) {
    return readThemes().some(t => t.id == id) ? themeFile(id, "veilryn") : null;
  },

  /** An installed pack's preview, as an image address, or null. Checked again: it is only ever shown if it is WebP. */
  async preview(id) {
    try {
      const bytes = await IOUtils.read(themeFile(id, "webp"), { maxBytes: 4 * 1024 * 1024 });
      const { sniffImage } = load("VeilrynStudioBackgrounds");
      if (sniffImage(bytes) != "webp") {
        return null;
      }
      let text = "";
      for (let i = 0; i < bytes.length; i += 32768) {
        text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      }
      return `data:image/webp;base64,${btoa(text)}`;
    } catch (e) {
      return null;
    }
  },

  /** Deletes a pack's copy, preview, stylesheets and the pictures nothing shows. The look it set stays as it is. */
  async remove(id) {
    const theme = readThemes().find(t => t.id == id);
    if (!theme) {
      return;
    }
    const { VeilrynStudioCSS } = load("VeilrynStudioCSS");
    for (const sheet of theme.sheets) {
      await VeilrynStudioCSS.remove(sheet);
    }
    // Its pictures go too, unless a wallpaper setting still shows one.
    const settings = parseBackgrounds(pref(BACKGROUNDS_PREF, "{}"));
    const shown = new Set([settings.all, ...SURFACES.map(s => settings[s])].map(s => s.source));
    const { VeilrynStudioBackgrounds } = load("VeilrynStudioBackgrounds");
    for (const image of theme.images) {
      if (!shown.has(`upload:${image}`)) {
        await VeilrynStudioBackgrounds.removeImage(image);
      }
    }
    write(THEMES_PREF, JSON.stringify(readThemes().filter(t => t.id != id)));
    await IOUtils.remove(themeFile(id, "veilryn"), { ignoreAbsent: true });
    await IOUtils.remove(themeFile(id, "webp"), { ignoreAbsent: true });
  },
};
