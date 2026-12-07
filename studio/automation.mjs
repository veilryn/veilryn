/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: automation. The theme schedule (rules in VeilrynStudioSchedule.sys.mjs) and an accent colour
// suggested by one of the user's wallpapers. Privileged page: createElement and textContent only.

import { PALETTE_PREF, COLORS_PREF, parseColors, resolveTokens, accentFromPixels } from "resource:///modules/VeilrynStudio.sys.mjs";

const { SCHEDULE_PREF, parseSchedule } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioSchedule.sys.mjs");
const { VeilrynStudioProfiles } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioProfiles.sys.mjs");
const { VeilrynStudioBackgrounds: store } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioBackgrounds.sys.mjs");

const SAMPLE = 48;
const $ = selector => document.querySelector(selector);
let suggestion = null;
let latest = 0;

function option(value, l10nId, args, text) {
  const node = document.createElement("option");
  node.value = value;
  if (text) {
    node.textContent = text;
  } else {
    document.l10n.setAttributes(node, l10nId, args);
  }
  return node;
}

function say(id, args) {
  document.l10n.setAttributes($("#accent-wp-status"), id, args);
}

const readSchedule = () => parseSchedule(Services.prefs.getStringPref(SCHEDULE_PREF, "{}"));
const writeSchedule = change => Services.prefs.setStringPref(SCHEDULE_PREF, JSON.stringify({ ...readSchedule(), ...change }));

function profileOptions() {
  const { presets, user } = VeilrynStudioProfiles.list();
  return [
    option("", "veilryn-studio-schedule-none"),
    ...presets.map(p => option(p.id, `veilryn-studio-profile-${p.id}`)),
    ...user.map(p => option(p.id, "", null, p.name)),
  ];
}

export async function renderAuto() {
  const schedule = readSchedule();
  for (const [id, key] of [["#sched-light", "light"], ["#sched-dark", "dark"]]) {
    const select = $(id);
    select.replaceChildren(...profileOptions());
    select.value = schedule[key];
    // A saved profile that was deleted since shows as "no change".
    if (select.selectedIndex < 0) {
      select.value = "";
    }
  }
  $("#sched-mode").value = schedule.mode;
  $("#sched-fields").hidden = schedule.mode == "off";
  $("#sched-times").hidden = schedule.mode != "time";
  if ($("#sched-from") != document.activeElement) {
    $("#sched-from").value = schedule.from;
  }
  if ($("#sched-to") != document.activeElement) {
    $("#sched-to").value = schedule.to;
  }

  const source = $("#accent-wp-source");
  const chosen = source.value;
  const uploads = await store.images();
  source.replaceChildren(...uploads.map((id, i) => option(id, "veilryn-studio-accent-wp-pick", { n: i + 1 })));
  source.value = chosen;
  if (source.selectedIndex < 0 && uploads.length) {
    source.selectedIndex = 0;
  }
  if (!uploads.length) {
    suggestion = null;
    $("#accent-wp-swatch").hidden = true;
    $("#accent-wp-use").disabled = true;
    say("veilryn-studio-accent-wp-no-uploads");
  }
}

// Reads the chosen upload, shrinks it to a small sample and suggests an accent. Nothing is applied here.
async function suggest() {
  // Only the newest choice may show its result: an earlier, slower one is dropped.
  const turn = ++latest;
  suggestion = null;
  $("#accent-wp-use").disabled = true;
  $("#accent-wp-swatch").hidden = true;
  const id = $("#accent-wp-source").value;
  if (!id) {
    return;
  }
  try {
    const bytes = await store.bytes(id);
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/webp" }));
    let data;
    try {
      const canvas = new OffscreenCanvas(SAMPLE, SAMPLE);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0, SAMPLE, SAMPLE);
      data = context.getImageData(0, 0, SAMPLE, SAMPLE).data;
    } finally {
      bitmap.close();
    }
    if (turn != latest) {
      return;
    }
    const tokens = resolveTokens(Services.prefs.getStringPref(PALETTE_PREF, "veilryn"), parseColors(Services.prefs.getStringPref(COLORS_PREF, "{}")));
    suggestion = accentFromPixels(data, tokens["bg-primary"] ?? "#0A0A0B");
    if (!suggestion) {
      say("veilryn-studio-accent-wp-grey");
      return;
    }
    $("#accent-wp-swatch").style.backgroundColor = suggestion.accent;
    $("#accent-wp-swatch").hidden = false;
    $("#accent-wp-use").disabled = false;
    say("veilryn-studio-accent-wp-found", { color: suggestion.accent });
  } catch (e) {
    console.error(e);
    if (turn == latest) {
      say("veilryn-studio-accent-wp-failed");
    }
  }
}

function useAccent() {
  if (!suggestion) {
    return;
  }
  // The same overrides the Colours page writes; the engine checks every value again.
  const colors = parseColors(Services.prefs.getStringPref(COLORS_PREF, "{}"));
  Services.prefs.setStringPref(
    COLORS_PREF,
    JSON.stringify({ ...colors, accent: suggestion.accent, "accent-strong": suggestion.strong, focus: suggestion.accent })
  );
  say("veilryn-studio-accent-wp-done");
}

export function initAuto() {
  $("#sched-mode").addEventListener("change", event => writeSchedule({ mode: event.target.value }));
  $("#sched-light").addEventListener("change", event => writeSchedule({ light: event.target.value }));
  $("#sched-dark").addEventListener("change", event => writeSchedule({ dark: event.target.value }));
  for (const [id, key] of [["#sched-from", "from"], ["#sched-to", "to"]]) {
    // An empty or half-typed time is ignored; the saved one stays.
    $(id).addEventListener("change", event => event.target.value && writeSchedule({ [key]: event.target.value }));
  }
  $("#accent-wp-source").addEventListener("change", () => suggest());
  $("#accent-wp-use").addEventListener("click", useAccent);
  // Suggest as soon as the category is opened with a wallpaper available.
  document.querySelector('nav button[data-category="auto"]').addEventListener("click", () => suggest());
}
