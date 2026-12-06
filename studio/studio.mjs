/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio. Changes write prefs at once (visual settings only); the whole browser is the preview.
// This page is privileged: createElement and textContent only, and no remote loads.

import {
  PALETTES,
  PALETTE_PREF,
  COLORS_PREF,
} from "resource:///modules/VeilrynStudio.sys.mjs";
import { initColors, renderColors } from "chrome://browser/content/veilryn-studio/colors.mjs";
import { initCss, renderCss } from "chrome://browser/content/veilryn-studio/css.mjs";
import { initProfiles, renderProfiles } from "chrome://browser/content/veilryn-studio/profiles.mjs";
import { initBackgrounds, renderBackgrounds } from "chrome://browser/content/veilryn-studio/backgrounds.mjs";
import { initSounds, renderSounds } from "chrome://browser/content/veilryn-studio/sounds.mjs";
import { initMotion, renderMotion } from "chrome://browser/content/veilryn-studio/motion.mjs";
import { initSidebar, renderSidebar } from "chrome://browser/content/veilryn-studio/sidebar.mjs";
import { initLayout, renderLayout } from "chrome://browser/content/veilryn-studio/layout.mjs";
import { initType, renderType } from "chrome://browser/content/veilryn-studio/type.mjs";
import { initTransfer, renderTransfer } from "chrome://browser/content/veilryn-studio/transfer.mjs";
import { initWebsites, renderWebsites } from "chrome://browser/content/veilryn-studio/websites.mjs";
import { initAuto, renderAuto } from "chrome://browser/content/veilryn-studio/automation.mjs";

// What each category's Reset clears.
const CATEGORY_PREFS = {
  colours: [PALETTE_PREF, COLORS_PREF, "veilryn.accent"],
  // Saved palettes are the user's own work: no reset removes them.
  custom: [COLORS_PREF],
  tabs: ["veilryn.density.compact", "veilryn.tabs.square", "veilryn.studio.tabs", "sidebar.verticalTabs"],
  toolbar: ["veilryn.studio.chrome"],
  // Nothing of its own to reset.
  transfer: [],
  // Installed packs are removed one by one, never by a reset.
  themes: [],
  // Per-site choices are forgotten one by one, never by a reset.
  websites: [],
  // The accent chosen from a wallpaper is an ordinary colour: Colours resets it.
  auto: ["veilryn.studio.schedule", "veilryn.studio.focus.bookmarks"],
  type: ["veilryn.font.chakra", "veilryn.studio.fonts", "veilryn.studio.icons"],
  // Switches custom CSS off; the stylesheet itself is kept.
  css: ["veilryn.studio.css.enabled"],
  // Saved profiles are the user's own work; no reset removes them.
  profiles: [],
  // Uploaded images stay in the profile; Delete image removes them.
  backgrounds: ["veilryn.studio.backgrounds"],
  // Sound files nothing uses any more are deleted at the next upload or start.
  sounds: ["veilryn.studio.sounds.enabled", "veilryn.studio.sounds"],
  keyboard: ["veilryn.studio.keyboard.enabled", "veilryn.studio.keyboard"],
  motion: ["veilryn.studio.motion", "veilryn.studio.motion.custom", "veilryn.studio.effects", "veilryn.studio.animations"],
  // Added websites are the user's own list: reset only puts the buttons back.
  sidebar: ["veilryn.studio.sidebar", "veilryn.studio.widgets", "sidebar.position_start"],
};
// Card colours of the default look, which has no overrides (veilryn-content.css section 0).
const DEFAULT_CARD = {
  "bg-primary": "#0A0A0B",
  "bg-elevated": "#1C1C1F",
  "text-primary": "#E6E6E8",
  "accent-strong": "#B5B6BB",
};

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let category = "colours";

async function buildPalettes() {
  const ids = Object.keys(PALETTES);
  const names = await document.l10n.formatMessages(ids.map(id => ({ id: `veilryn-palette-${id}` })));
  $("#palettes").append(
    ...ids.map((id, i) => {
      const card = document.createElement("label");
      card.className = "card";
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "palette";
      radio.value = id;
      radio.addEventListener("change", () => Services.prefs.setStringPref(PALETTE_PREF, id));

      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.setAttribute("aria-hidden", "true");
      const colors = id == "veilryn" ? DEFAULT_CARD : PALETTES[id].colors;
      for (const slot of Object.keys(DEFAULT_CARD)) {
        const chip = document.createElement("span");
        chip.style.backgroundColor = colors[slot];
        swatch.append(chip);
      }

      const name = document.createElement("span");
      name.className = "name";
      name.textContent = names[i]?.attributes?.find(a => a.name == "label")?.value ?? PALETTES[id].label;
      card.append(radio, swatch, name);
      return card;
    })
  );
}

