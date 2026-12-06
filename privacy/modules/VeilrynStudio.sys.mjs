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
 *   veilryn.studio.userPalettes  JSON [{name, colors}], palettes the user saved or imported
 */

import { ANIMATIONS_PREF, parseAnimations, animationRules, markMenus } from "./VeilrynStudioAnimations.sys.mjs";
import { TABS_PREF, CHROME_PREF, parseLayout, layoutRules } from "./VeilrynStudioLayout.sys.mjs";
import { FONTS_PREF, parseFonts, fontRules } from "./VeilrynStudioFonts.sys.mjs";

export const PALETTE_PREF = "veilryn.studio.palette";
export const COLORS_PREF = "veilryn.studio.colors";
export const USER_PALETTES_PREF = "veilryn.studio.userPalettes";
const MAX_COLORS_JSON = 16 * 1024;

// Animations and effects (stage 9). The presets are static CSS (veilryn-chrome.css section 8b); only "custom"
// and the effects are generated here.
export const MOTION_PREF = "veilryn.studio.motion";
export const MOTION_CUSTOM_PREF = "veilryn.studio.motion.custom";
export const EFFECTS_PREF = "veilryn.studio.effects";
export const MOTION_PRESETS = ["default", "none", "minimal", "smooth", "fast", "fluid", "futuristic", "custom"];
export const EASINGS = { standard: "ease-out", smooth: "cubic-bezier(0.22, 1, 0.36, 1)", spring: "cubic-bezier(0.34, 1.3, 0.64, 1)" };
/** name -> [least, most, default]. speed is the length of animations in percent of Firefox's. */
export const CUSTOM_RANGES = { speed: [0, 300, 100], travel: [0, 16, 4] };
export const EFFECT_RANGES = { glow: [0, 100, 0], shadow: [0, 100, 0], hover: [0, 100, 0] };
// Where Firefox draws menu shadows in CSS (toolkit popup.css). macOS draws its own, and Linux without
// compositing would show the margin as a black frame.
export const SHADOW_MEDIA = "(not (-moz-platform: macos)) and ((not (-moz-platform: linux)) or (-moz-gtk-csd-transparency-available))";

/**
 * The colour slots, each one --veil-<id> token. `group` orders the editor. `content` = also used by Veilryn's about:
 * pages, so those follow too. `gradient` = also accepts a linear gradient (see sanitizeGradient).
 * The first slots have defaults in the Veilryn sheets. The later ones (from stage 3) have none: they only do
 * something through RULES, once set, so the default look is untouched.
 */
export const SLOTS = [
  { id: "bg-main", group: "surfaces", content: true },
  { id: "bg-primary", group: "surfaces", content: true },
  { id: "bg-toolbar", group: "surfaces" },
  { id: "bg-panel", group: "surfaces", content: true },
  { id: "bg-elevated", group: "surfaces", content: true },
  { id: "border", group: "surfaces", content: true },
  { id: "graphite", group: "surfaces", content: true },
  { id: "separator", group: "surfaces" },
  { id: "sidebar-bg", group: "surfaces", gradient: true },
  { id: "text-primary", group: "text", content: true },
  { id: "text-secondary", group: "text", content: true },
  { id: "icon", group: "text" },
  { id: "selection", group: "text", content: true },
  { id: "accent", group: "accent", content: true },
  { id: "accent-strong", group: "accent", content: true },
  { id: "highlight", group: "accent" },
  { id: "focus", group: "accent", content: true },
  { id: "progress", group: "accent" },
  { id: "tabbar-bg", group: "tabs", gradient: true },
  { id: "tab-active-bg", group: "tabs", gradient: true },
  { id: "tab-inactive-bg", group: "tabs" },
  { id: "tab-hover-bg", group: "tabs" },
  { id: "urlbar-bg", group: "addressbar" },
  { id: "urlbar-text", group: "addressbar" },
  { id: "button-bg", group: "buttons" },
  { id: "button-hover", group: "buttons" },
  { id: "button-active", group: "buttons" },
  { id: "menu-bg", group: "menus" },
  { id: "contextmenu-bg", group: "menus" },
  { id: "popup-bg", group: "menus" },
  { id: "bg-warning", group: "status", content: true },
  { id: "bg-critical", group: "status", content: true },
  { id: "bg-success", group: "status", content: true },
  { id: "notification-bg", group: "status" },
  { id: "settings-bg", group: "pages", content: true, gradient: true },
  { id: "newtab-bg", group: "pages", content: true, gradient: true },
  { id: "scrollbar-thumb", group: "pages", content: true },
  { id: "scrollbar-track", group: "pages", content: true },
];
const SLOT_BY_ID = new Map(SLOTS.map(s => [s.id, s]));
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
  'url-prefix("about:protections")', 'url-prefix("about:studio")',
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

