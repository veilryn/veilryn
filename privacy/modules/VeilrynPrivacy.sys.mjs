/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn Privacy: the browser-side hub for the privacy panel.
 *
 * Runs in the parent process with chrome privileges. It registers the
 * address-bar button, gathers facts from Firefox, asks the Rust core
 * (VeilrynPrivacyCore.sys.mjs, built from privacy/core in the Veilryn repo) for every decision,
 * and carries the answers out with Firefox's own APIs. Nothing here is
 * reachable from web pages or extension content scripts: the panel is
 * browser chrome, and its only input is clicks inside that chrome.
 *
 * Panel state shape (consumed by VeilrynPanel.sys.mjs):
 *   site:        { label, origin, isWeb }
 *   ublock:      { installed, active, version }
 *   dashboard:   { firefox: {trackers, social, fingerprinters, cryptominers,
 *                            email, cookies, bounce, total},
 *                  ublock: { kind: exact|atLeast|unavailable, value, text },
 *                  protection: full|partial|off, etpApplies }
 *   presets:     [{ id, label, description, warning }]
 *   preset:      { current, pendingRestarts, writable, error, confirming }
 *   permissions: { supported, items: [{ id, label, state, isSet, scopeLabel,
 *                                       states: [{ value, label }] }] }
 *   permissions: ... custom (switch on), savedOff (choices switched off)
 *   darkMode:    { supported, host, enabled, source, automatic, theme }
 *   cleaner:     { enabled, last: { removed: [names] } | null }
 *   permissionsOpen: boolean (UI only)
 *
 * Preferences:
 *   veilryn.ublock.pendingRestarts  int   restarts left before a preset change
 *                                         is active in uBO (Firefox reads policies
 *                                         at startup, uBO caches them once more)
 *   veilryn.darkmode.automatic      bool  follow the Windows colour scheme
 *   veilryn.darkmode.enabledFor     JSON  hosts switched on by hand
 *   veilryn.darkmode.disabledFor    JSON  hosts switched off by hand
 *   veilryn.darkmode.{brightness,contrast,grayscale,sepia}  int
 *   veilryn.permissions.saved       JSON  site choices while Custom Permissions is off
 *   veilryn.urlclean.enabled        bool  Clear Tracking Parameters
 *
 * See docs/privacy-panel-plan.md.
 */

const { AppConstants } = ChromeUtils.importESModule(
  "resource://gre/modules/AppConstants.sys.mjs"
);

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  ContentBlockingAllowList:
    "moz-src:///toolkit/components/antitracking/ContentBlockingAllowList.sys.mjs",
  CustomizableUI:
    "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  ExtensionParent: "resource://gre/modules/ExtensionParent.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  VeilrynMediaPlugins: "resource:///modules/VeilrynMediaPlugins.sys.mjs",
  VeilrynUpdates: "resource:///modules/VeilrynUpdates.sys.mjs",
  ShortcutUtils: "resource://gre/modules/ShortcutUtils.sys.mjs",
  SitePermissions: "resource:///modules/SitePermissions.sys.mjs",
  VeilrynPanel: "resource:///modules/VeilrynPanel.sys.mjs",
});

const BUTTON_ID = "veilryn-privacy-button";
const VIEW_ID = "veilryn-privacy-view";
const PANEL_CSS = "chrome://browser/content/veilryn/panel.css";
const UBLOCK_ID = "uBlock0@raymondhill.net";
// Veilryn's own add-ons ship inside the app but are NOT installed until the user opts in
// (gen_built_in_addons.py leaves them out of the auto-install list, patch 0016).
const OPTIONAL_ADDONS = {
  darkmode: { id: "dark-mode@veilryn", url: "resource://builtin-addons/veilryn-dark-mode/" },
  consent: { id: "consent@veilryn", url: "resource://builtin-addons/veilryn-consent/" },
};
const PREF_PENDING_RESTARTS = "veilryn.ublock.pendingRestarts";

const PREF_DARK_AUTOMATIC = "veilryn.darkmode.automatic";
const PREF_DARK_ENABLED_FOR = "veilryn.darkmode.enabledFor";
const PREF_DARK_DISABLED_FOR = "veilryn.darkmode.disabledFor";
const DARK_THEME_KEYS = ["brightness", "contrast", "grayscale", "sepia"];
const DARK_THEME_DEFAULTS = { brightness: 100, contrast: 100, grayscale: 0, sepia: 0 };
const PREF_PERMISSIONS_SAVED = "veilryn.permissions.saved";
const PREF_URLCLEAN_ENABLED = "veilryn.urlclean.enabled";

const PREF_FPP_GRANULAR = "privacy.fingerprintingProtection.granularOverrides";
const PREF_CLEANUP_DEFAULTS = "veilryn.cleanup.defaults";
const PREF_CLEANUP_SCOPE = "veilryn.cleanup.scope";
const PREF_CONSENT_ENABLED = "veilryn.consent.enabled";
const PREF_CONSENT_STATUS = "veilryn.consent.showStatus";
const PREF_CONSENT_CATEGORIES = "veilryn.consent.categories";
const PREF_CONSENT_SITES = "veilryn.consent.sites";
// Consent engine states, ranked: the panel shows a tab's most significant one.
const CONSENT_RANK = { searching: 0, off: 0, "site-off": 0, none: 1, handled: 2, needs: 3, error: 4 };

const PREF_OPEN_PANEL_SHORTCUT = "veilryn.shortcuts.openPanel";
const KEYSET_ID = "veilryn-privacy-keyset";

// uBO's own commands (its manifest), run the same way a keyboard shortcut is.
const UBLOCK_COMMANDS = new Set([
  "launch-element-picker",
  "launch-element-zapper",
  "launch-logger",
  "open-dashboard",
]);

// Actions the shortcut editor manages. uBO actions are uBO's own commands
// (saved with Firefox's ExtensionShortcuts); the panel
// shortcut is Veilryn's own key. uBO has no command for its per-site switch,
// so that shortcut opens uBO's popup (its "_execute_browser_action").
const SHORTCUT_ACTIONS = [
  { id: "picker", label: "Element Picker", command: "launch-element-picker" },
  { id: "zapper", label: "Element Zapper", command: "launch-element-zapper" },
  { id: "panel", label: "Open Privacy Dashboard", pref: PREF_OPEN_PANEL_SHORTCUT },
  { id: "siteswitch", label: "uBlock site switch (opens uBlock's popup)", command: "_execute_browser_action" },
  { id: "logger", label: "Request Logger", command: "launch-logger" },
];

// Permissions Firefox keeps internally rather than as user-facing choices.
const HIDDEN_PERMISSIONS = new Set(["storage-access", "3rdPartyStorage", "3rdPartyFrameStorage"]);

