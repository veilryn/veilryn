/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: interface sounds. The rules are enforced by VeilrynStudioSounds.sys.mjs; this page shows them and
// converts uploads. Privileged page: createElement and textContent only.

// importESModule: the browser's one instance, which holds the listeners and audio (see css.mjs).
const {
  VeilrynStudioSounds: store,
  ENABLED_PREF,
  SETTINGS_PREF,
  KEY_ENABLED_PREF,
  KEY_SETTINGS_PREF,
  EVENTS,
  PACKS,
  KEY_PACKS,
  KEY_SHAPES,
  INTENSITIES,
  MAX_UPLOAD_BYTES,
  MAX_SECONDS,
  parseSoundSettings,
  parseKeyboardSettings,
  sniffAudio,
  pcmToWav,
} = ChromeUtils.importESModule("resource:///modules/VeilrynStudioSounds.sys.mjs");

const RATE = 44100;
const $ = selector => document.querySelector(selector);
const rows = new Map();
const keyRows = new Map();
const KEY_RANGES = ["volume", "pitch", "variation"];

const read = () => parseSoundSettings(Services.prefs.getStringPref(SETTINGS_PREF, "{}"));
const write = config => Services.prefs.setStringPref(SETTINGS_PREF, JSON.stringify(config));

function change(mutate) {
  const config = read();
  mutate(config);
  write(config);
}

const readKeys = () => parseKeyboardSettings(Services.prefs.getStringPref(KEY_SETTINGS_PREF, "{}"));
function changeKeys(mutate) {
  const config = readKeys();
  mutate(config);
  Services.prefs.setStringPref(KEY_SETTINGS_PREF, JSON.stringify(config));
}

// A slot is an event id, or "key-" and a kind of key.
function say(id, slot) {
  document.l10n.setAttributes($(slot.startsWith("key-") ? "#key-status" : "#snd-status"), id);
}

function el(tag, props = {}, l10nId) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    node.setAttribute("data-l10n-id", l10nId);
  }
  return node;
}

// Decodes the picked file once and keeps only the sound, as a plain WAV. The file is untrusted: size first, then
// its bytes, then its length.
// Untrusted bytes, from an upload or an imported archive: size, type and length checked, decoded once, kept as a
// plain mono WAV.
export async function toSound(bytes) {
  if (!bytes || bytes.length > MAX_UPLOAD_BYTES) {
    throw new Error("file too large");
  }
  if (!sniffAudio(bytes)) {
    throw new Error("not a WAV, OGG, FLAC or MP3 file");
  }
  // A copy: decoding takes the buffer away.
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.slice().buffer);
  if (!(audio.duration <= MAX_SECONDS)) {
    throw new Error("longer than the limit");
  }
  const mono = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    audio.getChannelData(c).forEach((s, i) => (mono[i] += s / audio.numberOfChannels));
  }
  return pcmToWav(mono, audio.sampleRate);
}

export async function importSound(slot, path) {
  try {
    if ((await IOUtils.stat(path)).size > MAX_UPLOAD_BYTES) {
      throw new Error("file too large");
    }
    await store.setCustom(slot, await toSound(await IOUtils.read(path)));
    say("veilryn-studio-sound-status-replaced", slot);
  } catch (e) {
    console.error(e);
    say("veilryn-studio-sound-status-failed", slot);
  }
}

async function replace(slot) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue("veilryn-studio-sound-choose"), Ci.nsIFilePicker.modeOpen);
  picker.appendFilter(await document.l10n.formatValue("veilryn-studio-sound-file-type"), "*.wav; *.ogg; *.flac; *.mp3");
  if ((await new Promise(resolve => picker.open(resolve))) != Ci.nsIFilePicker.returnCancel) {
    await importSound(slot, picker.file.path);
  }
}

function buildKeyRow(kind) {
  const slot = `key-${kind}`;
  const item = el("li", { className: "sound" });
  const preview = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-sound-preview");
  const swap = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-sound-replace");
  const restore = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-sound-restore");
  preview.addEventListener("click", () => store.playKey(kind, { preview: true }).catch(console.error));
  swap.addEventListener("click", () => replace(slot).catch(console.error));
  restore.addEventListener("click", () => store.clearCustom(slot).catch(console.error));
  item.append(el("label", {}, `veilryn-studio-key-class-${kind}`), preview, swap, restore);
  keyRows.set(kind, restore);
  return item;
}

