// Tests for interface sounds (privacy/modules/VeilrynStudioSounds.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EVENTS,
  PACKS,
  KEY_PACKS,
  KEY_SHAPES,
  PEAK,
  MAX_SECONDS,
  synth,
  keySynth,
  keyClass,
  parseSoundSettings,
  parseKeyboardSettings,
  soundsInUse,
  createLimiter,
  createKeyLimiter,
  limitCurve,
  MIX_RANGE,
  sniffAudio,
  pcmToWav,
  wavToPcm,
} from "../modules/VeilrynStudioSounds.sys.mjs";

test("every built-in sound is short, bounded, finite and the same each time", () => {
  assert.equal(Object.keys(PACKS).length, 8);
  for (const pack of Object.keys(PACKS)) {
    for (const event of Object.keys(EVENTS)) {
      const sound = synth(pack, event);
      if (pack == "silent") {
        assert.equal(sound, null);
        continue;
      }
      assert.ok(sound.length > 0 && sound.length <= 44100 * 1.5, `${pack}/${event} length ${sound.length}`);
      assert.ok(sound.every(s => Number.isFinite(s) && Math.abs(s) <= PEAK), `${pack}/${event} bounded`);
      assert.ok(sound.some(s => Math.abs(s) > 0.01), `${pack}/${event} audible`);
      assert.ok(Math.abs(sound[0]) < 0.01 && Math.abs(sound.at(-1)) < 0.01, `${pack}/${event} no click at the ends`);
      assert.deepEqual(synth(pack, event), sound);
    }
  }
  assert.equal(synth("nope", "startup"), null);
  assert.equal(synth("__proto__", "startup"), null);
  assert.equal(synth("minimal", "constructor"), null);
});

test("every pack is loud enough to be heard", () => {
  for (const pack of Object.keys(PACKS).filter(p => p != "silent")) {
    const loudest = Math.max(...Object.keys(EVENTS).map(e => synth(pack, e).reduce((max, s) => Math.max(max, Math.abs(s)), 0)));
    // Measured on a real output device: peaks near 0.2 went unnoticed.
    assert.ok(loudest >= 0.5 && loudest <= PEAK, `${pack} peaks at ${loudest.toFixed(2)}`);
  }
});

test("overlapping sounds are held under full scale; a single sound is untouched", () => {
  const curve = limitCurve();
  // What a WaveShaperNode does with the input, after the 1 / MIX_RANGE gain before it.
  const shape = x => {
    const at = ((Math.max(-1, Math.min(1, x / MIX_RANGE)) + 1) / 2) * (curve.length - 1);
    const i = Math.min(curve.length - 2, Math.floor(at));
    return curve[i] + (at - i) * (curve[i + 1] - curve[i]);
  };
  for (const x of [-PEAK + 0.001, -0.3, 0, 0.5, PEAK - 0.001]) assert.ok(Math.abs(shape(x) - x) < 1e-5, `${x}`);
  for (const x of [-100, -2, 1, 2, 3.9, 100]) assert.ok(Math.abs(shape(x)) <= 1 && Math.abs(shape(x)) > PEAK, `${x}`);
});

test("settings are parsed as untrusted; sounds off by default for the noisy events", () => {
  const defaults = parseSoundSettings("{}");
  assert.deepEqual([defaults.pack, defaults.volume], ["minimal", 60]);
  for (const id of ["tab-switch", "nav-start", "nav-finish", "click"]) assert.equal(defaults.events[id].on, false, id);
  const bad = parseSoundSettings(JSON.stringify({ pack: "../x", volume: 900, events: { "tab-open": { on: "yes", volume: -5, custom: "../../etc" }, evil: { on: true } } }));
  assert.deepEqual([bad.pack, bad.volume], ["minimal", 60]);
  assert.deepEqual(bad.events["tab-open"], { on: true, volume: 100, custom: null });
  assert.equal(bad.events.evil, undefined);
  assert.deepEqual(parseSoundSettings("nope"), defaults);
});

test("the same sound at most every 80 ms, and at most 8 a second", () => {
  let time = 1000;
  const allow = createLimiter(() => time);
  assert.ok(allow("a"));
  time += 79;
  assert.ok(!allow("a"));
  time += 1;
  assert.ok(allow("a"));
  const burst = createLimiter(() => time);
  assert.equal(Array.from({ length: 100 }, (_, i) => burst(`e${i}`)).filter(Boolean).length, 8);
  time += 1000;
  assert.ok(burst("e0"));
});

