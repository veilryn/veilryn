/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Settings > Veilryn. Registered as the "veilryn" pane by patches/0002.
// Strings: locales/en-US/veilryn-settings.ftl (branding/veilryn-settings.ftl).

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";
// Veilryn: Permissions & data is listed in Settings > Veilryn; importing its module registers those groups here.
import "chrome://browser/content/preferences/config/permissions-data.mjs";

const FPP_OVERRIDES = "privacy.fingerprintingProtection.overrides";
const DARK_MODE_TARGET = "-CSSPrefersColorScheme";

// Some of these are also registered by Firefox's own panes, and adding one
// twice throws, so only add the missing ones.
Preferences.addAll(
  [
    { id: "veilryn.accent", type: "string" },
    { id: "veilryn.studio.palette", type: "string" },
    { id: "veilryn.density.compact", type: "bool" },
    { id: "veilryn.tabs.square", type: "bool" },
    { id: "veilryn.font.chakra", type: "bool" },
    { id: "privacy.fingerprintingProtection", type: "bool" },
    { id: "privacy.resistFingerprinting", type: "bool" },
    { id: "privacy.resistFingerprinting.veilryn.blockCanvasExtraction", type: "bool" },
    { id: FPP_OVERRIDES, type: "string" },
    { id: "privacy.resistFingerprinting.letterboxing", type: "bool" },
    { id: "devtools.chrome.enabled", type: "bool" },
    { id: "veilryn.cleanup.defaults", type: "string" },
    { id: "veilryn.cleanup.scope", type: "string" },
    { id: "veilryn.consent.enabled", type: "bool" },
    { id: "veilryn.consent.showStatus", type: "bool" },
    { id: "veilryn.update.check", type: "bool" },
    { id: "veilryn.consent.categories", type: "string" },
    { id: "privacy.bounceTrackingProtection.mode", type: "int" },
    { id: "media.peerconnection.ice.default_address_only", type: "bool" },
    { id: "network.http.referer.XOriginPolicy", type: "int" },
    { id: "network.http.speculative-parallel-limit", type: "int" },
    { id: "network.auth.veilryn.block_ntlm_negotiate", type: "bool" },
    { id: "services.settings.veilryn.allowed_collections", type: "string" },
    { id: "dom.webgpu.enabled", type: "bool" },
    { id: "dom.webmidi.enabled", type: "bool" },
    { id: "privacy.sanitize.sanitizeOnShutdown", type: "bool" },
    { id: "veilryn.security.level", type: "string" },
    { id: "ui.prefersReducedMotion", type: "int" },
    { id: "font.minimum-size.x-western", type: "int" },
  ].filter(p => !Preferences.get(p.id))
);

// --- Network privacy (Firefox's own protections, given simple levels) ----------
// Bounce tracking: Firefox's mode 1 = on, 0 = off (2/3 are diagnostics).
Preferences.addSetting({
  id: "veilrynBounceTracking",
  pref: "privacy.bounceTrackingProtection.mode",
  get: mode => mode == 1,
  set: on => (on ? 1 : 0),
});

