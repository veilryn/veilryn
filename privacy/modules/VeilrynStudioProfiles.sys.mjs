/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio: style profiles (docs/customization-studio-plan.md, stage 5).
 *
 * A profile is a set of appearance settings from a fixed allow-list, saved as JSON in the profile folder.
 * It can never hold a privacy, security, network or extension setting, and it never switches custom CSS on.
 * Profiles are untrusted (they may come from a file), so each one is checked in full before anything is written.
 * Switching only writes preferences: nothing restarts.
 */

import { PALETTES, PALETTE_PREF, COLORS_PREF, parseColors, sanitizeName } from "./VeilrynStudio.sys.mjs";

export const PROFILE_LIST_PREF = "veilryn.studio.profile.list";
export const PROFILE_ACTIVE_PREF = "veilryn.studio.profile.active";
export const PROFILE_DEFAULT_PREF = "veilryn.studio.profile.default";
export const MAX_PROFILES = 20;
const MAX_FILE = 64 * 1024;
const ID = /^[a-z0-9-]{1,40}$/;
const ACCENTS = ["silver", "crimson", "cyan", "violet", "amber", "white"];

const bool = { type: "bool", clean: v => (typeof v == "boolean" ? v : null) };
// Every setting a profile may hold. Anything else in a profile is an error, not something to skip.
const PREFS = {
  [PALETTE_PREF]: { type: "string", clean: v => (typeof v == "string" && Object.hasOwn(PALETTES, v) ? v : null) },
  "veilryn.accent": { type: "string", clean: v => (ACCENTS.includes(v) ? v : null) },
  "veilryn.density.compact": bool,
  "veilryn.tabs.square": bool,
  "veilryn.font.chakra": bool,
  [COLORS_PREF]: {
    type: "colors",
    clean(v) {
      if (!v || typeof v != "object" || Array.isArray(v)) {
        return null;
      }
      const kept = parseColors(JSON.stringify(v));
      return Object.keys(kept).length == Object.keys(v).length ? kept : null;
    },
  },
};

const preset = (id, name, palette, accent, compact, square, font) => ({
  id: `preset-${id}`,
  name,
  prefs: {
    [PALETTE_PREF]: palette,
    "veilryn.accent": accent,
    "veilryn.density.compact": compact,
    "veilryn.tabs.square": square,
    "veilryn.font.chakra": font,
    [COLORS_PREF]: {},
  },
});

/** Built-in profiles: read-only, duplicable. Colours and layout only; they never touch privacy settings. */
export const PRESETS = [
  preset("daily", "Daily Driver", "veilryn", "silver", false, false, true),
  preset("minimal", "Minimal", "monochrome", "white", true, true, false),
  preset("cyberpunk", "Cyberpunk", "cyberpunk", "silver", false, false, true),
  preset("gaming", "Gaming", "synthwave", "silver", true, true, true),
  preset("professional", "Professional", "obsidian", "silver", false, false, false),
  preset("oled", "OLED Black", "oled", "silver", false, false, true),
  preset("retro", "Retro", "emerald", "amber", false, true, true),
  preset("privacy", "Privacy Focused", "midnight", "cyan", false, false, true),
];

/** Checks a profile in full and returns a clean copy. Throws on anything unexpected, including unknown settings. */
export function checkProfile(data) {
  const invalid = () => new Error("Not a valid Veilryn style profile.");
  if (data?.format != "veilryn-style-profile" || data.schema !== 1 || typeof data.id != "string" || !ID.test(data.id)) {
    throw invalid();
  }
  const name = sanitizeName(data.name);
  const raw = data.prefs;
  if (!name || !raw || typeof raw != "object" || Array.isArray(raw)) {
    throw invalid();
  }
  const prefs = {};
  for (const [pref, value] of Object.entries(raw)) {
    if (!Object.hasOwn(PREFS, pref)) {
      throw new Error(`${pref} is not a setting a style profile can hold.`);
    }
    const clean = PREFS[pref].clean(value);
    if (clean === null) {
      throw new Error(`${pref} has an invalid value.`);
    }
    prefs[pref] = clean;
  }
  for (const pref of Object.keys(PREFS)) {
    if (!Object.hasOwn(prefs, pref)) {
      throw new Error(`${pref} is missing.`);
    }
  }
  return { format: "veilryn-style-profile", schema: 1, id: data.id, name, created: String(data.created ?? ""), prefs };
}

/** A profile file's text, which is untrusted: size-limited and fully checked. */
export function parseProfileFile(text) {
  if (typeof text != "string" || text.length > MAX_FILE) {
    throw new Error("Not a valid Veilryn style profile.");
  }
  return checkProfile(JSON.parse(text));
}

/** The saved list, [{id, name}], parsed as untrusted: invalid and duplicate entries dropped. */
export function parseList(json) {
  let list = null;
  try {
    list = typeof json == "string" && json.length <= 16 * 1024 ? JSON.parse(json) : null;
  } catch (e) {}
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const name = sanitizeName(entry?.name);
    if (typeof entry?.id == "string" && ID.test(entry.id) && name && !seen.has(entry.id) && out.length < MAX_PROFILES) {
      seen.add(entry.id);
      out.push({ id: entry.id, name });
    }
  }
  return out;
}