const GRADIENT = /^linear-gradient\(\s*(\d{1,3})deg\s*,(.*)\)$/i;
const STOP = /^(.*\S)\s+(\d{1,3})%$/;

/**
 * "linear-gradient(<angle>deg, <colour> <pct>%, ...)" with 2 to 5 stops, rebuilt from the parsed parts, else null.
 * Every colour goes through sanitizeColor, so nothing else (url(), another function, punctuation) gets through.
 */
export function sanitizeGradient(value) {
  if (typeof value != "string" || value.length > 300) {
    return null;
  }
  const match = GRADIENT.exec(value.trim());
  if (!match || Number(match[1]) > 360) {
    return null;
  }
  // Commas separate stops, except those inside rgb( ).
  const stops = match[2].split(/,(?![^()]*\))/).map(part => {
    const stop = STOP.exec(part.trim());
    const color = stop && sanitizeColor(stop[1]);
    return color && Number(stop[2]) <= 100 ? `${color} ${Number(stop[2])}%` : null;
  });
  if (stops.length < 2 || stops.length > 5 || stops.includes(null)) {
    return null;
  }
  return `linear-gradient(${Number(match[1])}deg, ${stops.join(", ")})`;
}

/** The value a slot may hold: a colour, or for gradient slots a gradient; else null. */
export function sanitizeSlot(id, value) {
  const slot = SLOT_BY_ID.get(id);
  if (!slot) {
    return null;
  }
  return sanitizeColor(value) ?? (slot.gradient ? sanitizeGradient(value) : null);
}

function cleanColors(obj) {
  const out = {};
  if (!obj || typeof obj != "object" || Array.isArray(obj)) {
    return out;
  }
  for (const [id, value] of Object.entries(obj)) {
    const clean = sanitizeSlot(id, value);
    if (clean) {
      out[id] = clean;
    }
  }
  return out;
}

/** Parses veilryn.studio.colors: {slot: value} with unknown slots and invalid values dropped. */
export function parseColors(json) {
  if (typeof json != "string" || !json || json.length > MAX_COLORS_JSON) {
    return {};
  }
  try {
    return cleanColors(JSON.parse(json));
  } catch (e) {
    return {};
  }
}

/** A palette name: one line of text, at most 40 characters, else null. */
export function sanitizeName(value) {
  if (typeof value != "string") {
    return null;
  }
  const name = value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return name || null;
}

function cleanPalette(entry) {
  const name = sanitizeName(entry?.name);
  return name ? { name, colors: cleanColors(entry.colors) } : null;
}

export const MAX_USER_PALETTES = 50;

/** Parses veilryn.studio.userPalettes: [{name, colors}], invalid entries dropped. */
export function parseUserPalettes(json) {
  if (typeof json != "string" || json.length > MAX_USER_PALETTES * MAX_COLORS_JSON) {
    return [];
  }
  try {
    const list = JSON.parse(json);
    return Array.isArray(list) ? list.map(cleanPalette).filter(Boolean).slice(0, MAX_USER_PALETTES) : [];
  } catch (e) {
    return [];
  }
}

export const PALETTE_FILE_LIMIT = 64 * 1024;

/** The text of a .veilryn-palette.json file. */
export function paletteFile(name, colors) {
  return JSON.stringify({ format: "veilryn-palette", schema: 1, name, colors }, null, 2);
}

/** Reads a palette file, which is untrusted. Throws if it isn't one; keeps only valid names and values. */
export function parsePaletteFile(text) {
  if (typeof text != "string" || text.length > PALETTE_FILE_LIMIT) {
    throw new Error("Not a Veilryn palette file (too large).");
  }
  const data = JSON.parse(text);
  const entry = data?.format == "veilryn-palette" && data.schema === 1 ? cleanPalette(data) : null;
  if (!entry || !Object.keys(entry.colors).length) {
    throw new Error("Not a Veilryn palette file.");
  }
  return entry;
}

