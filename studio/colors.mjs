/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: custom colours, saved palettes and palette files. Privileged page: createElement and
// textContent only. Every value written or read goes through the engine's validators.

import {
  SLOTS,
  PALETTE_PREF,
  COLORS_PREF,
  USER_PALETTES_PREF,
  MAX_USER_PALETTES,
  PALETTE_FILE_LIMIT,
  parseColors,
  parseUserPalettes,
  parsePaletteFile,
  paletteFile,
  resolveTokens,
  sanitizeSlot,
  sanitizeName,
  colorChannels,
  channelsToHex,
  contrastRatio,
} from "resource:///modules/VeilrynStudio.sys.mjs";

const CONTRAST_PAIRS = [
  ["text-primary", "bg-primary"],
  ["text-secondary", "bg-panel"],
  ["urlbar-text", "urlbar-bg"],
];

const $ = selector => document.querySelector(selector);
const rows = new Map();

function el(tag, props = {}, l10nId) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    node.setAttribute("data-l10n-id", l10nId);
  }
  return node;
}

const userColors = () => parseColors(Services.prefs.getStringPref(COLORS_PREF, "{}"));
const savedPalettes = () => parseUserPalettes(Services.prefs.getStringPref(USER_PALETTES_PREF, "[]"));
const currentTokens = () => resolveTokens(Services.prefs.getStringPref(PALETTE_PREF, "veilryn"), userColors());

function writeColors(colors) {
  if (Object.keys(colors).length) {
    Services.prefs.setStringPref(COLORS_PREF, JSON.stringify(colors));
  } else {
    Services.prefs.clearUserPref(COLORS_PREF);
  }
}

function setColor(id, value) {
  const colors = userColors();
  if (value) {
    colors[id] = value;
  } else {
    delete colors[id];
  }
  writeColors(colors);
}

// The colour in use for a slot: set by the palette or the user, else what the browser window computes from
// the Veilryn sheets' default. null for slots that have no default of their own.
export function effective(id, tokens) {
  if (tokens[id]) {
    return tokens[id];
  }
  const win = Services.wm.getMostRecentWindow("navigator:browser");
  const raw = win?.getComputedStyle(win.document.documentElement).getPropertyValue(`--veil-${id}`).trim();
  if (!raw || colorChannels(raw)) {
    return raw || null;
  }
  // A color-mix() default: let the style system work it out.
  const probe = el("span");
  probe.style.color = raw;
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const srgb = computed.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/);
  if (srgb) {
    return channelsToHex([srgb[1] * 255, srgb[2] * 255, srgb[3] * 255, Number(srgb[4] ?? 1)]);
  }
  return colorChannels(computed) ? computed : null;
}

