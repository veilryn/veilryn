/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: import and export, and theme packs (VeilrynStudioArchive.sys.mjs). This page re-makes imported
// pictures and sounds exactly as it does uploads, and shows what a file would change before anything is written.
// Anything a file says about itself (names, author, description) is only ever set as textContent.

import { toWallpaper, toPreview } from "chrome://browser/content/veilryn-studio/backgrounds.mjs";
import { toSound } from "chrome://browser/content/veilryn-studio/sounds.mjs";

const load = name => ChromeUtils.importESModule(`resource:///modules/${name}.sys.mjs`);
const { VeilrynStudioArchive: archive, KINDS } = load("VeilrynStudioArchive");
const { parseUserPalettes, USER_PALETTES_PREF, resolveTokens } = load("VeilrynStudio");
const { VeilrynStudioProfiles, PRESETS } = load("VeilrynStudioProfiles");

const $ = selector => document.querySelector(selector);
const EXTENSION = "veilryn";
const convert = { wallpaper: toWallpaper, sound: toSound, preview: toPreview };

function el(tag, props = {}, l10nId, args) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    document.l10n.setAttributes(node, l10nId, args);
  }
  return node;
}

const say = (target, id, args) => document.l10n.setAttributes(typeof target == "string" ? $(target) : target, id, args);

async function pick(mode, titleId, { defaultName = null, filter = "veilryn" } = {}) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue(titleId), mode);
  if (filter == "images") {
    picker.appendFilters(Ci.nsIFilePicker.filterImages);
  } else {
    picker.appendFilter(await document.l10n.formatValue("veilryn-studio-transfer-file-type"), `*.${EXTENSION}`);
  }
  if (defaultName) {
    picker.defaultString = `${defaultName}.${EXTENSION}`;
    picker.defaultExtension = EXTENSION;
  }
  const result = await new Promise(resolve => picker.open(resolve));
  return result == Ci.nsIFilePicker.returnCancel ? null : picker.file.path;
}

// ---- Export. ----

let previewBytes = null;

export async function choosePreview(path) {
  previewBytes = null;
  try {
    previewBytes = await toPreview(await IOUtils.read(path, { maxBytes: 20 * 1024 * 1024 }));
    say("#export-preview-status", "veilryn-studio-pack-preview-chosen");
  } catch (e) {
    console.error(e);
    say("#export-preview-status", "veilryn-studio-pack-preview-failed");
  }
}

export async function exportTo(path) {
  const kind = $("#export-kind").value;
  const parts = kind == "theme" ? [...document.querySelectorAll("#export-parts input:checked")].map(box => box.value) : KINDS[kind];
  const choice = $("#export-choice").value;
  const info = kind == "theme" ? Object.fromEntries(["author", "version", "licence", "description"].map(key => [key, $(`#export-${key}`).value])) : {};
  try {
    const count = await archive.export(path, kind, { parts, palette: choice, profile: choice, name: PathUtils.filename(path).replace(/\.veilryn$/i, ""), info, preview: previewBytes });
    say("#export-status", count ? "veilryn-studio-transfer-exported" : "veilryn-studio-transfer-nothing");
  } catch (e) {
    console.error(e);
    say("#export-status", "veilryn-studio-transfer-export-failed");
  }
}

// ---- The review: one panel, shown in whichever section asked for it. ----

let pending = null;
const panel = () => $("#import-review");