// Advanced network options (Veilryn defaults are the private ones).
// Connect to a site only when you open it: Firefox's default is up to 20 early connections
// (link hovers, preconnect hints), which tell servers what you are about to visit.
Preferences.addSetting({
  id: "veilrynSpeculative",
  pref: "network.http.speculative-parallel-limit",
  get: limit => limit == 0,
  set: on => (on ? 0 : 20),
});
// Remote Settings is Mozilla's update service for lists and rules. On = only the lists that protect
// you (patches/0013); off = every collection, as Firefox does.
Preferences.addSetting({
  id: "veilrynRemoteSettings",
  pref: "services.settings.veilryn.allowed_collections",
  get: list => !!list,
  set: on => (on ? Services.prefs.getDefaultBranch("").getStringPref("services.settings.veilryn.allowed_collections", "") : ""),
});
// Security level: Balanced / Strict / Maximum (privacy/modules/VeilrynSecurityLevel.sys.mjs). Shown as
// "Custom" when a pref the level sets was changed by hand.
const { VeilrynSecurityLevel } = ChromeUtils.importESModule("resource:///modules/VeilrynSecurityLevel.sys.mjs");
// Says so when NoScript has not confirmed the policy: the page-script limits are then not known to be active.
function securityStatus() {
  if (VeilrynSecurityLevel.current() == "balanced" || VeilrynSecurityLevel.noscriptApplied) {
    return "";
  }
  return "NoScript has not confirmed this level yet, so its site script limits may not be active. Check that NoScript is installed and enabled.";
}
Preferences.addSetting({
  id: "veilrynSecurityLevel",
  pref: "veilryn.security.level",
  getControlConfig: config => ({ ...config, l10nArgs: { status: securityStatus() } }),
  get: () => VeilrynSecurityLevel.current(),
  set(level) {
    if (level != "custom") {
      VeilrynSecurityLevel.setLevel(level);
    }
    return Services.prefs.getStringPref("veilryn.security.level", "balanced");
  },
});
// Clear history, cookies and cache when Veilryn closes (Firefox's own clear-on-exit; its detailed
// choices stay under Privacy and security). Bookmarks, saved passwords and settings are never cleared.
Preferences.addSetting({ id: "veilrynClearOnExit", pref: "privacy.sanitize.sanitizeOnShutdown" });
// DNS over HTTPS: Firefox's own setting (Privacy and security) already has Default / Increased /
// Maximum (never falls back) / Off, provider choice and a custom resolver, so Veilryn doesn't copy it;
// this row shows what is really in effect and opens it. Measured: "Default protection" means the
// system's DNS in Veilryn, because Mozilla's regional rollout isn't used.
function dohState() {
  let mode = Services.dns.currentTrrMode;
  let host = "";
  try {
    host = new URL(Services.dns.currentTrrURI).host;
  } catch (e) {}
  switch (mode) {
    case 2:
      return `Increased: encrypted DNS through ${host || "your chosen resolver"}, falling back to your system's DNS if it fails.`;
    case 3:
      return `Maximum: encrypted DNS through ${host || "your chosen resolver"}, never falling back; sites will not load if it is down.`;
    case 5:
      return "Off: your system's DNS.";
    default:
      return "Default: your system's DNS, which your network provider can see.";
  }
}
Preferences.addSetting({
  id: "veilrynDoH",
  getControlConfig: config => ({ ...config, l10nArgs: { state: dohState() } }),
  onUserClick: () =>
    Services.wm.getMostRecentWindow("navigator:browser")?.openTrustedLinkIn("about:preferences#privacy", "tab"),
});
// Refuse NTLM and Kerberos ("Negotiate") sign-in challenges. Always on in Tor mode.
Preferences.addSetting({ id: "veilrynBlockNtlm", pref: "network.auth.veilryn.block_ntlm_negotiate" });

// WebRTC: which network addresses calls may use. Firefox already hides local
// IPs behind mDNS names; "enhanced" keeps calls on the default route (no VPN
// bypass), "strict" also drops local candidates and stays on a proxy if set.
const WEBRTC_PREFS = {
  standard: { default_address_only: false, no_host: false, proxy_only_if_behind_proxy: false },
  enhanced: { default_address_only: true, no_host: false, proxy_only_if_behind_proxy: false },
  strict: { default_address_only: true, no_host: true, proxy_only_if_behind_proxy: true },
};
const icePref = name => `media.peerconnection.ice.${name}`;
Preferences.addSetting({
  id: "veilrynWebRTC",
  pref: icePref("default_address_only"),
  get() {
    let level = Object.keys(WEBRTC_PREFS).find(l =>
      Object.entries(WEBRTC_PREFS[l]).every(([n, v]) => Services.prefs.getBoolPref(icePref(n), false) == v));
    return level || "custom";
  },
  set(level) {
    for (let [n, v] of Object.entries(WEBRTC_PREFS[level] || {})) {
      Services.prefs.setBoolPref(icePref(n), v);
    }
    return Services.prefs.getBoolPref(icePref("default_address_only"));
  },
});

// Referrers sent to other sites. Firefox's default already sends only the
// origin cross-site (strict-origin-when-cross-origin), and Veilryn stops sites
// from relaxing that. XOriginTrimmingPolicy 2 enforces origin-only; XOriginPolicy 1
// sends nothing to other sites (some logins and payments break).
const REFERRER = {
  standard: { "network.http.referer.XOriginTrimmingPolicy": 0, "network.http.referer.XOriginPolicy": 0 },
  trim: { "network.http.referer.XOriginTrimmingPolicy": 2, "network.http.referer.XOriginPolicy": 0 },
  strict: { "network.http.referer.XOriginTrimmingPolicy": 2, "network.http.referer.XOriginPolicy": 1 },
};
Preferences.addSetting({
  id: "veilrynReferrer",
  pref: "network.http.referer.XOriginPolicy",
  get() {
    let level = Object.keys(REFERRER).find(l =>
      Object.entries(REFERRER[l]).every(([p, v]) => Services.prefs.getIntPref(p, 0) == v));
    return level || "custom";
  },
  set(level) {
    for (let [p, v] of Object.entries(REFERRER[level] || {})) {
      Services.prefs.setIntPref(p, v);
    }
    return Services.prefs.getIntPref("network.http.referer.XOriginPolicy", 0);
  },
});