// Controls follow the prefs, whoever changed them.
function render() {
  const palette = Services.prefs.getStringPref(PALETTE_PREF, "veilryn");
  for (const radio of $$('input[name="palette"]')) {
    radio.checked = radio.value == palette;
  }
  for (const control of $$("[data-pref]")) {
    const pref = control.dataset.pref;
    if (control.type == "checkbox") {
      control.checked = Services.prefs.getBoolPref(pref, false);
    } else {
      control.value = Services.prefs.getStringPref(pref, "silver");
    }
  }
  // Other palettes bring their own accent.
  $("#accent").disabled = palette != "veilryn";
  renderColors();
  renderCss();
  renderProfiles().catch(console.error);
  renderBackgrounds().catch(console.error);
  renderSounds();
  renderMotion();
  renderLayout();
  renderType();
  renderTransfer();
  renderWebsites().catch(console.error);
  renderAuto().catch(console.error);
  renderSidebar().catch(console.error);
}

// With a search, matching settings of every category show; without one, the selected category.
function show() {
  const query = $("#search").value.trim().toLocaleLowerCase();
  let found = 0;
  for (const section of $$("main section")) {
    let matches = 0;
    for (const setting of section.querySelectorAll(".setting")) {
      // data-keywords comes from the setting's Fluent message.
      const text = `${setting.textContent} ${setting.getAttribute("data-keywords") ?? ""}`.toLocaleLowerCase();
      setting.hidden = !!query && !text.includes(query);
      matches += setting.hidden ? 0 : 1;
    }
    for (const group of section.querySelectorAll(".group")) {
      group.hidden = !group.querySelector(".setting:not([hidden])");
    }
    section.hidden = query ? !matches : section.dataset.category != category;
    const reset = section.querySelector(".reset");
    if (reset) {
      reset.hidden = !!query;
    }
    found += query ? matches : 0;
  }
  for (const button of $$("nav button")) {
    const current = !query && button.dataset.category == category;
    if (current) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  }
  $("#no-results").hidden = !query || found > 0;
}

function reset(prefs) {
  for (const pref of prefs) {
    Services.prefs.clearUserPref(pref);
  }
}

async function resetAll() {
  const [title, body] = await document.l10n.formatValues([
    { id: "veilryn-studio-reset-all-title" },
    { id: "veilryn-studio-reset-all-body" },
  ]);
  if (Services.prompt.confirm(window, title, body)) {
    reset(Object.values(CATEGORY_PREFS).flat());
  }
}

for (const control of $$("[data-pref]")) {
  control.addEventListener("change", () => {
    if (control.type == "checkbox") {
      Services.prefs.setBoolPref(control.dataset.pref, control.checked);
    } else {
      Services.prefs.setStringPref(control.dataset.pref, control.value);
    }
  });
}
for (const button of $$("nav button")) {
  button.addEventListener("click", () => {
    category = button.dataset.category;
    $("#search").value = "";
    show();
  });
}
for (const button of $$("section .reset")) {
  button.addEventListener("click", () => reset(CATEGORY_PREFS[button.closest("section").dataset.category]));
}
$("#reset-all").addEventListener("click", resetAll);
$("#search").addEventListener("input", show);

// Redraw after every observer has run: the engine swaps its stylesheet on the same pref change, and colours
// read before that would be the old ones. One redraw per burst of changes.
let pending = 0;
const observer = {
  observe: () => {
    clearTimeout(pending);
    pending = setTimeout(render);
  },
};
Services.prefs.addObserver("veilryn.", observer);
// Also switched from the sidebar's own menu.
Services.prefs.addObserver("sidebar.verticalTabs", observer);
window.addEventListener(
  "unload",
  () => ["veilryn.", "sidebar.verticalTabs"].forEach(prefix => Services.prefs.removeObserver(prefix, observer)),
  { once: true }
);

initColors();
initCss().catch(console.error);
initProfiles();
initBackgrounds();
initSounds();
initMotion();
initLayout();
initType();
initTransfer();
initWebsites();
initAuto();
initSidebar();
show();
await buildPalettes();
await document.l10n.ready;
render();
