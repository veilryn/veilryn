/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/* global ExtensionAPI, ChromeUtils */

/**
 * veilrynConsent: connects the built-in consent add-on to Veilryn's privacy
 * panel. Reads settings and reports per-tab status; it can't change any
 * setting. Experiment APIs are refused for add-ons that aren't privileged,
 * so web pages and other add-ons can't reach it; the schema validates every
 * argument and the hub validates again.
 */
this.veilrynConsent = class extends ExtensionAPI {
  getAPI(context) {
    const { VeilrynPrivacy } = ChromeUtils.importESModule(
      "resource:///modules/VeilrynPrivacy.sys.mjs"
    );
    return {
      veilrynConsent: {
        async getSettings(url, isPrivate) {
          return VeilrynPrivacy.consentFor(url, isPrivate === true);
        },
        async reportStatus(tabId, report) {
          let tab = context.extension.tabManager.get(tabId);
          VeilrynPrivacy.recordConsentStatus(tab.nativeTab.linkedBrowser, report);
        },
      },
    };
  }
};