function close() {
  pending = null;
  panel().hidden = true;
  $("#import-allow-css").checked = false;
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

// A pack's own words, each in its own element as text.
function about(found) {
  const { info, veilrynMin } = found.manifest;
  const rows = [
    ["author", info.author],
    ["version", info.version],
    ["licence", info.licence],
    ["works-with", [veilrynMin, info.veilrynMax].some(Boolean) ? `${veilrynMin ?? "…"} – ${info.veilrynMax ?? "…"}` : null],
  ].filter(([, value]) => value);
  const list = el("dl", { className: "pack-about" });
  for (const [key, value] of rows) {
    list.append(el("dt", {}, `veilryn-studio-pack-${key}`), el("dd", { textContent: value }));
  }
  return [list, ...(info.description ? [el("p", { className: "pack-description", textContent: info.description })] : [])];
}

/** Reads and checks a file, then shows what it would change, in `place` (an element to put the panel in). */
export async function review(path, { place = $("#import-place"), status = "#import-status", themeId = null } = {}) {
  close();
  place.append(panel());
  say(status, "veilryn-studio-transfer-reading");
  try {
    const found = await archive.inspect(path, convert, themeId);
    const pack = found.manifest.kind == "theme";
    $("#import-name").textContent = found.manifest.name;
    say("#import-kind", `veilryn-studio-transfer-kind-${found.manifest.kind}`);
    $("#import-warning").hidden = !pack;
    $("#import-about").replaceChildren(...(pack ? about(found) : []));
    const image = found.ready.preview && (await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(new Blob([found.ready.preview], { type: "image/webp" }));
    }));
    $("#import-preview").hidden = !image;
    if (image) {
      $("#import-preview").src = image;
    }
    $("#import-changes").replaceChildren(...(await Promise.all(found.changes.map(describe))));
    $("#import-newer").hidden = !found.newer;
    $("#import-older").hidden = !found.older;
    $("#import-css-box").hidden = !found.ready.css?.length;
    $("#import-allow-css").checked = false;
    $("#import-skipped-box").hidden = !found.skipped.length;
    $("#import-skipped").replaceChildren(...found.skipped.slice(0, 40).map(text => el("li", { textContent: String(text).slice(0, 120) })));
    pending = { found, status };
    panel().hidden = false;
    $(status).removeAttribute("data-l10n-id");
    $(status).textContent = "";
  } catch (e) {
    console.error(e);
    const code = ["too-large", "too-many", "name", "duplicate", "zip", "manifest", "kind", "part", "full", "empty"].includes(e.code) ? e.code : "zip";
    say(status, `veilryn-studio-transfer-error-${code}`, { detail: e.detail || "" });
  }
}

export async function confirmImport() {
  if (!pending) {
    return;
  }
  const { found, status } = pending;
  const allowCss = $("#import-allow-css").checked;
  close();
  try {
    await archive.install(found, { allowCss });
    say(status, found.manifest.kind == "theme" ? "veilryn-studio-pack-installed" : "veilryn-studio-transfer-imported");
  } catch (e) {
    console.error(e);
    say(status, e.code == "full" ? "veilryn-studio-transfer-error-full" : "veilryn-studio-transfer-import-failed", { detail: e.detail || "" });
  }
  renderTransfer();
}

// ---- Themes: Veilryn's own profiles, and installed packs. ----

// The default look sets no colours of its own: these are its card colours (veilryn-content.css section 0).
const DEFAULT_CARD = { "bg-primary": "#0A0A0B", "bg-elevated": "#1C1C1F", "text-primary": "#E6E6E8", "accent-strong": "#B5B6BB" };

function swatches(paletteId) {
  const tokens = { ...DEFAULT_CARD, ...resolveTokens(paletteId, {}) };
  const strip = el("span", { className: "pack-swatches" });
  strip.setAttribute("aria-hidden", "true");
  for (const id of Object.keys(DEFAULT_CARD)) {
    const swatch = el("span");
    // Through the style object: the page's policy refuses style attributes.
    swatch.style.background = tokens[id];
    strip.append(swatch);
  }
  return strip;
}

