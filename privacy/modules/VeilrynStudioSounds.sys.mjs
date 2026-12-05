/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio: interface sounds (docs/customization-studio-plan.md, stage 7). Parent process only.
 *
 * Off by default: while off there are no listeners and no audio. The listeners learn only that something happened.
 * No address, title or file name is ever read, kept or sent.
 *
 * Built-in sounds are synthesized here, so there are no files. A user's sound is decoded once, in about:studio, and
 * stored as plain 16-bit mono WAV that only the strict reader below opens again.
 *
 * Websites can cause navigations, downloads and notification bars, so playback is rate limited.
 *
 * Typing sounds (stage 8) have their own switch. They play only for trusted keys typed into a plain text box of the
 * very document listened to: a browser window or about:studio. Keys typed into websites, other built-in pages,
 * dialogs and secret fields are ignored before the key is looked at. The key only picks one of four sounds and is
 * never kept, logged, counted or reported, not even to other browser code.
 */

export const ENABLED_PREF = "veilryn.studio.sounds.enabled";
export const SETTINGS_PREF = "veilryn.studio.sounds";
export const KEY_ENABLED_PREF = "veilryn.studio.keyboard.enabled";
export const KEY_SETTINGS_PREF = "veilryn.studio.keyboard";
export const PLAYED_TOPIC = "veilryn-studio-sound";
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_SECONDS = 4;
export const MAX_SOUNDS = 20;
export const PEAK = 0.8;
const MAX_RATE = 96000;
const ID = /^[a-z0-9-]{1,40}$/;

/** id -> [on by default, notes as semitones, note length factor]. */
export const EVENTS = {
  startup: [true, [0, 4, 7, 12], 3],
  "window-open": [true, [0, 7], 1.6],
  "window-close": [true, [7, 0], 1.6],
  "tab-open": [true, [7, 12], 1],
  "tab-close": [true, [12, 5], 1],
  "tab-switch": [false, [9], 0.7],
  "nav-start": [false, [2], 0.8],
  "nav-finish": [false, [2, 9], 0.8],
  "download-start": [true, [0, 5], 1.2],
  "download-done": [true, [0, 7, 12], 1.5],
  "download-fail": [true, [5, -2, -7], 1.8],
  "bookmark-add": [true, [12, 16], 1],
  "bookmark-remove": [true, [4, 0], 1],
  notification: [true, [12, 7, 12], 1.3],
  click: [false, [14], 0.35],
};

/** The built-in packs: how a note sounds. "silent" plays nothing (a user's own sounds still play). */
export const PACKS = {
  minimal: { wave: "sine", base: 440, note: 0.1, noise: 0, sweep: 0, decay: 6, gain: 0.76 },
  futuristic: { wave: "sine", base: 660, note: 0.09, noise: 0, sweep: 0.35, decay: 5, gain: 0.76 },
  cyberpunk: { wave: "saw", base: 220, note: 0.095, noise: 0.08, sweep: -0.2, decay: 7, gain: 0.75 },
  mechanical: { wave: "square", base: 140, note: 0.03, noise: 0.85, sweep: -0.5, decay: 14, gain: 1.36 },
  soft: { wave: "triangle", base: 392, note: 0.12, noise: 0, sweep: 0, decay: 4, gain: 0.74 },
  retro: { wave: "square", base: 330, note: 0.09, noise: 0, sweep: 0, decay: 3, gain: 0.58 },
  scifi: { wave: "sine", base: 520, note: 0.1, noise: 0.03, sweep: 0.9, decay: 5, gain: 0.76 },
  silent: null,
};