function buildRow(slot) {
  const set = el("fieldset", { className: "setting slot" });
  set.setAttribute("data-keywords", `${slot.id} ${slot.group}`);
  const legend = el("legend", {}, `veilryn-studio-slot-${slot.id}`);
  const picker = el("input", { type: "color" }, "veilryn-studio-field-picker");
  const text = el("input", { type: "text", className: "hex", spellcheck: false, maxLength: 300 }, "veilryn-studio-field-value");
  const channels = ["red", "green", "blue"].map(name => el("input", { type: "number", min: 0, max: 255 }, `veilryn-studio-field-${name}`));
  const alpha = el("input", { type: "range", min: 0, max: 100 }, "veilryn-studio-field-opacity");
  const reset = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-field-reset");

  const apply = rgba => setColor(slot.id, channelsToHex(rgba));
  const typed = () => [...channels.map(c => Number(c.value) || 0), Number(alpha.value) / 100];
  picker.addEventListener("input", () => {
    const rgb = colorChannels(picker.value).slice(0, 3);
    apply([...rgb, Number(alpha.value) / 100]);
  });
  alpha.addEventListener("input", () => apply(typed()));
  channels.forEach(c => c.addEventListener("change", () => apply(typed())));
  text.addEventListener("change", () => {
    let value = text.value.trim();
    if (/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
      value = `#${value}`;
    }
    const clean = value ? sanitizeSlot(slot.id, value) : null;
    text.setAttribute("aria-invalid", String(!!value && !clean));
    if (!value || clean) {
      setColor(slot.id, clean);
    }
  });
  reset.addEventListener("click", () => setColor(slot.id, null));

  const line = el("div", { className: "slot-line" });
  line.append(picker, text, ...channels, alpha, reset);
  set.append(legend, line);

  if (slot.gradient) {
    const more = el("details");
    const angle = el("input", { type: "number", min: 0, max: 360, value: 90 }, "veilryn-studio-field-angle");
    const from = el("input", { type: "color", value: "#101012" }, "veilryn-studio-field-from");
    const to = el("input", { type: "color", value: "#38383e" }, "veilryn-studio-field-to");
    const use = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-gradient-apply");
    use.addEventListener("click", () => {
      const value = sanitizeSlot(slot.id, `linear-gradient(${Math.round(Number(angle.value) || 0)}deg, ${from.value} 0%, ${to.value} 100%)`);
      if (value) {
        setColor(slot.id, value);
      }
    });
    const gline = el("div", { className: "slot-line" });
    gline.append(angle, from, to, use);
    more.append(el("summary", {}, "veilryn-studio-gradient"), gline);
    set.append(more);
  }
  rows.set(slot.id, { picker, text, channels, alpha, reset });
  return set;
}

function buildRows() {
  const groups = new Map();
  for (const slot of SLOTS) {
    if (!groups.has(slot.group)) {
      const group = el("div", { className: "group" });
      group.append(el("h3", {}, `veilryn-studio-group-${slot.group}`));
      groups.set(slot.group, group);
    }
    groups.get(slot.group).append(buildRow(slot));
  }
  $("#slots").append(...groups.values());
}

function renderRows(tokens, colors) {
  for (const [id, row] of rows) {
    const value = effective(id, tokens);
    const rgba = value && colorChannels(value);
    // Leave the field being typed in alone.
    const put = (input, next) => input != document.activeElement && (input.value = next);
    put(row.text, rgba ? channelsToHex(rgba) : (value ?? ""));
    row.text.removeAttribute("aria-invalid");
    put(row.picker, rgba ? channelsToHex([...rgba.slice(0, 3), 1]).toLowerCase() : "#000000");
    row.channels.forEach((c, i) => put(c, rgba ? rgba[i] : ""));
    put(row.alpha, rgba ? Math.round(rgba[3] * 100) : 100);
    row.picker.classList.toggle("unset", !rgba);
    row.reset.disabled = !colors[id];
  }
}

function renderContrast(tokens) {
  const warnings = CONTRAST_PAIRS.flatMap(([text, back]) => {
    const ratio = contrastRatio(effective(text, tokens), effective(back, tokens));
    if (ratio === null || ratio >= 4.5) {
      return [];
    }
    const item = el("li");
    document.l10n.setAttributes(item, `veilryn-studio-contrast-${text}`, { ratio: ratio.toFixed(1) });
    return [item];
  });
  $("#contrast").replaceChildren(...warnings);
}

function say(id, args) {
  document.l10n.setAttributes($("#palette-status"), id, args);
}

function storePalettes(list) {
  Services.prefs.setStringPref(USER_PALETTES_PREF, JSON.stringify(list));
}

function addPalette(entry) {
  const list = savedPalettes().filter(p => p.name != entry.name);
  if (list.length >= MAX_USER_PALETTES) {
    say("veilryn-studio-status-full", { max: MAX_USER_PALETTES });
    return false;
  }
  storePalettes([...list, entry]);
  return true;
}

function usePalette(entry) {
  Services.prefs.setStringPref(PALETTE_PREF, "veilryn");
  writeColors(entry.colors);
}

