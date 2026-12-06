/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: wallpapers. The rules are enforced by VeilrynStudioBackgrounds.sys.mjs; this page shows them and
// re-encodes uploads. Privileged page: createElement and textContent only.

import { channelsToHex, colorChannels } from "resource:///modules/VeilrynStudio.sys.mjs";

// importESModule: the browser's one instance, which holds the applied sheet (see css.mjs).
const { VeilrynStudioBackgrounds: store, BACKGROUNDS_PREF, BUILTINS, RANGES, MAX_IMAGE_BYTES, MAX_IMAGES, MAX_PIXELS, parseBackgrounds, cleanSettings, sniffImage, imageSize } =
  ChromeUtils.importESModule("resource:///modules/VeilrynStudioBackgrounds.sys.mjs");

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_SIDE = 2560;
const PAGE_ONLY = ["opacity", "blur", "brightness", "contrast", "saturate", "motion"];

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const read = () => parseBackgrounds(Services.prefs.getStringPref(BACKGROUNDS_PREF, "{}"));
const write = config => Services.prefs.setStringPref(BACKGROUNDS_PREF, JSON.stringify(config));
const key = config => (config.same ? "all" : $("#bg-surface").value);

function say(id, args) {
  document.l10n.setAttributes($("#bg-status"), id, args);
}

function change(settings) {
  const config = read();
  config[key(config)] = cleanSettings({ ...config[key(config)], ...settings });
  write(config);
}

function option(value, l10nId, args) {
  const node = document.createElement("option");
  node.value = value;
  document.l10n.setAttributes(node, l10nId, args);
  return node;
}

export async function renderBackgrounds() {
  const config = read();
  const settings = config[key(config)];
  const uploads = await store.images();
  const source = $("#bg-source");
  source.replaceChildren(
    option("none", "veilryn-studio-bg-none"),
    ...Object.keys(BUILTINS).map(id => option(`builtin:${id}`, `veilryn-studio-bg-builtin-${id}`)),
    ...uploads.map((id, i) => option(`upload:${id}`, "veilryn-studio-bg-upload-name", { n: i + 1 }))
  );
  source.value = settings.source;
  if (source.selectedIndex < 0) {
    source.value = "none";
  }
  $("#bg-same").checked = config.same;
  $("#bg-surface-row").hidden = config.same;
  $("#bg-delete").disabled = !settings.source.startsWith("upload:");
  $("#bg-add").disabled = uploads.length >= MAX_IMAGES;
  for (const name of ["fit", "position", "motion", ...Object.keys(RANGES)]) {
    const input = $(`#bg-${name}`);
    if (input != document.activeElement) {
      input.value = settings[name];
    }
    const output = $(`#bg-${name}-value`);
    if (output) {
      output.textContent = settings[name];
    }
  }
  const [r, g, b, a] = colorChannels(settings.overlay) ?? [0, 0, 0, 0.4];
  $("#bg-overlay").value = channelsToHex([r, g, b, 1]).toLowerCase();
  if ($("#bg-overlay-strength") != document.activeElement) {
    $("#bg-overlay-strength").value = Math.round(a * 100);
  }
  // The sidebar is painted directly: it has no filters, opacity or motion.
  const sidebarOnly = !config.same && $("#bg-surface").value == "sidebar";
  for (const name of PAGE_ONLY) {
    $(`#bg-${name}`).closest(".control").hidden = sidebarOnly;
  }
}

function setOverlay() {
  const rgb = colorChannels($("#bg-overlay").value).slice(0, 3);
  change({ overlay: channelsToHex([...rgb, Number($("#bg-overlay-strength").value) / 100]) });
}

// Decodes the picked image and re-encodes it as WebP: this drops its metadata and turns it into plain pixels.
async function toWebp(bytes, type, maxSide = MAX_SIDE) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: `image/${type}` }));
  try {
    let side = maxSide;
    for (const quality of [0.86, 0.78, 0.7, 0.6, 0.5]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: "image/webp", quality });
      if (blob.type == "image/webp" && blob.size <= MAX_IMAGE_BYTES) {
        return new Uint8Array(await blob.arrayBuffer());
      }
      side = Math.round(side * 0.8);
    }
    throw new Error("still too large");
  } finally {
    bitmap.close();
  }
}

async function addImage() {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue("veilryn-studio-bg-add"), Ci.nsIFilePicker.modeOpen);
  picker.appendFilters(Ci.nsIFilePicker.filterImages);
  if ((await new Promise(resolve => picker.open(resolve))) == Ci.nsIFilePicker.returnCancel) {
    return;
  }
  await importFile(picker.file.path);
}

// Untrusted bytes: their type (SVG and anything else is refused) and size are checked before they are decoded and
// re-encoded. Uploads and imported archives both come through here.
export async function toWallpaper(bytes, maxSide = MAX_SIDE) {
  if (!bytes || bytes.length > MAX_UPLOAD_BYTES) {
    throw new Error("file too large");
  }
  const type = sniffImage(bytes);
  if (!type) {
    throw new Error("not a PNG, JPEG, GIF or WebP image");
  }
  const size = imageSize(bytes);
  if (!size || size.width * size.height > MAX_PIXELS) {
    throw new Error("the image is too large, or its size cannot be read");
  }
  return toWebp(bytes, type, maxSide);
}

/** A theme pack's preview: the same check and re-encoding, smaller. */
export const toPreview = bytes => toWallpaper(bytes, 800);

export async function importFile(path) {
  say("veilryn-studio-bg-status-working");
  try {
    if ((await IOUtils.stat(path)).size > MAX_UPLOAD_BYTES) {
      throw new Error("file too large");
    }
    const id = await store.addImage(await toWallpaper(await IOUtils.read(path)));
    change({ source: `upload:${id}` });
    say("veilryn-studio-bg-status-added");
  } catch (e) {
    console.error(e);
    say("veilryn-studio-bg-status-failed");
  }
}

async function deleteImage() {
  const config = read();
  const [kind, id] = config[key(config)].source.split(":");
  if (kind != "upload") {
    return;
  }
  const [title, body] = await document.l10n.formatValues([{ id: "veilryn-studio-bg-delete-title" }, { id: "veilryn-studio-bg-delete-body" }]);
  if (Services.prompt.confirm(window, title, body)) {
    await store.removeImage(id);
    say("veilryn-studio-bg-status-deleted");
    await renderBackgrounds();
  }
}

export function initBackgrounds() {
  $("#bg-same").addEventListener("change", event => {
    const config = read();
    config.same = event.target.checked;
    write(config);
  });
  $("#bg-surface").addEventListener("change", () => renderBackgrounds().catch(console.error));
  for (const name of ["source", "fit", "position", "motion"]) {
    $(`#bg-${name}`).addEventListener("change", event => change({ [name]: event.target.value }));
  }
  for (const input of $$("input[data-range]")) {
    // On release, not while dragging: every change rebuilds a sheet that may carry a megabyte of image.
    input.addEventListener("change", () => change({ [input.dataset.range]: Number(input.value) }));
    input.addEventListener("input", () => ($(`#${input.id}-value`).textContent = input.value));
  }
  $("#bg-overlay").addEventListener("change", setOverlay);
  $("#bg-overlay-strength").addEventListener("change", setOverlay);
  $("#bg-add").addEventListener("click", () => addImage().catch(console.error));
  $("#bg-delete").addEventListener("click", () => deleteImage().catch(console.error));
}