/** [r, g, b, a] (0-255, alpha 0-1) of a #hex or numeric rgb() colour, else null. */
export function colorChannels(value) {
  const color = sanitizeColor(value);
  if (!color) {
    return null;
  }
  if (color[0] == "#") {
    let hex = color.slice(1);
    if (hex.length < 6) {
      hex = [...hex].map(c => c + c).join("");
    }
    const n = [0, 2, 4, 6].map(i => parseInt(hex.slice(i, i + 2), 16));
    return [n[0], n[1], n[2], hex.length == 8 ? n[3] / 255 : 1];
  }
  const parts = color.match(/[\d.]+%?/g);
  const channel = (p, max) => Math.min(max, p.endsWith("%") ? (parseFloat(p) / 100) * max : parseFloat(p));
  return [...parts.slice(0, 3).map(p => Math.round(channel(p, 255))), parts[3] ? channel(parts[3], 1) : 1];
}

/** #rrggbb, or #rrggbbaa when not opaque. */
export function channelsToHex([r, g, b, a = 1]) {
  const hex = n => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}${a < 1 ? hex(a * 255) : ""}`.toUpperCase();
}

/** WCAG contrast of text on a background (1 to 21); a translucent text colour is blended onto it first. */
export function contrastRatio(text, background) {
  const fg = colorChannels(text);
  const bg = colorChannels(background);
  if (!fg || !bg) {
    return null;
  }
  const luminance = rgb =>
    rgb.map(n => n / 255)
      .map(n => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
      .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
  const blended = [0, 1, 2].map(i => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
  const [hi, lo] = [luminance(blended), luminance(bg.slice(0, 3))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const hslToChannels = (h, s, l) => {
  const f = n => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
};

/**
 * An accent suggested by a picture's pixels (RGBA bytes, as from a small canvas): the most colourful hue family,
 * moved lighter or darker until text in it reads on the background. null for a picture with no colour in it.
 * Returns {accent, strong}; the caller decides whether to use it.
 */
export function accentFromPixels(rgba, background = "#0A0A0B") {
  const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    const max = Math.max(r, g, b);
    const chroma = (max - Math.min(r, g, b)) / 255;
    if (rgba[i + 3] < 200 || chroma < 0.15) {
      continue;
    }
    const d = chroma * 255;
    const hue = 60 * (max == r ? ((g - b) / d + 6) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4);
    const bin = bins[Math.floor(hue / 15) % 24];
    bin[0] += chroma;
    bin[1] += r * chroma;
    bin[2] += g * chroma;
    bin[3] += b * chroma;
  }
  const best = bins.reduce((a, b) => (b[0] > a[0] ? b : a));
  if (best[0] <= 0) {
    return null;
  }
  const [r, g, b] = [1, 2, 3].map(n => best[n] / best[0] / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const hue = 60 * (max == r ? ((g - b) / d + 6) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4);
  const saturation = Math.max(0.55, d / (1 - Math.abs(max + min - 1) || 1));
  const bg = colorChannels(background) ?? [0, 0, 0];
  const lightBg = bg.slice(0, 3).reduce((a, n) => a + n, 0) / 3 > 127;
  const make = lightness => channelsToHex(hslToChannels(hue, Math.min(1, saturation), Math.min(0.9, Math.max(0.1, lightness))));
  let lightness = (max + min) / 2;
  for (let n = 0; n < 20 && (contrastRatio(make(lightness), background) ?? 21) < 4.5; n++) {
    lightness += lightBg ? -0.04 : 0.04;
  }
  if ((contrastRatio(make(lightness), background) ?? 0) < 4.5) {
    return null;
  }
  const strongLightness = lightness + (lightBg ? -0.1 : 0.1);
  return { accent: make(lightness), strong: make(strongLightness) };
}

/** The token values in effect: the palette's, then the user's own colours on top. */
export function resolveTokens(paletteId, colors = {}) {
  const base = Object.hasOwn(PALETTES, paletteId) ? PALETTES[paletteId].colors : {};
  return cleanColors({ ...base, ...colors });
}

/**
 * Shades the Veilryn sheets use (--veil-shade-<id>, defaults = the old look). Whenever a palette or custom colour is
 * active, each is derived from the tokens instead, so it follows them. Expressions are constants in this file.
 */
export const SHADES = [
  { id: "toolbox-top", scope: "chrome", expr: "color-mix(in srgb, var(--veil-bg-toolbar) 60%, var(--veil-bg-primary))" },
  { id: "tab-top", scope: "chrome", expr: "color-mix(in srgb, var(--veil-text-primary) 3.5%, var(--veil-bg-elevated))" },
  { id: "urlbar-muted", scope: "chrome", expr: "color-mix(in srgb, var(--veil-urlbar-text) 70%, var(--veil-urlbar-bg))" },
  { id: "button-hover", scope: "content", expr: "color-mix(in srgb, var(--veil-text-primary) 5%, var(--veil-bg-elevated))" },
  { id: "button-active", scope: "content", expr: "color-mix(in srgb, var(--veil-text-primary) 9%, var(--veil-bg-elevated))" },
  { id: "primary-hover", scope: "content", expr: "color-mix(in srgb, var(--veil-text-primary) 7.5%, var(--veil-graphite))" },
  { id: "primary-active", scope: "content", expr: "color-mix(in srgb, var(--veil-text-primary) 14%, var(--veil-graphite))" },
  { id: "deemphasized", scope: "content", expr: "color-mix(in srgb, var(--veil-border) 30%, var(--veil-bg-elevated))" },
  { id: "interactive-hover", scope: "content", expr: "color-mix(in srgb, var(--veil-text-primary) 10%, var(--veil-graphite))" },
  { id: "accent-hover", scope: "content", expr: "color-mix(in srgb, white 27%, var(--veil-accent-strong))" },
  { id: "accent-active", scope: "content", expr: "color-mix(in srgb, white 45%, var(--veil-accent-strong))" },
  { id: "table-alt", scope: "content", expr: "color-mix(in srgb, var(--veil-bg-elevated) 50%, var(--veil-bg-panel))" },
];

const SETTINGS_SCOPE = 'url-prefix("about:preferences"), url-prefix("about:settings"), url-prefix("about:studio")';
const NEWTAB_SCOPE = 'url("about:newtab"), url("about:home")';
const scopeOf = {
  chrome: 'url-prefix("chrome://")',
  content: CONTENT_SCOPE.join(", "),
  settings: SETTINGS_SCOPE,
  newtab: NEWTAB_SCOPE,
  // Veilryn's own pages, but not the error pages: a website can put those in a frame.
  pages: CONTENT_SCOPE.filter(scope => !/neterror|certerror/.test(scope)).join(", "),
  // Browser windows and dialogs, not the developer tools (code there stays monospace).
  ui: 'url-prefix("chrome://browser/"), url-prefix("chrome://global/")',
};

const NAV_BUTTON = "#nav-bar .toolbarbutton-1:not(:hover, [open], [checked]) > :is(.toolbarbutton-icon, .toolbarbutton-badge-stack)";

/**
 * Where the slots without a default take effect. Constant text written here; a rule is emitted only when its slot
 * (any of `slots`) holds a colour. Order matters: later rules win (popup over menu).
 */
export const RULES = [
  { slots: ["tabbar-bg"], scopes: ["chrome"], css: "#TabsToolbar { background-color: var(--veil-tabbar-bg) !important; }" },
  { slots: ["tab-inactive-bg"], scopes: ["chrome"], css: ".tabbrowser-tab:not([selected], [multiselected], :hover) .tab-background { background-color: var(--veil-tab-inactive-bg) !important; }" },
  { slots: ["highlight"], scopes: ["chrome"], css: ".urlbarView-row[selected] > .urlbarView-row-inner, #PanelUI-menu-button[open] > .toolbarbutton-badge-stack { background-color: var(--veil-highlight) !important; }" },
  { slots: ["button-bg"], scopes: ["chrome"], css: `${NAV_BUTTON} { background-color: var(--veil-button-bg) !important; }` },
  { slots: ["button-hover"], scopes: ["chrome"], css: ":root { --toolbarbutton-hover-background: var(--veil-button-hover) !important; --toolbarbutton-background-color-hover: var(--veil-button-hover) !important; } .subviewbutton:not([disabled]):hover, menupopup :is(menu, menuitem)[_moz-menuactive]:not([disabled]) { background-color: var(--veil-button-hover) !important; }" },
  { slots: ["button-active"], scopes: ["chrome"], css: ":root { --toolbarbutton-active-background: var(--veil-button-active) !important; --toolbarbutton-background-color-active: var(--veil-button-active) !important; } .subviewbutton:not([disabled]):hover:active { background-color: var(--veil-button-active) !important; }" },
  { slots: ["menu-bg"], scopes: ["chrome"], css: "panel { --panel-background-color: var(--veil-menu-bg) !important; }" },
  { slots: ["contextmenu-bg"], scopes: ["chrome"], css: "menupopup { --panel-background-color: var(--veil-contextmenu-bg) !important; }" },
  { slots: ["popup-bg"], scopes: ["chrome"], css: "#notification-popup, #permission-popup { --panel-background-color: var(--veil-popup-bg) !important; }" },
  { slots: ["notification-bg"], scopes: ["chrome"], css: "notification-message, moz-message-bar { --background-color-information: var(--veil-notification-bg) !important; }" },
  { slots: ["progress"], scopes: ["chrome"], css: ":root { --tab-loading-fill: var(--veil-progress) !important; } .downloadProgress::-moz-progress-bar { background-color: var(--veil-progress) !important; }" },
  { slots: ["focus"], scopes: ["chrome", "content"], css: ":root { --focus-outline-color: var(--veil-focus) !important; }" },
  { slots: ["selection"], scopes: ["chrome", "content"], css: "::selection { background-color: var(--veil-selection) !important; }" },
  { slots: ["scrollbar-thumb", "scrollbar-track"], scopes: ["chrome", "content"], css: ":root { scrollbar-color: var(--veil-scrollbar-thumb, var(--veil-graphite)) var(--veil-scrollbar-track, transparent) !important; }" },
  { slots: ["settings-bg"], scopes: ["settings"], css: ":root { background-color: var(--veil-settings-bg) !important; } body { background-color: transparent !important; }" },
  { slots: ["newtab-bg"], scopes: ["newtab"], css: ":root, body { background-color: var(--veil-newtab-bg) !important; }" },
];

/** What a gradient value paints, by slot: [scope, selector]. A gradient is only ever a background image. */
export const GRADIENT_TARGETS = {
  "sidebar-bg": ["chrome", "sidebar-main"],
  "tabbar-bg": ["chrome", "#TabsToolbar"],
  "tab-active-bg": ["chrome", ".tab-background:is([selected], [multiselected])"],
  "settings-bg": ["settings", ":root"],
  "newtab-bg": ["newtab", "body"],
};

// The privacy panel has its own variables (privacy/panel/panel.css); they follow the tokens that are set.
const PANEL_VARS = {
  "vp-black": "bg-main", "vp-near-black": "bg-main", "vp-bg": "bg-primary", "vp-panel": "bg-panel",
  "vp-panel-2": "bg-elevated", "vp-border": "border", "vp-graphite": "graphite", "vp-text": "text-primary",
  "vp-text-2": "text-secondary",
};
const SHADE_SOURCES = [...BASE, "urlbar-bg", "urlbar-text"];

function parseNumbers(json, ranges) {
  let obj = null;
  try {
    obj = typeof json == "string" && json.length <= 1024 ? JSON.parse(json) : null;
  } catch (e) {}
  const out = Object.fromEntries(
    Object.entries(ranges).map(([name, [least, most, fallback]]) => {
      const value = obj?.[name];
      return [name, Number.isFinite(value) ? Math.round(Math.min(most, Math.max(least, value))) : fallback];
    })
  );
  return { out, obj };
}

/** The motion prefs as {preset, speed, travel, easing, glow, shadow, hover}; anything invalid becomes the default. */
export function parseMotion(preset = "default", customJson = "{}", effectsJson = "{}") {
  const custom = parseNumbers(customJson, CUSTOM_RANGES);
  const easing = custom.obj?.easing;
  return {
    preset: MOTION_PRESETS.includes(preset) ? preset : "default",
    ...custom.out,
    easing: Object.hasOwn(EASINGS, easing) ? easing : "standard",
    ...parseNumbers(effectsJson, EFFECT_RANGES).out,
  };
}

/** Rules for custom motion and effects. Only numbers from parseMotion and constant text go in. */
export function motionRules(m) {
  const chrome = [];
  const content = [];
  if (m.preset == "custom") {
    const vars = `--veil-motion-scale: ${m.speed / 100}; --veil-motion-easing: ${EASINGS[m.easing]}; --veil-motion-travel: ${-m.travel}px; --veil-motion-zoom: ${m.travel ? 0.96 : 1};`;
    const rule = `@media (prefers-reduced-motion: no-preference) { :root { ${vars} } }`;
    chrome.push(rule);
    content.push(rule);
  }
  // Effects are paint, not motion; each does nothing at 0.
  if (m.glow) {
    chrome.push(`#tabbrowser-tabs[orient="horizontal"] .tab-background:is([selected], [multiselected]) { box-shadow: inset 0 -2px 0 var(--veil-accent), inset 0 -12px 14px -10px color-mix(in srgb, var(--veil-accent-strong) ${m.glow}%, transparent) !important; }`);
  }
  if (m.shadow) {
    chrome.push(`@media ${SHADOW_MEDIA} { :root, panel, menupopup { --panel-box-shadow-margin: ${4 + Math.round(m.shadow / 10)}px !important; --panel-box-shadow: 0 2px calc(var(--panel-box-shadow-margin) - 2px) rgba(0, 0, 0, ${(0.2 + m.shadow * 0.006).toFixed(2)}) !important; } }`);
  }
  if (m.hover) {
    chrome.push(`.toolbarbutton-1:not([disabled]):hover > :is(.toolbarbutton-icon, .toolbarbutton-badge-stack), .tabbrowser-tab:hover:not([selected]) .tab-background { filter: brightness(${(1 + m.hover * 0.006).toFixed(2)}) !important; }`);
  }
  return { chrome, content };
}

