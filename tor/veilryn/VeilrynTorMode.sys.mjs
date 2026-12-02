/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn's Tor mode, startup half (docs/tor-mode-plan.md, section 3.1).
 *
 * Tor mode is a separate Veilryn instance with its own profile. This
 * component runs at profile-after-change in every profile, and does nothing
 * unless the profile is the Tor-mode profile (pref veilryn.tormode.profile,
 * written into that profile's user.js when Veilryn creates it).
 *
 * In the Tor-mode profile, before any page can load, it:
 *   1. sets Tor Browser's network prefs on the default branch and LOCKS the
 *      security-critical ones (whole-profile SOCKS proxy, no local DNS, no
 *      direct fallback or bypass, no HTTP/3, no background connections);
 *   2. reads them back; if any value is wrong it puts the browser offline,
 *      records why (veilryn.tormode.failure) and does NOT start tor
 *      (fail-closed);
 *   3. starts Tor Browser's tor launcher modules (tor-browser 16.0), exactly
 *      as Tor Browser's TorStartupService does.
 *
 * If tor later stops, nothing falls back to a direct connection: the proxy is
 * fixed and local DNS is disabled, so requests fail until tor is back.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  TorConnect: "moz-src:///toolkit/modules/TorConnect.sys.mjs",
  TorDomainIsolator:
    "moz-src:///toolkit/components/tor-launcher/TorDomainIsolator.sys.mjs",
  TorLauncherUtil:
    "moz-src:///toolkit/components/tor-launcher/TorLauncherUtil.sys.mjs",
  TorProviderBuilder:
    "moz-src:///toolkit/components/tor-launcher/TorProviderBuilder.sys.mjs",
  TorSettings: "moz-src:///toolkit/modules/TorSettings.sys.mjs",
  isPortable: "resource:///modules/VeilrynUpdatePlatform.sys.mjs",
});

export const PREF_TOR_PROFILE = "veilryn.tormode.profile";
export const PREF_FAILURE = "veilryn.tormode.failure";

// Control port (Windows; Linux and macOS use a Unix socket instead): not Tor Browser's 9151 (or a system tor's 9051), so both can
// run at once. A program squatting on it can't pose as tor: the connection
// uses SAFECOOKIE, which makes tor prove it read the cookie in this profile.
// SOCKS port: chosen by tor ("auto"); TorProvider reads it back over the
// authenticated control port and only then points the browser at it.
export const CONTROL_PORT = 9161;

/**
 * [pref, value, locked]. Values are Tor Browser 16.0's
 * (browser/app/profile/000-tor-browser.js and 001-base-profile.js) unless
 * noted. Locked prefs keep their value even if something tries to change them
 * while Tor mode runs.
 */
export const TOR_MODE_PREFS = [
  // --- Everything through tor's SOCKS port; never direct ---
  ["network.proxy.type", 1, true],
  ["network.proxy.socks", "127.0.0.1", true],
  // 0 = let tor choose; TorProvider sets the real port after asking tor over
  // the authenticated control port. Not locked for that reason; the request
  // gate (below) only lets traffic through to that verified port.
  ["network.proxy.socks_port", 0, false],
  ["network.proxy.socks_version", 5, true],
  ["network.proxy.socks_remote_dns", true, true],
  ["network.proxy.socks5_remote_dns", true, true],
  ["network.proxy.no_proxies_on", "", true],
  ["network.proxy.allow_hijacking_localhost", true, true],
  ["network.proxy.fast_path_system_direct", false, true],
  ["network.proxy.failover_direct", false, true],
  ["network.proxy.allow_bypass", false, true],
  // Veilryn build only (patches/0012): refuse NTLM/Negotiate challenges, and keep sites from
  // probing for installed apps (external-default is locked false further down).
  ["network.auth.veilryn.block_ntlm_negotiate", true, true],
  ["network.proxy.share_proxy_settings", false, false],
  ["network.security.ports.banned", "", true],
  ["network.http.max-persistent-connections-per-proxy", 256, false],
  ["network.http.connection-retry-timeout", 0, false],
  // --- No DNS outside tor ---
  ["network.dns.disabled", true, true],
  ["network.trr.mode", 5, true],
  ["network.dns.disablePrefetch", true, true],
  ["network.dns.disablePrefetchFromHTTPS", true, true],
  ["dom.prefetch_dns_for_anchor_http_document", false, true],
  ["dom.prefetch_dns_for_anchor_https_document", false, true],
  // --- Traffic tor can't carry, or that bypasses the proxy ---
  ["network.http.http3.enable", false, true],
  ["network.lna.enabled", true, true],
  ["network.lna.blocking", true, true],
  ["network.lna.block_trackers", true, true],
  ["network.socket.ip_addr_any.disabled", true, true],
  ["network.file.disable_unc_paths", true, true],
  ["media.peerconnection.enabled", false, true], // opt-in comes in Phase 2
  ["media.peerconnection.ice.proxy_only_if_behind_proxy", true, true],
  ["media.peerconnection.ice.default_address_only", true, true],
  ["media.peerconnection.ice.no_host", true, true],
  ["media.navigator.enabled", false, true],
  ["network.protocol-handler.external-default", false, true],
  ["network.http.windows-sso.enabled", false, true],
  ["network.http.microsoft-entra-sso.enabled", false, true],
  ["network.auth.subresource-http-auth-allow", 1, false],
  // --- No speculative or background connections ---
  ["network.http.speculative-parallel-limit", 0, true],
  ["browser.urlbar.speculativeConnect.enabled", false, true],
  ["browser.places.speculativeConnect.enabled", false, true],
  ["network.prefetch-next", false, true],
  ["browser.send_pings", false, true],
  ["network.captive-portal-service.enabled", false, true],
  ["network.connectivity-service.enabled", false, true],
  ["captivedetect.canonicalURL", "", true],
  ["network.manage-offline-status", false, true],
  ["geo.enabled", false, true],
  ["browser.safebrowsing.malware.enabled", false, true],
  ["browser.safebrowsing.phishing.enabled", false, true],
  ["browser.safebrowsing.downloads.enabled", false, true],
  ["browser.safebrowsing.downloads.remote.enabled", false, true],
  ["browser.safebrowsing.blockedURIs.enabled", false, true],
  ["security.pki.crlite_mode", 0, false],
  ["security.remote_settings.crlite_filters.enabled", false, false],
  ["security.remote_settings.intermediates.enabled", false, false],
  // --- Basic isolation (Phase 1): private, first-party isolated ---
  ["browser.privatebrowsing.autostart", true, true],
  ["browser.cache.disk.enable", false, true],
  ["privacy.firstparty.isolate", true, true],
  ["network.cookie.cookieBehavior", 1, true],
  ["network.cookie.cookieBehavior.pbmode", 1, true],
  ["security.ssl.disable_session_identifiers", true, true],
  ["network.http.referer.hideOnionSource", true, true],
  ["dom.securecontext.allowlist_onions", true, false],
  ["dom.security.https_only_mode.upgrade_onion", false, false],
  // --- Tor launcher (Tor Browser's names) ---
  ["extensions.torlauncher.start_tor", true, true],
  // Tor Browser waits for a click on first run; here the user already asked
  // for Tor by opening Tor mode. TorConnect sets this back to true after a
  // failed attempt, so a failing connection is not retried in a loop.
  ["extensions.torlauncher.prompt_at_startup", false, false],
  ["extensions.torlauncher.control_host", "127.0.0.1", true],
  ["extensions.torlauncher.control_port", CONTROL_PORT, true],
  // Linux and macOS: a Unix socket in a private per-user directory (as Tor Browser does), so two users
  // on one machine never compete for CONTROL_PORT. Windows has no such socket and uses the port.
  ["extensions.torlauncher.control_port_use_ipc", Services.appinfo.OS !== "WINNT", true],
  ["extensions.torlauncher.socks_port_use_ipc", false, true],
  [
    "extensions.torlauncher.socks_port_flags",
    "ExtendedErrors IPv6Traffic PreferIPv6 KeepAliveIsolateSOCKSAuth",
    true,
  ],
  ["extensions.torlauncher.max_tor_log_entries", 1000, false],
  ["extensions.torbutton.use_nontor_proxy", false, true],
  // Connect as soon as the Tor-mode window opens (the user just asked for it).
  ["torbrowser.settings.quickstart.enabled", true, false],
];

