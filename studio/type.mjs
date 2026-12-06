/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: fonts and toolbar icons. The rules are in VeilrynStudioFonts and VeilrynStudioIcons.sys.mjs.
// Privileged page: createElement and textContent only.

const load = name => ChromeUtils.importESModule(`resource:///modules/${name}.sys.mjs`);
const { FONTS_PREF, AREAS, NUMBERS, cleanFamily, parseFonts } = load("VeilrynStudioFonts");
const { VeilrynStudioIcons: icons, BUTTONS, STYLES, MAX_BYTES, iconUri } = load("VeilrynStudioIcons");

const $ = selector => document.querySelector(selector);
const rows = [];
const iconRows = new Map();

const read = () => parseFonts(Services.prefs.getStringPref(FONTS_PREF, "{}"));
function change(area, name, value) {
  const fonts = read();
  fonts[area][name] = value;
  Services.prefs.setStringPref(FONTS_PREF, JSON.stringify(fonts));
}

function el(tag, props = {}, l10nId) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    node.setAttribute("data-l10n-id", l10nId);
  }
  return node;
}

// The installed fonts, for the picker only; read once, and never stored.
let installed = null;
function fontList() {
  installed ??= (async () => {
    const list = await Cc["@mozilla.org/gfx/fontenumerator;1"].createInstance(Ci.nsIFontEnumerator).EnumerateAllFontsAsync();
    return list.filter(cleanFamily).sort((a, b) => a.localeCompare(b));
  })();
  return installed;
}

function fontRow(area, name) {
  const id = `font-${area}-${name}`;
  const item = el("div", { className: "control" });
  const label = el("label", { id: `${id}-label`, htmlFor: id }, `veilryn-studio-type-${name}`);
  if (name == "family") {
    const select = el("select", { id });
    select.append(el("option", { value: "" }, "veilryn-studio-type-usual"));
    select.addEventListener("change", () => change(area, "family", select.value || null));
    fontList().then(list => {
      select.append(...list.map(f => el("option", { value: f, textContent: f })));
      render(select);
    }, console.error);
    const render = () => {
      const family = read()[area].family;
      // A font since uninstalled stays listed, so the choice is visible.
      if (family && ![...select.options].some(o => o.value == family)) {
        select.append(el("option", { value: family, textContent: family }));
      }
      select.value = family ?? "";
    };
    item.append(label, select);
    rows.push(render);
    return item;
  }
  const [least, most] = NUMBERS[name];
  const input = el("input", { type: "range", id, min: least, max: most, step: name == "weight" ? 100 : 1 });
  const end = el("span", { className: "unset" });
  const value = el("output");
  const clear = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-look-default");
  clear.setAttribute("aria-describedby", label.id);
  const shown = n => (name == "spacing" ? `${n / 10} px` : name == "lineHeight" ? `${n}%` : n);
  input.addEventListener("input", () => (value.textContent = shown(Number(input.value))));
  input.addEventListener("change", () => change(area, name, Number(input.value)));
  clear.addEventListener("click", () => change(area, name, null));
  end.append(value, clear);
  item.append(label, input, end);
  rows.push(() => {
    const now = read()[area][name];
    if (input != document.activeElement) {
      input.value = now ?? { size: 13, weight: 400, spacing: 0, lineHeight: 130 }[name];
    }
    input.classList.toggle("idle", now === null);
    value.textContent = now === null ? "—" : shown(now);
    clear.disabled = now === null;
  });
  return item;
}

const say = (id, args) => document.l10n.setAttributes($("#icon-status"), id, args);

// The file is untrusted: its size first; VeilrynStudioIcons rebuilds it from allowed parts or refuses it.
export async function importIcon(button, path) {
  try {
    if ((await IOUtils.stat(path)).size > MAX_BYTES) {
      throw new Error("file too large");
    }
    const dropped = await icons.setCustom(button, await IOUtils.readUTF8(path, { maxBytes: MAX_BYTES }));
    if (dropped.length) {
      say("veilryn-studio-icon-status-trimmed", { parts: dropped.slice(0, 8).join(", ") });
    } else {
      say("veilryn-studio-icon-status-used");
    }
  } catch (e) {
    console.error(e);
    say("veilryn-studio-icon-status-failed");
  }
}

async function replace(button) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue("veilryn-studio-icon-choose"), Ci.nsIFilePicker.modeOpen);
  picker.appendFilter(await document.l10n.formatValue("veilryn-studio-icon-file-type"), "*.svg");
  if ((await new Promise(resolve => picker.open(resolve))) != Ci.nsIFilePicker.returnCancel) {
    await importIcon(button, picker.file.path);
  }
}

function iconRow(button) {
  const item = el("li", { className: "sidebutton" });
  const sample = el("img", { alt: "", className: "iconsample", width: 16, height: 16 });
  const name = el("span", { id: `icon-name-${button}` }, `veilryn-studio-icon-${button}`);
  const swap = el("button", { type: "button", className: "bar mini", id: `icon-replace-${button}` }, "veilryn-studio-sound-replace");
  const restore = el("button", { type: "button", className: "bar mini", id: `icon-restore-${button}` }, "veilryn-studio-sound-restore");
  [swap, restore].forEach(b => b.setAttribute("aria-describedby", name.id));
  swap.addEventListener("click", () => replace(button).catch(console.error));
  restore.addEventListener("click", () => icons.clearCustom(button).catch(console.error));
  item.append(name, sample, swap, restore);
  iconRows.set(button, { sample, restore });
  return item;
}

let drawing = 0;
async function renderIcons() {
  const turn = ++drawing;
  const config = icons.config();
  $("#icon-style").value = config.style;
  for (const [button, row] of iconRows) {
    const id = config.custom[button];
    const svg = (id && (await icons.read(id))) || STYLES[config.style]?.[button];
    if (turn != drawing) {
      return;
    }
    row.sample.hidden = !svg;
    if (svg) {
      row.sample.src = iconUri(svg, icons.colour());
    }
    row.restore.disabled = !id;
  }
}

export function renderType() {
  rows.forEach(update => update());
  renderIcons().catch(console.error);
}

export function initType() {
  $("#font-areas").append(
    ...Object.entries(AREAS).map(([area, names]) => {
      const box = el("div", { className: "setting" });
      box.setAttribute("data-l10n-id", `veilryn-studio-type-${area}-keywords`);
      box.setAttribute("data-l10n-attrs", "data-keywords");
      box.append(el("h3", {}, `veilryn-studio-type-${area}`), ...names.map(name => fontRow(area, name)));
      return box;
    })
  );
  $("#icon-style").append(...Object.keys(STYLES).map(style => el("option", { value: style }, `veilryn-studio-icon-style-${style}`)));
  $("#icon-style").addEventListener("change", event => icons.setStyle(event.target.value));
  $("#icon-list").append(...Object.keys(BUTTONS).map(iconRow));
}