/** Typing sounds: one note per key, shaped like PACKS. Gains put each pack's loudest key (Enter) near 0.65. */
export const KEY_PACKS = {
  mechanical: { wave: "square", base: 190, note: 0.04, noise: 0.75, sweep: -0.4, decay: 10, gain: 1.09 },
  membrane: { wave: "sine", base: 140, note: 0.035, noise: 0.35, sweep: -0.3, decay: 12, gain: 1.39 },
  retro: { wave: "square", base: 880, note: 0.03, noise: 0, sweep: 0, decay: 5, gain: 0.91 },
  typewriter: { wave: "triangle", base: 1300, note: 0.055, noise: 0.6, sweep: -0.1, decay: 9, gain: 1.08 },
  digital: { wave: "sine", base: 1250, note: 0.03, noise: 0, sweep: 0.3, decay: 6, gain: 0.98 },
};
/** The four kinds of key: [pitch factor, length factor]. */
export const KEY_SHAPES = { other: [1, 1], space: [0.7, 1.5], enter: [0.55, 2], backspace: [1.25, 0.8] };
/** Which kinds of key sound, by the "Keys that sound" setting. */
export const INTENSITIES = { all: ["other", "space", "enter", "backspace"], words: ["space", "enter", "backspace"], enter: ["enter"] };

const WAVES = {
  sine: p => Math.sin(2 * Math.PI * p),
  triangle: p => 1 - 4 * Math.abs((p % 1) - 0.5),
  saw: p => 2 * (p % 1) - 1,
  square: p => (p % 1 < 0.5 ? 1 : -1),
};

/** The samples of a built-in sound, or null for none. The same input always gives the same sound. */
export function synth(packId, eventId, rate = 44100) {
  const pack = Object.hasOwn(PACKS, packId) ? PACKS[packId] : null;
  if (!pack || !Object.hasOwn(EVENTS, eventId)) {
    return null;
  }
  const [, notes, stretch] = EVENTS[eventId];
  return render(pack, notes.map(s => pack.base * 2 ** (s / 12)), Math.round(pack.note * stretch * rate), `${packId}/${eventId}`, rate);
}

/** The samples of a built-in typing sound, or null for none. */
export function keySynth(packId, keyClass, rate = 44100) {
  const pack = Object.hasOwn(KEY_PACKS, packId) ? KEY_PACKS[packId] : null;
  if (!pack || !Object.hasOwn(KEY_SHAPES, keyClass)) {
    return null;
  }
  const [pitch, stretch] = KEY_SHAPES[keyClass];
  return render(pack, [pack.base * pitch], Math.round(pack.note * stretch * rate), `key/${packId}/${keyClass}`, rate);
}

function render(pack, frequencies, length, seedText, rate) {
  const out = new Float32Array(length * frequencies.length);
  let seed = [...seedText].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31 - 1;
  const attack = Math.max(1, Math.round(0.004 * rate));
  frequencies.forEach((frequency, n) => {
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      phase += (frequency * (1 + pack.sweep * t)) / rate;
      const envelope = Math.min(1, i / attack, (length - 1 - i) / attack) * Math.exp(-pack.decay * t);
      const value = (1 - pack.noise) * WAVES[pack.wave](phase) + pack.noise * random();
      out[n * length + i] = Math.max(-PEAK, Math.min(PEAK, value * envelope * pack.gain));
    }
  });
  return out;
}

const percent = (value, fallback) => (Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : fallback);

/** Parses veilryn.studio.sounds: {pack, volume, events: {id: {on, volume, custom}}}; invalid parts become defaults. */
function parseJson(json) {
  try {
    return typeof json == "string" && json.length <= 16 * 1024 ? JSON.parse(json) : null;
  } catch (e) {
    return null;
  }
}

const soundId = value => (typeof value == "string" && ID.test(value) ? value : null);

export function parseSoundSettings(json) {
  const obj = parseJson(json);
  const events = {};
  for (const [id, [on]] of Object.entries(EVENTS)) {
    const raw = obj?.events?.[id];
    events[id] = {
      on: typeof raw?.on == "boolean" ? raw.on : on,
      volume: percent(raw?.volume, 100),
      custom: soundId(raw?.custom),
    };
  }
  return { pack: Object.hasOwn(PACKS, obj?.pack) ? obj.pack : "minimal", volume: percent(obj?.volume, 60), events };
}

/** Parses veilryn.studio.keyboard: {pack, volume, pitch, variation, intensity, keys: {class: {custom}}}. */
export function parseKeyboardSettings(json) {
  const obj = parseJson(json);
  const keys = {};
  for (const keyClass of Object.keys(KEY_SHAPES)) {
    keys[keyClass] = { custom: soundId(obj?.keys?.[keyClass]?.custom) };
  }
  const pitch = obj?.pitch;
  return {
    pack: Object.hasOwn(KEY_PACKS, obj?.pack) ? obj.pack : "mechanical",
    volume: percent(obj?.volume, 50),
    pitch: Number.isFinite(pitch) && pitch >= 80 && pitch <= 120 ? Math.round(pitch) : 100,
    variation: percent(obj?.variation, 30),
    intensity: Object.hasOwn(INTENSITIES, obj?.intensity) ? obj.intensity : "all",
    keys,
  };
}