/** Pref values that must hold, or Tor mode refuses to start. */
const MUST_HOLD = TOR_MODE_PREFS.filter(([, , locked]) => locked);

function setDefault(branch, name, value) {
  switch (typeof value) {
    case "boolean":
      branch.setBoolPref(name, value);
      break;
    case "number":
      branch.setIntPref(name, value);
      break;
    default:
      branch.setStringPref(name, value);
  }
}

function readPref(name, value) {
  switch (typeof value) {
    case "boolean":
      return Services.prefs.getBoolPref(name);
    case "number":
      return Services.prefs.getIntPref(name);
    default:
      return Services.prefs.getStringPref(name);
  }
}

export const VeilrynTorMode = {
  _started: false,

  /** True in the Tor-mode profile (set in its user.js by the launcher). */
  get isTorProfile() {
    return Services.prefs.getBoolPref(PREF_TOR_PROFILE, false);
  },

  /**
   * Steps 1 and 2. Returns a list of problems; empty when every locked pref
   * holds its Tor value.
   */
  applyPrefs() {
    const branch = Services.prefs.getDefaultBranch("");
    const problems = [];
    for (const [name, value, locked] of TOR_MODE_PREFS) {
      try {
        if (Services.prefs.prefIsLocked(name)) {
          Services.prefs.unlockPref(name);
        }
        setDefault(branch, name, value);
        // A user value (e.g. left over in prefs.js) must not override Tor mode.
        // (The unlocked SOCKS port is included: a stale value from an earlier run
        // must not stand in for the port tor is verified to listen on.)
        if ((locked || name === "network.proxy.socks_port") && Services.prefs.prefHasUserValue(name)) {
          Services.prefs.clearUserPref(name);
        }
        if (locked) {
          Services.prefs.lockPref(name);
        }
      } catch (e) {
        problems.push(`${name}: ${e.message}`);
      }
    }
    this._applyPaths(branch, problems);
    for (const [name, value] of MUST_HOLD) {
      let actual;
      try {
        actual = readPref(name, value);
      } catch (e) {
        actual = `(unreadable: ${e.message})`;
      }
      if (actual !== value || !Services.prefs.prefIsLocked(name)) {
        problems.push(`${name} is ${actual}, expected ${value} (locked)`);
      }
    }
    return problems;
  },

  /**
   * tor's files: the verified Tor Expert Bundle in <install>\tor\ (copied by
   * tor/build.ps1), and per-profile state inside the Tor-mode profile.
   * On macOS the bundle is split for code signing (build/mac/prepare-tree.sh):
   * programs in Veilryn.app/Contents/MacOS/tor, data in Contents/Resources/tor.
   */
  _applyPaths(branch, problems) {
    try {
      const bin = Services.dirsvc.get("XREExeF", Ci.nsIFile).parent;
      const torDir = bin.clone();
      torDir.append("tor");
      let dataRoot = torDir;
      if (Services.appinfo.OS === "Darwin") {
        dataRoot = bin.parent.clone(); // Contents
        dataRoot.append("Resources");
        dataRoot.append("tor");
      }
      const path = (base, ...parts) => {
        const f = base.clone();
        parts.forEach(p => f.append(p));
        return f.path;
      };
      const profile = Services.dirsvc.get("ProfD", Ci.nsIFile);
      const paths = {
        tor: path(torDir, lazy.TorLauncherUtil.isWindows ? "tor.exe" : "tor"),
        "torrc-defaults": path(dataRoot, "data", "torrc-defaults"),
        torappdatadir: path(dataRoot, "data"),
        "pt-startup-dir": torDir.path,
        torrc: path(profile, "tor", "torrc"),
        tordatadir: path(profile, "tor", "data"),
        toronionauthdir: path(profile, "tor", "onion-auth"),
      };
      if (Services.appinfo.OS === "Darwin") {
        // The launcher puts the control socket in XDG_RUNTIME_DIR, which macOS doesn't have; its fallback
        // (~/Library/Application Support/<app>/Tor) doesn't exist, and tor won't start. Use a private folder in
        // the per-user temp dir (/var/folders/…/T): short, so the path stays under the 104-byte socket limit
        // whatever the profile path, and only this user can open it (tor checks that).
        const ipcDir = Services.dirsvc.get("TmpD", Ci.nsIFile);
        ipcDir.append("veilryn-tor");
        if (ipcDir.exists() && (ipcDir.isSymlink() || !ipcDir.isDirectory())) {
          ipcDir.remove(false);
        }
        if (!ipcDir.exists()) {
          ipcDir.create(Ci.nsIFile.DIRECTORY_TYPE, 0o700);
        }
        ipcDir.permissions = 0o700;
        paths.control_ipc = path(ipcDir, "control.socket");
      }
      for (const [type, value] of Object.entries(paths)) {
        const name = `extensions.torlauncher.${type}_path`;
        if (Services.prefs.prefIsLocked(name)) {
          Services.prefs.unlockPref(name);
        }
        branch.setStringPref(name, value);
        if (Services.prefs.prefHasUserValue(name)) {
          Services.prefs.clearUserPref(name);
        }
        Services.prefs.lockPref(name);
      }
      const exe = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      exe.initWithPath(paths.tor);
      if (!exe.exists()) {
        problems.push(`tor is missing: ${paths.tor}`);
      }
    } catch (e) {
      problems.push(`tor paths: ${e.message}`);
    }
  },

  /** Step 3: Tor Browser's startup sequence (TorStartupService #init). */
  _startTor() {
    // The gate goes up before tor starts, so nothing slips through meanwhile.
    Services.obs.addObserver(this, "http-on-modify-request");
    Services.obs.addObserver(this, "torconnect:stage-change");
    lazy.TorSettings.init();
    lazy.TorProviderBuilder.init();
    lazy.TorConnect.init();
    lazy.TorDomainIsolator.init();
    Services.obs.addObserver(this, "quit-application-granted");
    this._started = true;
    this._bootstrapped = lazy.TorConnect.stage.name === "Bootstrapped";
  },

  /** Cached TorConnect stage: true only while tor reports Bootstrapped. */
  _bootstrapped: false,

  /**
   * The request gate. Every HTTP(S) and WebSocket request reaches this after
   * Firefox has chosen its proxy (OnProxyAvailable runs before
   * http-on-modify-request). A request is cancelled unless tor reports it is
   * connected AND the request goes to tor's SOCKS listener: 127.0.0.1 on the
   * port TorProvider read from tor over the SAFECOOKIE-authenticated control
   * port. Belt and braces with the locked proxy prefs.
   *
   * @param {nsIHttpChannel} channel
   * @returns {boolean} true when the request may go out
   */
  _allowed(channel) {
    if (!this._bootstrapped) {
      return false;
    }
    const port = Services.prefs.getIntPref("network.proxy.socks_port", 0);
    let proxy = null;
    try {
      proxy = channel.QueryInterface(Ci.nsIProxiedChannel).proxyInfo;
    } catch (e) {}
    return (
      !!proxy &&
      proxy.type === "socks" &&
      proxy.host === "127.0.0.1" &&
      port > 0 &&
      proxy.port === port
    );
  },

  _stopTor() {
    Services.obs.removeObserver(this, "quit-application-granted");
    lazy.TorDomainIsolator.uninit();
    lazy.TorProviderBuilder.uninit();
    lazy.TorLauncherUtil.cleanupTempDirectories();
    lazy.TorSettings.uninit();
    this._started = false;
  },

  observe(subject, topic) {
    switch (topic) {
      case "http-on-modify-request": {
        let channel;
        try {
          channel = subject.QueryInterface(Ci.nsIHttpChannel);
        } catch (e) {
          return;
        }
        if (!this._allowed(channel)) {
          channel.cancel(Cr.NS_ERROR_PROXY_CONNECTION_REFUSED);
        }
        break;
      }
      case "torconnect:stage-change":
        this._bootstrapped = lazy.TorConnect.stage.name === "Bootstrapped";
        break;
      case "quit-application-granted":
        if (this._started) {
          this._stopTor();
        }
        break;
    }
  },
};

