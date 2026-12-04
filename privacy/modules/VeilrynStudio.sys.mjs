/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn Customization Studio: the theme engine (docs/customization-studio-plan.md, stage 1).
 *
 * The Veilryn look (branding/firefox/content/veilryn-chrome.css and veilryn-content.css) reads every colour from
 * --veil-* tokens. This module turns the chosen palette plus the user's own colours into one generated stylesheet
 * that only redefines those tokens, and registers it as a user sheet after the Veilryn sheets, so it wins and every
 * surface follows. Changes apply live: the sheet is replaced whenever a veilryn.studio.* pref changes.
 *
 * Safety: the sheet is built only from known token names and colour values that pass sanitizeColor(), so nothing a
 * user or a theme pack supplies can add selectors, close the @-moz-document scope, load URLs or reach web pages.
 * The scope is the same as the Veilryn sheets': browser windows (chrome://) and Veilryn's own about: pages.
 *
 * Prefs:
 *   veilryn.studio.palette  built-in palette id (PALETTES), "veilryn" = the default look
 *   veilryn.studio.colors   JSON {token: colour} applied on top of the palette (Custom colours)
 */

export const PALETTE_PREF = "veilryn.studio.palette";
export const COLORS_PREF = "veilryn.studio.colors";
const MAX_COLORS_JSON = 16 * 1024;

/**
 * The colour slots, each one --veil-<id> token. `content` = also used by Veilryn's about: pages (Settings, new tab),
 * so those follow the palette too. The chrome-only tokens have defaults in veilryn-chrome.css section 1.
 */
export const SLOTS = [
  { id: "bg-main", content: true },
  { id: "bg-primary", content: true },
  { id: "bg-toolbar" },
  { id: "bg-panel", content: true },
  { id: "bg-elevated", content: true },
  { id: "border", content: true },
  { id: "graphite", content: true },
  { id: "separator" },
  { id: "text-primary", content: true },
  { id: "text-secondary", content: true },
  { id: "accent", content: true },
  { id: "accent-strong", content: true },
  { id: "icon" },
  { id: "sidebar-bg" },
  { id: "urlbar-bg" },
  { id: "urlbar-text" },
  { id: "tab-active-bg" },
  { id: "tab-hover-bg" },
  { id: "bg-warning", content: true },
  { id: "bg-critical", content: true },
  { id: "bg-success", content: true },
];
const SLOT_IDS = new Set(SLOTS.map(s => s.id));

const BASE = ["bg-main", "bg-primary", "bg-toolbar", "bg-panel", "bg-elevated", "border", "graphite", "text-primary", "text-secondary", "accent", "accent-strong"];
const palette = (label, values) => ({ label, colors: Object.fromEntries(BASE.map((id, i) => [id, values[i]])) });

/** Built-in palettes. "veilryn" is the default look (no overrides; the accent setting applies). */
export const PALETTES = {
  veilryn: { label: "Veilryn", colors: {} },
  midnight: palette("Midnight Black", ["#03050A", "#070A12", "#0C101B", "#0F1422", "#161C2D", "#222A40", "#323B57", "#E3E8F5", "#9AA3BD", "#4C6FD8", "#7D9BF0"]),
  obsidian: palette("Obsidian", ["#000000", "#08080A", "#0D0D10", "#111114", "#18181C", "#232328", "#323238", "#EDEDEF", "#9C9CA3", "#5E5E68", "#A8A8B2"]),
  arctic: palette("Arctic Blue", ["#03080C", "#071017", "#0B1820", "#0E1D27", "#142833", "#1F3846", "#2C4A5A", "#E2F1F7", "#93B3C1", "#3FA7C9", "#79D0EA"]),
  cyberpunk: palette("Cyberpunk", ["#07050C", "#0D0A16", "#130F20", "#171226", "#201A33", "#33264D", "#45346A", "#F2ECFF", "#A99BC9", "#C9B708", "#FFF04D"]),
  crimson: palette("Crimson", ["#060304", "#0D0708", "#130A0C", "#170C0F", "#201215", "#331B20", "#46252C", "#F3E6E8", "#B39BA0", "#B23A4E", "#D45468"]),
  emerald: palette("Emerald", ["#020604", "#06100B", "#0A1710", "#0C1B13", "#11251A", "#1B3828", "#264B36", "#E4F3EA", "#95B5A2", "#2E9E66", "#4CC98A"]),
  violet: palette("Violet", ["#050309", "#0B0812", "#100C1A", "#140F20", "#1B152B", "#2A2140", "#3A2E57", "#EEE8F8", "#A79CC0", "#7A62B8", "#9C86DA"]),
  monochrome: palette("Monochrome", ["#000000", "#0B0B0B", "#121212", "#161616", "#1E1E1E", "#2B2B2B", "#3B3B3B", "#EEEEEE", "#A3A3A3", "#8A8A8A", "#D0D0D0"]),
  oled: palette("OLED Black", ["#000000", "#000000", "#000000", "#050505", "#0D0D0D", "#1E1E1E", "#2E2E2E", "#E6E6E6", "#9A9A9A", "#777777", "#BDBDBD"]),
  synthwave: palette("Synthwave", ["#0A0414", "#120822", "#190B2E", "#1E0E36", "#281446", "#3B1F63", "#52307F", "#FBE9FF", "#C3A2D6", "#FF3EA5", "#FF7AC6"]),
};

