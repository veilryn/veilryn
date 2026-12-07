/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio: the user's own CSS (docs/customization-studio-plan.md, stage 4).
 *
 * Security model:
 *  - It styles browser windows only. It is loaded into each window's own document (windowUtils) as a user
 *    sheet, never registered globally, so it cannot reach websites. Like userChrome.css, rules need
 *    !important to win over the browser's styles.
 *  - It must not be able to load anything from the network: a selector on the address bar's text plus a
 *    remote url() would report what you type. validateCss() below enforces that, on every load, not only
 *    when you save.
 *  - While any custom CSS is active, veilryn-guard.css is loaded into the window as an agent sheet, whose
 *    !important rules beat user and author rules, to keep the address bar and security indicators visible. It is a safety net, not a
 *    proof: CSS you choose to trust can still restyle the browser in misleading ways.
 *  - Several named stylesheets; the enabled ones are joined and validated again as one before loading.
 *  - Off by default. Skipped in Troubleshoot Mode (VeilrynStudio.init is, patches/0022).
 */

import { sanitizeName } from "./VeilrynStudio.sys.mjs";

export const CSS_ENABLED_PREF = "veilryn.studio.css.enabled";
export const PROFILES_PREF = "veilryn.studio.css.profiles";
export const MAX_PROFILES = 20;
export const MAX_CSS = 256 * 1024;
const MAX_ERRORS = 20;
const GUARD = "chrome://branding/content/veilryn-guard.css";

