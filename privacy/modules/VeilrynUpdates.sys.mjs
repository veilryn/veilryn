/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn updates (docs/update-architecture.md). Firefox's own updater is off (distribution/policies.json).
 * This optional check (off by default, Settings > Veilryn > Updates) reads Veilryn's signed update files from
 * GitHub Pages about once a day. A newer, verified release shows a bar; "Update now" downloads the package, checks
 * its signed size and SHA-256 and hands it to the installer for this OS. No cookies or identifiers are sent; the
 * server sees the IP address and the browser's user agent. A build without root keys falls back to a notice
 * with a download link (from the GitHub releases API).
 *
 * Versions are <Firefox version>-<veilryn.release>, e.g. 161.0-2.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  VeilrynPrivacy: "resource:///modules/VeilrynPrivacy.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});
import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import { UPDATE_ROOT_KEYS, UpdateError, verifyDelegations, verifyFile, verifyManifest } from "resource:///modules/VeilrynUpdateVerify.sys.mjs";
import { currentTarget, installers, isPortable } from "resource:///modules/VeilrynUpdatePlatform.sys.mjs";

const PREF_ENABLED = "veilryn.update.check";
const PREF_LAST = "veilryn.update.lastCheck";
// Highest delegations version ever verified here: a lower one is refused (rollback protection).
const PREF_DELEGATIONS = "veilryn.update.delegationsVersion";
// The repository is also named in privacy/core/src/updates.rs.
const LATEST_URL = "https://api.github.com/repos/veilryn/veilryn/releases/latest";
const DAY_SECONDS = 24 * 60 * 60;
// Signed metadata (docs/update-architecture.md): delegations.json, and latest-<os>-<arch>.json, each with a .sig.
// Served by GitHub Pages from the gh-pages branch (build/release-publish.ps1 puts them there); the installer itself
// is a GitHub release asset named in the signed manifest.
const BASE_URL = "https://veilryn.github.io/veilryn/update/";
const MAX_META_BYTES = 64 * 1024;

