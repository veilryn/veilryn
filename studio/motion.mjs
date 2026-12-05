/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: animations and effects. The engine (VeilrynStudio.sys.mjs) checks every value again.

const { MOTION_PREF, MOTION_CUSTOM_PREF, EFFECTS_PREF, MOTION_PRESETS, EASINGS, CUSTOM_RANGES, EFFECT_RANGES, SHADOW_MEDIA, parseMotion } =
  ChromeUtils.importESModule("resource:///modules/VeilrynStudio.sys.mjs");

const { ANIMATIONS_PREF, EVENTS, SETS, LENGTH, STRENGTH, stylesFor, framesFor, parseAnimations } = ChromeUtils.importESModule(
  "resource:///modules/VeilrynStudioAnimations.sys.mjs"
);

const $ = selector => document.querySelector(selector);
const moments = new Map(); // moment -> its row's controls
const readMoments = () => parseAnimations(Services.prefs.getStringPref(ANIMATIONS_PREF, "{}"));
const writeMoments = value => Services.prefs.setStringPref(ANIMATIONS_PREF, JSON.stringify(value));
function changeMoment(event, name, value) {
  const now = readMoments();
  now[event][name] = value;
  writeMoments(now);
}
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const read = () =>
  parseMotion(
    Services.prefs.getStringPref(MOTION_PREF, "default"),
    Services.prefs.getStringPref(MOTION_CUSTOM_PREF, "{}"),
    Services.prefs.getStringPref(EFFECTS_PREF, "{}")
  );

function write(pref, names, name, value) {
  const now = read();
  Services.prefs.setStringPref(pref, JSON.stringify(Object.fromEntries(names.map(n => [n, n == name ? value : now[n]]))));
}

const CUSTOM = [...Object.keys(CUSTOM_RANGES), "easing"];
const EFFECTS = Object.keys(EFFECT_RANGES);
const RANGES = { ...CUSTOM_RANGES, ...EFFECT_RANGES };

function el(tag, props = {}, l10nId) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    node.setAttribute("data-l10n-id", l10nId);
  }
  return node;
}

// The sample tile plays exactly the frames the browser gets.
function preview(event) {
  const { tile } = moments.get(event);
  const { style, length, strength } = readMoments()[event];
  const frames = framesFor(event, style, strength);
  tile.getAnimations().forEach(a => a.cancel());
  if (frames && !reduced.matches) {
    const { loop, closing } = EVENTS[event];
    tile.animate(frames, { duration: length, iterations: loop ? 3 : 1, easing: loop ? "linear" : "ease-out", direction: closing ? "reverse" : "normal" });
  }
}

function buildMoment(event) {
  const item = el("li", { className: "moment" });
  const name = el("label", { id: `anim-name-${event}`, htmlFor: `anim-${event}` }, `veilryn-studio-anim-${event}`);
  const style = el("select", { id: `anim-${event}` });
  style.append(...stylesFor(event).map(id => el("option", { value: id }, `veilryn-studio-anim-style-${id}`)));
  // Named by the moment and the column, so a screen reader tells the rows apart.
  const range = (kind, [least, most]) => {
    const input = el("input", { type: "range", min: least, max: most });
    input.setAttribute("aria-labelledby", `anim-name-${event} anim-head-${kind}`);
    return input;
  };
  const length = range("length", LENGTH);
  const strength = range("strength", STRENGTH);
  const play = el("button", { type: "button", className: "bar mini", id: `anim-play-${event}` }, "veilryn-studio-anim-preview");
  play.setAttribute("aria-labelledby", `anim-play-${event} anim-name-${event}`);
  const tile = el("span", { className: "tile", ariaHidden: "true" });
  style.addEventListener("change", () => {
    changeMoment(event, "style", style.value);
    preview(event);
  });
  for (const [input, kind] of [[length, "length"], [strength, "strength"]]) {
    input.addEventListener("change", () => {
      changeMoment(event, kind, Number(input.value));
      preview(event);
    });
  }
  play.addEventListener("click", () => preview(event));
  item.append(name, style, length, strength, play, tile);
  moments.set(event, { style, length, strength, play, tile });
  return item;
}

function renderMoments() {
  const settings = readMoments();
  for (const [event, row] of moments) {
    const now = settings[event];
    row.style.value = now.style;
    for (const kind of ["length", "strength"]) {
      if (row[kind] != document.activeElement) {
        row[kind].value = now[kind];
      }
      row[kind].disabled = now.style == "default";
    }
    row.play.disabled = now.style == "default";
  }
}

export function renderMotion() {
  renderMoments();
  const m = read();
  $("#motion-preset").value = m.preset;
  $("#motion-custom").hidden = m.preset != "custom";
  $("#motion-reduced").hidden = !reduced.matches;
  $("#motion-easing").value = m.easing;
  for (const name of Object.keys(RANGES)) {
    if ($(`#motion-${name}`) != document.activeElement) {
      $(`#motion-${name}`).value = m[name];
    }
    $(`#motion-${name}-value`).textContent = m[name];
  }
}

function options(select, ids, l10nPrefix) {
  $(select).append(
    ...ids.map(id => {
      const option = Object.assign(document.createElement("option"), { value: id });
      option.setAttribute("data-l10n-id", `${l10nPrefix}-${id}`);
      return option;
    })
  );
}

export function initMotion() {
  options("#motion-preset", MOTION_PRESETS, "veilryn-studio-motion-preset");
  options("#motion-easing", Object.keys(EASINGS), "veilryn-studio-motion-easing");
  $("#motion-preset").addEventListener("change", event => Services.prefs.setStringPref(MOTION_PREF, event.target.value));
  $("#motion-easing").addEventListener("change", event => write(MOTION_CUSTOM_PREF, CUSTOM, "easing", event.target.value));
  for (const [name, [least, most]] of Object.entries(RANGES)) {
    const input = $(`#motion-${name}`);
    Object.assign(input, { min: least, max: most });
    const [pref, names] = name in CUSTOM_RANGES ? [MOTION_CUSTOM_PREF, CUSTOM] : [EFFECTS_PREF, EFFECTS];
    input.addEventListener("change", () => write(pref, names, name, Number(input.value)));
    input.addEventListener("input", () => ($(`#motion-${name}-value`).textContent = input.value));
  }
  // A control that cannot do anything on this system is not shown.
  $("#motion-shadow").closest(".control").hidden = !window.matchMedia(SHADOW_MEDIA).matches;
  reduced.addEventListener("change", renderMotion);
  $("#anim-list").append(...Object.keys(EVENTS).map(buildMoment));
  for (const button of document.querySelectorAll("[data-anim-set]")) {
    button.addEventListener("click", () => writeMoments(parseAnimations(JSON.stringify(SETS[button.dataset.animSet]))));
  }
}
