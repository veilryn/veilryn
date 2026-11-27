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
  VeilrynPrivacy: "resource:///modules/VeilrynPrivacy.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});
import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const PREF_ENABLED = "veilryn.update.check";
const PREF_LAST = "veilryn.update.lastCheck";
// The repository is also named in privacy/core/src/updates.rs.
const LATEST_URL = "https://api.github.com/repos/veilryn/veilryn/releases/latest";
const DAY_SECONDS = 24 * 60 * 60;

export const VeilrynUpdates = {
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

  _notify({ version, url }) {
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
        {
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
