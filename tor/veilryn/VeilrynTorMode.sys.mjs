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
});

export const PREF_TOR_PROFILE = "veilryn.tormode.profile";
export const PREF_FAILURE = "veilryn.tormode.failure";

// Not Tor Browser's 9150/9151 (or a system tor's 9050/9051), so Veilryn's
// Tor mode and Tor Browser can run at the same time.
export const SOCKS_PORT = 9160;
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
  ["network.proxy.socks_port", SOCKS_PORT, true], // Veilryn port
  ["network.proxy.socks_version", 5, true],
  ["network.proxy.socks_remote_dns", true, true],
  ["network.proxy.socks5_remote_dns", true, true],
  ["network.proxy.no_proxies_on", "", true],
  ["network.proxy.allow_hijacking_localhost", true, true],
  ["network.proxy.fast_path_system_direct", false, true],
  ["network.proxy.failover_direct", false, true],
  ["network.proxy.allow_bypass", false, true],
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
  ["network.protocol-handler.external-default", false, false],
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
  ["extensions.torlauncher.control_port_use_ipc", false, true],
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
        if (locked && Services.prefs.prefHasUserValue(name)) {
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
   */
  _applyPaths(branch, problems) {
    try {
      const bin = Services.dirsvc.get("XREExeF", Ci.nsIFile).parent;
      const torDir = bin.clone();
      torDir.append("tor");
      const path = (base, ...parts) => {
        const f = base.clone();
        parts.forEach(p => f.append(p));
        return f.path;
      };
      const profile = Services.dirsvc.get("ProfD", Ci.nsIFile);
      const paths = {
        tor: path(torDir, "tor.exe"),
        "torrc-defaults": path(torDir, "data", "torrc-defaults"),
        torappdatadir: path(torDir, "data"),
        "pt-startup-dir": torDir.path,
        torrc: path(profile, "tor", "torrc"),
        tordatadir: path(profile, "tor", "data"),
        toronionauthdir: path(profile, "tor", "onion-auth"),
      };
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
    lazy.TorSettings.init();
    lazy.TorProviderBuilder.init();
    lazy.TorConnect.init();
    lazy.TorDomainIsolator.init();
    Services.obs.addObserver(this, "quit-application-granted");
    this._started = true;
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
    if (topic === "quit-application-granted" && this._started) {
      this._stopTor();
    }
  },
};

// --- The address-bar button -------------------------------------------------------
// Normal Veilryn: "Tor network: off"; clicking opens (or focuses) the Tor-mode
// instance. Tor-mode instance: connecting (with progress) / connected /
// failed, from TorConnect; "connected" only once tor reports bootstrap 100%
// ("Done": a circuit is open). Neutral icon (three linked relays), not the
// Tor onion logo (trademark; docs/tor-mode-plan.md section 10).

const BUTTON_ID = "veilryn-tor-button";
const TOR_PROFILE_DIR = "veilryn-tor";
const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="context-fill">' +
      '<circle cx="2.5" cy="8" r="2"/><circle cx="8" cy="3.5" r="2"/><circle cx="13.5" cy="8" r="2"/>' +
      '<path d="M3.6 6.9 6.9 4.6M9.1 4.6l3.3 2.3" stroke="context-fill" stroke-width="1.2" fill="none"/>' +
      '<path d="M3 12.5h10" stroke="context-fill" stroke-width="1.2" opacity=".5"/></svg>'
  );
const SHEET =
  "data:text/css," +
  encodeURIComponent(`
  #${BUTTON_ID} { display: flex !important; order: 1; gap: 4px; padding-inline: 6px !important; align-items: center;
    width: auto !important; min-width: max-content !important; }
  #${BUTTON_ID} > .urlbar-icon { list-style-image: url("${ICON}"); }
  #${BUTTON_ID} > label { margin: 0; font-size: 10px; font-weight: 700; letter-spacing: .08em; }
  #${BUTTON_ID}[torstate="off"] > label { display: none; }
  #${BUTTON_ID}[torstate="connecting"] > .urlbar-icon,
  #${BUTTON_ID}[torstate="idle"] > .urlbar-icon { opacity: .55; }
  #${BUTTON_ID}[torstate="connected"] { background: #E5E5E8 !important; color: #000 !important; }
  #${BUTTON_ID}[torstate="connected"] > .urlbar-icon { fill: #000 !important; }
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
      return { state: "connecting", label: `TOR ${progress}%`, tip: `Connecting to the Tor network (${progress}%). Nothing is sent until this finishes.` };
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
    button.addEventListener("click", event => {
      if (event.button === 0) {
        this._onClick(win);
      }
    });
    button.addEventListener("keypress", event => {
      if (event.key === "Enter" || event.key === " ") {
        this._onClick(win);
      }
    });
    doc.getElementById("page-action-buttons").append(button);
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
      const close = prompt.confirmEx(win, "Close Tor mode",
        "Close every Tor-mode window? Tor-mode browsing data is not kept.",
        prompt.STD_YES_NO_BUTTONS, null, null, null, null, {}) === 0;
      if (close) {
        Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
      }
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
    const dir = Services.dirsvc.get("DefProfRt", Ci.nsIFile);
    dir.append(TOR_PROFILE_DIR);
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
    const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
    const process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    process.init(exe);
    process.runwAsync(["-profile", dir.path], 2);
  },
});

/** XPCOM entry point (components.conf: category profile-after-change). */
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
    VeilrynTorMode.initWindows();
  }
}