// The name typed, and the colours in effect; null (with a message) if either is missing.
function currentAsPalette() {
  const name = sanitizeName($("#palette-name").value);
  const colors = currentTokens();
  if (!name) {
    say("veilryn-studio-status-name");
    $("#palette-name").focus();
    return null;
  }
  if (!Object.keys(colors).length) {
    say("veilryn-studio-status-default");
    return null;
  }
  return { name, colors };
}

function renderSaved() {
  const items = savedPalettes().map(entry => {
    const item = el("li");
    const use = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-use");
    use.addEventListener("click", () => usePalette(entry));
    const remove = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-delete");
    remove.addEventListener("click", async () => {
      const [title, body] = await document.l10n.formatValues([
        { id: "veilryn-studio-delete-title" },
        { id: "veilryn-studio-delete-body", args: { name: entry.name } },
      ]);
      if (Services.prompt.confirm(window, title, body)) {
        storePalettes(savedPalettes().filter(p => p.name != entry.name));
      }
    });
    item.append(el("span", { textContent: entry.name }), use, remove);
    return item;
  });
  $("#saved").replaceChildren(...items);
}

async function pickFile(mode, titleId, defaultName) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue(titleId), mode);
  picker.appendFilter(await document.l10n.formatValue("veilryn-studio-file-type"), "*.veilryn-palette.json; *.json");
  if (defaultName) {
    picker.defaultString = defaultName;
  }
  const result = await new Promise(resolve => picker.open(resolve));
  return result == Ci.nsIFilePicker.returnCancel ? null : picker.file.path;
}

async function exportPalette() {
  const entry = currentAsPalette();
  if (!entry) {
    return;
  }
  const safe = entry.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "palette";
  const path = await pickFile(Ci.nsIFilePicker.modeSave, "veilryn-studio-export", `${safe}.veilryn-palette.json`);
  if (!path) {
    return;
  }
  try {
    await IOUtils.writeUTF8(path, paletteFile(entry.name, entry.colors));
    say("veilryn-studio-status-exported");
  } catch (e) {
    console.error(e);
    say("veilryn-studio-status-write-failed");
  }
}

async function importPalette() {
  const path = await pickFile(Ci.nsIFilePicker.modeOpen, "veilryn-studio-import");
  if (!path) {
    return;
  }
  let entry;
  try {
    if ((await IOUtils.stat(path)).size > PALETTE_FILE_LIMIT) {
      throw new Error("too large");
    }
    entry = parsePaletteFile(await IOUtils.readUTF8(path));
  } catch (e) {
    console.error(e);
    say("veilryn-studio-status-bad-file");
    return;
  }
  // Saved, not applied: the user chooses when to use it. Never replaces a saved palette of the same name.
  const taken = new Set(savedPalettes().map(p => p.name));
  for (let n = 2, base = entry.name.slice(0, 35); taken.has(entry.name); n++) {
    entry.name = `${base} (${n})`;
  }
  if (addPalette(entry)) {
    say("veilryn-studio-status-imported", { name: entry.name });
  }
}

export function renderColors() {
  const colors = userColors();
  const tokens = currentTokens();
  renderRows(tokens, colors);
  renderContrast(tokens);
  renderSaved();
  const count = Object.keys(colors).length;
  $("#overrides").hidden = !count;
  document.l10n.setAttributes($("#overrides-text"), "veilryn-studio-overrides", { count });
}

export function initColors() {
  buildRows();
  $("#clear-overrides").addEventListener("click", () => writeColors({}));
  $("#save-palette").addEventListener("click", () => {
    const entry = currentAsPalette();
    if (entry && addPalette(entry)) {
      say("veilryn-studio-status-saved", { name: entry.name });
    }
  });
  $("#export-palette").addEventListener("click", exportPalette);
  $("#import-palette").addEventListener("click", importPalette);
}