// --- The address-bar button -------------------------------------------------------
// Normal Veilryn: "Tor network: off"; clicking opens (or focuses) the Tor-mode
// instance. Tor-mode instance: connecting (with progress) / connected /
// failed, from TorConnect; "connected" only once tor reports bootstrap 100%
// ("Done": a circuit is open). The icon is a monochrome redraw of Tor Browser's
// half-solid circle with rings, at the owner's request. It is the Tor Project's
// mark, so get their permission before a public release (docs/tor-mode-plan.md
// section 10). Normal window: dim; Tor mode connecting/idle: dim; connected:
// black on a light pill; failed: dashed outline.

const BUTTON_ID = "veilryn-tor-button";
const TOR_PROFILE_DIR = "veilryn-tor";
// Author sheets from a data: URI can't use -moz-context-properties, so each
// state gets its own icon with the colour baked in.
const icon = color =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="${color}" fill-rule="evenodd">` +
      '<path d="M8 1.1a6.9 6.9 0 0 0 0 13.8z"/>' + // solid half
      '<path d="M8 1.1a6.9 6.9 0 1 1 0 13.8 6.9 6.9 0 0 1 0-13.8zM8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2z"/>' + // outer ring
      '<path d="M9 3.6A4.4 4.4 0 0 1 9 12.4v-1.1A3.3 3.3 0 0 0 9 4.7zM9 6A2 2 0 0 1 9 10V8.9A.9.9 0 0 0 9 7.1z"/></svg>'
  );
const SHEET =
  "data:text/css," +
  encodeURIComponent(`
  #${BUTTON_ID} { display: flex !important; order: 1; gap: 4px; padding-inline: 6px !important; align-items: center;
    width: auto !important; min-width: max-content !important; }
  #${BUTTON_ID} > .urlbar-icon { list-style-image: url("${icon("#E5E5E8")}"); width: 16px; height: 16px; }
  #${BUTTON_ID} > label { margin: 0; font-size: 10px; font-weight: 700; letter-spacing: .08em; }
  #${BUTTON_ID}[torstate="off"] > label { display: none; }
  #${BUTTON_ID}[torstate="off"] > .urlbar-icon { list-style-image: url("${icon("#85858B")}"); }
  #${BUTTON_ID}[torstate="connecting"] > .urlbar-icon,
  #${BUTTON_ID}[torstate="idle"] > .urlbar-icon { list-style-image: url("${icon("#B5B5BA")}"); }
  #${BUTTON_ID}[torstate="connected"] { background: #E5E5E8 !important; color: #000 !important; }
  #${BUTTON_ID}[torstate="connected"] > .urlbar-icon { list-style-image: url("${icon("#000000")}"); }
  #${BUTTON_ID}[torstate="failed"] { outline: 1px dashed currentColor; outline-offset: -2px; }
  /* Every Tor-mode window: a light bar across the top, so it can't pass for a normal window. */
  :root[veilryn-tormode] #navigator-toolbox { border-top: 2px solid #E5E5E8 !important; }