// The privacy panel's Rust core parses and validates these JSON prefs, so the
// panel and this page always agree on defaults.
const { VeilrynPrivacy } = ChromeUtils.importESModule("resource:///modules/VeilrynPrivacy.sys.mjs");

// --- Privacy profile -------------------------------------------------------------
// Balanced / Strict / the user's saved presets. Which one is active is detected
// from the real prefs (privacy/core/src/profiles.rs), never stored, so it can't
// claim a profile that isn't in effect. Switching lists every change first.
const PROFILE_CUSTOM = "veilryn.profiles.custom";
const profileList = () =>
  VeilrynPrivacy.core("profilesList", { custom: Services.prefs.getStringPref(PROFILE_CUSTOM, "[]") });

function profileCurrent(table) {
  let current = {};
  for (let { pref, kind } of table) {
    try {
      current[pref] = kind == "bool" ? Services.prefs.getBoolPref(pref)
        : kind == "int" ? Services.prefs.getIntPref(pref)
        : Services.prefs.getStringPref(pref);
    } catch (e) {} // no value: never matches a profile
  }
  return current;
}

function profileDetect() {
  let { prefs } = profileList();
  return VeilrynPrivacy.core("profileDetect", {
    current: profileCurrent(prefs),
    custom: Services.prefs.getStringPref(PROFILE_CUSTOM, "[]"),
  });
}

const showValue = v => (v === true ? "on" : v === false ? "off" : v === null ? "not set" : String(v));

/** Sets each pref; a value equal to Veilryn's default resets the pref instead,
 *  so future default changes still reach it. */
function applyPrefs(changes) {
  let defaults = Services.prefs.getDefaultBranch("");
  for (let { pref, to } of changes) {
    let isDefault = false;
    try {
      let d = typeof to == "boolean" ? defaults.getBoolPref(pref)
        : typeof to == "number" ? defaults.getIntPref(pref) : defaults.getStringPref(pref);
      isDefault = d === to;
    } catch (e) {}
    if (isDefault) {
      Services.prefs.clearUserPref(pref);
    } else if (typeof to == "boolean") {
      Services.prefs.setBoolPref(pref, to);
    } else if (typeof to == "number") {
      Services.prefs.setIntPref(pref, to);
    } else {
      Services.prefs.setStringPref(pref, to);
    }
  }
}

Preferences.addSetting({
  id: "veilrynProfile",
  setup(emitChange) {
    let prefs = [...profileList().prefs.map(p => p.pref), PROFILE_CUSTOM];
    for (let p of prefs) {
      Services.prefs.addObserver(p, emitChange);
    }
    return () => prefs.forEach(p => Services.prefs.removeObserver(p, emitChange));
  },
  get: () => profileDetect(),
  set(id, deps, setting) {
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    let list = profileList();
    let custom = Services.prefs.getStringPref(PROFILE_CUSTOM, "[]");
    let diff = VeilrynPrivacy.core("profileDiff", { current: profileCurrent(list.prefs), id, custom });
    let label = list.profiles.find(p => p.id == id)?.label || id;
    if (diff.changes.length) {
      let lines = diff.changes.map(c => `• ${c.label}: ${showValue(c.from)} → ${showValue(c.to)}`).join("\n");
      let text = `Switching to "${label}" changes:\n\n${lines}${diff.warning ? `\n\n${diff.warning}` : ""}\n\nYour site exceptions stay as they are.`;
      let ps = Services.prompt;
      let choice = ps.confirmEx(win, "Change privacy profile", text,
        ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING + ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL,
        "Apply", null, null, null, {});
      if (choice == 0) {
        applyPrefs(diff.changes);
      } else {
        // Cancelled: nothing changed, so the control wouldn't re-render; put the
        // selector back to the profile that's really in effect.
        let select = document.getElementById("veilrynProfile");
        if (select) {
          select.value = profileDetect();
        }
      }
    }
    setting.onChange(); // show the real result
  },
  getControlConfig(config) {
    let current = profileDetect();
    let options = profileList().profiles.map(p => p.builtin
      ? { value: p.id, l10nId: `veilryn-profile-${p.id}` }
      : { value: p.id, l10nId: "veilryn-profile-preset", l10nArgs: { name: p.label } });
    if (current == "custom") {
      options.push({ value: "custom", l10nId: "veilryn-profile-unsaved", disabled: true });
    }
    return { ...config, options };
  },
});