// The settings as they are now, with anything unknown replaced by the default, so saving always works.
function readCurrent() {
  const palette = Services.prefs.getStringPref(PALETTE_PREF, "veilryn");
  const accent = Services.prefs.getStringPref("veilryn.accent", "silver");
  return {
    [PALETTE_PREF]: Object.hasOwn(PALETTES, palette) ? palette : "veilryn",
    "veilryn.accent": ACCENTS.includes(accent) ? accent : "silver",
    "veilryn.density.compact": Services.prefs.getBoolPref("veilryn.density.compact", false),
    "veilryn.tabs.square": Services.prefs.getBoolPref("veilryn.tabs.square", false),
    "veilryn.font.chakra": Services.prefs.getBoolPref("veilryn.font.chakra", true),
    [COLORS_PREF]: parseColors(Services.prefs.getStringPref(COLORS_PREF, "{}")),
  };
}

function writePrefs(prefs) {
  for (const [pref, value] of Object.entries(prefs)) {
    if (PREFS[pref].type == "bool") {
      Services.prefs.setBoolPref(pref, value);
    } else if (PREFS[pref].type == "string") {
      Services.prefs.setStringPref(pref, value);
    } else {
      Services.prefs.setStringPref(pref, JSON.stringify(value));
    }
  }
}

const userList = () => parseList(Services.prefs.getStringPref(PROFILE_LIST_PREF, "[]"));
const setList = list => Services.prefs.setStringPref(PROFILE_LIST_PREF, JSON.stringify(list));
const folder = () => PathUtils.join(PathUtils.profileDir, "veilryn-studio", "profiles");
function fileOf(id) {
  if (!ID.test(id)) {
    throw new Error("Bad profile id");
  }
  return PathUtils.join(folder(), `${id}.json`);
}
const newId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function writeProfile(profile) {
  await IOUtils.makeDirectory(folder(), { createAncestors: true, ignoreExisting: true });
  await IOUtils.writeUTF8(fileOf(profile.id), JSON.stringify(profile, null, 2));
}

export const VeilrynStudioProfiles = {
  /** {presets: [{id}], user: [{id, name}]}. The presets' names come from the Fluent strings. */
  list() {
    return { presets: PRESETS.map(p => ({ id: p.id })), user: userList() };
  },

  /** A profile by id (built-in or saved), checked, or null when there is none. */
  async get(id) {
    const builtin = PRESETS.find(p => p.id == id);
    if (builtin) {
      return checkProfile({ format: "veilryn-style-profile", schema: 1, id, name: builtin.name, prefs: builtin.prefs });
    }
    if (!userList().some(p => p.id == id)) {
      return null;
    }
    const profile = parseProfileFile(await IOUtils.readUTF8(fileOf(id), { maxBytes: MAX_FILE }));
    return profile.id == id ? profile : null;
  },

  /** Saves the current settings as a new profile. Returns its id, or null (name empty or list full). */
  async create(name, prefs = readCurrent()) {
    const clean = sanitizeName(name);
    const list = userList();
    if (!clean || list.length >= MAX_PROFILES) {
      return null;
    }
    const id = newId();
    await writeProfile(checkProfile({ format: "veilryn-style-profile", schema: 1, id, name: clean, created: new Date().toISOString(), prefs }));
    setList([...list, { id, name: clean }]);
    return id;
  },

  /** Renames a saved profile. Built-in profiles cannot be renamed. */
  async rename(id, name) {
    const clean = sanitizeName(name);
    const entry = userList().find(p => p.id == id);
    const profile = entry && clean ? await this.get(id) : null;
    if (!profile) {
      return false;
    }
    await writeProfile({ ...profile, name: clean });
    setList(userList().map(p => (p.id == id ? { id, name: clean } : p)));
    return true;
  },

  /** A copy of any profile, built-in or saved, as a new saved profile. */
  async duplicate(id) {
    const source = await this.get(id);
    return source ? this.create(`${source.name} (copy)`, source.prefs) : null;
  },

  /** Deletes a saved profile. Built-in profiles cannot be deleted. */
  async remove(id) {
    if (!userList().some(p => p.id == id)) {
      return false;
    }
    setList(userList().filter(p => p.id != id));
    if (Services.prefs.getStringPref(PROFILE_ACTIVE_PREF, "") == id) {
      Services.prefs.setStringPref(PROFILE_ACTIVE_PREF, "");
    }
    if (Services.prefs.getStringPref(PROFILE_DEFAULT_PREF, "") == id) {
      Services.prefs.setStringPref(PROFILE_DEFAULT_PREF, "");
    }
    await IOUtils.remove(fileOf(id), { ignoreAbsent: true });
    return true;
  },

  /** Applies a profile. Everything is checked before the first preference is written. */
  async switch(id) {
    const profile = await this.get(id);
    if (!profile) {
      throw new Error("That profile no longer exists.");
    }
    writePrefs(profile.prefs);
    Services.prefs.setStringPref(PROFILE_ACTIVE_PREF, id);
  },

  /** The profile applied at startup, or "" for none. Ignores ids that don't exist. */
  setDefault(id) {
    const known = !id || PRESETS.some(p => p.id == id) || userList().some(p => p.id == id);
    if (known) {
      Services.prefs.setStringPref(PROFILE_DEFAULT_PREF, id ?? "");
    }
    return known;
  },

  /** Applies the default profile at startup, as a normal switch. Not in Troubleshoot Mode. */
  async startup() {
    if (Services.appinfo.inSafeMode) {
      return;
    }
    const id = Services.prefs.getStringPref(PROFILE_DEFAULT_PREF, "");
    if (id) {
      await this.switch(id).catch(e => console.error("Veilryn Studio: default profile not applied", e));
    }
  },
};