`);

/** One of: off (normal Veilryn), idle (not connected yet), connecting, connected, failed. */
function torState() {
  if (!VeilrynTorMode.isTorProfile) {
    return { state: "off", label: "", tip: "Tor network: off. Click to open a Tor-mode window (a separate Veilryn instance)." };
  }
  const failure = Services.prefs.getStringPref(PREF_FAILURE, "");
  if (failure) {
    return { state: "failed", label: "TOR !", tip: `Tor mode refused to start, so nothing is connected:\n${failure}` };
  }
  if (!VeilrynTorMode._started) {
    return { state: "connecting", label: "TOR", tip: "Starting Tor..." };
  }
  const stage = lazy.TorConnect.stage;
  const progress = stage.bootstrappingStatus?.progress ?? 0;
  switch (stage.name) {
    case "Bootstrapped":
      return { state: "connected", label: "TOR", tip: "Connected to the Tor network. Click to close Tor mode." };
    case "Start":
    case "Offline":
      return { state: "idle", label: "TOR", tip: "Not connected to the Tor network yet; pages will not load. Click to connect." };
    case "Loading":
    case "Bootstrapping":
      return { state: "connecting", label: `TOR ${progress}%`, tip: `Connecting to the Tor network (${progress}%). Web requests are blocked until this finishes.` };
    default: {
      const why = stage.error ? `\n${stage.error.message}` : "";
      return { state: "failed", label: "TOR !", tip: `Not connected to the Tor network (${stage.name}). Pages will not load; nothing falls back to a direct connection.${why}\nClick to retry or close Tor mode.` };
    }
  }
}

Object.assign(VeilrynTorMode, {
  /** Adds the button to every new browser window (all profiles). */
  initWindows() {
    Services.obs.addObserver(win => this._prepareWindow(win.document), "browser-window-before-show");
    if (this.isTorProfile) {
      for (const topic of ["torconnect:stage-change", "torconnect:bootstrap-progress"]) {
        Services.obs.addObserver(() => this._updateAll(), topic);
      }
    }
  },

  _prepareWindow(doc) {
    if (doc.getElementById(BUTTON_ID)) {
      return;
    }
    const win = doc.defaultView;
    win.windowUtils.loadSheetUsingURIString(SHEET, win.windowUtils.AUTHOR_SHEET);
    if (this.isTorProfile) {
      doc.documentElement.setAttribute("veilryn-tormode", "true");
    }
    const button = doc.createXULElement("hbox");
    button.id = BUTTON_ID;
    button.className = "urlbar-page-action";
    button.setAttribute("role", "button");
    const image = doc.createXULElement("image");
    image.className = "urlbar-icon";
    const label = doc.createXULElement("label");
    button.append(image, label);
    // The circuit panel opens on the press: Wayland compositors dismiss a popup opened by the later click (after the
    // release). The rest (dialogs, starting Tor mode) stays on click.
    const opensPanel = () => this.isTorProfile && torState().state === "connected";
    button.addEventListener("mousedown", event => {
      if (event.button === 0 && opensPanel()) {
        this._toggleCircuitPanel(win);
      }
    });
    button.addEventListener("click", event => {
      if (event.button === 0 && !opensPanel()) {
        this._onClick(win);
      }
    });
    button.addEventListener("keypress", event => {
      if (event.key === "Enter" || event.key === " ") {
        this._onClick(win);
      }
    });
    doc.getElementById("page-action-buttons").append(button);
    if (this.isTorProfile) {
      this._prepareCircuitUI(doc);
    }
    this._update(doc);
  },

  _updateAll() {
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      this._update(win.document);
    }
  },

  _update(doc) {
    const button = doc.getElementById(BUTTON_ID);
    if (!button) {
      return;
    }
    const { state, label, tip } = torState();
    button.setAttribute("torstate", state);
    button.setAttribute("tooltiptext", tip);
    button.setAttribute("aria-label", tip);
    button.querySelector("label").setAttribute("value", label);
    // Tor mode, connected: the panel is anchored to this button; close it if the connection goes.
    if (state !== "connected") {
      doc.getElementById(CIRCUIT_PANEL_ID)?.hidePopup();
    }
  },

  _onClick(win) {
    if (!this.isTorProfile) {
      this.openTorInstance();
      return;
    }
    const { state } = torState();
    const prompt = Services.prompt;
    if (state === "idle" && this._started && lazy.TorConnect.canBeginNormalBootstrap) {
      lazy.TorConnect.beginBootstrapping();
    } else if (state === "connected") {
      this._toggleCircuitPanel(win);
    } else if (state === "failed") {
      const flags = prompt.BUTTON_POS_0 * prompt.BUTTON_TITLE_IS_STRING +
        prompt.BUTTON_POS_1 * prompt.BUTTON_TITLE_IS_STRING + prompt.BUTTON_POS_2 * prompt.BUTTON_TITLE_CANCEL;
      const choice = prompt.confirmEx(win, "Tor mode is not connected",
        `${torState().tip}`, flags, "Retry", "Close Tor mode", null, null, {});
      if (choice === 0 && this._started) {
        if (lazy.TorConnect.stage.name === "ProviderStopped") {
          lazy.TorConnect.restartProvider();
        } else {
          lazy.TorConnect.beginBootstrapping();
        }
      } else if (choice === 1) {
        Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
      }
    }
  },

  /**
   * From normal Veilryn: start the Tor-mode instance, a separate process with
   * its own profile in the profiles folder (created on first use). If it is
   * already running, Firefox's remoting hands the request to it, which opens
   * a new Tor-mode window there.
   */
  openTorInstance() {
    // Portable: next to the portable copy's own Profile folder (<folder>\Veilryn\firefox.exe ->
    // <folder>\TorProfile), so Tor mode leaves nothing in the computer's AppData either.
    const portable = lazy.isPortable();
    const dir = portable
      ? Services.dirsvc.get("XREExeF", Ci.nsIFile).parent.parent
      : Services.dirsvc.get("DefProfRt", Ci.nsIFile);
    dir.append(portable ? "TorProfile" : TOR_PROFILE_DIR);
    if (!dir.exists()) {
      dir.create(Ci.nsIFile.DIRECTORY_TYPE, 0o700);
    }
    // user.js is re-applied at every start: the profile stays the Tor profile.
    const userJs = dir.clone();
    userJs.append("user.js");
    const marker = `user_pref("${PREF_TOR_PROFILE}", true);\n`;
    const fos = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(Ci.nsIFileOutputStream);
    fos.init(userJs, 0x02 | 0x08 | 0x20, 0o600, 0); // write, create, truncate
    fos.write(marker, marker.length);
    fos.close();
    let exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
    // AppImage: the program lives in a mount that disappears when this instance exits, so start the AppImage file
    // itself (the runtime's APPIMAGE variable); the Tor-mode instance then has its own mount.
    const appImage = Services.env.get("APPIMAGE");
    if (Services.appinfo.OS === "Linux" && appImage.endsWith(".AppImage")) {
      try {
        const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
        file.initWithPath(appImage);
        if (file.isFile() && file.isExecutable()) {
          exe = file;
        }
      } catch (e) {
        console.warn("Tor mode: not starting through the AppImage", e);
      }
    }
    const process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    process.init(exe);
    // --new-instance: without it, a running Veilryn would take the request over
    // remoting and open the window in the normal profile instead.
    process.runwAsync(["-profile", dir.path, "--new-instance"], 3);
  },
});

// --- Circuit panel and New Circuit for This Site -------------------------------------
// Real data only: the relays TorDomainIsolator recorded from tor's CIRC/STREAM
// events for this tab's first party, with addresses, nickname and flags from
// tor's consensus (ns/id) and the country from tor's GeoIP file
// (ip-to-country). Anything tor didn't report is shown as unavailable.

const CIRCUIT_PANEL_ID = "veilryn-tor-circuit-panel";
const CIRCUIT_SHEET =
  "data:text/css," +
  encodeURIComponent(`
  panel#${CIRCUIT_PANEL_ID} { --panel-background: transparent; --panel-border-color: transparent;
    --panel-shadow: none; --panel-padding: 0; }
  /* The rail: you, guard, middle, exit, site. One 1px line; diamonds centred on it (x = 7.5px) and on
     each title line (7px padding + half of the 16px line); a pulse of constant speed runs down it. */
  #${CIRCUIT_PANEL_ID} .vt-rail { position: relative; isolation: isolate; padding-inline-start: 26px; margin: 4px 0 12px; }
  #${CIRCUIT_PANEL_ID} .vt-rail::before, #${CIRCUIT_PANEL_ID} .vt-rail::after { content: ""; position: absolute;
    left: 7px; top: 15px; bottom: 10px; width: 1px; z-index: 0; }
  #${CIRCUIT_PANEL_ID} .vt-rail::before { background: #414146; }
  #${CIRCUIT_PANEL_ID} .vt-rail::after {
    background: linear-gradient(180deg, transparent 0 33.33%, #FFF 44%, #FFF 50%, transparent 61% 100%) 0 0 / 100% 300% no-repeat;
    animation: vt-pulse 2.4s linear infinite; }
  @keyframes vt-pulse { from { background-position: 0 100%; } to { background-position: 0 0%; } }
  @media (prefers-reduced-motion: reduce) { #${CIRCUIT_PANEL_ID} .vt-rail::after { animation: none; } }
  #${CIRCUIT_PANEL_ID} .vt-node { position: relative; padding: 7px 0 9px; }
  #${CIRCUIT_PANEL_ID} .vt-node + .vt-node { border-top: 1px solid #1D1D20; }
  #${CIRCUIT_PANEL_ID} .vt-node::before { content: ""; position: absolute; z-index: 1; left: -22px; top: 11.5px; width: 7px; height: 7px;
    box-sizing: border-box; background: #0B0B0D; border: 1px solid #85858B; transform: rotate(45deg); }
  #${CIRCUIT_PANEL_ID} .vt-end::before { background: #FFF; border-color: #FFF; }
  #${CIRCUIT_PANEL_ID} .vt-end { padding-bottom: 2px; }
  #${CIRCUIT_PANEL_ID} .vt-name { display: block; font-size: 12px; line-height: 16px; letter-spacing: .06em; color: #E5E5E8; overflow-wrap: anywhere; }
  #${CIRCUIT_PANEL_ID} .vt-end .vt-name { color: #FFF; }
  #${CIRCUIT_PANEL_ID} .vt-line { display: block; margin: 1px 0; font-size: 11px; color: #B5B5BA; overflow-wrap: anywhere; -moz-user-select: text; }
  #${CIRCUIT_PANEL_ID} .vt-line b { display: inline-block; width: 74px; color: #85858B; font-weight: 400; }
  #${CIRCUIT_PANEL_ID} .vt-flag { display: inline-block; margin: 0 4px 2px 0; padding: 1px 5px; border: 1px solid #303034;
    font-size: 9px; letter-spacing: .08em; text-transform: uppercase; color: #B5B5BA; }
  #${CIRCUIT_PANEL_ID} .vt-actions { display: flex; gap: 8px; }
  #${CIRCUIT_PANEL_ID} .vt-actions > * { flex: 1; }
  #${CIRCUIT_PANEL_ID} .vt-close { width: 100%; margin-top: 8px; }
`);

const HTML_NS = "http://www.w3.org/1999/xhtml";
function h(doc, tag, attrs = {}, ...children) {
  const el = doc.createElementNS(HTML_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") {
      el.textContent = v;
    } else if (v !== null && v !== undefined && v !== false) {
      el.setAttribute(k, v);
    }
  }
  el.append(...children.filter(Boolean));
  return el;
}

/**
 * The first-party domain a tab's requests are isolated under. A copy of Tor
 * Browser's getDomainForBrowser (TorDomainIsolator.sys.mjs, not exported):
 * the principal's firstPartyDomain, or the real site for error pages.
 */
function firstPartyFor(browser) {
  let fpd = browser.contentPrincipal.originAttributes.firstPartyDomain;
  const { documentURI, currentURI } = browser;
  if (
    documentURI?.schemeIs("about") &&
    ["about:neterror", "about:certerror", "about:httpsonlyerror"].some(x => documentURI.spec.startsWith(x)) &&
    currentURI && (currentURI.schemeIs("http") || currentURI.schemeIs("https"))
  ) {
    try {
      fpd = Services.eTLD.getBaseDomainFromHost(currentURI.host);
    } catch (e) {
      fpd = currentURI.host;
    }
  }
  return fpd;
}

function formatFingerprint(fp) {
  return fp ? fp.toUpperCase().match(/.{1,4}/g).join(" ") : "Unavailable";
}

let regionNames = null;
function regionName(code) {
  if (!code) {
    return "Unavailable";
  }
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return `${regionNames.of(code)} (${code})`;
  } catch (e) {
    return code;
  }
}

Object.assign(VeilrynTorMode, {
  _prepareCircuitUI(doc) {
    const win = doc.defaultView;
    win.windowUtils.loadSheetUsingURIString(CIRCUIT_SHEET, win.windowUtils.AUTHOR_SHEET);

    const panel = doc.createXULElement("panel");
    panel.id = CIRCUIT_PANEL_ID;
    panel.setAttribute("type", "arrow");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "This site's Tor circuit");
    panel.setAttribute("noautofocus", "true");
    panel.addEventListener("popupshowing", () => this._renderCircuit(win));
    doc.getElementById("mainPopupSet").append(panel);

    // Keep an open panel current: new circuits, tab switches, navigation.
    const refresh = () => panel.state === "open" && this._renderCircuit(win);
    win.gBrowser.tabContainer.addEventListener("TabSelect", refresh);
    win.gBrowser.addProgressListener({
      onLocationChange: refresh,
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    });
    const observer = { observe: refresh };
    Services.obs.addObserver(observer, "TorCircuitChange");
    win.addEventListener("unload", () => Services.obs.removeObserver(observer, "TorCircuitChange"), { once: true });

    this._addMenuItems(win);
  },

  /** Clicking the Tor button (connected) opens or closes the circuit panel under it. */
  _toggleCircuitPanel(win) {
    const doc = win.document;
    const panel = doc.getElementById(CIRCUIT_PANEL_ID);
    if (panel.state === "open" || panel.state === "showing") {
      panel.hidePopup();
    } else {
      panel.openPopup(doc.getElementById(BUTTON_ID), "bottomright topright", 0, 0, false);
    }
  },

  _renderCircuit(win) {
    const doc = win.document;
    const panel = doc.getElementById(CIRCUIT_PANEL_ID);
    const browser = win.gBrowser.selectedBrowser;
    const uri = browser.currentURI;
    const isWeb = uri && (uri.schemeIs("http") || uri.schemeIs("https"));
    const domain = isWeb ? firstPartyFor(browser) : "";
    let circuits = [];
    if (domain && this._bootstrapped) {
      circuits = lazy.TorDomainIsolator.getCircuits(
        browser, domain, browser.contentPrincipal.originAttributes.userContextId
      );
    }
    const circuit = circuits[0] ?? [];

    const roleOf = (node, i, n) => {
      if (node.bridgeType !== null && i === 0) {
        return node.bridgeType ? `Bridge (${node.bridgeType === "meek_lite" ? "meek" : node.bridgeType})` : "Bridge";
      }
      return i === 0 ? "Guard" : i === n - 1 ? (domain.endsWith(".onion") ? "Relay" : "Exit") : "Middle";
    };
    const node = (label, ...lines) => h(doc, "div", { class: "vt-node" },
      h(doc, "span", { class: "vt-name vp-display", text: label }), ...lines);
    const line = (key, value) => h(doc, "span", { class: "vt-line" }, h(doc, "b", { text: key }), value);
    const relays = circuit.map((n, i) => node(
      `${roleOf(n, i, circuit.length)} · ${n.nickname ?? (n.bridgeType !== null ? "(bridge)" : "Nickname unavailable")}`,
      line("Fingerprint", formatFingerprint(n.fingerprint)),
      line("IP", n.ipAddrs?.length ? n.ipAddrs.join(", ") : "Unavailable"),
      line("Country", regionName(n.regionCode)),
      line("Flags", n.flags?.length
        ? h(doc, "span", {}, ...n.flags.map(f => h(doc, "span", { class: "vt-flag", text: f })))
        : "Unavailable"),
    ));
    // Endpoints: you at the top, the site after the exit (or the onion service's rendezvous).
    const you = node("You");
    you.classList.add("vt-end");
    const site = node(domain || uri?.spec || "This page");
    site.classList.add("vt-end");

    const status = !isWeb ? "This page doesn't use the network."
      : !this._bootstrapped ? "Not connected to the Tor network: no circuit."
      : !circuit.length ? "No circuit recorded for this site yet. It appears once the site loads something over Tor."
      : `The circuit tor reported for this site's latest connection (${circuit.length} relays${circuits.length > 1 ? `; this site uses ${circuits.length} circuits together, showing the first` : ""}). Tor may close it later; reopen this panel to see the current one.`;

    const button = (text, onClick, { disabled = false, extra = "" } = {}) => {
      const b = h(doc, "button", { class: `vp-btn vp-display ${extra}`.trim(), disabled: disabled || null, text });
      b.addEventListener("click", onClick);
      return b;
    };
    const newCircuit = button("New circuit", () => {
      panel.hidePopup();
      this.newCircuit(win);
    }, { disabled: !(isWeb && this._bootstrapped) });
    const newIdentity = button("New identity", () => {
      panel.hidePopup();
      this.newIdentity(win);
    });
    const closeMode = button("Close Tor mode", () => {
      panel.hidePopup();
      const prompt = Services.prompt;
      if (prompt.confirmEx(win, "Close Tor mode",
        "Close every Tor-mode window? Tor-mode browsing data is not kept.",
        prompt.STD_YES_NO_BUTTONS, null, null, null, null, {}) === 0) {
        Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
      }
    }, { extra: "vt-close" });

    const content = h(doc, "div", { class: "vp-root" },
      h(doc, "div", { class: "vp-column vp-frame" },
        h(doc, "div", { class: "vp-scroll" },
          h(doc, "section", { class: "vp-sec", "aria-label": "This site's Tor circuit" },
            h(doc, "span", { class: "vp-cap", text: "Tor circuit" }),
            relays.length
              ? h(doc, "div", { class: "vt-rail" }, you, ...relays, site)
              : null,
            h(doc, "span", { class: "vp-note", text: status }),
          ),
          h(doc, "section", { class: "vp-sec" },
            h(doc, "span", { class: "vp-cap", text: "Reset" }),
            h(doc, "div", { class: "vt-actions" }, newCircuit, newIdentity),
            h(doc, "span", { class: "vp-note", text: "New circuit changes the relays this site uses and reloads it; other sites keep theirs, and cookies and logins stay. New identity closes every Tor window and tab, clears cookies, site data and sign-ins, and uses new circuits everywhere. Neither removes what sites already learned." }),
            closeMode,
          ),
        ),
      ),
    );
    panel.replaceChildren(content);
  },

  /** New Circuit for This Site: Tor Browser's mechanism (a new isolation nonce, then reload). */
  newCircuit(win) {
    const browser = win.gBrowser.selectedBrowser;
    const uri = browser.currentURI;
    if (!this._bootstrapped || !uri || !(uri.schemeIs("http") || uri.schemeIs("https"))) {
      return;
    }
    lazy.TorDomainIsolator.newCircuitForBrowser(browser);
  },

  /** Main menu and site-information entries (both built lazily by Firefox). */
  _addMenuItems(win) {
    const doc = win.document;
    const makeItem = (id, label, command) => {
      const item = doc.createXULElement("toolbarbutton");
      item.id = id;
      item.className = "subviewbutton";
      item.setAttribute("label", label);
      item.addEventListener("command", () => command());
      return item;
    };
    win.PanelUI?.panel?.addEventListener("popupshowing", () => {
      const anchor = doc.getElementById("appMenu-new-private-window-button2");
      if (anchor && !doc.getElementById("appMenu-veilryn-new-circuit")) {
        anchor.after(
          makeItem("appMenu-veilryn-new-identity", "New Identity", () => this.newIdentity(win)),
          makeItem("appMenu-veilryn-new-circuit", "New Circuit for This Site", () => this.newCircuit(win)));
      }
      const item = doc.getElementById("appMenu-veilryn-new-circuit");
      if (item) {
        item.disabled = !this._bootstrapped;
      }
    });
    // The site-information panel is created from a template on first use.
    win.addEventListener("popupshowing", e => {
      if (e.target.id !== "identity-popup") {
        return;
      }
      const footer = doc.getElementById("identity-popup-clear-sitedata-footer");
      if (footer && !doc.getElementById("identity-popup-veilryn-new-circuit")) {
        const box = doc.createXULElement("vbox");
        box.className = "panel-subview-footer-button";
        box.append(doc.createXULElement("toolbarseparator"),
          makeItem("identity-popup-veilryn-new-circuit", "New Circuit for This Site", () => {
            this.newCircuit(win);
            e.target.hidePopup();
          }));
        footer.before(box);
      }
      const item = doc.getElementById("identity-popup-veilryn-new-circuit");
      if (item) {
        item.disabled = !this._bootstrapped;
      }
    });
  },
});