async function renderThemes() {
  const builtIn = await Promise.all(
    PRESETS.map(async preset => {
      const card = el("li", { className: "pack" });
      const apply = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-pack-apply");
      apply.addEventListener("click", () => VeilrynStudioProfiles.switch(preset.id).catch(console.error));
      const name = el("strong", { id: `pack-${preset.id}` }, `veilryn-studio-profile-preset-${preset.id.slice(7)}`);
      apply.setAttribute("aria-describedby", name.id);
      card.append(swatches(preset.prefs["veilryn.studio.palette"]), name, apply);
      return card;
    })
  );
  $("#themes-builtin").replaceChildren(...builtIn);
  const installed = await Promise.all(
    archive.themes().map(async theme => {
      const card = el("li", { className: "pack" });
      const image = theme.preview && (await archive.preview(theme.id));
      card.append(image ? el("img", { className: "pack-image", src: image, alt: "" }) : el("span", { className: "pack-image" }));
      const name = el("strong", { id: `pack-${theme.id}`, textContent: theme.name });
      card.append(name);
      if (theme.info.author) {
        card.append(el("span", { className: "hint", textContent: theme.info.author }));
      }
      const apply = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-pack-apply");
      const remove = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-pack-remove");
      apply.addEventListener("click", () => review(archive.themePath(theme.id), { place: $("#themes-place"), status: "#themes-status", themeId: theme.id }).catch(console.error));
      remove.addEventListener("click", async () => {
        await archive.remove(theme.id);
        say("#themes-status", "veilryn-studio-pack-removed");
        renderThemes().catch(console.error);
      });
      [apply, remove].forEach(button => button.setAttribute("aria-describedby", name.id));
      card.append(apply, remove);
      return card;
    })
  );
  $("#themes-installed").replaceChildren(...installed);
  $("#themes-none").hidden = installed.length > 0;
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
  $("#export-pack").hidden = kind != "theme";
}

export function renderTransfer() {
  choices().catch(console.error);
  renderThemes().catch(console.error);
}

export function initTransfer() {
  $("#export-kind").append(...Object.keys(KINDS).map(kind => el("option", { value: kind }, `veilryn-studio-transfer-kind-${kind}`)));
  $("#export-parts").append(
    ...KINDS.theme
      .filter(part => part != "preview")
      .map(part => {
        const label = el("label", { className: "inline" });
        label.append(el("input", { type: "checkbox", value: part, checked: true }), el("span", {}, `veilryn-studio-transfer-part-${part}`));
        return label;
      })
  );
  $("#export-kind").addEventListener("change", () => renderTransfer());
  $("#export-preview").addEventListener("click", async () => {
    const path = await pick(Ci.nsIFilePicker.modeOpen, "veilryn-studio-pack-preview", { filter: "images" });
    if (path) {
      await choosePreview(path);
    }
  });
  $("#export-go").addEventListener("click", async () => {
    const path = await pick(Ci.nsIFilePicker.modeSave, "veilryn-studio-transfer-export", { defaultName: `veilryn-${$("#export-kind").value}` });
    if (path) {
      await exportTo(path);
    }
  });
  for (const [button, place, status] of [
    ["#import-pick", "#import-place", "#import-status"],
    ["#themes-install", "#themes-place", "#themes-status"],
  ]) {
    $(button).addEventListener("click", async () => {
      const path = await pick(Ci.nsIFilePicker.modeOpen, "veilryn-studio-transfer-import");
      if (path) {
        await review(path, { place: $(place), status });
      }
    });
  }
  // The same question as switching Custom CSS on under Custom CSS, when ticking would do that.
  $("#import-allow-css").addEventListener("change", async event => {
    const box = event.target;
    const { CSS_ENABLED_PREF } = load("VeilrynStudioCSS");
    if (box.checked && !Services.prefs.getBoolPref(CSS_ENABLED_PREF, false)) {
      const [title, body] = await document.l10n.formatValues([{ id: "veilryn-studio-css-confirm-title" }, { id: "veilryn-studio-css-confirm-body" }]);
      box.checked = Services.prompt.confirm(window, title, body);
    }
  });
  $("#import-confirm").addEventListener("click", () => confirmImport().catch(console.error));
  $("#import-cancel").addEventListener("click", close);
}
