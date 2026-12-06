/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Veilryn's sidebar widgets (?w=…). Each is a small face on something Veilryn already does, through the same
// functions its own panel and pages use. Privileged page: createElement and textContent only.

const load = name => ChromeUtils.importESModule(`resource:///modules/${name}.sys.mjs`);
const { VeilrynStudioSidebar: sidebar, WIDGETS } = load("VeilrynStudioSidebar");

const win = window.browsingContext.topChromeWindow;
const main = document.querySelector("#widget");
const id = new URLSearchParams(location.search).get("w");
const cleanups = [];

function el(tag, props = {}, l10nId, args) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    document.l10n.setAttributes(node, l10nId, args);
  }
  return node;
}

function button(l10nId, run) {
  const node = el("button", { type: "button" }, l10nId);
  node.addEventListener("click", () => Promise.resolve(run()).catch(console.error));
  return node;
}

function labelled(l10nId, control) {
  const row = el("label", { className: "field" });
  row.append(el("span", {}, l10nId), control);
  return row;
}

function select(options, value, run) {
  const node = el("select");
  node.append(...options.map(([v, l10nId, text]) => el("option", { value: v, textContent: text ?? "" }, l10nId)));
  node.value = value;
  node.addEventListener("change", () => Promise.resolve(run(node.value)).catch(console.error));
  return node;
}

function watch(prefs, draw) {
  const observer = { observe: () => setTimeout(draw) };
  prefs.forEach(pref => Services.prefs.addObserver(pref, observer));
  cleanups.push(() => prefs.forEach(pref => Services.prefs.removeObserver(pref, observer)));
}