Preferences.addSetting({
  id: "veilrynProfileSave",
  onUserClick() {
    // Window-modal, like the profile switch: a prompt parented to the Settings
    // page itself closes without returning the typed name.
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    let name = { value: "" };
    if (!Services.prompt.prompt(win, "Save privacy preset", "Name for a preset with your current privacy settings:", name, null, { value: false })) {
      return;
    }
    try {
      let list = profileList();
      let text = VeilrynPrivacy.core("profileSave", {
        custom: Services.prefs.getStringPref(PROFILE_CUSTOM, "[]"),
        name: name.value,
        current: profileCurrent(list.prefs),
      });
      Services.prefs.setStringPref(PROFILE_CUSTOM, text);
    } catch (e) {
      Services.prompt.alert(win, "Save privacy preset", String(e.message).replace(/^privacy core: /, ""));
    }
  },
});

Preferences.addSetting({
  id: "veilrynProfileDelete",
  deps: ["veilrynProfile"],
  visible: deps => String(deps.veilrynProfile.value).startsWith("custom:"),
  onUserClick(event, deps) {
    let name = String(deps.veilrynProfile.value).slice("custom:".length);
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    if (Services.prompt.confirm(win, "Delete privacy preset", `Delete the preset "${name}"? Your current settings stay as they are.`)) {
      Services.prefs.setStringPref(PROFILE_CUSTOM, VeilrynPrivacy.core("profileDelete", {
        custom: Services.prefs.getStringPref(PROFILE_CUSTOM, "[]"),
        name,
      }));
    }
  },
});

// --- Website Cleanup defaults ---------------------------------------------------
for (let id of ["cookies", "storage", "history", "cache", "permissions"]) {
  Preferences.addSetting({
    id: `veilrynCleanup-${id}`,
    pref: "veilryn.cleanup.defaults",
    get(json) {
      return VeilrynPrivacy.core("cleanupDefaults", { saved: String(json ?? "") })[id];
    },
    set(on) {
      let d = VeilrynPrivacy.core("cleanupDefaults", { saved: Services.prefs.getStringPref("veilryn.cleanup.defaults", "") });
      d[id] = on;
      delete d.logins; // never pre-selected
      return JSON.stringify(d);
    },
  });
}
Preferences.addSetting({ id: "veilrynCleanupScope", pref: "veilryn.cleanup.scope" });

// --- Cookie and Consent Management ----------------------------------------------
Preferences.addSetting({ id: "veilrynConsentEnabled", pref: "veilryn.consent.enabled" });
Preferences.addSetting({
  id: "veilrynConsentStatus",
  pref: "veilryn.consent.showStatus",
  deps: ["veilrynConsentEnabled"],
  disabled: deps => !deps.veilrynConsentEnabled.value,
});
for (let id of ["functional", "analytics", "advertising", "personalization", "social"]) {
  Preferences.addSetting({
    id: `veilrynConsent-${id}`,
    pref: "veilryn.consent.categories",
    deps: ["veilrynConsentEnabled"],
    get(json) {
      let saved = {};
      try {
        saved = JSON.parse(json || "{}");
      } catch (e) {}
      return VeilrynPrivacy.core("consentCategories", { categories: saved })[id];
    },
    set(on) {
      VeilrynPrivacy.setConsentCategory(id, on);
      return Services.prefs.getStringPref("veilryn.consent.categories", "{}");
    },
    disabled: deps => !deps.veilrynConsentEnabled.value,
  });
}

// --- Look ---------------------------------------------------------------------
// Palettes come from the Customization Studio engine (privacy/modules/VeilrynStudio.sys.mjs), which applies them.
const { PALETTES } = ChromeUtils.importESModule("resource:///modules/VeilrynStudio.sys.mjs");
Preferences.addSetting({ id: "veilrynPalette", pref: "veilryn.studio.palette" });
Preferences.addSetting({
  id: "veilrynAccent",
  pref: "veilryn.accent",
  deps: ["veilrynPalette"],
  disabled: deps => deps.veilrynPalette.value != "veilryn",
});
Preferences.addSetting({ id: "veilrynCompact", pref: "veilryn.density.compact" });
Preferences.addSetting({ id: "veilrynSquareTabs", pref: "veilryn.tabs.square" });
Preferences.addSetting({ id: "veilrynFont", pref: "veilryn.font.chakra" });

// --- Fingerprinting -----------------------------------------------------------
// The real privacy.resistFingerprinting. Firefox's fingerprinting protection
// (privacy.fingerprintingProtection, with Veilryn's overrides) stays on
// underneath, so turning this off still leaves that protection active.
Preferences.addSetting({
  id: "veilrynFingerprinting",
  pref: "privacy.resistFingerprinting",
  set(enabled) {
    // Keep private windows in step with normal ones.
    Services.prefs.setBoolPref("privacy.resistFingerprinting.pbmode", enabled);
    return enabled;
  },
});