/**
 * The generated stylesheet for these tokens: "" when nothing is overridden (the default look, exactly).
 * Each scope is its own block, so nothing can leave the scope it was opened in.
 */
export function buildSheet(tokens, motion = parseMotion(), animations = parseAnimations(), layout = parseLayout(), fonts = parseFonts()) {
  const shape = layoutRules(layout);
  const type = fontRules(fonts);
  const extra = motionRules(motion);
  // The motion preset "none" switches the per-moment styles off too.
  const moments = animationRules(motion.preset == "none" ? parseAnimations() : animations);
  if (!Object.keys(tokens).length && ![extra.chrome, extra.content, moments.chrome, moments.newtab, shape, ...Object.values(type)].some(list => list.length)) {
    return "";
  }
  const isGradient = value => value.startsWith("linear-gradient(");
  const flat = Object.fromEntries(Object.entries(tokens).filter(([, value]) => !isGradient(value)));
  const decl = want => SLOTS.filter(s => want(s) && flat[s.id]).map(s => `--veil-${s.id}: ${flat[s.id]};`).join(" ");
  // Derived shades only once a colour they come from changed; otherwise the default shades stay exactly.
  const derive = SHADE_SOURCES.some(id => flat[id]);
  const shades = scope => (derive ? SHADES.filter(s => s.scope == scope).map(s => `--veil-shade-${s.id}: ${s.expr};`).join(" ") : "");
  // "pages" before "settings": a Settings font wins over the interface-wide one.
  const blocks = { chrome: [], content: [], pages: [], settings: [], newtab: [], ui: [] };
  // The accent presets (veilryn.accent) are -moz-pref rules in the Veilryn sheets; a palette's accent replaces them.
  blocks.chrome.push(`:root { ${decl(() => true)} ${shades("chrome")} }`);
  blocks.content.push(`:root { ${decl(s => s.content)} ${shades("content")} }`);
  for (const rule of RULES) {
    if (rule.slots.some(id => flat[id])) {
      rule.scopes.forEach(scope => blocks[scope].push(rule.css));
    }
  }
  const panel = Object.entries(PANEL_VARS).filter(([, id]) => flat[id]).map(([name, id]) => `--${name}: var(--veil-${id}) !important;`);
  if (panel.length) {
    blocks.chrome.push(`.vp-root { ${panel.join(" ")} }`);
  }
  for (const [id, [scope, selector]] of Object.entries(GRADIENT_TARGETS)) {
    if (tokens[id] && isGradient(tokens[id])) {
      blocks[scope].push(`${selector} { background-image: ${tokens[id]} !important; }`);
    }
  }
  // Shape after the effects, so a chosen tab marker wins over the glow effect.
  blocks.chrome.push(...extra.chrome, ...shape, ...moments.chrome);
  blocks.content.push(...extra.content);
  blocks.newtab.push(...moments.newtab);
  blocks.pages.push(...type.pages);
  blocks.settings.push(...type.settings);
  blocks.ui.push(...type.ui);
  return Object.entries(blocks)
    .filter(([, rules]) => rules.length)
    .map(([scope, rules]) => `@-moz-document ${scopeOf[scope]} { ${rules.join(" ")} }\n`)
    .join("");
}