export const VeilrynPrivacy = {
  _initialized: false,
  // Per-window UI state that isn't browser state.
  _ui: new WeakMap(),

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    // A preset change needs two restarts; this startup is one of them.
    let pending = Services.prefs.getIntPref(PREF_PENDING_RESTARTS, 0);
    if (pending > 0) {
      Services.prefs.setIntPref(PREF_PENDING_RESTARTS, pending - 1);
    }
    // The button lives at the end of the address bar (like Brave's shield), so
    // it isn't a CustomizableUI widget; every new window gets it before showing.
    Services.obs.addObserver(win => this._prepareWindow(win.document), "browser-window-before-show");
    // Clear Tracking Parameters: top-level page loads, before they leave.
    Services.obs.addObserver(this, "http-on-modify-request");
    // Dark mode settings, and the system colour scheme for Automatic Dark Mode.
    Services.prefs.addObserver("veilryn.darkmode.", this);
    Services.obs.addObserver(this, "look-and-feel-changed");
    // Private windows' choices live in memory; the last one closing ends them.
    Services.obs.addObserver(this, "last-pb-context-exited");
    // DRM / OpenH264: asked for per site instead of downloaded automatically.
    lazy.VeilrynMediaPlugins.init();
    // Opt-in "newer Veilryn available" notice.
    lazy.VeilrynUpdates.init();
  },

  observe(subject, topic, data) {
    switch (topic) {
      case "http-on-modify-request":
        this._cleanRequest(subject);
        break;
      case "nsPref:changed":
        this._notifyDarkMode();
        break;
      case "last-pb-context-exited":
        this._darkPrivate = { enabledFor: [], disabledFor: [] };
        this._permsPrivate = "{}";
        this._consentPrivate = {};
        break;
      case "look-and-feel-changed":
        if (Services.prefs.getBoolPref(PREF_DARK_AUTOMATIC, false)) {
          this._notifyDarkMode();
        }
        break;
    }
  },

  /** Opens the panel anchored on the window's address-bar button. */
  openPanel(win, event) {
    let button = win.document.getElementById(BUTTON_ID);
    if (button) {
      win.PanelUI.showSubView(VIEW_ID, button, event);
    }
  },

  // --- Rust core ---------------------------------------------------------------
  // privacy/core (Rust) compiled to wasm32 and converted to plain JavaScript
  // by Binaryen's wasm2js: Firefox doesn't allow WebAssembly in the parent
  // process (nsContentSecurityUtils::IsEvalAllowed), and this keeps that
  // protection intact.

  /** Sends { op, ...args } to the Rust core; returns its result or throws. */
  core(op, args = {}) {
    // The generated module exports alloc/handle/... directly, so take its namespace.
    let e = (this._coreModule ??= ChromeUtils.importESModule(
      "resource:///modules/VeilrynPrivacyCore.sys.mjs"
    ));
    let input = new TextEncoder().encode(JSON.stringify({ op, ...args }));
    let ptr = e.alloc(input.length) >>> 0;
    new Uint8Array(e.memory.buffer, ptr, input.length).set(input);
    let outPtr = e.handle(ptr, input.length) >>> 0;
    let outLen = e.response_len() >>> 0;
    e.dealloc(ptr, input.length);
    let text = new TextDecoder().decode(new Uint8Array(e.memory.buffer, outPtr, outLen));
    e.dealloc(outPtr, outLen);
    let response = JSON.parse(text);
    if (!response.ok) {
      throw new Error(`privacy core: ${response.error}`);
    }
    return response.result;
  },

  // --- Panel ---------------------------------------------------------------------

  /** Once per browser window: stylesheet, address-bar button and the view. */
  _prepareWindow(doc) {
    if (doc.getElementById(VIEW_ID)) {
      return;
    }
    let win = doc.defaultView;
    win.windowUtils.loadSheetUsingURIString(PANEL_CSS, win.windowUtils.AUTHOR_SHEET);
    let view = lazy.VeilrynPanel.createView(doc, VIEW_ID);
    view.addEventListener("ViewShowing", event => {
      this._uiFor(win).view = "menu"; // every opening starts at the menu
      event.detail.addBlocker(this._showView(view));
    });
    view.addEventListener("click", event => this._onClick(event));
    view.addEventListener("change", event => this._onChange(event));
    view.addEventListener("keydown", event => this._onShortcutKey(event));

    let divider = doc.createXULElement("hbox");
    divider.id = "veilryn-privacy-divider";
    let button = doc.createXULElement("hbox");
    button.id = BUTTON_ID;
    button.className = "urlbar-page-action";
    button.setAttribute("role", "button");
    button.setAttribute("tooltiptext", "Veilryn Privacy");
    button.setAttribute("aria-label", "Veilryn Privacy");
    button.setAttribute("aria-haspopup", "dialog");
    let icon = doc.createXULElement("image");
    icon.className = "urlbar-icon";
    button.append(icon);
    // showSubView ignores non-left clicks and keys other than Enter/Space.
    button.addEventListener("mousedown", event => this.openPanel(win, event));
    button.addEventListener("keypress", event => this.openPanel(win, event));
    doc.getElementById("page-action-buttons").append(divider, button);

    this._installPanelKey(win);
  },

  _uiFor(win) {
    let ui = this._ui.get(win);
    if (!ui) {
      // customOrigins: sites whose Custom Permissions switch the user turned on
      // while they had no choices yet (so the switch stays on, ready to edit).
      ui = { side: null, confirming: null, presetError: null, shortcutErrors: {}, customOrigins: new Set(), confirmReset: false, error: null };
      this._ui.set(win, ui);
    }
    return ui;
  },

  async _showView(view, keepScroll = false) {
    let win = view.ownerDocument.defaultView;
    let ui = this._uiFor(win);
    let state = await this.getState(win);
    state.side = ui.side;
    state.permissionsOpen = ui.side == "permissions";
    state.preset.confirming = ui.confirming;
    state.preset.error = ui.presetError;
    state.confirmReset = ui.confirmReset;
    state.error = ui.error;
    let perms = state.permissions;
    if (perms.supported) {
      let key = win.gBrowser.selectedBrowser.contentPrincipal.origin; // with container/private attributes
      perms.savedOff = this.core("permissionsIsSaved", { saved: this._savedPerms(win), origin: key });
      perms.custom = !perms.savedOff && (perms.items.some(i => i.isSet && !i.policy) || ui.customOrigins.has(key));
    }
    if (ui.side == "shortcuts") {
      state.shortcuts = await this.getShortcuts(ui.shortcutErrors);
    }
    state.cleanup = this._cleanupState(win, ui);
    this._addProtections(win, state);
    state.view = ui.view || "menu";
    lazy.VeilrynPanel.render(view, state, { keepScroll });
    return true;
  },

  /** Fills in what protects the current site; the panel and the sidebar's Shield widget both use it. */
  _addProtections(win, state) {
    state.canvas = this._canvasState(win);
    state.consent = this._consentState(win);
    state.protections = this._protections(win, state);
    return state;
  },

  /** {site, protections} for a window's current tab, exactly as the privacy panel lists them. */
  async siteProtections(win) {
    const { site, protections } = this._addProtections(win, await this.getState(win));
    return { site, protections };
  },

  /**
   * What is still visible to websites although fingerprint protection is on, read from the real
   * prefs (so the panel never says "protected" about something the user turned off).
   */
  _fingerprintGaps() {
    let gaps = [];
    if (!Services.prefs.getBoolPref("privacy.resistFingerprinting.letterboxing", false)) {
      gaps.push("exact window size visible");
    }
    if (String(Services.prefs.getStringPref("privacy.fingerprintingProtection.overrides", "")).split(",").includes("-CSSPrefersColorScheme")) {
      gaps.push("dark mode visible");
    }
    if (Services.prefs.getBoolPref("dom.webgpu.enabled", false)) {
      gaps.push("WebGPU allowed");
    }
    if (Services.prefs.getBoolPref("dom.webmidi.enabled", false)) {
      gaps.push("Web MIDI allowed");
    }
    return gaps.join(", ");
  },

  /** The ring's eight protections, on or off for the selected tab. */
  _protections(win, state) {
    let isPrivate = this._isPrivate(win);
    let pref = (name, pbName) => Services.prefs.getBoolPref(name, false) || (isPrivate && Services.prefs.getBoolPref(pbName, false));
    let c = state.consent;
    return [
      { id: "etp", label: "Tracking protection", on: !!state.dashboard.etpApplies },
      { id: "ublock", label: "uBlock Origin", on: state.ublock.installed && state.ublock.active },
      { id: "rfp", label: "Resist fingerprinting", on: pref("privacy.resistFingerprinting", "privacy.resistFingerprinting.pbmode"), detail: this._fingerprintGaps() },
      { id: "canvas", label: "Canvas protection", on: !!state.canvas?.supported && state.canvas.mode != "unmodified" },
      { id: "cleaner", label: "Link cleaning", on: !!state.cleaner.enabled },
      { id: "consent", label: "Consent manager", on: !!state.addons?.consent && !!c.enabled && !!c.host && !c.site?.off },
      { id: "bounce", label: "Bounce tracking protection", on: Services.prefs.getIntPref("privacy.bounceTrackingProtection.mode", 0) == 1 },
      { id: "https", label: "HTTPS-Only", on: pref("dom.security.https_only_mode", "dom.security.https_only_mode_pbm") },
    ];
  },

  async _onClick(event) {
    let target = event.target.closest("[data-action]");
    if (!target || target.disabled) {
      return;
    }
    let view = target.closest("panelview");
    let win = view.ownerDocument.defaultView;
    let ui = this._uiFor(win);
    let { action } = target.dataset;
    ui.error = null;
    try {
      switch (action) {
        case "addon-install":
        case "addon-uninstall": {
          let key = target.dataset.addon;
          await this.setOptionalAddon(key, action == "addon-install");
          // A side column for an add-on that is gone must not stay open.
          if (action == "addon-uninstall" && ui.side == (key == "darkmode" ? "dark" : "consent")) {
            ui.side = null;
          }
          break;
        }
        // Dark mode
        case "dark-site": {
          let host = this._webHost(win.gBrowser.currentURI.spec);
          if (host) {
            this.toggleDarkSite(host, this._isPrivate(win));
          }
          break;
        }
        case "dark-automatic":
          Services.prefs.setBoolPref(PREF_DARK_AUTOMATIC, !Services.prefs.getBoolPref(PREF_DARK_AUTOMATIC, false));
          break;
        case "toggle-dark-settings":
          ui.side = ui.side == "dark" ? null : "dark";
          break;
        case "dark-theme-reset":
          this.resetDarkTheme();
          break;
        // Site permissions
        case "perm-set":
          this.setPermission(win, target.dataset.permId, target.dataset.permState);
          break;
        case "perm-custom": {
          let { principal, origin } = this._sitePrincipal(win);
          let savedOff = this.core("permissionsIsSaved", { saved: this._savedPerms(win), origin });
          let on = !savedOff && (this._ownPermissions(principal).length > 0 || ui.customOrigins.has(origin));
          if (on) {
            this.customPermissionsOff(win);
            ui.customOrigins.delete(origin);
          } else {
            this.customPermissionsOn(win);
            ui.customOrigins.add(origin);
          }
          break;
        }
        case "perm-reset":
          this.resetPermissions(win);
          ui.customOrigins.delete(this._sitePrincipal(win).origin);
          break;
        // Clear Tracking Parameters
        case "cleaner-toggle":
          Services.prefs.setBoolPref(PREF_URLCLEAN_ENABLED, !Services.prefs.getBoolPref(PREF_URLCLEAN_ENABLED, true));
          break;
        case "cleaner-restore":
          lazy.CustomizableUI.hidePanelForNode(view);
          this.restoreCleaned(win);
          return;
        // Canvas fingerprinting for this site
        case "canvas-mode":
          this.setCanvasMode(win, target.dataset.mode);
          break;
        case "canvas-reload":
          lazy.CustomizableUI.hidePanelForNode(view);
          win.gBrowser.selectedBrowser.reload();
          return;
        // Website Cleanup (Forget This Site)
        case "cleanup-toggle": {
          let c = ui.cleanup;
          let id = target.dataset.cat;
          c.selected = c.selected.includes(id) ? c.selected.filter(x => x != id) : [...c.selected, id];
          c.phase = "idle";
          c.results = null;
          break;
        }
        case "cleanup-scope":
          ui.cleanup.scope = target.dataset.scope == "origin" ? "origin" : "site";
          ui.cleanup.phase = "idle";
          ui.cleanup.results = null;
          break;
        case "cleanup-ask":
          ui.cleanup.phase = ui.cleanup.selected.length ? "confirm" : "idle";
          ui.cleanup.results = null;
          break;
        case "cleanup-cancel":
          ui.cleanup.phase = "idle";
          ui.cleanup.results = null;
          break;
        case "cleanup-pick": {
          let c = ui.cleanup;
          let defaults = this.core("cleanupDefaults", { saved: Services.prefs.getStringPref(PREF_CLEANUP_DEFAULTS, "") });
          let pick = target.dataset.pick;
          // "Everything" still leaves saved logins to an explicit tick.
          c.selected = Object.keys(defaults).filter(k => pick == "all" ? k != "logins" : pick == "defaults" && defaults[k]);
          c.phase = "idle";
          c.results = null;
          break;
        }
        // The Forget this site screen replaces the menu inside the panel.
        case "forget-open":
          ui.view = "forget";
          break;
        case "cleanup-done":
        case "forget-close":
          ui.view = "menu";
          if (ui.cleanup && ui.cleanup.phase != "running") {
            ui.cleanup.phase = "idle";
            ui.cleanup.results = null;
          }
          break;
        case "toggle-canvas":
          ui.side = ui.side == "canvas" ? null : "canvas";
          break;
        case "cleanup-run": {
          let c = ui.cleanup;
          c.phase = "running";
          await this._showView(view, true);
          try {
            c.results = await this.forgetSite(win, c.selected, c.scope);
            c.phase = "done";
          } catch (e) {
            c.phase = "idle";
            throw e;
          }
          break;
        }
        case "cleanup-reload":
          lazy.CustomizableUI.hidePanelForNode(view);
          win.gBrowser.selectedBrowser.reload();
          return;
        // Cookie & Consent Management
        case "toggle-consent":
          ui.side = ui.side == "consent" ? null : "consent";
          break;
        case "consent-enabled":
          Services.prefs.setBoolPref(PREF_CONSENT_ENABLED, !Services.prefs.getBoolPref(PREF_CONSENT_ENABLED, true));
          break;
        case "consent-status":
          Services.prefs.setBoolPref(PREF_CONSENT_STATUS, !Services.prefs.getBoolPref(PREF_CONSENT_STATUS, true));
          break;
        case "consent-cat": {
          let cats = this._consentState(win).categories;
          this.setConsentCategory(target.dataset.cat, !cats[target.dataset.cat]);
          break;
        }
        case "consent-site-off":
        case "consent-site-custom":
        case "consent-site-cat":
        case "consent-site-reset": {
          let s = this._consentState(win);
          if (!s.host) {
            break;
          }
          if (action == "consent-site-reset") {
            this.resetConsentSite(win, s.host);
          } else if (action == "consent-site-off") {
            this.setConsentSite(win, s.host, { off: !s.site.off });
          } else if (action == "consent-site-custom") {
            this.setConsentSite(win, s.host, { categories: s.site.custom ? null : s.categories });
          } else {
            let cat = target.dataset.cat;
            this.setConsentSite(win, s.host, { categories: { ...s.site.categories, [cat]: !s.site.categories[cat] } });
          }
          break;
        }
        // Footer: reset this website's Veilryn settings (asks first)
        case "reset-site":
          ui.confirmReset = true;
          break;
        case "reset-site-cancel":
          ui.confirmReset = false;
          break;
        case "reset-site-confirm": {
          ui.confirmReset = false;
          let origin = win.gBrowser.selectedBrowser.contentPrincipal.origin;
          this.resetSite(win);
          ui.customOrigins.delete(origin);
          break;
        }
        case "toggle-permissions":
          ui.side = ui.side == "permissions" ? null : "permissions";
          break;
        case "toggle-shortcuts":
          ui.side = ui.side == "shortcuts" ? null : "shortcuts";
          ui.shortcutErrors = {};
          break;
        case "shortcut-clear":
          await this.setShortcut(win, target.dataset.shortcutId, "");
          ui.shortcutErrors[target.dataset.shortcutId] = null;
          break;
        case "open-advanced-settings":
          lazy.CustomizableUI.hidePanelForNode(view);
          win.openTrustedLinkIn("about:preferences#veilryn", "tab");
          return;
        case "ublock-command":
          lazy.CustomizableUI.hidePanelForNode(view);
          this.runUblockCommand(target.dataset.command);
          return;
        case "ublock-advanced":
          lazy.CustomizableUI.hidePanelForNode(view);
          this.openUblockPage(win, "advanced-settings.html");
          return;
        case "ublock-site-switch":
          lazy.CustomizableUI.hidePanelForNode(view);
          this.openUblockPopup(win);
          return;
        case "preset": {
          let id = target.dataset.preset;
          let presets = await this.core("presets");
          let p = presets.find(x => x.id == id);
          ui.presetError = null;
          if (p?.warning) {
            ui.confirming = id; // Strict: confirm first
          } else {
            await this.applyPreset(id);
            ui.confirming = null;
          }
          break;
        }
        case "preset-confirm":
          await this.applyPreset(ui.confirming);
          ui.confirming = null;
          break;
        case "preset-cancel":
          ui.confirming = null;
          break;
        case "restart":
          this.restartBrowser();
          return;
      }
    } catch (e) {
      console.error(e);
      if (action.startsWith("preset")) {
        ui.presetError = e.message;
        ui.confirming = null;
      } else {
        ui.error = e.message;
      }
    }
    this._showView(view, true);
  },

  /** Dark mode sliders (fires when a slider is released). */
  _onChange(event) {
    let input = event.target.closest("[data-dark-theme]");
    if (!input) {
      return;
    }
    let view = input.closest("panelview");
    try {
      this.setDarkTheme(input.dataset.darkTheme, input.value);
    } catch (e) {
      console.error(e);
      this._uiFor(view.ownerDocument.defaultView).error = e.message;
    }
    this._showView(view, true);
  },

  // --- State ---------------------------------------------------------------------

  /** Real browser state for the selected tab of `win`. */
  async getState(win) {
    let browser = win.gBrowser.selectedBrowser;
    let uri = browser.currentURI;
    let principal = browser.contentPrincipal;
    let isWeb = uri.schemeIs("http") || uri.schemeIs("https");
    let site = {
      isWeb,
      label: isWeb ? uri.displayHost : uri.spec.split(/[?#]/)[0],
      origin: isWeb ? principal.originNoSuffix : "",
    };

    let addon = await lazy.AddonManager.getAddonByID(UBLOCK_ID);
    let ublock = {
      installed: !!addon,
      active: !!addon?.isActive,
      version: addon?.version || "",
    };

    let addons = {};
    for (let [key, { id }] of Object.entries(OPTIONAL_ADDONS)) {
      addons[key] = !!(await lazy.AddonManager.getAddonByID(id))?.isActive;
    }

    let etpApplies = isWeb && !lazy.ContentBlockingAllowList.includes(browser);
    let dashboard = await this.core("dashboard", {
      contentBlockingLog: isWeb ? browser.getContentBlockingLog() : "{}",
      ublockBadge: ublock.active ? this._ublockBadge(win) : "",
      etpApplies,
      ublockActive: ublock.active,
    });
    dashboard.etpApplies = etpApplies;

    let policies = await this._readPolicies();
    let preset = {
      current: await this.core("currentPreset", { policies: policies.text }),
      pendingRestarts: Services.prefs.getIntPref(PREF_PENDING_RESTARTS, 0),
      writable: policies.writable,
    };

    let host = isWeb ? uri.host : "";
    let cleaned = this._cleanedFor(browser);
    return {
      site,
      ublock,
      addons,
      dashboard,
      presets: await this.core("presets"),
      preset,
      permissions: this._permissions(principal, browser),
      darkMode: {
        supported: !!host,
        automatic: Services.prefs.getBoolPref(PREF_DARK_AUTOMATIC, false),
        theme: this._darkTheme(),
        ...this.core("darkModeState", this._darkArgs(host, this._isPrivate(win))),
      },
      cleaner: {
        enabled: Services.prefs.getBoolPref(PREF_URLCLEAN_ENABLED, true),
        last: cleaned ? { removed: cleaned.removed } : null,
      },
    };
  },

  _ublockExtension() {
    return WebExtensionPolicy.getByID(UBLOCK_ID)?.extension || null;
  },

  /** uBO's own badge text for the selected tab ("" when it shows none). */
  _ublockBadge(win) {
    let extension = this._ublockExtension();
    let browserActionFor = lazy.ExtensionParent.apiManager.global.browserActionFor;
    if (!extension || !browserActionFor) {
      return "";
    }
    try {
      return String(browserActionFor(extension).action.getProperty(win.gBrowser.selectedTab, "badgeText") || "");
    } catch (e) {
      return "";
    }
  },

  _permissions(principal, browser) {
    let SP = lazy.SitePermissions;
    if (!SP.isSupportedPrincipal(principal)) {
      return { supported: false, items: [] };
    }
    let stored = new Map(SP.getAllByPrincipal(principal).map(p => [p.id, p]));
    let items = [];
    for (let id of SP.listPermissions()) {
      if (HIDDEN_PERMISSIONS.has(id)) {
        continue;
      }
      let label;
      try {
        label = SP.getPermissionLabel(id);
      } catch (e) {
        // A permission without a localized label isn't meant for users.
        continue;
      }
      if (!label) {
        continue;
      }
      let { state, scope } = SP.getForPrincipal(principal, id, browser);
      let set = stored.get(id);
      items.push({
        id,
        label,
        state,
        isSet: !!set,
        policy: scope == SP.SCOPE_POLICY,
        scopeLabel: !set ? "Default" : scope == SP.SCOPE_POLICY ? "Policy" : scope == SP.SCOPE_SESSION ? "This session" : "Set for this site",
        states: SP.getAvailableStates(id).map(value => ({
          value,
          label: SP.getMultichoiceStateLabel(id, value),
        })),
      });
    }
    return { supported: true, items };
  },

  // --- uBlock Origin actions ----------------------------------------------------

  /** Runs one of uBO's own commands, exactly as its keyboard shortcut would. */
  runUblockCommand(name) {
    if (!UBLOCK_COMMANDS.has(name)) {
      throw new Error(`not a uBlock command: ${name}`);
    }
    let shortcuts = this._ublockExtension()?.shortcuts;
    if (!shortcuts) {
      throw new Error("uBlock Origin isn't running");
    }
    shortcuts.onCommand(name);
  },

  openUblockPage(win, page) {
    let policy = WebExtensionPolicy.getByID(UBLOCK_ID);
    if (!policy) {
      throw new Error("uBlock Origin isn't running");
    }
    win.openTrustedLinkIn(policy.getURL(page), "tab");
  },

  /** uBO's own popup, which holds its per-site switch. */
  openUblockPopup(win) {
    let extension = this._ublockExtension();
    let browserActionFor = lazy.ExtensionParent.apiManager.global.browserActionFor;
    if (!extension || !browserActionFor) {
      throw new Error("uBlock Origin isn't running");
    }
    browserActionFor(extension).triggerAction(win);
  },

  // --- Keyboard shortcuts --------------------------------------------------------

  /** Display text for a stored shortcut, as Firefox's shortcut code writes it. */
  _shortcutLabel(shortcut) {
    if (!shortcut) {
      return "";
    }
    let parts = shortcut.split("+");
    let key = parts.pop();
    let SU = lazy.ShortcutUtils;
    return parts.length ? SU.getModifierString(SU.getModifiersAttribute(parts)) + key : key;
  },

  async getShortcuts(errors = {}) {
    let ublockCommands = new Map();
    let ext = this._ublockExtension();
    if (ext?.shortcuts) {
      for (let c of await ext.shortcuts.allCommands()) {
        ublockCommands.set(c.name, c.shortcut || "");
      }
    }
    return SHORTCUT_ACTIONS.map(a => {
      let shortcut = a.pref ? Services.prefs.getStringPref(a.pref, "") : ublockCommands.get(a.command) || "";
      return {
        id: a.id,
        label: a.label,
        shortcut,
        display: this._shortcutLabel(shortcut),
        available: !!a.pref || ublockCommands.has(a.command),
        error: errors[a.id] || null,
      };
    });
  },

  /** Every shortcut already in use, except the action being edited. */
  async _takenShortcuts(exceptId) {
    let taken = [];
    let editing = SHORTCUT_ACTIONS.find(a => a.id == exceptId);
    for (let policy of WebExtensionPolicy.getActiveExtensions()) {
      let shortcuts = policy.extension?.shortcuts;
      if (!shortcuts) {
        continue;
      }
      for (let c of await shortcuts.allCommands()) {
        if (!c.shortcut || (policy.id == UBLOCK_ID && editing?.command == c.name)) {
          continue;
        }
        taken.push({ shortcut: c.shortcut, owner: `${policy.name}: ${c.description || c.name}` });
      }
    }
    let panelKey = Services.prefs.getStringPref(PREF_OPEN_PANEL_SHORTCUT, "");
    if (panelKey && exceptId != "panel") {
      taken.push({ shortcut: panelKey, owner: "Veilryn: Open Privacy Dashboard" });
    }
    return taken;
  },

  /** Records a key press in a shortcut field (keydown inside the panel). */
  async _onShortcutKey(event) {
    let input = event.target.closest("[data-shortcut-input]");
    if (!input || event.key == "Tab" || event.key == "Escape") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    let view = input.closest("panelview");
    let win = view.ownerDocument.defaultView;
    let ui = this._uiFor(win);
    let id = input.dataset.shortcutInput;
    let shortcut = this.core("shortcutFromEvent", {
      event: {
        key: event.key, code: event.code, which: event.which,
        ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey,
        mac: AppConstants.platform == "macosx",
      },
    });
    if (shortcut.endsWith("+") || !shortcut) {
      return; // only modifiers held so far
    }
    try {
      await this.setShortcut(win, id, shortcut);
      ui.shortcutErrors[id] = null;
    } catch (e) {
      ui.shortcutErrors[id] = e.message;
    }
    this._showView(view, true);
  },

  /** Validates (Firefox + Rust) and saves a shortcut; "" removes it. */
  async setShortcut(win, id, shortcut) {
    let action = SHORTCUT_ACTIONS.find(a => a.id == id);
    if (!action) {
      throw new Error(`unknown shortcut action ${id}`);
    }
    if (shortcut) {
      let SU = lazy.ShortcutUtils;
      switch (SU.validate(shortcut)) {
        case SU.IS_VALID:
          break;
        case SU.MODIFIER_REQUIRED:
          throw new Error("Add Ctrl or Alt (letters and numbers need a modifier).");
        case SU.INVALID_KEY:
          throw new Error("That key can't be used in a shortcut.");
        default:
          throw new Error("That combination can't be used as a shortcut.");
      }
      // Named conflicts first: Veilryn's own panel key also counts as a "system" key.
      let check = this.core("checkShortcut", { shortcut, taken: await this._takenShortcuts(id) });
      if (!check.valid) {
        throw new Error("That combination can't be used as a shortcut.");
      }
      if (check.conflict) {
        throw new Error(`${this._shortcutLabel(shortcut)} is already used by ${check.conflict}.`);
      }
      if (SU.isSystem(win, shortcut)) {
        throw new Error(`${this._shortcutLabel(shortcut)} is already a browser shortcut.`);
      }
    }
    if (action.pref) {
      Services.prefs.setStringPref(action.pref, shortcut);
      for (let w of Services.wm.getEnumerator("navigator:browser")) {
        this._installPanelKey(w);
      }
    } else {
      let shortcuts = this._ublockExtension()?.shortcuts;
      if (!shortcuts) {
        throw new Error("uBlock Origin isn't running");
      }
      await shortcuts.updateCommand({ name: action.command, shortcut });
    }
  },

  /** (Re)creates the window's key for opening the panel, from the pref. */
  _installPanelKey(win) {
    let doc = win.document;
    doc.getElementById(KEYSET_ID)?.remove();
    let shortcut = Services.prefs.getStringPref(PREF_OPEN_PANEL_SHORTCUT, "");
    if (!shortcut) {
      return;
    }
    let parts = shortcut.split("+");
    let keyName = parts.pop();
    let SU = lazy.ShortcutUtils;
    let key = doc.createXULElement("key");
    key.id = "veilryn-key-open-panel";
    let attr = SU.getKeyAttribute(keyName);
    key.setAttribute(attr[0], attr[1]);
    if (parts.length) {
      key.setAttribute("modifiers", SU.getModifiersAttribute(parts));
    }
    key.addEventListener("command", () => this.openPanel(win));
    let keyset = doc.createXULElement("keyset");
    keyset.id = KEYSET_ID;
    keyset.append(key);
    doc.documentElement.append(keyset);
  },

  // --- Dark mode (privacy/core/src/darkmode.rs) ----------------------------------
  // The built-in dark mode add-on asks darkModeFor() through its experiment
  // API (darkmode/extension/experiments) and re-asks when listeners fire.

  _darkListeners: new Set(),
  _darkNotifyPending: false,

  addDarkModeListener(fn) {
    this._darkListeners.add(fn);
  },
  removeDarkModeListener(fn) {
    this._darkListeners.delete(fn);
  },

  /** Opt in to (install) or out of (uninstall) one of Veilryn's own add-ons. Settings stay in prefs. */
  async setOptionalAddon(key, on) {
    let entry = OPTIONAL_ADDONS[key];
    if (!entry) {
      throw new Error(`unknown add-on: ${key}`);
    }
    let existing = await lazy.AddonManager.getAddonByID(entry.id);
    if (on && !existing) {
      await lazy.AddonManager.installBuiltinAddon(entry.url);
    } else if (!on && existing) {
      await existing.uninstall();
    }
  },

  /** One notification per batch of pref changes (a toggle writes two prefs). */
  _notifyDarkMode() {
    if (this._darkNotifyPending) {
      return;
    }
    this._darkNotifyPending = true;
    Services.tm.dispatchToMainThread(() => {
      this._darkNotifyPending = false;
      for (let fn of this._darkListeners) {
        try {
          fn();
        } catch (e) {
          console.error(e);
        }
      }
    });
  },

  _jsonPref(name, fallback) {
    try {
      return JSON.parse(Services.prefs.getStringPref(name, "")) ?? fallback;
    } catch (e) {
      return fallback;
    }
  },

  /** The Windows colour scheme (not the browser theme). */
  _systemDark() {
    let win = Services.wm.getMostRecentWindow("navigator:browser") || Services.appShell.hiddenDOMWindow;
    return !!win?.matchMedia("(-moz-system-dark-theme)").matches;
  },

  // Choices made in private windows: memory only, never written to prefs (that
  // would record private browsing), cleared when the last private window closes.
  // In private tabs they override the saved lists; normal tabs never see them.
  _darkPrivate: { enabledFor: [], disabledFor: [] },

  _isPrivate(win) {
    return lazy.PrivateBrowsingUtils.isWindowPrivate(win);
  },

  _darkArgs(host, isPrivate = false) {
    let enabledFor = this._jsonPref(PREF_DARK_ENABLED_FOR, []);
    let disabledFor = this._jsonPref(PREF_DARK_DISABLED_FOR, []);
    if (isPrivate) {
      let p = this._darkPrivate;
      let overridden = new Set([...p.enabledFor, ...p.disabledFor]);
      enabledFor = enabledFor.filter(h => !overridden.has(h)).concat(p.enabledFor);
      disabledFor = disabledFor.filter(h => !overridden.has(h)).concat(p.disabledFor);
    }
    return {
      host,
      automatic: Services.prefs.getBoolPref(PREF_DARK_AUTOMATIC, false),
      systemDark: this._systemDark(),
      enabledFor,
      disabledFor,
    };
  },

  _darkTheme() {
    let raw = {};
    for (let k of DARK_THEME_KEYS) {
      raw[k] = Services.prefs.getIntPref(`veilryn.darkmode.${k}`, DARK_THEME_DEFAULTS[k]);
    }
    return this.core("darkModeTheme", raw);
  },

  _webHost(url) {
    try {
      let uri = Services.io.newURI(url);
      return uri.schemeIs("http") || uri.schemeIs("https") ? uri.host : "";
    } catch (e) {
      return "";
    }
  },

  /** Dark mode for a top-level page (asked by the dark mode add-on). */
  darkModeFor(url, isPrivate = false) {
    let state = this.core("darkModeState", this._darkArgs(this._webHost(String(url)), !!isPrivate));
    return { ...state, theme: this._darkTheme() };
  },

  toggleDarkSite(host, isPrivate = false) {
    let lists = this.core("darkModeToggle", this._darkArgs(host, isPrivate));
    if (!isPrivate) {
      Services.prefs.setStringPref(PREF_DARK_ENABLED_FOR, JSON.stringify(lists.enabledFor));
      Services.prefs.setStringPref(PREF_DARK_DISABLED_FOR, JSON.stringify(lists.disabledFor));
      return;
    }
    let p = this._darkPrivate;
    p.enabledFor = p.enabledFor.filter(h => h != host);
    p.disabledFor = p.disabledFor.filter(h => h != host);
    (lists.enabledFor.includes(host) ? p.enabledFor : p.disabledFor).push(host);
    this._notifyDarkMode();
  },

  setDarkTheme(key, value) {
    if (!DARK_THEME_KEYS.includes(key)) {
      throw new Error(`unknown dark mode setting ${key}`);
    }
    let clamped = this.core("darkModeTheme", { ...this._darkTheme(), [key]: Number(value) });
    Services.prefs.setIntPref(`veilryn.darkmode.${key}`, clamped[key]);
  },

  resetDarkTheme() {
    for (let k of DARK_THEME_KEYS) {
      Services.prefs.clearUserPref(`veilryn.darkmode.${k}`);
    }
  },

  // --- Site permissions (Firefox's permission manager; bookkeeping in Rust) -------

  _sitePrincipal(win) {
    let browser = win.gBrowser.selectedBrowser;
    let principal = browser.contentPrincipal;
    if (!lazy.SitePermissions.isSupportedPrincipal(principal)) {
      throw new Error("Website permissions don't apply to this page.");
    }
    return { browser, principal, origin: principal.origin };
  },

  /** The site's own (non-policy) choices in the permission manager. */
  _ownPermissions(principal) {
    let SP = lazy.SitePermissions;
    return SP.getAllByPrincipal(principal).filter(p => p.scope != SP.SCOPE_POLICY && !HIDDEN_PERMISSIONS.has(p.id));
  },

  setPermission(win, id, state) {
    let SP = lazy.SitePermissions;
    let { browser, principal } = this._sitePrincipal(win);
    state = Number(state);
    if (!SP.listPermissions().includes(id) || HIDDEN_PERMISSIONS.has(id) || !SP.getAvailableStates(id).includes(state)) {
      throw new Error(`invalid permission ${id}=${state}`);
    }
    if (SP.getForPrincipal(principal, id, browser).scope == SP.SCOPE_POLICY) {
      throw new Error("This permission is set by policy.");
    }
    // Choosing the default removes the site's override; nothing is granted implicitly.
    SP.setForPrincipal(principal, id, state, SP.SCOPE_PERSISTENT, browser);
  },

  // The Custom Permissions switch's saved copy. Keyed by the full origin
  // (container and private-browsing attributes included); private windows'
  // copy lives in memory only and is dropped with the last private window.
  _permsPrivate: "{}",

  _savedPerms(win) {
    return this._isPrivate(win) ? this._permsPrivate : Services.prefs.getStringPref(PREF_PERMISSIONS_SAVED, "{}");
  },

  _setSavedPerms(win, text) {
    if (this._isPrivate(win)) {
      this._permsPrivate = text;
    } else {
      Services.prefs.setStringPref(PREF_PERMISSIONS_SAVED, text);
    }
  },

  /** Custom Permissions off: keep the site's choices aside, then remove them. */
  customPermissionsOff(win) {
    let SP = lazy.SitePermissions;
    let { browser, principal, origin } = this._sitePrincipal(win);
    let own = this._ownPermissions(principal);
    let saved = this.core("permissionsSave", {
      saved: this._savedPerms(win),
      origin,
      // Private windows only ever hold session-scoped permissions, so keep those there.
      items: own
        .filter(p => p.scope == SP.SCOPE_PERSISTENT || (this._isPrivate(win) && p.scope == SP.SCOPE_SESSION))
        .map(p => ({ id: p.id, state: p.state })),
    });
    this._setSavedPerms(win, saved);
    for (let p of own) {
      SP.removeFromPrincipal(principal, p.id, browser);
    }
  },

  /** Custom Permissions on: put back exactly what was switched off. */
  customPermissionsOn(win) {
    let SP = lazy.SitePermissions;
    let { browser, principal, origin } = this._sitePrincipal(win);
    let { items, saved } = this.core("permissionsRestore", { saved: this._savedPerms(win), origin });
    this._setSavedPerms(win, saved);
    for (let { id, state } of items) {
      if (SP.listPermissions().includes(id) && SP.getAvailableStates(id).includes(state)) {
        SP.setForPrincipal(principal, id, state, SP.SCOPE_PERSISTENT, browser);
      }
    }
  },

  resetPermissions(win) {
    let SP = lazy.SitePermissions;
    let { browser, principal, origin } = this._sitePrincipal(win);
    for (let p of this._ownPermissions(principal)) {
      SP.removeFromPrincipal(principal, p.id, browser);
    }
    this._setSavedPerms(win, this.core("permissionsForget", { saved: this._savedPerms(win), origin }));
  },

  /** Footer "Reset site": Veilryn's settings for this website go back to defaults. */
  resetSite(win) {
    let browser = win.gBrowser.selectedBrowser;
    if (lazy.SitePermissions.isSupportedPrincipal(browser.contentPrincipal)) {
      this.resetPermissions(win);
    }
    this._resetVeilrynSiteSettings(win, this._webHost(browser.currentURI.spec), browser.contentPrincipal);
  },

  /**
   * Veilryn's own choices for one website: consent, dark mode and canvas.
   * Callers pass the site they captured, never "whatever tab is selected now":
   * Forget This Site awaits Firefox before getting here, and the user may have
   * switched tabs meanwhile.
   */
  _resetVeilrynSiteSettings(win, host, principal) {
    if (host) {
      this.resetConsentSite(win, host);
    }
    if (host && principal?.isContentPrincipal) {
      this.setCanvasModeFor(principal, "default");
    }
    if (host && this._isPrivate(win)) {
      // Only the private override goes; the saved choice stays for normal windows.
      let p = this._darkPrivate;
      p.enabledFor = p.enabledFor.filter(h => h != host);
      p.disabledFor = p.disabledFor.filter(h => h != host);
      this._notifyDarkMode();
    } else if (host) {
      let lists = this.core("darkModeForget", this._darkArgs(host));
      Services.prefs.setStringPref(PREF_DARK_ENABLED_FOR, JSON.stringify(lists.enabledFor));
      Services.prefs.setStringPref(PREF_DARK_DISABLED_FOR, JSON.stringify(lists.disabledFor));
    }
  },

  // --- Clear Tracking Parameters (privacy/core/src/urlclean.rs, ClearURLs port) ----

  _cleaned: new WeakMap(), // <browser> -> { original, cleaned, removed, triggeringPrincipal }
  _cleanBypass: new WeakMap(), // <browser> -> address to load once without cleaning (Restore)

  /** http-on-modify-request: top-level GET page loads only. */
  _cleanRequest(subject) {
    try {
      if (!Services.prefs.getBoolPref(PREF_URLCLEAN_ENABLED, true)) {
        return;
      }
      let channel = subject.QueryInterface(Ci.nsIHttpChannel);
      let loadInfo = channel.loadInfo;
      if (channel.requestMethod != "GET" || loadInfo.externalContentPolicyType != Ci.nsIContentPolicy.TYPE_DOCUMENT) {
        return;
      }
      let spec = channel.URI.spec;
      let browser = loadInfo.browsingContext?.top?.embedderElement;
      if (browser && this._cleanBypass.get(browser) == spec) {
        this._cleanBypass.delete(browser);
        return;
      }
      let result = this.core("cleanUrl", { url: spec, host: channel.URI.host });
      if (!result.url) {
        return;
      }
      channel.redirectTo(Services.io.newURI(result.url));
      if (browser) {
        this._cleaned.set(browser, {
          original: spec,
          cleaned: result.url,
          removed: result.removed,
          // Who started the navigation (a page, or the user): Restore reuses it.
          triggeringPrincipal: loadInfo.triggeringPrincipal,
        });
      }
    } catch (e) {
      console.error(e);
    }
  },

  /** What was removed from the selected tab's current page, if anything. */
  _cleanedFor(browser) {
    let info = this._cleaned.get(browser);
    return info && info.cleaned == browser.currentURI.spec ? info : null;
  },

  /**
   * Undo: load the original address once, uncleaned, in the same tab and with
   * the original navigation's triggering principal. Loading it as the browser
   * itself would treat a page-supplied address as user-typed (for example,
   * sending SameSite=Strict cookies a cross-site link wouldn't get).
   */
  restoreCleaned(win) {
    let browser = win.gBrowser.selectedBrowser;
    let info = this._cleanedFor(browser);
    if (!info) {
      return;
    }
    this._cleaned.delete(browser);
    this._cleanBypass.set(browser, info.original);
    browser.loadURI(Services.io.newURI(info.original), { triggeringPrincipal: info.triggeringPrincipal });
  },

  // --- Canvas fingerprinting, per site (privacy/core/src/canvas.rs) --------------
  // Gecko's own protection is the source of truth: the site's `canvas`
  // permission (Allow = unmodified, Deny = blocked) and its entry in
  // privacy.fingerprintingProtection.granularOverrides (Veilryn's engine patch
  // makes the canvas-blocking rules follow it under resistFingerprinting).

  _canvasTarget(win) {
    let browser = win.gBrowser.selectedBrowser;
    let principal = browser.contentPrincipal;
    let uri = browser.currentURI;
    if (!principal.isContentPrincipal || !(uri.schemeIs("http") || uri.schemeIs("https"))) {
      return null;
    }
    let domain = principal.host;
    try {
      domain = principal.baseDomain || domain; // Gecko keys overrides by first-party site
    } catch (e) {}
    return { browser, principal, domain };
  },

  _canvasPermission(principal) {
    let p = Services.perms.testExactPermissionFromPrincipal(principal, "canvas");
    return p == Services.perms.ALLOW_ACTION ? "allow" : p == Services.perms.DENY_ACTION ? "deny" : "unset";
  },

  _canvasState(win) {
    let rfp = Services.prefs.getBoolPref("privacy.resistFingerprinting", false);
    let blockGlobal = Services.prefs.getBoolPref("privacy.resistFingerprinting.veilryn.blockCanvasExtraction", false);
    let t = this._canvasTarget(win);
    if (!t) {
      return { supported: false, rfp, blockGlobal };
    }
    let mode = this.core("canvasSiteMode", {
      overrides: Services.prefs.getStringPref(PREF_FPP_GRANULAR, "[]"),
      domain: t.domain,
      permission: this._canvasPermission(t.principal),
    });
    // Gecko flags known canvas-fingerprinting scripts in the page's
    // content-blocking log (nsIWebProgressListener.STATE_ALLOWED_CANVAS_FINGERPRINTING).
    let detected = false;
    try {
      let log = JSON.parse(t.browser.getContentBlockingLog());
      detected = Object.values(log).some(entries => entries.some(([type]) => type & Ci.nsIWebProgressListener.STATE_ALLOWED_CANVAS_FINGERPRINTING));
    } catch (e) {}
    return { supported: true, domain: t.domain, mode, rfp, blockGlobal, detected, isPrivate: this._isPrivate(win) };
  },

  setCanvasMode(win, mode) {
    let t = this._canvasTarget(win);
    if (!t) {
      throw new Error("Canvas settings apply to websites only.");
    }
    this.setCanvasModeFor(t.principal, mode);
  },

  /** Per-site canvas choice for a site (also used by the canvas prompt). */
  setCanvasModeFor(principal, mode) {
    let isPrivate = principal.originAttributes.privateBrowsingId > 0;
    // The override list is a saved pref: in private windows only the
    // session-only permission choices are offered, so nothing is written to disk.
    if (isPrivate && (mode == "noise" || mode == "ask")) {
      throw new Error("In private windows, choose Default, Real or Block (they aren't saved after the window closes).");
    }
    // Gecko only matches per-site overrides by base domain, which IP
    // addresses and single-label hosts (localhost) don't have.
    let domain = "";
    try {
      domain = Services.eTLD.getBaseDomain(principal.URI);
    } catch (e) {}
    if (!domain) {
      if (mode == "noise" || mode == "ask") {
        throw new Error("Noise and Ask need a site with a domain name (not an IP address or localhost).");
      }
      domain = principal.host;
    }
    let r = this.core("canvasSiteSet", {
      overrides: Services.prefs.getStringPref(PREF_FPP_GRANULAR, "[]"),
      domain,
      mode,
    });
    if (!isPrivate) {
      Services.prefs.setStringPref(PREF_FPP_GRANULAR, r.overrides);
    }
    if (r.permission == "unset") {
      Services.perms.removeFromPrincipal(principal, "canvas");
    } else {
      Services.perms.addFromPrincipal(principal, "canvas",
        r.permission == "allow" ? Services.perms.ALLOW_ACTION : Services.perms.DENY_ACTION);
    }
  },

  // --- Website Cleanup: Forget This Site (privacy/core/src/cleanup.rs) -----------
  // Firefox's clear-data service does the deletion and reports which flags
  // failed; logins go through the login manager. Nothing is reloaded.

  /** Clear-data flags per category, straight from Gecko. */
  _cleanupFlags() {
    // Every category but "logins" and "veilryn" (cleared by the hub itself).
    let C = Ci.nsIClearDataService;
    return {
      cookies: C.CLEAR_COOKIES,
      // localStorage, sessionStorage, IndexedDB, Cache Storage, service workers.
      storage: C.CLEAR_DOM_QUOTA,
      push: C.CLEAR_DOM_PUSH_NOTIFICATIONS,
      access: C.CLEAR_STORAGE_ACCESS | C.CLEAR_STORAGE_PERMISSIONS,
      // Not CLEAR_ALL_CACHES: it includes HSTS, which is its own opt-in item.
      cache: C.CLEAR_NETWORK_CACHE | C.CLEAR_IMAGE_CACHE | C.CLEAR_JS_CACHE | C.CLEAR_CSS_CACHE | C.CLEAR_BFCACHE,
      conn: C.CLEAR_PREFLIGHT_CACHE | C.CLEAR_TLS_TOKEN_CACHE,
      history: C.CLEAR_HISTORY,
      downloads: C.CLEAR_DOWNLOADS,
      records: C.CLEAR_CONTENT_BLOCKING_RECORDS,
      permissions: C.CLEAR_SITE_PERMISSIONS,
      prefs: C.CLEAR_CONTENT_PREFERENCES,
      devices: C.CLEAR_MEDIA_DEVICES,
      hsts: C.CLEAR_HSTS,
      certs: C.CLEAR_CERT_EXCEPTIONS,
      clientcert: C.CLEAR_CLIENT_AUTH_REMEMBER_SERVICE,
      auth: C.CLEAR_AUTH_CACHE | C.CLEAR_AUTH_TOKENS,
      creds: C.CLEAR_CREDENTIAL_MANAGER_STATE,
      mls: C.CLEAR_MESSAGING_LAYER_SECURITY_STATE,
      shutdown: C.CLEAR_SHUTDOWN_EXCEPTIONS,
      eme: C.CLEAR_EME,
      fpp: C.CLEAR_FINGERPRINTING_PROTECTION_STATE,
      bounce: C.CLEAR_BOUNCE_TRACKING_PROTECTION_STATE,
      reports: C.CLEAR_REPORTS,
    };
  },

  /** The selected tab's site, if it's a website this can apply to. */
  _cleanupTarget(win) {
    let browser = win.gBrowser.selectedBrowser;
    let principal = browser.contentPrincipal;
    let uri = browser.currentURI;
    if (!principal.isContentPrincipal || !(uri.schemeIs("http") || uri.schemeIs("https"))) {
      return null;
    }
    let site = principal.host;
    try {
      site = principal.baseDomain || site;
    } catch (e) {}
    return { browser, principal, origin: principal.originNoSuffix, host: principal.host, site };
  },

  /** Deletes the selected categories for the tab's origin or whole website. */
  async forgetSite(win, selected, scope) {
    let target = this._cleanupTarget(win);
    if (!target) {
      throw new Error("Forget This Site works on websites only.");
    }
    let flags = this._cleanupFlags();
    let plan = this.core("cleanupPlan", { selected, flags, scope });
    let { principal } = target;
    let failedFlags = 0;
    if (plan.flags) {
      failedFlags = await new Promise(resolve => {
        let callback = { onDataDeleted: failed => resolve(failed) };
        if (scope == "origin") {
          // Exactly this origin in this tab's container/private context.
          Services.clearData.deleteDataFromPrincipal(principal, true, plan.flags, callback);
        } else {
          // The whole website (eTLD+1, all subdomains, its third-party and
          // partitioned data), limited to this tab's container/private context.
          let { userContextId, privateBrowsingId } = principal.originAttributes;
          Services.clearData.deleteDataFromSite(target.site, { userContextId, privateBrowsingId }, true, plan.flags, callback);
        }
      });
    }
    if (selected.includes("permissions")) {
      this._forgetSavedPermissions(win, target, scope);
    }
    let loginsOk = false;
    if (plan.logins) {
      try {
        let logins = (await Services.logins.getAllLogins()).filter(login => {
          try {
            let u = Services.io.newURI(login.origin);
            return scope == "origin"
              ? login.origin == target.origin
              : u.host == target.site || u.host.endsWith("." + target.site);
          } catch (e) {
            return false;
          }
        });
        for (let login of logins) {
          await Services.logins.removeLoginAsync(login);
        }
        loginsOk = true;
      } catch (e) {
        console.error(e);
      }
    }
    // Veilryn's own settings are per host (dark mode, consent) or per base domain (canvas).
    let veilrynOk = false;
    if (plan.veilryn) {
      try {
        this._resetVeilrynSiteSettings(win, target.host, principal);
        veilrynOk = true;
      } catch (e) {
        console.error(e);
      }
    }
    return this.core("cleanupResult", { failedFlags, flags, hub: { logins: loginsOk, veilryn: veilrynOk }, categories: plan.categories });
  },

  /** Veilryn's own Custom Permissions copy for the site goes with its permissions. */
  _forgetSavedPermissions(win, target, scope) {
    let saved = {};
    try {
      saved = JSON.parse(this._savedPerms(win)) || {};
    } catch (e) {}
    for (let origin of Object.keys(saved)) {
      let host = "";
      try {
        host = Services.io.newURI(origin.split("^")[0]).host;
      } catch (e) {}
      let match = scope == "origin"
        ? origin.split("^")[0] == target.origin
        : host == target.site || host.endsWith("." + target.site);
      if (match) {
        delete saved[origin];
      }
    }
    this._setSavedPerms(win, JSON.stringify(saved));
  },

  /** Panel state for the cleanup card; the selection is per window and site. */
  _cleanupState(win, ui) {
    let target = this._cleanupTarget(win);
    let key = target ? target.origin : "";
    if (!ui.cleanup || ui.cleanup.key != key) {
      let defaults = this.core("cleanupDefaults", { saved: Services.prefs.getStringPref(PREF_CLEANUP_DEFAULTS, "") });
      let scope = Services.prefs.getStringPref(PREF_CLEANUP_SCOPE, "site") == "origin" ? "origin" : "site";
      ui.cleanup = { key, selected: Object.keys(defaults).filter(k => defaults[k]), scope, phase: "idle", results: null };
    }
    return {
      supported: !!target,
      host: target?.host || "",
      site: target?.site || "",
      origin: target?.origin || "",
      selected: ui.cleanup.selected,
      scope: ui.cleanup.scope,
      phase: ui.cleanup.phase,
      results: ui.cleanup.results,
    };
  },

  /** Panel state for the consent card and its side column. */
  _consentState(win) {
    let browser = win.gBrowser.selectedBrowser;
    let host = this._webHost(browser.currentURI.spec);
    let isPrivate = this._isPrivate(win);
    let site = host ? this.core("consentResolve", this._consentArgs(host, isPrivate)) : null;
    let entry = host ? JSON.parse(this._consentSites(isPrivate))[host] || null : null;
    return {
      enabled: Services.prefs.getBoolPref(PREF_CONSENT_ENABLED, true),
      showStatus: Services.prefs.getBoolPref(PREF_CONSENT_STATUS, true),
      categories: this.core("consentCategories", { categories: this._jsonPref(PREF_CONSENT_CATEGORIES, {}) }),
      host,
      site: site && {
        off: !!entry?.off,
        custom: !!entry?.categories,
        categories: site.categories,
        reason: site.reason,
      },
      status: this._consentStatusFor(browser),
    };
  },

  // --- Cookie & Consent Management (privacy/core/src/consent_prefs.rs) ------------
  // The consent@veilryn add-on runs Consent-O-Matic's engine in pages and asks
  // consentFor() / reports through its experiment API.

  _consentPrivate: {}, // host -> site entry, private windows only (memory)
  _consentStatus: new WeakMap(), // <browser> -> { url, state, cmp, rank }

  _consentSites(isPrivate) {
    let saved = this._jsonPref(PREF_CONSENT_SITES, {});
    return JSON.stringify(isPrivate ? { ...saved, ...this._consentPrivate } : saved);
  },

  _consentArgs(host, isPrivate) {
    return {
      host,
      enabled: Services.prefs.getBoolPref(PREF_CONSENT_ENABLED, true),
      categories: this._jsonPref(PREF_CONSENT_CATEGORIES, {}),
      sites: this._consentSites(isPrivate),
    };
  },

  /** Settings for a tab's top-level page (asked by the consent add-on). */
  consentFor(url, isPrivate = false) {
    url = String(url);
    let host = this._webHost(url);
    if (!host) {
      return { active: false, reason: "off", consentTypes: {}, url };
    }
    let r = this.core("consentResolve", this._consentArgs(host, !!isPrivate));
    return { active: r.active, reason: r.reason, consentTypes: r.consentTypes, url };
  },

  /** A frame's report from the consent engine (validated again here). */
  recordConsentStatus(browser, report) {
    let state = String(report?.state);
    if (!browser || !(state in CONSENT_RANK)) {
      return;
    }
    let cmp = String(report.cmp || "").slice(0, 100);
    let url = browser.currentURI.spec;
    let cur = this._consentStatus.get(browser);
    let fresh = report.top === true && CONSENT_RANK[state] == 0;
    if (!cur || cur.url != url || fresh) {
      cur = { url, state, cmp, rank: CONSENT_RANK[state] };
    } else if (CONSENT_RANK[state] >= cur.rank) {
      cur = { url, state, cmp: cmp || cur.cmp, rank: CONSENT_RANK[state] };
    }
    this._consentStatus.set(browser, cur);
  },

  _consentStatusFor(browser) {
    let cur = this._consentStatus.get(browser);
    return cur && cur.url == browser.currentURI.spec ? { state: cur.state, cmp: cur.cmp } : null;
  },

  setConsentCategory(name, accept) {
    let cats = this.core("consentCategories", { categories: { ...this._jsonPref(PREF_CONSENT_CATEGORIES, {}), [name]: !!accept } });
    Services.prefs.setStringPref(PREF_CONSENT_CATEGORIES, JSON.stringify(cats));
  },

  /** Per-site change ({ off } and/or { categories }); private windows: memory only. */
  setConsentSite(win, host, change) {
    let isPrivate = this._isPrivate(win);
    let text = this.core("consentSiteSet", { sites: this._consentSites(isPrivate), host, ...change });
    if (isPrivate) {
      this._consentPrivate[host] = JSON.parse(text)[host] || {};
    } else {
      Services.prefs.setStringPref(PREF_CONSENT_SITES, text);
    }
  },

  resetConsentSite(win, host) {
    if (this._isPrivate(win)) {
      delete this._consentPrivate[host];
    } else {
      Services.prefs.setStringPref(PREF_CONSENT_SITES, this.core("consentSiteForget", {
        sites: Services.prefs.getStringPref(PREF_CONSENT_SITES, "{}"),
        host,
      }));
    }
  },

  // --- uBlock presets (policies.json, see privacy/core/src/presets.rs) ------------

  _policiesPath() {
    let dir = Services.dirsvc.get("XREAppDist", Ci.nsIFile);
    dir.append("policies.json");
    return dir.path;
  },

  async _readPolicies() {
    let path = this._policiesPath();
    let text = "";
    try {
      text = await IOUtils.readUTF8(path);
    } catch (e) {
      if (e.name != "NotFoundError") {
        console.error(e);
      }
    }
    // Writable if we can create a file next to it (the install folder).
    let writable = true;
    let probe = PathUtils.join(PathUtils.parent(path), ".veilryn-write-test");
    try {
      await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true });
      await IOUtils.writeUTF8(probe, "");
      await IOUtils.remove(probe);
    } catch (e) {
      writable = false;
    }
    return { path, text, writable };
  },

  async applyPreset(id) {
    let { path, text, writable } = await this._readPolicies();
    if (!writable) {
      throw new Error("Veilryn's install folder isn't writable, so presets can't be saved. Install Veilryn for your user account (not in Program Files).");
    }
    let { policies } = await this.core("applyPreset", { policies: text, preset: id });
    // Write to a temporary file and swap it in: never writes through an
    // existing link (dev builds link this file back into the source tree).
    await IOUtils.writeUTF8(path, policies, { tmpPath: path + ".tmp" });
    Services.prefs.setIntPref(PREF_PENDING_RESTARTS, 2);
  },

  restartBrowser() {
    let cancelQuit = Cc["@mozilla.org/supports-PRBool;1"].createInstance(Ci.nsISupportsPRBool);
    Services.obs.notifyObservers(cancelQuit, "quit-application-requested", "restart");
    if (!cancelQuit.data) {
      Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart);
    }
  },
};