// RFP's canvas image blocking: images read back from a canvas become random
// data until a site is allowed (Veilryn's Gecko patch makes this its own
// switch; nsRFPService::HandleExceptionalRFPTargets). On by default (full RFP
// canvas protection); turning it off stops uploads resized through a canvas
// from being scrambled, while readouts keep pixel noise.
Preferences.addSetting({
  id: "veilrynBlockCanvasExtraction",
  pref: "privacy.resistFingerprinting.veilryn.blockCanvasExtraction",
  deps: ["veilrynFingerprinting"],
  disabled: deps => !deps.veilrynFingerprinting.value,
});

// Checked = websites are told "light mode" whatever the system uses (the
// CSSPrefersColorScheme protection), the default. Letting sites see dark
// mode is expressed in the overrides list as "-CSSPrefersColorScheme". It
// applies with or without RFP (Veilryn's Gecko patch makes RFP follow it).
Preferences.addSetting({
  id: "veilrynHideDarkMode",
  pref: FPP_OVERRIDES,
  get(overrides) {
    return !String(overrides ?? "").split(",").includes(DARK_MODE_TARGET);
  },
  set(hide) {
    let parts = Services.prefs
      .getStringPref(FPP_OVERRIDES, "")
      .split(",")
      .filter(p => p && p != DARK_MODE_TARGET);
    if (!hide) {
      parts.push(DARK_MODE_TARGET);
    }
    return parts.join(",");
  },
});

Preferences.addSetting({
  id: "veilrynLetterboxing",
  pref: "privacy.resistFingerprinting.letterboxing",
});
// Checked = sites may use the API (Veilryn's default is off: both expose hardware details).
Preferences.addSetting({ id: "veilrynWebGPU", pref: "dom.webgpu.enabled" });
Preferences.addSetting({ id: "veilrynWebMIDI", pref: "dom.webmidi.enabled" });

// --- Extensions and plugins (Settings > Extensions, Settings > Plugins) --------------
// One list per type, built from the add-on manager. Veilryn has no about:addons: this is the only place to manage
// them. Extensions: search addons.mozilla.org, enable, disable, private windows, options, remove. Plugins (the
// media components Firefox installs): enable and disable only.
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
const PRIVATE_BROWSING_PERMS = { permissions: ["internal:privateBrowsingAllowed"], origins: [] };
// Built here, not from extensions.getAddons.search.browseURL: that one sends the real OS and version.
const AMO_SEARCH = "https://addons.mozilla.org/firefox/search/?q=";

class VeilrynAddonList extends HTMLElement {
  connectedCallback() {
    this.type = this.getAttribute("type") || "extension";
    this.turn = 0;
    this.list = document.createElement("div");
    this.replaceChildren();
    if (this.type == "extension") {
      this.append(this.searchForm());
    }
    this.append(this.list);
    // Installs from addons.mozilla.org and changes made elsewhere show up without reopening Settings.
    this.listener = {};
    for (let event of ["onInstalled", "onUninstalled", "onEnabled", "onDisabled"]) {
      this.listener[event] = () => this.refresh();
    }
    AddonManager.addAddonListener(this.listener);
    this.refresh();
  }

  disconnectedCallback() {
    AddonManager.removeAddonListener(this.listener);
  }

  // Nothing is sent while typing: the store opens in a new tab only when the search is submitted.
  searchForm() {
    let form = document.createElement("form");
    form.className = "veilryn-addon-search";
    let input = document.createElement("input");
    input.type = "search";
    input.required = true;
    input.maxLength = 200;
    input.setAttribute("data-l10n-id", "veilryn-addon-search");
    let submit = document.createElement("moz-button");
    submit.setAttribute("type", "primary");
    submit.setAttribute("data-l10n-id", "veilryn-addon-search-button");
    submit.addEventListener("click", () => form.requestSubmit());
    form.addEventListener("submit", event => {
      event.preventDefault();
      let terms = input.value.trim();
      if (terms) {
        window.browsingContext.topChromeWindow.openWebLinkIn(AMO_SEARCH + encodeURIComponent(terms), "tab");
      }
    });
    form.append(input, submit);
    return form;
  }

  async refresh() {
    // Only the newest refresh draws: events can arrive while an older one is still reading.
    let turn = ++this.turn;
    let addons = await AddonManager.getAddonsByTypes([this.type]);
    if (this.type == "extension") {
      addons = addons.filter(a => !a.isSystem);
    }
    addons.sort((a, b) => a.name.localeCompare(b.name));
    let rows = await Promise.all(addons.map(addon => this.row(addon)));
    if (turn != this.turn) {
      return;
    }
    if (!rows.length) {
      let empty = document.createElement("span");
      empty.setAttribute("data-l10n-id", this.type == "plugin" ? "veilryn-plugins-empty" : "veilryn-extensions-empty");
      rows.push(empty);
    }
    this.list.replaceChildren(...rows);
  }

