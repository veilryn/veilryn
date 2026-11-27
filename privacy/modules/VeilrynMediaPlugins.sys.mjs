/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn media plugins: DRM (Widevine, from Google) and OpenH264 (video
 * calls, from Cisco) are never downloaded on their own (see
 * branding/firefox/pref/00-veilryn-privacy.js). When a site needs one, this
 * asks: Enable (download it now) or Don't enable (remembered for the site).
 *
 *  - DRM: pages report DRM requests through the content-process topic
 *    "mediakeys-request" (dom/media/eme/MediaKeys.h); VeilrynMediaChild
 *    forwards api-disabled / cdm-disabled / cdm-not-installed. Firefox's own
 *    DRM bar is turned off (browser.eme.ui.enabled) so there's one prompt.
 *  - OpenH264: there's no "needs H.264" signal, so a real call is the cue:
 *    the page negotiates a peer connection (webrtcUI "peer-request-allowed")
 *    and has camera or microphone permission in that tab.
 *
 * Accepting restores exactly that plugin's download prefs (and Firefox's
 * plugin server address, which then also checks it for updates).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  GMPInstallManager: "resource://gre/modules/GMPInstallManager.sys.mjs",
  SitePermissions: "resource:///modules/SitePermissions.sys.mjs",
  webrtcUI: "resource:///modules/webrtcUI.sys.mjs",
});

// Firefox's default (modules/libpref/init/all.js); Veilryn's default is "".
const GMP_MANAGER_URL =
  "https://aus5.mozilla.org/update/3/GMP/%VERSION%/%BUILD_ID%/%BUILD_TARGET%/%LOCALE%/%CHANNEL%/%OS_VERSION%/%DISTRIBUTION%/%DISTRIBUTION_VERSION%/update.xml";

const PLUGINS = {
  drm: {
    permission: "veilryn-drm",
    name: "DRM",
    // media.eme.enabled is also the "Play DRM-controlled content" setting.
    prefs: {
      "media.eme.enabled": true,
      "media.gmp-widevinecdm.enabled": true,
      "media.gmp-widevinecdm.visible": true,
      "media.gmp-widevinecdm.autoupdate": true,
      "media.gmp-widevinecdm.allow-chromium-update": true,
      "media.gmp-widevinecdm-l1.allow-chromium-update": true,
    },
    question: host =>
      `${host} wants to play DRM-protected media (for example streaming video). DRM needs Google's Widevine module, a closed-source plugin downloaded from Google. Enabling it applies to every site.`,
    accept: "Enable DRM",
  },
  openh264: {
    permission: "veilryn-openh264",
    name: "OpenH264",
    prefs: {
      "media.gmp-gmpopenh264.visible": true,
      "media.gmp-gmpopenh264.enabled": true,
      "media.gmp-gmpopenh264.autoupdate": true,
    },
    question: host =>
      `${host} is starting a video or voice call. Some calling services only work with the OpenH264 video codec, downloaded from Cisco. Calls without it fall back to other codecs.`,
    accept: "Enable OpenH264",
  },
};