// --- New Identity -------------------------------------------------------------------
// A port of Tor Browser 16.0's New Identity
// (browser/components/newidentity/content/newidentity.js, MPL 2.0), same
// steps and order. It runs only in the Tor-mode instance: normal Veilryn's
// profile is a different profile in a different process and is never touched.

Object.assign(VeilrynTorMode, {
  _newIdentityRunning: false,

  async newIdentity(win) {
    if (!this.isTorProfile || this._newIdentityRunning) {
      return;
    }
    const prompt = Services.prompt;
    const flags = prompt.BUTTON_POS_0 * prompt.BUTTON_TITLE_IS_STRING +
      prompt.BUTTON_POS_1 * prompt.BUTTON_TITLE_CANCEL + prompt.BUTTON_POS_0_DEFAULT;
    const go = prompt.confirmEx(win, "New Identity",
      "Veilryn will close every Tor-mode window and tab, clear this Tor session's cookies, " +
      "site data, cache, history, permissions and sign-ins, and use new Tor circuits for every site. " +
      "Downloads in progress are stopped.\n\n" +
      "It does not remove what websites already learned, and it can't make you anonymous " +
      "to a site you sign in to again. Your normal Veilryn browsing is not touched.",
      flags, "New Identity", null, null, null, {}) === 0;
    if (go) {
      await this._runNewIdentity(win);
    }
  },

  async _runNewIdentity(win) {
    this._newIdentityRunning = true;
    try {
      this._stopAllPages();
      await this._clearSessionState(win);
      // TorDomainIsolator drops every per-site nonce and sends SIGNAL NEWNYM.
      // Before the fresh window exists, so nothing new can load on an old circuit.
      Services.obs.notifyObservers({}, "new-identity-requested");
      const fresh = await this._openFreshWindow(win);
      for (const w of Services.wm.getEnumerator("navigator:browser")) {
        if (w !== fresh) {
          w.close();
        }
      }
      return fresh;
    } finally {
      this._newIdentityRunning = false;
    }
  },

  /** Defence in depth: no script runs or page loads while state is cleared. */
  _stopAllPages() {
    for (const w of Services.wm.getEnumerator("navigator:browser")) {
      for (const browser of w.gBrowser?.browsers ?? []) {
        try {
          if (browser.browsingContext) {
            browser.browsingContext.allowJavascript = false;
          }
          browser.webNavigation?.stop(Ci.nsIWebNavigation.STOP_ALL);
        } catch (e) {
          console.warn("New Identity: could not stop a page", e);
        }
      }
    }
  },

  async _clearSessionState(win) {
    const step = (name, fn) => {
      try {
        fn();
      } catch (e) {
        console.error(`New Identity: ${name} failed`, e);
      }
    };
    // Closed-tab history.
    step("closed tabs", () => {
      const n = Services.prefs.getIntPref("browser.sessionstore.max_tabs_undo");
      Services.prefs.setIntPref("browser.sessionstore.max_tabs_undo", 0);
      Services.prefs.setIntPref("browser.sessionstore.max_tabs_undo", n);
    });
    step("find bar", () => win.gFindBarInitialized && win.gFindBar.close());
    step("session history", () => Services.obs.notifyObservers(null, "browser:purge-session-history"));
    step("HTTP sign-ins", () => Cc["@mozilla.org/network/http-auth-manager;1"].getService(Ci.nsIHttpAuthManager).clearAll());
    step("crypto tokens", () => Cc["@mozilla.org/security/sdr;1"].getService(Ci.nsISecretDecoderRing).logoutAndTeardown());
    step("OCSP cache", () => {
      const ocsp = Services.prefs.getIntPref("security.OCSP.enabled");
      Services.prefs.setIntPref("security.OCSP.enabled", 0);
      Services.prefs.setIntPref("security.OCSP.enabled", ocsp);
    });
    step("site security state", () => Cc["@mozilla.org/ssservice;1"].getService(Ci.nsISiteSecurityService).clearAll());
    step("image cache", () => {
      const imgTools = Cc["@mozilla.org/image/tools;1"].getService(Ci.imgITools);
      imgTools.getImgCacheForDocument(null).clearCache(false);
      for (const w of Services.wm.getEnumerator("navigator:browser")) {
        const doc = w.gBrowser?.selectedBrowser?.contentDocument;
        if (doc) {
          imgTools.getImgCacheForDocument(doc).clearCache(false);
        }
      }
    });
    step("cache", () => Services.cache2.clear());
    step("cookies", () => Services.cookies.removeAll());
    step("site settings", () => {
      const { PrivateBrowsingUtils } = ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
      Cc["@mozilla.org/content-pref/service;1"].getService(Ci.nsIContentPrefService2)
        .removeAllDomains(PrivateBrowsingUtils.privacyContextFromWindow(win));
      const zoom = Services.prefs.getBoolPref("browser.zoom.siteSpecific");
      Services.prefs.setBoolPref("browser.zoom.siteSpecific", !zoom);
      Services.prefs.setBoolPref("browser.zoom.siteSpecific", zoom);
    });
    step("permissions", () => Services.perms.removeAll());
    step("downloads", () => {
      // Stop and forget downloads from this session (Tor Browser stops them by
      // closing the session; Veilryn says so in the confirmation).
      const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
      Downloads.getList(Downloads.ALL).then(async list => {
        for (const d of await list.getAll()) {
          if (!d.stopped) {
            await d.finalize(true);
          }
          await list.remove(d);
        }
      }).catch(e => console.error("New Identity: downloads", e));
    });
    // Everything else Firefox can clear, except saved passwords (as Tor Browser).
    await new Promise(resolve => {
      Services.clearData.deleteData(Services.clearData.CLEAR_ALL ^ Services.clearData.CLEAR_PASSWORDS, {
        onDataDeleted(code) {
          if (code !== Cr.NS_OK) {
            console.error(`New Identity: clear-data service returned ${code}`);
          }
          resolve();
        },
      });
    });
    // Add-ons lose their in-memory state.
    try {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const addons = await AddonManager.getAddonsByTypes(["extension"]);
      const isSearchEngine = async addon => {
        try {
          return !!(await (await fetch(addon.getResourceURI("manifest.json").spec)).json())
            ?.chrome_settings_overrides?.search_provider;
        } catch (e) {
          return false;
        }
      };
      await Promise.all(addons.map(async a => a.isActive && !(await isSearchEngine(a)) && a.reload()));
    } catch (e) {
      console.error("New Identity: reloading add-ons failed", e);
    }
    step("connections", () => Services.obs.notifyObservers(null, "net:prune-all-connections"));
    step("private session", () => Services.obs.notifyObservers(null, "last-pb-context-exited"));
    Services.prefs.savePrefFile(null);
  },

  _openFreshWindow(win) {
    return new Promise(resolve => {
      const fresh = win.OpenBrowserWindow({ private: true });
      fresh.addEventListener("load", () => resolve(fresh), { once: true });
    });
  },
});