  async row(addon) {
    let row = document.createElement("div");
    row.className = "veilryn-addon";
    row.dataset.active = addon.isActive ? "true" : "false";
    // The icon, or a plain placeholder frame when the add-on has none (only then is the frame visible).
    let icon;
    if (addon.iconURL) {
      icon = document.createElement("img");
      icon.src = addon.iconURL;
      icon.alt = "";
    } else {
      icon = document.createElement("span");
      icon.className = "veilryn-addon-placeholder";
    }
    icon.classList.add("veilryn-addon-icon");

    let text = document.createElement("div");
    text.className = "veilryn-addon-text";
    let title = document.createElement("h3");
    title.textContent = addon.name;
    let version = document.createElement("span");
    version.className = "veilryn-addon-version";
    version.textContent = addon.version;
    let state = document.createElement("span");
    state.className = "veilryn-addon-state";
    state.setAttribute("data-l10n-id", addon.isActive ? "veilryn-addon-state-active" : "veilryn-addon-state-off");
    title.append(" ", version, " ", state);
    text.append(title);
    if (addon.description) {
      let desc = document.createElement("p");
      desc.textContent = addon.description;
      text.append(desc);
    }
    if (this.type == "extension" && addon.permissions & AddonManager.PERM_CAN_CHANGE_PRIVATEBROWSING_ACCESS) {
      text.append(await this.privateToggle(addon));
    }

    let actions = document.createElement("div");
    actions.className = "veilryn-addon-actions";
    actions.append(this.button(addon.isActive ? "veilryn-addon-disable" : "veilryn-addon-enable", async () => {
      if (addon.isActive) {
        await addon.disable();
      } else {
        await addon.enable();
      }
    }));
    if (addon.optionsURL) {
      actions.append(this.button("veilryn-addon-options", () => {
        window.browsingContext.topChromeWindow.switchToTabHavingURI(addon.optionsURL, true, {
          triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
        });
      }));
    }
    if (this.type == "extension" && addon.permissions & AddonManager.PERM_CAN_UNINSTALL) {
      actions.append(this.button("veilryn-addon-remove", async () => {
        let text = await document.l10n.formatValue("veilryn-addon-remove-confirm", { name: addon.name });
        let title = await document.l10n.formatValue("veilryn-addon-remove");
        if (Services.prompt.confirm(window, title, text)) {
          await addon.uninstall();
        }
      }));
    }
    row.append(icon, text, actions);
    return row;
  }

  // The same permission the install prompt's "Allow in private windows" sets. An active extension is reloaded so
  // the change takes effect, as Firefox's own add-ons page does.
  async privateToggle(addon) {
    let box = document.createElement("moz-checkbox");
    box.setAttribute("data-l10n-id", "veilryn-addon-private");
    let perms = await ExtensionPermissions.get(addon.id);
    box.checked = perms.permissions.includes(PRIVATE_BROWSING_PERMS.permissions[0]);
    box.addEventListener("change", async () => {
      try {
        let extension = WebExtensionPolicy.getByID(addon.id)?.extension;
        if (box.checked) {
          await ExtensionPermissions.add(addon.id, PRIVATE_BROWSING_PERMS, extension);
        } else {
          await ExtensionPermissions.remove(addon.id, PRIVATE_BROWSING_PERMS, extension);
        }
        if (addon.isActive) {
          await addon.reload();
        }
      } catch (e) {
        console.error(e);
      }
      this.refresh();
    });
    return box;
  }

  button(l10nId, onClick) {
    let b = document.createElement("moz-button");
    b.setAttribute("data-l10n-id", l10nId);
    b.addEventListener("click", () => Promise.resolve().then(onClick).catch(console.error));
    return b;
  }
}
Preferences.addSetting({ id: "veilrynExtensionList" });
Preferences.addSetting({ id: "veilrynPluginList" });
if (!customElements.get("veilryn-addon-list")) {
  customElements.define("veilryn-addon-list", VeilrynAddonList);
}

// --- Developer ----------------------------------------------------------------
Preferences.addSetting({ id: "veilrynBrowserToolbox", pref: "devtools.chrome.enabled" });

// --- Updates ------------------------------------------------------------------
// The opt-in check for signed releases (VeilrynUpdates.sys.mjs); nothing installs without the user's click.
const { VeilrynUpdates } = ChromeUtils.importESModule("resource:///modules/VeilrynUpdates.sys.mjs");
Preferences.addSetting({
  id: "veilrynUpdateCheck",
  pref: "veilryn.update.check",
  getControlConfig: config => ({ ...config, l10nArgs: { version: VeilrynUpdates.version } }),
});
Preferences.addSetting({
  id: "veilrynUpdateCheckNow",
  async onUserClick() {
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    let message;
    try {
      let r = await VeilrynUpdates.check();
      message = r.newer
        ? `Veilryn ${r.version} is available. Use the bar at the top of the browser window.`
        : `You have the latest version (${VeilrynUpdates.version}).`;
    } catch (e) {
      message = String(e.message).replace(/^privacy core: /, "");
    }
    Services.prompt.alert(win, "Veilryn updates", message);
  },
});