/** The stored sounds both settings still use: sweeping must keep every one. */
export function soundsInUse(sounds, keyboard) {
  return new Set([...Object.values(sounds.events), ...Object.values(keyboard.keys)].map(s => s.custom).filter(Boolean));
}

/** Typing: a sound at most every 25 ms, and for a held key at most every 60 ms. Separate from the event limiter. */
export function createKeyLimiter(now = () => Date.now()) {
  let last = -Infinity;
  return repeat => {
    const time = now();
    if (time - last < (repeat ? 60 : 25)) {
      return false;
    }
    last = time;
    return true;
  };
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
const TEXT_TYPES = new Set(["text", "search", "url"]);
const SECRET = /pass|one-time-code|otp|cc-|card/i;

/**
 * The kind of key ("other", "space", "enter", "backspace") if this keydown should make a typing sound, else null.
 * `doc` is the document listened to: events from any other document, including pages loaded in the parent
 * process, are refused, as are websites (their keys reach a browser window with the <browser> as target).
 */
export function keyClass(event, doc) {
  const field = event?.target;
  if (!event.isTrusted || !field || field.ownerDocument !== doc || field.namespaceURI != HTML_NS) {
    return null;
  }
  // Read at every key: a field's type can change.
  const text = field.localName == "textarea" || (field.localName == "input" && TEXT_TYPES.has(field.type));
  if (!text || field.readOnly || field.disabled || field.closest("dialog, [role=dialog], [role=alertdialog]")) {
    return null;
  }
  if (SECRET.test(`${field.getAttribute("autocomplete") ?? ""} ${field.name ?? ""} ${field.id ?? ""}`)) {
    return null;
  }
  // Input methods and shortcuts. AltGr is Ctrl+Alt on Windows, so its characters are silent.
  if (event.isComposing || event.keyCode == 229 || event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  // Only now is the key looked at, and only to pick one of four sounds.
  const { key } = event;
  if (key == "Enter") {
    return "enter";
  }
  if (key == "Backspace" || key == "Delete") {
    return "backspace";
  }
  if (key == " ") {
    return "space";
  }
  return typeof key == "string" && [...key].length == 1 ? "other" : null;
}

/** The same sound at most every 80 ms, and at most 8 sounds a second. */
export function createLimiter(now = () => Date.now()) {
  const last = new Map();
  let recent = [];
  return id => {
    const time = now();
    recent = recent.filter(t => time - t < 1000);
    if (time - (last.get(id) ?? -Infinity) < 80 || recent.length >= 8) {
      return false;
    }
    last.set(id, time);
    recent.push(time);
    return true;
  };
}

const tag = (bytes, at, text) => [...text].every((c, i) => bytes[at + i] == c.charCodeAt(0));

/** "wav", "ogg", "flac", "mp3" or null, by the first bytes. */
export function sniffAudio(bytes) {
  if (!bytes || bytes.length < 12) {
    return null;
  }
  if (tag(bytes, 0, "RIFF") && tag(bytes, 8, "WAVE")) {
    return "wav";
  }
  if (tag(bytes, 0, "OggS")) {
    return "ogg";
  }
  if (tag(bytes, 0, "fLaC")) {
    return "flac";
  }
  // An ID3 tag, or an MPEG layer III frame header.
  return tag(bytes, 0, "ID3") || (bytes[0] == 0xff && (bytes[1] & 0xe6) == 0xe2) ? "mp3" : null;
}

/** Mono samples as a 16-bit PCM WAV file with nothing in it but the sound. Loud input is scaled down to PEAK. */
export function pcmToWav(samples, rate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at, value) => [...value].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)));
  let peak = 0;
  for (const s of samples) {
    peak = Math.max(peak, Math.abs(s) || 0);
  }
  const scale = peak > PEAK ? PEAK / peak : 1;
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.round((Number.isFinite(s) ? s : 0) * scale * 32767), true));
  return bytes;
}