function buildRow(id) {
  const item = el("li", { className: "sound" });
  const label = el("label", { className: "inline" });
  const on = el("input", { type: "checkbox" });
  label.append(on, el("span", {}, `veilryn-studio-sound-event-${id}`));
  const volume = el("input", { type: "range", min: 0, max: 100 }, "veilryn-studio-sound-event-volume");
  const preview = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-sound-preview");
  const swap = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-sound-replace");
  const restore = el("button", { type: "button", className: "bar mini" }, "veilryn-studio-sound-restore");
  on.addEventListener("change", () => change(c => (c.events[id].on = on.checked)));
  volume.addEventListener("change", () => change(c => (c.events[id].volume = Number(volume.value))));
  preview.addEventListener("click", () => store.play(id, { preview: true }).catch(console.error));
  swap.addEventListener("click", () => replace(id).catch(console.error));
  restore.addEventListener("click", () => store.clearCustom(id).catch(console.error));
  item.append(label, volume, preview, swap, restore);
  rows.set(id, { on, volume, restore });
  return item;
}

export function renderSounds() {
  const config = read();
  const on = Services.prefs.getBoolPref(ENABLED_PREF, false);
  $("#snd-enabled").checked = on;
  $("#snd-off").hidden = on;
  $("#snd-pack").value = config.pack;
  if ($("#snd-volume") != document.activeElement) {
    $("#snd-volume").value = config.volume;
  }
  $("#snd-volume-value").textContent = config.volume;
  for (const [id, row] of rows) {
    const event = config.events[id];
    row.on.checked = event.on;
    if (row.volume != document.activeElement) {
      row.volume.value = event.volume;
    }
    row.restore.disabled = !event.custom;
  }
  const keys = readKeys();
  const typing = Services.prefs.getBoolPref(KEY_ENABLED_PREF, false);
  $("#key-enabled").checked = typing;
  $("#key-off").hidden = typing;
  $("#key-pack").value = keys.pack;
  $("#key-intensity").value = keys.intensity;
  for (const name of KEY_RANGES) {
    if ($(`#key-${name}`) != document.activeElement) {
      $(`#key-${name}`).value = keys[name];
    }
    $(`#key-${name}-value`).textContent = keys[name];
  }
  for (const [kind, restore] of keyRows) {
    restore.disabled = !keys.keys[kind].custom;
  }
}

export function initSounds() {
  $("#snd-pack").append(...Object.keys(PACKS).map(id => el("option", { value: id }, `veilryn-studio-sound-pack-${id}`)));
  $("#snd-events").append(...Object.keys(EVENTS).map(buildRow));
  $("#snd-enabled").addEventListener("change", event => Services.prefs.setBoolPref(ENABLED_PREF, event.target.checked));
  $("#snd-pack").addEventListener("change", event => change(c => (c.pack = event.target.value)));
  $("#snd-volume").addEventListener("change", event => change(c => (c.volume = Number(event.target.value))));
  $("#snd-volume").addEventListener("input", event => ($("#snd-volume-value").textContent = event.target.value));

  $("#key-pack").append(...Object.keys(KEY_PACKS).map(id => el("option", { value: id }, `veilryn-studio-key-pack-${id}`)));
  $("#key-intensity").append(...Object.keys(INTENSITIES).map(id => el("option", { value: id }, `veilryn-studio-key-intensity-${id}`)));
  $("#key-sounds").append(...Object.keys(KEY_SHAPES).map(buildKeyRow));
  $("#key-enabled").addEventListener("change", event => Services.prefs.setBoolPref(KEY_ENABLED_PREF, event.target.checked));
  $("#key-pack").addEventListener("change", event => changeKeys(c => (c.pack = event.target.value)));
  $("#key-intensity").addEventListener("change", event => changeKeys(c => (c.intensity = event.target.value)));
  for (const name of KEY_RANGES) {
    $(`#key-${name}`).addEventListener("change", event => changeKeys(c => (c[name] = Number(event.target.value))));
    $(`#key-${name}`).addEventListener("input", event => ($(`#key-${name}-value`).textContent = event.target.value));
  }
  // This page's own text boxes, such as Try it here: the browser window does not hear them.
  store.watchKeys(document);
}