// --- Links --------------------------------------------------------------------
Preferences.addSetting({ id: "veilrynLinks" });
Preferences.addSetting({ id: "veilrynAboutConfig" });
Preferences.addSetting({
  id: "veilrynProfileFolder",
  onUserClick: () => Services.dirsvc.get("ProfD", Ci.nsIFile).reveal(),
});

// Accessibility (Settings > Veilryn). Reduce motion is Firefox's own switch: Veilryn's animations stop, and
// websites that check prefers-reduced-motion see it too.
Preferences.addSetting({
  id: "veilrynReduceMotion",
  pref: "ui.prefersReducedMotion",
  get: value => value == 1,
  set: on => (on ? 1 : 0),
});
// Smallest text size a page may use, for Western scripts. 0 lets sites choose.
Preferences.addSetting({
  id: "veilrynMinFont",
  pref: "font.minimum-size.x-western",
  get: size => String(size),
  set: size => Number(size),
});
// Entries that open Firefox's own Accessibility and Languages panes.
Preferences.addSetting({ id: "veilrynAccessibilityEntry" });
Preferences.addSetting({ id: "veilrynLanguagesEntry" });

// Opens about:studio (studio/).
Preferences.addSetting({
  id: "veilrynOpenStudio",
  onUserClick: () => window.openTrustedLinkIn("about:studio", "tab"),
});