const AT_RULES = new Set(["media", "supports", "keyframes", "font-face", "container", "layer", "property", "starting-style"]);
// Functions that can fetch something (some take a plain string, which var() could supply) or run something.
// attr(): its typed form, attr(value url), would turn the address bar's text into a fetched address.
const BANNED_FUNCTIONS = /(?<![-\w])(-webkit-image-set|-moz-image-set|image-set|-webkit-cross-fade|cross-fade|-moz-image-rect|-moz-element|element|image|src|paint|expression|attr)\s*\(/gi;
const BANNED_PROPERTIES = /(?<![-\w])(-moz-binding|behavior)\s*:/gi;
const URL_LITERAL = /^url\(\s*(?:"([^"\n]*)"|'([^'\n]*)'|((?:(?!\/\*)[^\s"'()])+))\s*\)/i;
const ALLOWED_TARGET = /^(?:data:image\/(?:png|jpeg|webp|gif|svg\+xml)[;,]|chrome:\/\/branding\/content\/(?!.*\.\.)[\w./@-]+$)/i;

/**
 * Blanks comments (and, in `bare`, string contents), keeping every offset and line. Backslashes are rejected
 * before this runs, so strings and comments have no escapes to follow.
 * split(""), not [...text]: every index here is in UTF-16 units, like text[i]. Code points would let each emoji
 * shift the blanking one place and hide a url( from the checks.
 */
function mask(text, report) {
  const code = text.split("");
  const bare = text.split("");
  const blank = (list, from, to) => {
    for (let i = from; i < to; i++) {
      if (list[i] != "\n") {
        list[i] = " ";
      }
    }
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c == "/" && text[i + 1] == "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) {
        report(i, "comment");
      }
      const stop = end < 0 ? text.length : end + 2;
      blank(code, i, stop);
      blank(bare, i, stop);
      i = stop - 1;
    } else if (c == '"' || c == "'") {
      let end = i + 1;
      while (end < text.length && text[end] != c && !/[\n\r\f]/.test(text[end])) {
        end++;
      }
      if (text[end] != c) {
        report(i, "string");
      }
      blank(bare, i + 1, end);
      i = text[end] == c ? end : end - 1;
    } else if (/^url\(\s*[^\s"']/i.test(text.slice(i, i + 64))) {
      // An unquoted url() is one token to the browser: "/*" or a quote inside it starts nothing.
      const end = text.indexOf(")", i + 4);
      const stop = end < 0 ? text.length : end;
      blank(bare, i + 4, stop);
      i = stop - 1;
    }
  }
  return { code: code.join(""), bare: bare.join("") };
}

/**
 * Problems in a custom stylesheet, as [{line, id, args}] (at most 20); empty means it may be loaded.
 * `id` names a veilryn-studio-css-error-<id> string. `limit` is the size allowed (one stylesheet by default).
 */
export function validateCss(text, limit = MAX_CSS) {
  if (typeof text != "string") {
    return [{ line: 1, id: "type", args: {} }];
  }
  if (text.length > limit) {
    return [{ line: 1, id: "size", args: {} }];
  }
  const errors = [];
  const report = (index, id, args = {}) => {
    if (errors.length < MAX_ERRORS) {
      errors.push({ line: text.slice(0, index).split("\n").length, id, args });
    }
  };
  // Escapes can spell any forbidden word (u\72l), so there are none: type the character itself.
  for (const match of text.matchAll(/\\/g)) {
    report(match.index, "escape");
  }
  for (const match of text.matchAll(/[\u0000-\u0008\u000B\u000E-\u001F]/g)) {
    report(match.index, "control");
  }
  if (errors.length) {
    return errors;
  }
  const { code, bare } = mask(text, report);
  for (const match of bare.matchAll(/@([-\w]*)/g)) {
    if (!AT_RULES.has(match[1].toLowerCase())) {
      report(match.index, "at-rule", { name: `@${match[1]}` });
    }
  }
  for (const match of bare.matchAll(/url\(/gi)) {
    const literal = URL_LITERAL.exec(code.slice(match.index));
    const target = literal && (literal[1] ?? literal[2] ?? literal[3]);
    if (!target || !ALLOWED_TARGET.test(target)) {
      report(match.index, "url");
    }
  }
  for (const match of bare.matchAll(BANNED_FUNCTIONS)) {
    report(match.index, "function", { name: `${match[1]}()` });
  }
  for (const match of bare.matchAll(BANNED_PROPERTIES)) {
    report(match.index, "property", { name: match[1] });
  }
  // Stylesheets are joined: a block left open would swallow the next one's rules.
  const open = [];
  for (const match of bare.matchAll(/[{}]/g)) {
    if (match[0] == "{") {
      open.push(match.index);
    } else if (open.pop() === undefined) {
      report(match.index, "brace-close");
    }
  }
  if (open.length) {
    report(open[0], "brace-open");
  }
  return errors.sort((a, b) => a.line - b.line);
}

// Named stylesheets: the list is a pref, the text one file each, <profile>/veilryn-studio/css/<id>.css. Ids are
// generated here and checked, so a file name is never built from anything the user typed.
const ID = /^[a-z0-9-]{1,40}$/;
const DEFAULT_ID = "custom";

/** Parses veilryn.studio.css.profiles: [{id, name, enabled}], invalid entries and duplicate ids dropped. */
export function parseProfiles(json) {
  let list;
  try {
    list = typeof json == "string" && json.length <= 64 * 1024 ? JSON.parse(json) : null;
  } catch (e) {}
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const name = sanitizeName(entry?.name);
    if (typeof entry?.id == "string" && ID.test(entry.id) && name && !seen.has(entry.id) && out.length < MAX_PROFILES) {
      seen.add(entry.id);
      out.push({ id: entry.id, name, enabled: entry.enabled === true });
    }
  }
  return out;
}

const profiles = () => parseProfiles(Services.prefs.getStringPref(PROFILES_PREF, "[]"));
const writeProfiles = list => Services.prefs.setStringPref(PROFILES_PREF, JSON.stringify(list));
const cssDir = () => PathUtils.join(PathUtils.profileDir, "veilryn-studio", "css");
function cssPath(id) {
  if (!ID.test(id)) {
    throw new Error("Bad stylesheet id");
  }
  return PathUtils.join(cssDir(), `${id}.css`);
}

const texts = new Map(); // id -> saved text, valid
let preview = null; // {id, text} being tried out, not saved
const loaded = new WeakMap(); // window -> data: URI loaded into it

// The enabled stylesheets, in order; the one being previewed shows its new text even if it is switched off.
function active() {
  const on = Services.prefs.getBoolPref(CSS_ENABLED_PREF, false);
  return profiles()
    .filter(p => preview?.id == p.id || (on && p.enabled))
    .map(p => (preview?.id == p.id ? preview.text : texts.get(p.id) ?? ""))
    .join("\n");
}

// Loaded into this one window's document: custom CSS as a user sheet (it has to compete with Veilryn's own
// user !important rules, as userChrome.css would), the guard as an agent sheet, whose !important beats both.
function applyTo(win, uri) {
  const utils = win.windowUtils;
  const old = loaded.get(win); // undefined: nothing loaded; "": the guard only
  if (old) {
    utils.removeSheetUsingURIString(old, utils.USER_SHEET);
  }
  if (uri) {
    // The guard goes in first and comes out last.
    if (old === undefined) {
      utils.loadSheetUsingURIString(GUARD, utils.AGENT_SHEET);
    }
    loaded.set(win, "");
    utils.loadSheetUsingURIString(uri, utils.USER_SHEET);
    loaded.set(win, uri);
  } else if (old !== undefined) {
    utils.removeSheetUsingURIString(GUARD, utils.AGENT_SHEET);
    loaded.delete(win);
  }
}

function currentUri() {
  const css = active();
  // Checked again here, joined (each stylesheet may be full size): the files in the profile are not trusted either.
  return css.trim() && !validateCss(css, MAX_CSS * MAX_PROFILES).length ? "data:text/css;charset=utf-8," + encodeURIComponent(css) : null;
}

function applyAll() {
  // Troubleshoot Mode is the way out of a stylesheet that went wrong: nothing applies there, not even a preview.
  if (Services.appinfo.inSafeMode) {
    return;
  }
  const uri = currentUri();
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    try {
      applyTo(win, uri);
    } catch (e) {
      console.error("Veilryn Studio: custom CSS not applied", e);
    }
  }
}