/** Reads exactly the WAV pcmToWav writes, within the length limit, else null. */
export function wavToPcm(bytes) {
  if (!bytes || bytes.length < 46 || !tag(bytes, 0, "RIFF") || !tag(bytes, 8, "WAVEfmt ") || !tag(bytes, 36, "data")) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rate = view.getUint32(24, true);
  const size = view.getUint32(40, true);
  const plain = view.getUint32(16, true) == 16 && view.getUint16(20, true) == 1 && view.getUint16(22, true) == 1 && view.getUint16(34, true) == 16;
  if (!plain || rate < 8000 || rate > MAX_RATE || size != bytes.length - 44 || size % 2 || size / 2 > rate * MAX_SECONDS) {
    return null;
  }
  const samples = new Float32Array(size / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.max(-PEAK, Math.min(PEAK, view.getInt16(44 + i * 2, true) / 32767));
  }
  return { rate, samples };
}

const lazy = {};
globalThis.ChromeUtils?.defineESModuleGetters(lazy, {
  Downloads: "resource://gre/modules/Downloads.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
});

const folder = () => PathUtils.join(PathUtils.profileDir, "veilryn-studio", "sounds");
function fileOf(id) {
  if (!ID.test(id)) {
    throw new Error("Bad sound id");
  }
  return PathUtils.join(folder(), `${id}.wav`);
}

const settings = () => parseSoundSettings(Services.prefs.getStringPref(SETTINGS_PREF, "{}"));
const enabled = () => Services.prefs.getBoolPref(ENABLED_PREF, false);
const writeSettings = value => Services.prefs.setStringPref(SETTINGS_PREF, JSON.stringify(value));
const keySettings = () => parseKeyboardSettings(Services.prefs.getStringPref(KEY_SETTINGS_PREF, "{}"));
const keyboardOn = () => Services.prefs.getBoolPref(KEY_ENABLED_PREF, false);
const writeKeySettings = value => Services.prefs.setStringPref(KEY_SETTINGS_PREF, JSON.stringify(value));

/** Where a user's sound is set: an event id, or "key-" and a kind of key. */
function slot(id) {
  if (Object.hasOwn(EVENTS, id)) {
    return { load: settings, save: writeSettings, of: config => config.events[id] };
  }
  const keyClass = typeof id == "string" && id.startsWith("key-") ? id.slice(4) : null;
  if (keyClass && Object.hasOwn(KEY_SHAPES, keyClass)) {
    return { load: keySettings, save: writeKeySettings, of: config => config.keys[keyClass] };
  }
  return null;
}
const browserWindow = () => Services.wm.getMostRecentWindow("navigator:browser");

const allow = createLimiter();
const IDLE_MS = 2000;
const contexts = new Map(); // window -> AudioContext, made on the window's first sound
const outputs = new WeakMap(); // AudioContext -> the node every sound plays into
const idle = new WeakMap(); // window -> timer that suspends its context
const customCache = new Map(); // sound id -> {rate, samples}

async function loadCustom(custom) {
  if (custom && !customCache.has(custom)) {
    try {
      const pcm = wavToPcm(await IOUtils.read(fileOf(custom), { maxBytes: 44 + MAX_RATE * MAX_SECONDS * 2 + 1 }));
      if (pcm) {
        customCache.set(custom, pcm);
      }
    } catch (e) {
      console.error("Veilryn Studio: sound not loaded", e);
    }
  }
  return (custom && customCache.get(custom)) || null;
}

async function samplesFor(eventId, config) {
  const custom = await loadCustom(config.events[eventId].custom);
  if (custom) {
    return custom;
  }
  const samples = synth(config.pack, eventId);
  return samples && { rate: 44100, samples };
}

// Sounds that overlap add up, and past full scale the device crackles. This curve covers sums up to MIX_RANGE:
// anything a single sound can reach (PEAK) passes unchanged, the rest bends towards 1 and never passes it.
export const MIX_RANGE = 4;
export function limitCurve(points = 8193) {
  return Float32Array.from({ length: points }, (_, i) => {
    const x = ((i / (points - 1)) * 2 - 1) * MIX_RANGE;
    const a = Math.abs(x);
    return a <= PEAK ? x : Math.sign(x) * (PEAK + (1 - PEAK) * Math.tanh((a - PEAK) / (1 - PEAK)));
  });
}

