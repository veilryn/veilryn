/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: import and export (VeilrynStudioArchive.sys.mjs). This page re-makes imported pictures and sounds
// exactly as it does uploads, and shows what a file would change before anything is written. Names from a file are
// only ever set as textContent.

import { toWallpaper } from "chrome://browser/content/veilryn-studio/backgrounds.mjs";
import { toSound } from "chrome://browser/content/veilryn-studio/sounds.mjs";

const load = name => ChromeUtils.importESModule(`resource:///modules/${name}.sys.mjs`);
const { VeilrynStudioArchive: archive, KINDS } = load("VeilrynStudioArchive");
const { parseUserPalettes, USER_PALETTES_PREF } = load("VeilrynStudio");
const { VeilrynStudioProfiles } = load("VeilrynStudioProfiles");

const $ = selector => document.querySelector(selector);
const EXTENSION = "veilryn";

function el(tag, props = {}, l10nId, args) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    document.l10n.setAttributes(node, l10nId, args);
  }
  return node;
}

const say = (selector, id, args) => document.l10n.setAttributes($(selector), id, args);

async function pick(mode, titleId, defaultName) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue(titleId), mode);
  picker.appendFilter(await document.l10n.formatValue("veilryn-studio-transfer-file-type"), `*.${EXTENSION}`);
  if (defaultName) {
    picker.defaultString = `${defaultName}.${EXTENSION}`;
    picker.defaultExtension = EXTENSION;
  }
  const result = await new Promise(resolve => picker.open(resolve));
  return result == Ci.nsIFilePicker.returnCancel ? null : picker.file.path;
}

export async function exportTo(path) {
  const kind = $("#export-kind").value;
  const parts = kind == "theme" ? [...document.querySelectorAll("#export-parts input:checked")].map(box => box.value) : KINDS[kind];
  const choice = $("#export-choice").value;
  try {
    const count = await archive.export(path, kind, { parts, palette: choice, profile: choice, name: PathUtils.filename(path).replace(/\.veilryn$/i, "") });
    say("#export-status", count ? "veilryn-studio-transfer-exported" : "veilryn-studio-transfer-nothing");
  } catch (e) {
    console.error(e);
    say("#export-status", "veilryn-studio-transfer-export-failed");
  }
}

let pending = null;

function close() {
  pending = null;
  $("#import-review").hidden = true;
}

// The text of one change: what kind of thing, and its name when it has one.
async function describe({ action, what, name }) {
  let shown = name;
  if (what == "icon") {
    shown = await document.l10n.formatValue(`veilryn-studio-icon-${name}`);
  } else if (what == "sound") {
    shown = await document.l10n.formatValue(name.startsWith("key-") ? `veilryn-studio-key-class-${name.slice(4)}` : `veilryn-studio-sound-event-${name}`);
  }
  // A name from the file is text: Fluent reads `<` and `&` in a finished message as markup.
  return el("li", {}, `veilryn-studio-transfer-${action}-${what}`, { name: String(shown).replace(/[<>&]/g, "") });
}

/** Reads and checks a file, then shows what it would change. */
export async function review(path) {
  close();
  say("#import-status", "veilryn-studio-transfer-reading");
  try {
    const found = await archive.inspect(path, { wallpaper: toWallpaper, sound: toSound });
    $("#import-name").textContent = found.manifest.name;
    say("#import-kind", `veilryn-studio-transfer-kind-${found.manifest.kind}`);
    $("#import-changes").replaceChildren(...(await Promise.all(found.changes.map(describe))));
    $("#import-newer").hidden = !found.newer;
    $("#import-css-note").hidden = !found.ready.css?.length;
    $("#import-skipped-box").hidden = !found.skipped.length;
    $("#import-skipped").replaceChildren(...found.skipped.slice(0, 40).map(text => el("li", { textContent: String(text).slice(0, 120) })));
    pending = found;
    $("#import-review").hidden = false;
    $("#import-status").removeAttribute("data-l10n-id");
    $("#import-status").textContent = "";
  } catch (e) {
    console.error(e);
    const code = ["too-large", "too-many", "name", "duplicate", "zip", "manifest", "kind", "part", "full", "empty"].includes(e.code) ? e.code : "zip";
    say("#import-status", `veilryn-studio-transfer-error-${code}`, { detail: e.detail || "" });
  }
}

export async function confirmImport() {
  const found = pending;
  if (!found) {
    return;
  }
  close();
  try {
    await archive.apply(found);
    say("#import-status", "veilryn-studio-transfer-imported");
  } catch (e) {
    console.error(e);
    say("#import-status", "veilryn-studio-transfer-import-failed");
  }
  renderTransfer();
}

// What can be chosen for a single palette or profile.
async function choices() {
  const kind = $("#export-kind").value;
  const select = $("#export-choice");
  const before = select.value;
  const options = [];
  if (kind == "palette") {
    options.push(el("option", { value: "" }, "veilryn-studio-transfer-current-colours"));
    options.push(...parseUserPalettes(Services.prefs.getStringPref(USER_PALETTES_PREF, "[]")).map(p => el("option", { value: p.name, textContent: p.name })));
  } else if (kind == "style-profile") {
    const { presets, user } = VeilrynStudioProfiles.list();
    for (const { id, name } of [...presets, ...user]) {
      options.push(el("option", { value: id, textContent: name ?? (await VeilrynStudioProfiles.get(id))?.name ?? id }));
    }
  }
  select.replaceChildren(...options);
  if (options.some(o => o.value == before)) {
    select.value = before;
  }
  $("#export-choice-row").hidden = !options.length;
  $("#export-parts").hidden = kind != "theme";
}

export function renderTransfer() {
  choices().catch(console.error);
}

export function initTransfer() {
  $("#export-kind").append(...Object.keys(KINDS).map(kind => el("option", { value: kind }, `veilryn-studio-transfer-kind-${kind}`)));
  $("#export-parts").append(
    ...KINDS.theme.map(part => {
      const label = el("label", { className: "inline" });
      label.append(el("input", { type: "checkbox", value: part, checked: true }), el("span", {}, `veilryn-studio-transfer-part-${part}`));
      return label;
    })
  );
  $("#export-kind").addEventListener("change", () => renderTransfer());
  $("#export-go").addEventListener("click", async () => {
    const path = await pick(Ci.nsIFilePicker.modeSave, "veilryn-studio-transfer-export", `veilryn-${$("#export-kind").value}`);
    if (path) {
      await exportTo(path);
    }
  });
  $("#import-pick").addEventListener("click", async () => {
    const path = await pick(Ci.nsIFilePicker.modeOpen, "veilryn-studio-transfer-import");
    if (path) {
      await review(path);
    }
  });
  $("#import-confirm").addEventListener("click", () => confirmImport().catch(console.error));
  $("#import-cancel").addEventListener("click", close);
}