async function readFile(id) {
  try {
    if ((await IOUtils.stat(cssPath(id))).size > MAX_CSS * 4) {
      return "";
    }
    // Not cut to size: an oversized file must fail validation, not load its first part.
    return await IOUtils.readUTF8(cssPath(id));
  } catch (e) {
    return "";
  }
}

export const VeilrynStudioCSS = {
  async init() {
    Services.obs.addObserver(win => {
      try {
        if (!Services.appinfo.inSafeMode) {
          applyTo(win, currentUri());
        }
      } catch (e) {
        console.error("Veilryn Studio: custom CSS not applied", e);
      }
    }, "browser-delayed-startup-finished");
    Services.prefs.addObserver(CSS_ENABLED_PREF, applyAll);
    Services.prefs.addObserver(PROFILES_PREF, applyAll);
    await this.load();
  },

  async load() {
    texts.clear();
    for (const { id } of profiles()) {
      const text = await readFile(id);
      if (!validateCss(text).length) {
        texts.set(id, text);
      }
    }
    applyAll();
  },

  /** The stylesheets: [{id, name, enabled}]. */
  list() {
    return profiles();
  },

  /** A stylesheet's saved text, valid or not, for the editor. */
  async read(id) {
    return (await readFile(id)).slice(0, MAX_CSS);
  },

  /** Saves a valid stylesheet. Returns the problems; saves nothing if there are any. */
  async save(id, text) {
    const errors = validateCss(text);
    if (!errors.length) {
      await IOUtils.makeDirectory(cssDir(), { createAncestors: true, ignoreExisting: true });
      await IOUtils.writeUTF8(cssPath(id), text);
      texts.set(id, text);
      preview = null;
      applyAll();
    }
    return errors;
  },

  /** Tries a stylesheet's text without saving it; null ends the preview. Returns the problems. */
  preview(id, text) {
    const errors = text === null ? [] : validateCss(text);
    preview = text === null || errors.length ? null : { id, text };
    applyAll();
    return errors;
  },

  /** A new, empty stylesheet (switched on). Returns its id, or null when the list is full or the name empty. */
  create(name) {
    const list = profiles();
    const clean = sanitizeName(name);
    if (!clean || list.length >= MAX_PROFILES) {
      return null;
    }
    const id = `css-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    texts.set(id, "");
    writeProfiles([...list, { id, name: clean, enabled: true }]);
    return id;
  },

  rename(id, name) {
    const clean = sanitizeName(name);
    if (clean) {
      writeProfiles(profiles().map(p => (p.id == id ? { ...p, name: clean } : p)));
    }
    return !!clean;
  },

  setEnabled(id, enabled) {
    writeProfiles(profiles().map(p => (p.id == id ? { ...p, enabled: !!enabled } : p)));
  },

  async remove(id) {
    if (preview?.id == id) {
      preview = null;
    }
    texts.delete(id);
    writeProfiles(profiles().filter(p => p.id != id));
    await IOUtils.remove(cssPath(id), { ignoreAbsent: true });
  },
};