/** XPCOM entry point (components.conf: category profile-after-change). */
// --- Session defaults (all Veilryn profiles except the Tor-mode profile) ---------------------
// Brand-new profiles clear history, cookies and cache when Veilryn closes; existing profiles are
// never changed. "New" = browser.migration.version has no value yet at profile-after-change
// (Firefox sets it a moment later, in BrowserGlue). The user is told once, in an infobar.
const PREF_SESSION_DECIDED = "veilryn.session.decided";
const PREF_SESSION_NOTICE = "veilryn.session.notice.pending";
function applySessionDefaults() {
  if (Services.prefs.getBoolPref(PREF_SESSION_DECIDED, false)) {
    return;
  }
  const isNewProfile = !Services.prefs.prefHasUserValue("browser.migration.version");
  if (isNewProfile) {
    Services.prefs.setBoolPref("privacy.sanitize.sanitizeOnShutdown", true);
    Services.prefs.setBoolPref(PREF_SESSION_NOTICE, true);
  }
  Services.prefs.setBoolPref(PREF_SESSION_DECIDED, true);
}
function showSessionNotice(win) {
  if (!Services.prefs.getBoolPref(PREF_SESSION_NOTICE, false)) {
    return;
  }
  Services.prefs.setBoolPref(PREF_SESSION_NOTICE, false);
  win.gNotificationBox?.appendNotification(
    "veilryn-session-cleanup",
    {
      label: "Veilryn clears your history, cookies and cache when it closes. Bookmarks, saved passwords and settings are kept.",
      priority: win.gNotificationBox.PRIORITY_INFO_MEDIUM,
    },
    [
      {
        label: "Keep my history",
        callback: () => Services.prefs.setBoolPref("privacy.sanitize.sanitizeOnShutdown", false),
      },
      {
        label: "Settings",
        callback: () => win.openTrustedLinkIn("about:preferences#veilryn", "tab"),
      },
    ]
  );
}

export class VeilrynTorModeStartup {
  observe(subject, topic) {
    if (topic !== "profile-after-change") {
      return;
    }
    if (VeilrynTorMode.isTorProfile) {
      const problems = VeilrynTorMode.applyPrefs();
      if (problems.length) {
        // Fail closed: no network, no tor, and the reason is kept for the UI.
        Services.io.offline = true;
        Services.prefs.setStringPref(PREF_FAILURE, problems.join("\n"));
        console.error("Veilryn Tor mode refused to start:\n" + problems.join("\n"));
      } else {
        Services.prefs.clearUserPref(PREF_FAILURE);
        VeilrynTorMode._startTor();
      }
    }
    // Security levels: enforce the saved level's prefs and configure NoScript when it starts.
    ChromeUtils.importESModule("resource:///modules/VeilrynSecurityLevel.sys.mjs").VeilrynSecurityLevel.init();
    if (!VeilrynTorMode.isTorProfile) {
      applySessionDefaults();
      Services.obs.addObserver(win => showSessionNotice(win), "browser-delayed-startup-finished");
    }
    VeilrynTorMode.initWindows();
  }
}