// The pages the Veilryn sheets style besides browser windows (veilryn-content.css section 0); same list, same reason:
// websites never see these tokens.
const CONTENT_SCOPE = [
  'url("about:newtab")', 'url("about:home")', 'url-prefix("about:preferences")', 'url-prefix("about:settings")',
  'url-prefix("about:addons")', 'url-prefix("about:config")', 'url-prefix("about:downloads")',
  'url-prefix("about:neterror")', 'url-prefix("about:certerror")', 'url-prefix("about:privatebrowsing")',
  'url-prefix("about:support")', 'url-prefix("about:profiles")', 'url-prefix("about:logins")',
  'url-prefix("about:protections")',
];

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUM = "\\s*(?:\\d{1,3}(?:\\.\\d+)?%?)\\s*";
const RGB = new RegExp(`^rgba?\\((?:${NUM},${NUM},${NUM}(?:,\\s*(?:0|1|0?\\.\\d+|\\d{1,3}%)\\s*)?|${NUM} ${NUM} ${NUM}(?:/\\s*(?:0|1|0?\\.\\d+|\\d{1,3}%)\\s*)?)\\)$`, "i");

/** A colour the generated sheet may contain: #hex or numeric rgb()/rgba(), else null. Nothing else gets through. */
export function sanitizeColor(value) {
  if (typeof value != "string") {
    return null;
  }
  let v = value.trim();
  return v.length <= 64 && (HEX.test(v) || RGB.test(v)) ? v : null;
}

/** Parses veilryn.studio.colors: {slot: colour} with unknown slots and invalid colours dropped. */
export function parseColors(json) {
  let out = {};
  if (typeof json != "string" || !json || json.length > MAX_COLORS_JSON) {
    return out;
  }
  let obj;
  try {
    obj = JSON.parse(json);
  } catch (e) {
    return out;
  }
  if (!obj || typeof obj != "object" || Array.isArray(obj)) {
    return out;
  }
  for (let [id, value] of Object.entries(obj)) {
    let color = sanitizeColor(value);
    if (SLOT_IDS.has(id) && color) {
      out[id] = color;
    }
  }
  return out;
}

/** The token values in effect: the palette's, then the user's own colours on top. */
export function resolveTokens(paletteId, colors = {}) {
  let base = Object.hasOwn(PALETTES, paletteId) ? PALETTES[paletteId].colors : {};
  let out = {};
  for (let [id, value] of Object.entries({ ...base, ...colors })) {
    let color = sanitizeColor(value);
    if (SLOT_IDS.has(id) && color) {
      out[id] = color;
    }
  }
  return out;
}

/** The generated stylesheet for these tokens, or "" when there is nothing to override. */
export function buildSheet(tokens) {
  let decl = slots => SLOTS.filter(s => slots(s) && tokens[s.id]).map(s => `--veil-${s.id}: ${tokens[s.id]};`).join(" ");
  let chrome = decl(() => true);
  if (!chrome) {
    return "";
  }
  let content = decl(s => s.content);
  // The accent presets (veilryn.accent) are -moz-pref rules in the Veilryn sheets; a palette's accent replaces them.
  let css = `@-moz-document url-prefix("chrome://") { :root { ${chrome} } }\n`;
  if (content) {
    css += `@-moz-document ${CONTENT_SCOPE.join(", ")} { :root { ${content} } }\n`;
  }
  return css;
}

let registered = null;

export const VeilrynStudio = {
  /** Called once at startup (patches/0022), after the Veilryn sheets are registered. */
  init() {
    this.apply();
    Services.prefs.addObserver("veilryn.studio.", () => this.apply());
  },

  /** The palette id in effect (an unknown id counts as the default). */
  get paletteId() {
    let id = Services.prefs.getStringPref(PALETTE_PREF, "veilryn");
    return Object.hasOwn(PALETTES, id) ? id : "veilryn";
  },

  /** Rebuilds the token sheet from the prefs and swaps it in. A failure leaves the default look, never a broken one. */
  apply() {
    let sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
    if (registered) {
      try {
        sss.unregisterSheet(registered, sss.USER_SHEET);
      } catch (e) {}
      registered = null;
    }
    try {
      let css = buildSheet(resolveTokens(this.paletteId, parseColors(Services.prefs.getStringPref(COLORS_PREF, "{}"))));
      if (css) {
        registered = Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
        sss.loadAndRegisterSheet(registered, sss.USER_SHEET);
      }
    } catch (e) {
      registered = null;
      console.error("Veilryn Studio: kept the default look", e);
    }
  },
};
