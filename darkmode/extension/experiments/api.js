/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/* global ExtensionAPI, ExtensionCommon, ChromeUtils */

/**
 * veilrynDarkMode: lets the built-in dark mode add-on read Veilryn's dark
 * mode settings. Read-only: settings change only through the privacy panel.
 * Runs in the parent process; experiment APIs are refused for add-ons that
 * aren't privileged, so web pages and other add-ons can't reach it.
 */
this.veilrynDarkMode = class extends ExtensionAPI {
  getAPI(context) {
    const { VeilrynPrivacy } = ChromeUtils.importESModule(
      "resource:///modules/VeilrynPrivacy.sys.mjs"
    );
    return {
      veilrynDarkMode: {
        async getSettings(url, isPrivate) {
          return VeilrynPrivacy.darkModeFor(url, isPrivate === true);
        },
        onChanged: new ExtensionCommon.EventManager({
          context,
          name: "veilrynDarkMode.onChanged",
          register: fire => {
            const listener = () => {
              fire.async().catch(() => {}); // the add-on may be shutting down
            };
            VeilrynPrivacy.addDarkModeListener(listener);
            return () => VeilrynPrivacy.removeDarkModeListener(listener);
          },
        }).api(),
      },
    };
  }
};