test("audio files are recognised by their bytes", () => {
  const bytes = text => Uint8Array.from(text.padEnd(16, "\0"), c => c.charCodeAt(0));
  assert.equal(sniffAudio(bytes("RIFF0000WAVE")), "wav");
  assert.equal(sniffAudio(bytes("OggS")), "ogg");
  assert.equal(sniffAudio(bytes("fLaC")), "flac");
  assert.equal(sniffAudio(bytes("ID3")), "mp3");
  assert.equal(sniffAudio(bytes("\xff\xfb\x90")), "mp3");
  for (const bad of ["<svg/>", "RIFF0000WEBP", "MZ\x90\x00", "\xff\xd8\xff\xe0", "\xff\xf1"]) assert.equal(sniffAudio(bytes(bad)), null, bad);
});

test("stored sounds round-trip, are scaled down when loud, and forged headers are refused", () => {
  const wav = pcmToWav(Float32Array.from([0, 2, -1, 0.5, NaN]), 44100);
  const back = wavToPcm(wav);
  assert.equal(back.rate, 44100);
  assert.ok(Math.abs(back.samples[1] - PEAK) < 0.001 && Math.abs(back.samples[2] + 0.4) < 0.001 && back.samples[4] === 0);
  assert.equal(sniffAudio(wav), "wav");
  const forge = (at, value, size = 4) => {
    const copy = wav.slice();
    const view = new DataView(copy.buffer);
    size == 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true);
    return copy;
  };
  for (const bad of [forge(40, 1e9), forge(40, 2), forge(24, 1), forge(24, 4e9), forge(22, 2, 2), forge(20, 3, 2), forge(34, 8, 2), wav.slice(0, 30), new Uint8Array(100)]) {
    assert.equal(wavToPcm(bad), null);
  }
  assert.equal(wavToPcm(pcmToWav(new Float32Array(8000 * MAX_SECONDS + 2), 8000)), null, "too long");
  assert.ok(wavToPcm(pcmToWav(new Float32Array(8000 * MAX_SECONDS), 8000)));
});

// ---- Typing sounds (stage 8) ----
const HTML = "http://www.w3.org/1999/xhtml";
const doc = { name: "chrome" };
function field(props = {}) {
  const { attrs = {}, inDialog = false, ...rest } = props;
  return {
    ownerDocument: doc,
    namespaceURI: HTML,
    localName: "input",
    type: "text",
    readOnly: false,
    disabled: false,
    name: "",
    id: "urlbar-input",
    getAttribute: name => attrs[name] ?? null,
    closest: () => (inDialog ? {} : null),
    ...rest,
  };
}
const key = (target, props = {}) => ({ isTrusted: true, target, key: "a", keyCode: 65, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, ...props });

test("typing sounds only for trusted keys in a plain text box of the document listened to", () => {
  assert.equal(keyClass(key(field()), doc), "other");
  assert.equal(keyClass(key(field({ localName: "textarea", type: "textarea" })), doc), "other");
  assert.equal(keyClass(key(field({ type: "search" })), doc), "other");
  const silent = {
    "another document (a page in the parent process)": key(field({ ownerDocument: { name: "about:studio" } })),
    "a website (the <browser> is the target)": key({ ownerDocument: doc, namespaceURI: "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul", localName: "browser" }),
    "no target": key(null),
    "untrusted": key(field(), { isTrusted: false }),
    "password": key(field({ type: "password" })),
    "email (may be a user name)": key(field({ type: "email" })),
    "number": key(field({ type: "number" })),
    "autocomplete current-password": key(field({ attrs: { autocomplete: "current-password" } })),
    "autocomplete one-time-code": key(field({ attrs: { autocomplete: "one-time-code" } })),
    "autocomplete cc-number": key(field({ attrs: { autocomplete: "cc-number" } })),
    "named password": key(field({ name: "user_pass" })),
    "id with otp": key(field({ id: "otp-code" })),
    "read only": key(field({ readOnly: true })),
    "disabled": key(field({ disabled: true })),
    "inside a dialog": key(field({ inDialog: true })),
    "a XUL element": key(field({ namespaceURI: "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul" })),
    "composing": key(field(), { isComposing: true }),
    "IME key": key(field(), { keyCode: 229 }),
    "Ctrl shortcut": key(field(), { ctrlKey: true }),
    "Cmd shortcut": key(field(), { metaKey: true }),
    "Alt shortcut": key(field(), { altKey: true }),
    "Shift alone": key(field(), { key: "Shift" }),
    "arrow": key(field(), { key: "ArrowLeft" }),
    "Tab": key(field(), { key: "Tab" }),
    "F5": key(field(), { key: "F5" }),
    "dead key": key(field(), { key: "Dead" }),
  };
  for (const [name, event] of Object.entries(silent)) assert.equal(keyClass(event, doc), null, name);
  assert.deepEqual(
    [" ", "Enter", "Backspace", "Delete", "A", "7", "é", "😀"].map(k => keyClass(key(field(), { key: k }), doc)),
    ["space", "enter", "backspace", "backspace", "other", "other", "other", "other"]
  );
});