SettingGroupManager.registerGroups({
  veilrynLook: {
    l10nId: "veilryn-look-group",
    headingLevel: 2,
    items: [
      {
        id: "veilrynPalette",
        l10nId: "veilryn-palette",
        control: "moz-select",
        options: Object.keys(PALETTES).map(value => ({ value, l10nId: `veilryn-palette-${value}` })),
      },
      {
        id: "veilrynAccent",
        l10nId: "veilryn-accent",
        control: "moz-select",
        options: ["silver", "crimson", "cyan", "violet", "amber", "white"].map(
          value => ({ value, l10nId: `veilryn-accent-${value}` })
        ),
      },
      { id: "veilrynCompact", l10nId: "veilryn-compact" },
      { id: "veilrynSquareTabs", l10nId: "veilryn-square-tabs" },
      { id: "veilrynFont", l10nId: "veilryn-font" },
      { id: "veilrynOpenStudio", l10nId: "veilryn-open-studio", control: "moz-box-button" },
    ],
  },
  veilrynAccessibility: {
    l10nId: "veilryn-accessibility-group",
    headingLevel: 2,
    items: [
      { id: "veilrynReduceMotion", l10nId: "veilryn-reduce-motion" },
      {
        id: "veilrynMinFont",
        l10nId: "veilryn-min-font",
        control: "moz-select",
        options: ["0", "12", "14", "16", "18"].map(value => ({ value, l10nId: `veilryn-min-font-${value}` })),
      },
      { id: "veilrynAccessibilityEntry", control: "moz-box-button", l10nId: "veilryn-accessibility-more", loadPane: "accessibility" },
    ],
  },
  veilrynLanguages: {
    l10nId: "veilryn-languages-group",
    headingLevel: 2,
    items: [
      { id: "veilrynLanguagesEntry", control: "moz-box-button", l10nId: "veilryn-languages-manage", loadPane: "languages" },
    ],
  },
  veilrynSecurityGroup: {
    l10nId: "veilryn-security-group",
    headingLevel: 2,
    items: [
      {
        id: "veilrynSecurityLevel",
        l10nId: "veilryn-security-level",
        control: "moz-select",
        options: ["balanced", "strict", "maximum", "custom"].map(value => ({ value, l10nId: `veilryn-security-${value}` })),
      },
    ],
  },
  veilrynFingerprintingGroup: {
    l10nId: "veilryn-fingerprinting-group",
    headingLevel: 2,
    items: [
      {
        id: "veilrynFingerprinting",
        l10nId: "veilryn-fingerprinting",
        items: [
          { id: "veilrynHideDarkMode", l10nId: "veilryn-hide-dark-mode" },
          { id: "veilrynBlockCanvasExtraction", l10nId: "veilryn-block-canvas-extraction" },
        ],
      },
      { id: "veilrynLetterboxing", l10nId: "veilryn-letterboxing" },
      { id: "veilrynWebGPU", l10nId: "veilryn-webgpu" },
      { id: "veilrynWebMIDI", l10nId: "veilryn-webmidi" },
    ],
  },
  veilrynProfileGroup: {
    l10nId: "veilryn-profile-group",
    headingLevel: 2,
    items: [
      { id: "veilrynProfile", l10nId: "veilryn-profile", control: "moz-select", options: [] },
      { id: "veilrynProfileSave", l10nId: "veilryn-profile-save", control: "moz-button" },
      { id: "veilrynProfileDelete", l10nId: "veilryn-profile-delete", control: "moz-button" },
    ],
  },
  veilrynNetworkGroup: {
    l10nId: "veilryn-network-group",
    headingLevel: 2,
    items: [
      { id: "veilrynBounceTracking", l10nId: "veilryn-bounce-tracking" },
      { id: "veilrynDoH", l10nId: "veilryn-doh", control: "moz-box-button" },
      { id: "veilrynSpeculative", l10nId: "veilryn-speculative" },
      { id: "veilrynRemoteSettings", l10nId: "veilryn-remote-settings" },
      { id: "veilrynBlockNtlm", l10nId: "veilryn-block-ntlm" },
      {
        id: "veilrynWebRTC",
        l10nId: "veilryn-webrtc",
        control: "moz-select",
        options: ["standard", "enhanced", "strict", "custom"].map(value => ({ value, l10nId: `veilryn-webrtc-${value}` })),
      },
      {
        id: "veilrynReferrer",
        l10nId: "veilryn-referrer",
        control: "moz-select",
        options: ["standard", "trim", "strict", "custom"].map(value => ({ value, l10nId: `veilryn-referrer-${value}` })),
      },
    ],
  },
  veilrynCleanupGroup: {
    l10nId: "veilryn-cleanup-group",
    headingLevel: 2,
    items: [
      { id: "veilrynClearOnExit", l10nId: "veilryn-clear-on-exit" },
      ...["cookies", "storage", "history", "cache", "permissions"].map(id => ({
        id: `veilrynCleanup-${id}`,
        l10nId: `veilryn-cleanup-${id}`,
      })),
      {
        id: "veilrynCleanupScope",
        l10nId: "veilryn-cleanup-scope",
        control: "moz-select",
        options: [
          { value: "site", l10nId: "veilryn-cleanup-scope-site" },
          { value: "origin", l10nId: "veilryn-cleanup-scope-origin" },
        ],
      },
    ],
  },
  veilrynConsentGroup: {
    l10nId: "veilryn-consent-group",
    headingLevel: 2,
    items: [
      {
        id: "veilrynConsentEnabled",
        l10nId: "veilryn-consent-enabled",
        items: [
          { id: "veilrynConsentStatus", l10nId: "veilryn-consent-status" },
          ...["functional", "analytics", "advertising", "personalization", "social"].map(id => ({
            id: `veilrynConsent-${id}`,
            l10nId: `veilryn-consent-${id}`,
          })),
        ],
      },
    ],
  },
  veilrynUpdatesGroup: {
    // Linux packages (AUR) update through the package manager; no Linux release is published for this check.
    // macOS: no signed macOS release or dmg installer yet (VeilrynUpdatePlatform installers.mac is a stub).
    hidden: Services.appinfo.OS === "Linux" || Services.appinfo.OS === "Darwin",
    l10nId: "veilryn-updates-group",
    headingLevel: 2,
    items: [
      { id: "veilrynUpdateCheck", l10nId: "veilryn-update-check" },
      { id: "veilrynUpdateCheckNow", l10nId: "veilryn-update-check-now", control: "moz-button" },
    ],
  },
  veilrynExtensionsGroup: {
    l10nId: "veilryn-extensions-group",
    headingLevel: 2,
    items: [{ id: "veilrynExtensionList", control: "veilryn-addon-list", controlAttrs: { type: "extension" } }],
  },
  veilrynPluginsGroup: {
    l10nId: "veilryn-plugins-group",
    headingLevel: 2,
    items: [{ id: "veilrynPluginList", control: "veilryn-addon-list", controlAttrs: { type: "plugin" } }],
  },
  veilrynDeveloper: {
    l10nId: "veilryn-developer-group",
    headingLevel: 2,
    items: [{ id: "veilrynBrowserToolbox", l10nId: "veilryn-browser-toolbox" }],
  },
  veilrynLinksGroup: {
    l10nId: "veilryn-links-group",
    headingLevel: 2,
    items: [
      {
        id: "veilrynLinks",
        control: "moz-box-group",
        items: [
          {
            id: "veilrynAboutConfig",
            l10nId: "veilryn-about-config",
            control: "moz-box-link",
            controlAttrs: { href: "about:config" },
          },
          {
            id: "veilrynProfileFolder",
            l10nId: "veilryn-profile-folder",
            control: "moz-box-button",
          },
        ],
      },
    ],
  },
});