const builders = {
  // Normally never shown: the sidebar's button opens the Studio directly. This covers the View menu.
  studio(body) {
    body.append(button("veilryn-widget-studio", () => win.openTrustedLinkIn("about:studio", "tab")));
    win.switchToTabHavingURI("about:studio", true, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    win.SidebarController.hide();
  },

  // What protects the site in the current tab: the privacy panel's own list.
  async shield(body) {
    const { VeilrynPrivacy } = load("VeilrynPrivacy");
    let drawing = 0;
    let pending = 0;
    const draw = async () => {
      const turn = ++drawing;
      const { site, protections } = await VeilrynPrivacy.siteProtections(win);
      const list = el("ul", { className: "checks" });
      for (const item of protections) {
        const row = el("li");
        const name = el("span", { textContent: item.label });
        // What is still visible although it is on, in the panel's words.
        if (item.on && item.detail) {
          name.append(el("small", { textContent: item.detail }));
        }
        row.append(name, el("strong", {}, item.on ? "veilryn-widget-on" : "veilryn-widget-off"));
        list.append(row);
      }
      if (turn == drawing) {
        body.replaceChildren(el("p", { className: "site", textContent: site.label }), list, button("veilryn-widget-shield-open", () => VeilrynPrivacy.openPanel(win)));
      }
    };
    // One redraw per burst, and only for the tab on screen.
    const later = () => {
      clearTimeout(pending);
      pending = setTimeout(() => draw().catch(console.error), 300);
    };
    const progress = { onLocationChange: (browser, webProgress) => webProgress.isTopLevel && browser == win.gBrowser.selectedBrowser && later() };
    win.gBrowser.addTabsProgressListener(progress);
    win.gBrowser.tabContainer.addEventListener("TabSelect", later);
    cleanups.push(() => {
      win.gBrowser.removeTabsProgressListener(progress);
      win.gBrowser.tabContainer.removeEventListener("TabSelect", later);
    });
    await draw();
  },

  security(body) {
    const { VeilrynSecurityLevel } = load("VeilrynSecurityLevel");
    const draw = () => {
      const current = VeilrynSecurityLevel.current();
      const group = el("div", { className: "stack" });
      for (const level of ["balanced", "strict", "maximum"]) {
        const choice = button(`veilryn-widget-security-${level}`, async () => {
          await VeilrynSecurityLevel.setLevel(level);
          draw();
        });
        choice.setAttribute("aria-pressed", String(level == current));
        group.append(choice);
      }
      body.replaceChildren(group, el("p", {}, current == "custom" ? "veilryn-widget-security-custom" : "veilryn-widget-security-hint"));
    };
    watch(["veilryn.security.level"], draw);
    draw();
  },

  async style(body) {
    const { PALETTES, PALETTE_PREF } = load("VeilrynStudio");
    const { VeilrynStudioProfiles, PROFILE_ACTIVE_PREF } = load("VeilrynStudioProfiles");
    const { ANIMATIONS_PREF, SETS, parseAnimations } = load("VeilrynStudioAnimations");
    let drawing = 0;
    const draw = async () => {
      const turn = ++drawing;
      const palette = select(
        Object.keys(PALETTES).map(p => [p, `veilryn-palette-${p}`]),
        Services.prefs.getStringPref(PALETTE_PREF, "veilryn"),
        value => Services.prefs.setStringPref(PALETTE_PREF, value)
      );
      const { presets, user } = VeilrynStudioProfiles.list();
      const named = await Promise.all([...presets, ...user].map(async p => [p.id, null, p.name ?? (await VeilrynStudioProfiles.get(p.id))?.name ?? p.id]));
      const profile = select([["", "veilryn-widget-style-pick"], ...named], Services.prefs.getStringPref(PROFILE_ACTIVE_PREF, ""), value => value && VeilrynStudioProfiles.switch(value));
      // A profile since deleted selects nothing.
      if (profile.selectedIndex < 0) {
        profile.value = "";
      }
      const motion = select(
        [["", "veilryn-widget-style-pick"], ...Object.keys(SETS).map(s => [s, `veilryn-studio-anim-set-${s}`])],
        "",
        value => value && Services.prefs.setStringPref(ANIMATIONS_PREF, JSON.stringify(parseAnimations(JSON.stringify(SETS[value]))))
      );
      if (turn == drawing) {
        body.replaceChildren(
          labelled("veilryn-widget-style-palette", palette),
          labelled("veilryn-widget-style-profile", profile),
          labelled("veilryn-widget-style-motion", motion),
          button("veilryn-widget-studio", () => win.openTrustedLinkIn("about:studio", "tab"))
        );
      }
    };
    watch([PALETTE_PREF, PROFILE_ACTIVE_PREF], () => draw().catch(console.error));
    await draw();
  },

  sounds(body) {
    const sounds = load("VeilrynStudioSounds");
    const kinds = [
      ["interface", sounds.ENABLED_PREF, sounds.SETTINGS_PREF, sounds.parseSoundSettings],
      ["typing", sounds.KEY_ENABLED_PREF, sounds.KEY_SETTINGS_PREF, sounds.parseKeyboardSettings],
    ];
    const draw = () => {
      if (body.contains(document.activeElement) && document.activeElement.type == "range") {
        return;
      }
      body.replaceChildren(
        ...kinds.flatMap(([kind, enabled, pref, parse]) => {
          const on = el("input", { type: "checkbox", checked: Services.prefs.getBoolPref(enabled, false) });
          on.addEventListener("change", () => Services.prefs.setBoolPref(enabled, on.checked));
          const config = parse(Services.prefs.getStringPref(pref, "{}"));
          const volume = el("input", { type: "range", min: 0, max: 100, value: config.volume });
          volume.addEventListener("change", () => Services.prefs.setStringPref(pref, JSON.stringify({ ...parse(Services.prefs.getStringPref(pref, "{}")), volume: Number(volume.value) })));
          return [labelled(`veilryn-widget-sounds-${kind}`, on), labelled("veilryn-studio-sound-volume", volume)];
        })
      );
    };
    watch(kinds.flatMap(k => [k[1], k[2]]), draw);
    draw();
  },

  // Both lead to screens that ask before anything is deleted.
  cleanup(body) {
    const { Sanitizer } = load("Sanitizer");
    const { VeilrynPrivacy } = load("VeilrynPrivacy");
    body.append(
      el("p", {}, "veilryn-widget-cleanup-hint"),
      button("veilryn-widget-cleanup-recent", () => Sanitizer.showUI(win)),
      button("veilryn-widget-cleanup-site", () => VeilrynPrivacy.openPanel(win))
    );
  },

  updates(body) {
    const { VeilrynUpdates } = load("VeilrynUpdates");
    const status = el("p", { role: "status" });
    // Only on this press; the automatic check stays as set in Settings.
    const check = button("veilryn-widget-updates-check", async () => {
      check.disabled = true;
      document.l10n.setAttributes(status, "veilryn-widget-updates-checking");
      try {
        const found = await VeilrynUpdates.check();
        document.l10n.setAttributes(status, found?.newer ? "veilryn-widget-updates-newer" : "veilryn-widget-updates-current", { version: found?.version ?? "" });
      } catch (e) {
        status.removeAttribute("data-l10n-id");
        status.textContent = e.message;
      }
      check.disabled = false;
    });
    body.append(el("p", {}, "veilryn-widget-updates-version", { version: VeilrynUpdates.version }), el("p", {}, "veilryn-widget-updates-hint"), check, status);
  },
};

if (Object.hasOwn(builders, id)) {
  const body = el("div", { className: "stack" });
  main.append(
    el("h1", {}, WIDGETS[id].l10nId),
    body,
    button("veilryn-widget-remove", () => {
      win.SidebarController.hide();
      sidebar.setWidget(id, false);
    })
  );
  main.lastChild.className = "remove";
  Promise.resolve(builders[id](body)).catch(e => {
    console.error(e);
    body.replaceChildren(el("p", {}, "veilryn-widget-failed"));
  });
}
window.addEventListener("unload", () => cleanups.forEach(f => f()), { once: true });