test("the key is not looked at for a field that may not sound", () => {
  let read = false;
  const event = key(field({ type: "password" }));
  Object.defineProperty(event, "key", { get: () => ((read = true), "a") });
  assert.equal(keyClass(event, doc), null);
  assert.ok(!read);
});

test("typing sounds are short, bounded, loud enough and the same each time", () => {
  for (const pack of Object.keys(KEY_PACKS)) {
    let loudest = 0;
    for (const kind of Object.keys(KEY_SHAPES)) {
      const sound = keySynth(pack, kind);
      assert.ok(sound.length > 0 && sound.length <= 44100 * 0.15, `${pack}/${kind} length`);
      assert.ok(sound.every(s => Number.isFinite(s) && Math.abs(s) <= PEAK), `${pack}/${kind} bounded`);
      assert.ok(Math.abs(sound[0]) < 0.01 && Math.abs(sound.at(-1)) < 0.01, `${pack}/${kind} no click at the ends`);
      assert.deepEqual(keySynth(pack, kind), sound);
      loudest = Math.max(loudest, ...sound.map(Math.abs));
    }
    assert.ok(loudest >= 0.5 && loudest <= PEAK, `${pack} peaks at ${loudest.toFixed(2)}`);
  }
  assert.equal(keySynth("minimal", "other"), null);
  assert.equal(keySynth("mechanical", "__proto__"), null);
});

test("keyboard settings are parsed as untrusted", () => {
  const defaults = parseKeyboardSettings("{}");
  assert.deepEqual([defaults.pack, defaults.volume, defaults.pitch, defaults.variation, defaults.intensity], ["mechanical", 50, 100, 30, "all"]);
  const bad = parseKeyboardSettings(JSON.stringify({ pack: "minimal", volume: -1, pitch: 200, variation: "x", intensity: "constructor", keys: { space: { custom: "../a" }, evil: { custom: "ok" } } }));
  assert.deepEqual(bad, defaults);
  assert.deepEqual(parseKeyboardSettings(JSON.stringify({ pitch: 80.4, keys: { enter: { custom: "snd-a" } } })).keys.enter, { custom: "snd-a" });
  assert.equal(parseKeyboardSettings(JSON.stringify({ pitch: 80.4 })).pitch, 80);
  assert.deepEqual(parseKeyboardSettings("nope"), defaults);
});

test("a sound used only by a key survives a sweep", () => {
  const sounds = parseSoundSettings(JSON.stringify({ events: { "tab-open": { custom: "snd-tab" } } }));
  const keys = parseKeyboardSettings(JSON.stringify({ keys: { space: { custom: "snd-space" } } }));
  assert.deepEqual([...soundsInUse(sounds, keys)].sort(), ["snd-space", "snd-tab"]);
});

test("typing: a sound at most every 25 ms, a held key at most every 60 ms", () => {
  let time = 0;
  const allow = createKeyLimiter(() => time);
  assert.ok(allow(false));
  time += 24;
  assert.ok(!allow(false));
  time += 1;
  assert.ok(allow(false));
  time += 59;
  assert.ok(!allow(true));
  time += 1;
  assert.ok(allow(true));
});