function contextFor(win) {
  if (!contexts.has(win)) {
    const context = new win.AudioContext();
    const input = context.createGain();
    input.gain.value = 1 / MIX_RANGE;
    const limit = context.createWaveShaper();
    limit.curve = limitCurve();
    input.connect(limit).connect(context.destination);
    outputs.set(context, input);
    contexts.set(win, context);
    win.addEventListener("unload", () => closeContext(win), { once: true });
  }
  return contexts.get(win);
}

function closeContext(win) {
  contexts.get(win)?.close().catch(() => {});
  contexts.delete(win);
}

/** Plays an event's sound. `preview` plays it from the Studio even when sounds, or this event, are off. */
async function play(eventId, { win = browserWindow(), preview = false } = {}) {
  const config = settings();
  const event = config.events[eventId];
  if (!event || !win || win.closed || (!preview && (!enabled() || !event.on)) || !allow(eventId)) {
    return;
  }
  const gain = (config.volume / 100) * (event.volume / 100);
  const sound = gain > 0 && (await samplesFor(eventId, config));
  if (sound && !win.closed && output(win, sound, gain)) {
    // For tests: only the event's id.
    Services.obs.notifyObservers(null, PLAYED_TOPIC, eventId);
  }
}

/** Plays samples in a window's audio; true if it started. `rate` above 1 plays faster and higher. */
function output(win, sound, gain, rate = 1) {
  try {
    const context = contextFor(win);
    // An open audio stream keeps the computer's audio awake: suspend once the sound is over.
    win.clearTimeout(idle.get(win));
    context.resume();
    const ms = (sound.samples.length / sound.rate / rate) * 1000;
    idle.set(win, win.setTimeout(() => context.state == "running" && context.suspend(), ms + IDLE_MS));
    const buffer = context.createBuffer(1, sound.samples.length, sound.rate);
    buffer.getChannelData(0).set(sound.samples);
    const source = context.createBufferSource();
    const volume = context.createGain();
    volume.gain.value = Math.min(1, gain);
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(volume).connect(outputs.get(context));
    source.start();
    return true;
  } catch (e) {
    console.error("Veilryn Studio: sound not played", e);
    return false;
  }
}

// ---- Typing sounds. ----
const allowKey = createKeyLimiter();
const keySounds = new Map(); // "pack/class" -> samples

/** Plays a typing sound. `preview` plays it from the Studio even when typing sounds, or this kind of key, are off. */
async function playKey(keyClass, { win = browserWindow(), preview = false, repeat = false } = {}) {
  const config = keySettings();
  if (!Object.hasOwn(KEY_SHAPES, keyClass) || !win || win.closed) {
    return;
  }
  if (!preview && (!keyboardOn() || !INTENSITIES[config.intensity].includes(keyClass) || !allowKey(repeat))) {
    return;
  }
  // Variation is random, never derived from the key.
  const spread = config.variation / 100;
  const gain = (config.volume / 100) * (1 - Math.random() * spread * 0.3);
  const rate = (config.pitch / 100) * (1 + (Math.random() * 2 - 1) * spread * 0.08);
  const id = `${config.pack}/${keyClass}`;
  if (!keySounds.has(id)) {
    keySounds.set(id, { rate: 44100, samples: keySynth(config.pack, keyClass) });
  }
  const sound = gain > 0 && ((await loadCustom(config.keys[keyClass].custom)) || keySounds.get(id));
  if (sound && !win.closed && output(win, sound, gain, rate)) {
    // For tests, and the same for every key.
    Services.obs.notifyObservers(null, PLAYED_TOPIC, "key");
  }
}

const keyDocs = new Map(); // document -> undo for its listener, or null while typing sounds are off
// The browser window whose audio plays: the window itself, or the one about:studio's tab is in now.
const windowOf = doc => doc.defaultView?.browsingContext?.topChromeWindow ?? doc.defaultView;