export const VeilrynMediaPlugins = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    ChromeUtils.registerWindowActor("VeilrynMedia", {
      parent: { esModuleURI: "resource:///modules/VeilrynMediaPlugins.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/VeilrynMediaPlugins.sys.mjs",
        observers: ["mediakeys-request"],
      },
      allFrames: true,
      messageManagerGroups: ["browsers"],
      // Needed to run in web content processes (as Firefox's EncryptedMedia actor);
      // the page side only forwards a status word, which the parent re-checks.
      safeForUntrustedWebProcess: true,
    });
    // webrtcUI's emitter passes only the data (syncedtabs/EventEmitter.sys.mjs).
    lazy.webrtcUI.on("peer-request-allowed", params => this._onPeerConnection(params));
    // Turning on "Play DRM-controlled content" in Settings is consent too.
    Services.prefs.addObserver("media.eme.enabled", () => {
      if (!this._enabling && Services.prefs.getBoolPref("media.eme.enabled", false) && !this.isEnabled("drm")) {
        this.enable("drm").catch(console.error);
      }
    });
  },

  /** True once the user has accepted the plugin (its download prefs are on). */
  isEnabled(kind) {
    return Object.entries(PLUGINS[kind].prefs).every(([p, v]) => Services.prefs.getBoolPref(p, !v) == v);
  },

  /** Restores the plugin's download prefs and installs it now. */
  async enable(kind) {
    this._enabling = true; // our own media.eme.enabled change isn't a second request
    try {
      for (let [p, v] of Object.entries(PLUGINS[kind].prefs)) {
        Services.prefs.setBoolPref(p, v);
      }
    } finally {
      this._enabling = false;
    }
    Services.prefs.setStringPref("media.gmp-manager.url", GMP_MANAGER_URL);
    Services.prefs.clearUserPref("media.gmp-manager.lastCheck"); // check right away
    let result = await new lazy.GMPInstallManager().simpleCheckAndInstall();
    if (result?.status == "failed" || result?.status == "too-frequent-no-check") {
      throw new Error(`${PLUGINS[kind].name} couldn't be downloaded (${result.status})`);
    }
    return result;
  },

  _denied(principal, kind) {
    return Services.perms.testExactPermissionFromPrincipal(principal, PLUGINS[kind].permission) == Services.perms.DENY_ACTION;
  },

  /** Shows the Enable / Don't enable bar for a tab, once per page. */
  ask(browser, principal, kind, onEnabled) {
    let gBrowser = browser?.getTabBrowser?.();
    if (!gBrowser || !principal?.isContentPrincipal || this._denied(principal, kind)) {
      return;
    }
    let box = gBrowser.getNotificationBox(browser);
    let id = `veilryn-media-${kind}`;
    if (box.getNotificationWithValue(id)) {
      return;
    }
    let p = PLUGINS[kind];
    box.appendNotification(
      id,
      { label: p.question(principal.host || principal.origin), priority: box.PRIORITY_INFO_HIGH },
      [
        {
          label: p.accept,
          accessKey: "E",
          callback: () => {
            this._install(browser, kind, onEnabled);
          },
        },
        {
          label: "Don't enable",
          accessKey: "D",
          callback: () => {
            // Private windows keep this for the session only (permission manager).
            Services.perms.addFromPrincipal(principal, p.permission, Services.perms.DENY_ACTION);
          },
        },
      ]
    );
  },

  async _install(browser, kind, onEnabled) {
    let box = browser.getTabBrowser().getNotificationBox(browser);
    let note = (label, priority = box.PRIORITY_INFO_MEDIUM) =>
      box.appendNotification(`veilryn-media-${kind}-status`, { label, priority }, []);
    let name = PLUGINS[kind].name;
    try {
      await note(`Downloading ${name}…`);
      await this.enable(kind);
      box.getNotificationWithValue(`veilryn-media-${kind}-status`)?.close();
      onEnabled?.();
    } catch (e) {
      console.error(e);
      box.getNotificationWithValue(`veilryn-media-${kind}-status`)?.close();
      note(`${name} couldn't be downloaded. Check your connection and try again.`, box.PRIORITY_WARNING_MEDIUM);
    }
  },

  /** A page in this tab asked for DRM. */
  onDrmRequest(browser, principal, status) {
    if (!this.isEnabled("drm") || status == "cdm-not-installed") {
      this.ask(browser, principal, "drm", () => browser.reload());
    }
  },

  /**
   * A page is negotiating a peer connection (Firefox signals this at
   * createOffer/createAnswer, PeerConnection.sys.mjs _getPermission). Ask only
   * if it's a real call: the page also has camera or microphone permission in
   * this tab. Scripts that open connections to probe IPs never have that.
   */
  _onPeerConnection(params) {
    if (this.isEnabled("openh264") || !params?.innerWindowID) {
      return;
    }
    let wgp = WindowGlobalParent.getByInnerWindowId(params.innerWindowID);
    let browser = wgp?.browsingContext?.top?.embedderElement;
    let principal = wgp?.documentPrincipal;
    if (!browser || !principal?.isContentPrincipal) {
      return;
    }
    let SP = lazy.SitePermissions;
    let inCall = ["camera", "microphone"].some(id => SP.getForPrincipal(principal, id, browser).state == SP.ALLOW);
    if (!inCall) {
      return;
    }
    this.ask(browser, principal, "openh264", () => {
      let box = browser.getTabBrowser().getNotificationBox(browser);
      box.appendNotification("veilryn-media-openh264-done", {
        label: "OpenH264 is installed. Rejoin the call to use it.",
        priority: box.PRIORITY_INFO_MEDIUM,
      }, []);
    });
  },
};

/** Browser side: DRM requests from pages in a tab. */
export class VeilrynMediaParent extends JSWindowActorParent {
  receiveMessage(msg) {
    if (msg.name != "VeilrynMedia:DRM") {
      return;
    }
    let browser = this.browsingContext.top.embedderElement;
    let status = String(msg.data?.status || "");
    if (["api-disabled", "cdm-disabled", "cdm-not-installed"].includes(status)) {
      VeilrynMediaPlugins.onDrmRequest(browser, this.manager.documentPrincipal, status);
    }
  }
}

/** Page side: forwards the page's DRM request status. */
export class VeilrynMediaChild extends JSWindowActorChild {
  observe(subject, topic, data) {
    if (topic != "mediakeys-request") {
      return;
    }
    try {
      let { status } = JSON.parse(data);
      this.sendAsyncMessage("VeilrynMedia:DRM", { status });
    } catch (e) {}
  }
}
