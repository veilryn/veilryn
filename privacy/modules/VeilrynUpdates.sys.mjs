/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn updates, the LibreWolf way: Veilryn never updates itself (Firefox's
 * updater is off in distribution/policies.json). New versions are published
 * on GitHub (github.com/veilryn/veilryn/releases). This optional check (off
 * by default, Settings > Veilryn > Updates) asks GitHub for the latest
 * release about once a day and shows a notice with a download link. Nothing else is sent: no cookies, no
 * IDs; GitHub sees the IP address and the browser's user agent.
 *
 * Versions are <Firefox version>-<veilryn.release>, e.g. 160.0.1-1.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
  VeilrynPrivacy: "resource:///modules/VeilrynPrivacy.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});
import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import { UPDATE_PUBLIC_KEYS, UpdateError, verifyFile, verifyManifest } from "resource:///modules/VeilrynUpdateVerify.sys.mjs";

const PREF_ENABLED = "veilryn.update.check";
const PREF_LAST = "veilryn.update.lastCheck";
// The repository is also named in privacy/core/src/updates.rs.
const LATEST_URL = "https://api.github.com/repos/veilryn/veilryn/releases/latest";
const DAY_SECONDS = 24 * 60 * 60;
// Signed manifest (docs/updater-design.md): latest.json and its signature latest.json.sig.
const MANIFEST_URL = "https://veilryn.github.io/veilryn/update/latest.json";
const MAX_MANIFEST_BYTES = 64 * 1024;

export const VeilrynUpdates = {
  // Overridable by tests only (no pref: a pref must not be able to swap the trust root).
  _keys: UPDATE_PUBLIC_KEYS,
  _manifestUrl: MANIFEST_URL,

  get version() {
    return `${AppConstants.MOZ_APP_VERSION}-${Services.prefs.getIntPref("veilryn.release", 1)}`;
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
    // With signing keys built in, only a verified manifest is trusted. Without them (an
    // unconfigured build) the old notice-with-a-link still works: it installs nothing.
    return this._keys.length ? this._checkSigned() : this._checkGitHub();
  },

  /** Platform name used in the manifest, or "" when this build has no signed installer. */
  get platform() {
    return AppConstants.platform == "win" && Services.sysinfo.getProperty("arch") == "x86-64" ? "win-x64" : "";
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
      throw new Error(`The update server answered ${response.status}.`);
    }
    let length = Number(response.headers.get("content-length") || 0);
    if (length > maxBytes) {
      throw new Error("The update server's answer is larger than expected.");
    }
    return response;
  },

  async _checkSigned() {
    let now = Math.floor(Date.now() / 1000);
    let manifestText = await (await this._fetch(this._manifestUrl, MAX_MANIFEST_BYTES)).text();
    let signature = (await (await this._fetch(this._manifestUrl + ".sig", MAX_MANIFEST_BYTES)).text()).trim();
    if (manifestText.length > MAX_MANIFEST_BYTES) {
      throw new Error("The update manifest is larger than expected.");
    }
    let manifest;
    try {
      manifest = await verifyManifest({ manifestText, signature, keys: this._keys, now, current: this.version, platform: this.platform });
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
   * One click: download the installer named in the verified manifest, check size and SHA-256, and start it.
   * Throws (and starts nothing) when anything does not match.
   */
  async install(manifest) {
    let entry = manifest.files[0];
    let response = await this._fetch(entry.url, entry.size);
    let bytes = new Uint8Array(await response.arrayBuffer());
    await verifyFile(bytes, entry);
    let dir = PathUtils.join(PathUtils.tempDir, `veilryn-update-${crypto.randomUUID()}`);
    let path = PathUtils.join(dir, entry.name);
    await IOUtils.makeDirectory(dir);
    await IOUtils.write(path, bytes);
    this._launch(path);
    return path;
  },

  _launch(path) {
    let process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    process.init(new lazy.FileUtils.File(path));
    process.run(false, [], 0);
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
        manifest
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
                win.openTrustedLinkIn(url, "tab");
              },
            },
      ]
    );
  },
};