function updateKeys() {
  const on = keyboardOn();
  for (const [doc, undo] of keyDocs) {
    if (on && !undo) {
      const listener = event => {
        const kind = keyClass(event, doc);
        if (kind) {
          playKey(kind, { win: windowOf(doc), repeat: event.repeat }).catch(console.error);
        }
      };
      doc.addEventListener("keydown", listener, true);
      keyDocs.set(doc, () => doc.removeEventListener("keydown", listener, true));
    } else if (!on && undo) {
      undo();
      keyDocs.set(doc, null);
    }
  }
}

/** A browser window's document, or about:studio's: typing sounds for its own text boxes while they are on. */
function watchKeys(doc) {
  if (keyDocs.has(doc)) {
    return;
  }
  keyDocs.set(doc, null);
  doc.defaultView.addEventListener(
    "unload",
    () => {
      keyDocs.get(doc)?.();
      keyDocs.delete(doc);
    },
    { once: true }
  );
  updateKeys();
}

// ---- Listening. Everything attached is remembered, and removed when sounds are switched off. ----
const attached = new Map(); // window -> undo function
let detachShared = null;
let restored = false;

async function attachWindow(win) {
  if (attached.has(win)) {
    return;
  }
  const undo = [];
  attached.set(win, () => undo.splice(0).forEach(f => f()));
  const listen = (target, type, handler) => {
    target.addEventListener(type, handler, true);
    undo.push(() => target.removeEventListener(type, handler, true));
  };
  // Restoring a session opens and selects many tabs: listen only afterwards.
  await win.SessionStore.promiseAllWindowsRestored;
  restored = true;
  if (win.closed || !attached.has(win)) {
    return;
  }
  const { gBrowser } = win;
  let lastTabChange = 0;
  const tabChange = id => () => {
    lastTabChange = Date.now();
    play(id, { win });
  };
  listen(gBrowser.tabContainer, "TabOpen", tabChange("tab-open"));
  listen(gBrowser.tabContainer, "TabClose", tabChange("tab-close"));
  // Opening or closing a tab selects another one: that is not a switch.
  listen(gBrowser.tabContainer, "TabSelect", () => win.setTimeout(() => Date.now() - lastTabChange > 150 && play("tab-switch", { win }), 20));
  listen(win, "AlertActive", () => play("notification", { win }));
  listen(win.document, "click", event => {
    if (event.isTrusted && win.document.hasFocus() && event.target.closest?.("toolbarbutton")) {
      play("click", { win });
    }
  });
  const { STATE_IS_NETWORK, STATE_START, STATE_STOP } = Ci.nsIWebProgressListener;
  // Only the state flags, for the tab on screen: the request and its address are not looked at.
  const progress = {
    onStateChange(browser, webProgress, request, flags) {
      if (browser == gBrowser.selectedBrowser && webProgress.isTopLevel && flags & STATE_IS_NETWORK) {
        if (flags & STATE_START) {
          play("nav-start", { win });
        } else if (flags & STATE_STOP) {
          play("nav-finish", { win });
        }
      }
    },
  };
  gBrowser.addTabsProgressListener(progress);
  undo.push(() => gBrowser.removeTabsProgressListener(progress));
  listen(win, "unload", () => {
    attached.delete(win);
    const other = [...Services.wm.getEnumerator("navigator:browser")].find(w => w != win && !w.closed);
    // Not while quitting: every window closes then.
    if (other && !Services.startup.shuttingDown) {
      play("window-close", { win: other });
    }
  });
}