export const VeilrynUpdates = {
  // Overridable by tests only (no pref: a pref must not be able to swap the trust root).
  _keys: UPDATE_ROOT_KEYS,
  _baseUrl: BASE_URL,
  _target: null, // test override of currentTarget()
  _installers: installers,
  _portable: isPortable,

  get version() {
    return `${AppConstants.MOZ_APP_VERSION}-${Services.prefs.getIntPref("veilryn.release", 1)}`;
  },

  get target() {
    return this._target || currentTarget();
  },

  init() {
    // Not right at startup: let the first window and its pages load first.
    lazy.setTimeout(() => this._maybeCheck(), 60 * 1000);
    // Browsers stay open for days; look again every hour whether a day has passed.
    lazy.setInterval(() => this._maybeCheck(), 60 * 60 * 1000);
    Services.prefs.addObserver(PREF_ENABLED, () => this._maybeCheck());
  },

  _maybeCheck() {
    let now = Math.floor(Date.now() / 1000);
    let last = Services.prefs.getIntPref(PREF_LAST, 0);
    if (!Services.prefs.getBoolPref(PREF_ENABLED, false) || Services.io.offline ||
        (now - last < DAY_SECONDS && last <= now)) {
      return;
    }
    this.check().catch(e => console.warn("Veilryn update check:", e.message));
  },

  /**
   * Asks GitHub; shows the notice when there's a newer version. Returns
   * { newer, version, url }, or throws with a readable message.
   */
  async check() {
    Services.prefs.setIntPref(PREF_LAST, Math.floor(Date.now() / 1000));
    // With root keys built in, only verified metadata is trusted. Without them (an
    // unconfigured build) the old notice-with-a-link still works: it installs nothing.
    return this._keys.length ? this._checkSigned() : this._checkGitHub();
  },

  async _fetch(url, maxBytes) {
    if (!/^(https:\/\/|http:\/\/127\.0\.0\.1[:/])/.test(url)) {
      throw new Error("Refusing a non-https update address.");
    }
    let response;
    try {
      response = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "follow" });
    } catch (e) {
      throw new Error("Couldn't reach the update server.");
    }
    if (!response.ok) {
      let error = new Error(`The update server answered ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    let length = Number(response.headers.get("content-length") || 0);
    if (length > maxBytes) {
      throw new Error("The update server's answer is larger than expected.");
    }
    return response;
  },

  /** A small signed text file and its signature, from the update address. */
  async _fetchSigned(name) {
    let text = await (await this._fetch(this._baseUrl + name, MAX_META_BYTES)).text();
    let signature = (await (await this._fetch(this._baseUrl + name + ".sig", MAX_META_BYTES)).text()).trim();
    if (text.length > MAX_META_BYTES) {
      throw new Error("The update metadata is larger than expected.");
    }
    return { text, signature };
  },

  async _checkSigned() {
    let now = Math.floor(Date.now() / 1000);
    let target = this.target;
    if (!target.os || !target.arch) {
      throw new Error("Signed updates are not available for this system.");
    }
    // 1. Root-signed delegations: which keys may authorise releases for each operating system.
    let { text: dText, signature: dSig } = await this._fetchSigned("delegations.json");
    let delegations = await verifyDelegations({
      text: dText,
      signature: dSig,
      rootKeys: this._keys,
      now,
      minVersion: Services.prefs.getIntPref(PREF_DELEGATIONS, 0),
    });
    Services.prefs.setIntPref(PREF_DELEGATIONS, delegations.version);
    // 2. This platform's release manifest, signed by a key delegated for this operating system.
    let signed;
    try {
      signed = await this._fetchSigned(`latest-${target.os}-${target.arch}.json`);
    } catch (e) {
      if (e.status == 404) {
        return { newer: false, version: this.version, url: "" }; // nothing published for this platform yet
      }
      throw e;
    }
    let manifest;
    try {
      manifest = await verifyManifest({ manifestText: signed.text, signature: signed.signature, delegations, now, current: this.version, target });
    } catch (e) {
      if (e instanceof UpdateError && e.code == "rollback") {
        return { newer: false, version: this.version, url: "" }; // up to date (or an older offer: ignored)
      }
      throw e;
    }
    let result = { newer: true, version: manifest.version, url: manifest.page || "", manifest };
    this._notify(result);
    return result;
  },

  /**
   * True when this operating system's adapter can install the manifest's package format itself. Never for the
   * portable build: the installer would install a second copy and leave the portable folder out of date, so the
   * notice offers the download page instead.
   */
  canInstall(manifest) {
    return !this._portable() && !!this._installers[manifest.os]?.formats.includes(manifest.format);
  },

  /**
   * One click: download the package named in the verified manifest, check size and SHA-256, and hand it to the
   * adapter for this operating system. Throws (and starts nothing) when anything does not match.
   */
  async install(manifest) {
    if (!this.canInstall(manifest)) {
      throw new UpdateError("install", "This kind of package cannot be installed automatically here.");
    }
    let entry = manifest.files[0];
    let response = await this._fetch(entry.url, entry.size);
    let bytes = new Uint8Array(await response.arrayBuffer());
    await verifyFile(bytes, entry);
    let dir = PathUtils.join(PathUtils.tempDir, `veilryn-update-${crypto.randomUUID()}`);
    let path = PathUtils.join(dir, entry.name);
    await IOUtils.makeDirectory(dir);
    await IOUtils.write(path, bytes);
    this._installers[manifest.os].install(path);
    return path;
  },

  async _checkGitHub() {
    let response;
    try {
      response = await fetch(LATEST_URL, {
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: { Accept: "application/vnd.github+json" },
      });
    } catch (e) {
      throw new Error("Couldn't reach GitHub.");
    }
    if (response.status == 404) {
      throw new Error("No Veilryn release has been published yet.");
    }
    if (!response.ok) {
      throw new Error(`GitHub answered ${response.status}.`);
    }
    let result = lazy.VeilrynPrivacy.core("updateCheck", {
      current: this.version,
      reply: await response.text(),
    });
    if (result.newer) {
      this._notify(result);
    }
    return result;
  },

  _notify({ version, url, manifest }) {
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    let box = win?.gNotificationBox;
    if (!box || box.getNotificationWithValue("veilryn-update")) {
      return;
    }
    box.appendNotification(
      "veilryn-update",
      {
        label: `Veilryn ${version} is available (you have ${this.version}).`,
        priority: box.PRIORITY_INFO_MEDIUM,
      },
      [
        manifest && this.canInstall(manifest)
          ? {
              label: "Update now",
              accessKey: "U",
              callback: () => {
                this.install(manifest).catch(e => {
                  console.error("Veilryn update:", e);
                  win.gNotificationBox.appendNotification(
                    "veilryn-update-failed",
                    { label: `The update was not installed: ${e.message}`, priority: win.gNotificationBox.PRIORITY_WARNING_MEDIUM },
                    []
                  );
                });
              },
            }
          : {
              label: "Download",
              accessKey: "D",
              callback() {
                if (url) {
                  win.openTrustedLinkIn(url, "tab");
                }
              },
            },
      ]
    );
  },
};