let registered = null;

export const VeilrynStudio = {
  /** Called once at startup (patches/0022), after the Veilryn sheets are registered. */
  init() {
    // The user's own CSS (stage 4); like this sheet, not started in Troubleshoot Mode.
    ChromeUtils.importESModule("resource:///modules/VeilrynStudioCSS.sys.mjs")
      .VeilrynStudioCSS.init()
      .catch(console.error);
    // The default style profile (stage 5) is applied before the sheet is built, so it is only built once.
    // The schedule (stage 15) starts once it is done, so the default profile cannot overwrite a scheduled one.
    ChromeUtils.importESModule("resource:///modules/VeilrynStudioProfiles.sys.mjs")
      .VeilrynStudioProfiles.startup()
      .catch(console.error)
      .finally(() => ChromeUtils.importESModule("resource:///modules/VeilrynStudioSchedule.sys.mjs").VeilrynStudioSchedule.init().catch(console.error));
    this.apply();
    // Wallpapers (stage 6) are a second sheet, registered after this one.
    ChromeUtils.importESModule("resource:///modules/VeilrynStudioBackgrounds.sys.mjs")
      .VeilrynStudioBackgrounds.init()
      .catch(console.error);
    // Toolbar icons (stage 11) are a sheet of their own: reading the user's files takes a moment.
    ChromeUtils.importESModule("resource:///modules/VeilrynStudioIcons.sys.mjs").VeilrynStudioIcons.init().catch(console.error);
    // Websites in the sidebar and the order of its buttons (stage 10).
    try {
      ChromeUtils.importESModule("resource:///modules/VeilrynStudioSidebar.sys.mjs").VeilrynStudioSidebar.init();
    } catch (e) {
      console.error(e);
    }
    // Interface sounds (stage 7): nothing listens while they are off.
    ChromeUtils.importESModule("resource:///modules/VeilrynStudioSounds.sys.mjs").VeilrynStudioSounds.init();
    // Saved palettes alone change nothing on screen.
    // Wallpapers have their own sheet; sounds and the sidebar's lists have nothing to do with it.
    const elsewhere = pref => pref == USER_PALETTES_PREF || pref == "veilryn.studio.backgrounds" || pref.startsWith("veilryn.studio.sounds") || pref.startsWith("veilryn.studio.keyboard") || pref == "veilryn.studio.webpanels" || pref == "veilryn.studio.sidebar" || pref == "veilryn.studio.widgets" || pref == "veilryn.studio.icons" || pref == "veilryn.studio.schedule";
    Services.prefs.addObserver("veilryn.studio.", (_subject, _topic, pref) => !elsewhere(pref) && this.apply());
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
      const pref = (name, fallback) => Services.prefs.getStringPref(name, fallback);
      const motion = parseMotion(pref(MOTION_PREF, "default"), pref(MOTION_CUSTOM_PREF, "{}"), pref(EFFECTS_PREF, "{}"));
      const animations = parseAnimations(pref(ANIMATIONS_PREF, "{}"));
      markMenus(motion.preset != "none" && animations["menu-open"].style != "default");
      const layout = parseLayout(pref(TABS_PREF, "{}"), pref(CHROME_PREF, "{}"));
      let css = buildSheet(resolveTokens(this.paletteId, parseColors(pref(COLORS_PREF, "{}"))), motion, animations, layout, parseFonts(pref(FONTS_PREF, "{}")));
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