async function attachShared() {
  const states = new WeakMap();
  let ready = false;
  const stateOf = d => (d.succeeded ? "done" : d.error ? "failed" : d.stopped ? "stopped" : "running");
  const sounds = { running: "download-start", done: "download-done", failed: "download-fail" };
  // addView() reports every download already listed through onDownloadAdded: those are history, not news.
  const note = download => {
    const state = stateOf(download);
    const before = states.get(download);
    states.set(download, state);
    if (ready && state != before && sounds[state] && (before || state == "running")) {
      play(sounds[state]);
    }
  };
  const view = { onDownloadAdded: note, onDownloadChanged: note };
  // Only the user's own changes: imports and restores carry other sources. One sound per batch.
  const onBookmarks = events => {
    const own = events.find(e => e.source === lazy.PlacesUtils.bookmarks.SOURCES.DEFAULT && !e.isTagging);
    if (own) {
      play(own.type == "bookmark-added" ? "bookmark-add" : "bookmark-remove");
    }
  };
  let removed = false;
  const list = await lazy.Downloads.getList(lazy.Downloads.ALL);
  lazy.PlacesUtils.observers.addListener(["bookmark-added", "bookmark-removed"], onBookmarks);
  const undo = () => {
    removed = true;
    lazy.PlacesUtils.observers.removeListener(["bookmark-added", "bookmark-removed"], onBookmarks);
    list.removeView(view);
  };
  await list.addView(view);
  ready = true;
  return removed ? () => {} : undo;
}

let starting = null;
function update() {
  if (enabled()) {
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowser) {
        attachWindow(win).catch(console.error);
      }
    }
    starting ??= attachShared().then(undo => (detachShared = undo), console.error);
    return;
  }
  for (const [win, undo] of attached) {
    undo();
    closeContext(win);
  }
  attached.clear();
  for (const win of [...contexts.keys()]) {
    closeContext(win);
  }
  const pending = starting;
  starting = null;
  pending?.then(() => {
    detachShared?.();
    detachShared = null;
  });
}

export const VeilrynStudioSounds = {
  /** Called from VeilrynStudio.init, so not in Troubleshoot Mode. */
  init() {
    let first = true;
    Services.obs.addObserver(win => {
      const startup = first;
      first = false;
      watchKeys(win.document);
      if (!enabled()) {
        return;
      }
      const wasRestored = restored;
      attachWindow(win).catch(console.error);
      update();
      if (startup) {
        play("startup", { win });
      } else if (wasRestored) {
        play("window-open", { win });
      }
    }, "browser-delayed-startup-finished");
    Services.prefs.addObserver(ENABLED_PREF, update);
    Services.prefs.addObserver(KEY_ENABLED_PREF, updateKeys);
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowser) {
        watchKeys(win.document);
      }
    }
    update();
    this.sweep().catch(console.error);
  },

  play,
  playKey,
  watchKeys,

  async sounds() {
    try {
      return (await IOUtils.getChildren(folder()))
        .map(path => /^([a-z0-9-]{1,40})\.wav$/.exec(PathUtils.filename(path))?.[1])
        .filter(Boolean);
    } catch (e) {
      return [];
    }
  },

  /** The state of each window's audio, for tests. */
  audioStates() {
    return [...contexts.values()].map(c => c.state);
  },

  /** Deletes stored sounds no event uses, as after a reset. Not from a pref observer: setCustom writes first. */
  async sweep() {
    const used = soundsInUse(settings(), keySettings());
    for (const id of await this.sounds()) {
      if (!used.has(id)) {
        customCache.delete(id);
        await IOUtils.remove(fileOf(id), { ignoreAbsent: true });
      }
    }
  },

  /** Stores a sound already converted with pcmToWav and gives it to an event or kind of key. Throws if it isn't one. */
  async setCustom(slotId, wav) {
    const place = slot(slotId);
    if (!place || !wavToPcm(wav)) {
      throw new Error("Not a usable sound");
    }
    await this.sweep();
    if (!place.of(place.load()).custom && (await this.sounds()).length >= MAX_SOUNDS) {
      throw new Error("Too many sounds");
    }
    const id = `snd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    await IOUtils.makeDirectory(folder(), { createAncestors: true, ignoreExisting: true });
    await IOUtils.write(fileOf(id), wav);
    await this.clearCustom(slotId);
    const next = place.load();
    place.of(next).custom = id;
    place.save(next);
    return id;
  },

  /** Back to the pack's sound; the user's file for this event or kind of key is deleted. */
  async clearCustom(slotId) {
    const place = slot(slotId);
    const config = place?.load();
    const old = config && place.of(config).custom;
    if (!old) {
      return;
    }
    place.of(config).custom = null;
    place.save(config);
    customCache.delete(old);
    if (!soundsInUse(settings(), keySettings()).has(old)) {
      await IOUtils.remove(fileOf(old), { ignoreAbsent: true });
    }
  },
};
