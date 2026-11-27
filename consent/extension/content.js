/* Veilryn Cookie & Consent Management: content script (adapter).
 *
 * Runs Consent-O-Matic's consent engine (engine/, MIT, unmodified; see
 * engine/LICENSE) with Veilryn's settings, and reports the outcome to the
 * privacy panel. It replaces Consent-O-Matic's contentScript.js, background
 * and popup:
 *  - settings come from Veilryn (privacy panel), never from storage.sync;
 *  - rules are the bundled rules.json (no network);
 *  - the on-page progress overlay is off, and banners are hidden in place
 *    (Consent-O-Matic's "hideInsteadOfPIP"), so no page-facing message
 *    listener is needed;
 *  - "handled" is only reported if the banner is gone afterwards.
 * Not an official Consent-O-Matic project. */
"use strict";

const isTop = window === window.top;

function report(state, cmp) {
  browser.runtime.sendMessage({ veilrynConsent: "status", state, cmp: cmp || "", top: isTop }).catch(() => {});
}

(async () => {
  if (document.contentType !== "text/html") return;

  // Settings for this tab's top-level page (frames follow their page).
  const settings = await browser.runtime.sendMessage({ veilrynConsent: "settings" }).catch(() => null);
  if (!settings || !settings.active) {
    if (isTop) report(settings ? settings.reason : "error");
    return;
  }
  if (isTop) report("searching");

  const [{ default: ConsentEngine }, rules] = await Promise.all([
    import(browser.runtime.getURL("engine/ConsentEngine.js")),
    fetch(browser.runtime.getURL("rules.json")).then(r => r.json()),
  ]);
  delete rules.$source;
  delete rules.$schema;

  ConsentEngine.debugValues = {
    clickDelay: false, skipSubmit: false, paintMatchers: false, debugClicks: false,
    alwaysForceRulesUpdate: false, skipHideMethod: false, debugLog: false, debugRules: false,
    debugTranslations: false, skipSubmitConfirmation: false, dontHideProgressDialog: false,
    skipOpenMethod: false,
  };
  ConsentEngine.generalSettings = { hideInsteadOfPIP: true };
  // Consent-O-Matic matches "url" rules against the top page's host.
  ConsentEngine.topFrameUrl = new URL(settings.url).host;
  window.consentScrollBehaviours = {};

  // The same engine without Consent-O-Matic's on-page progress overlay:
  // Veilryn shows the status in its own panel instead.
  class VeilrynConsentEngine extends ConsentEngine {
    showProgressDialog() {}
    updateProgress() {}
    hideProgressDialog() {}
  }

  const engine = new VeilrynConsentEngine(rules, settings.consentTypes, async (evt) => {
    if (evt.handled) {
      // Consent-O-Matic says "handled" when its steps ran without an error.
      // Only claim success if the banner is no longer showing afterwards.
      await new Promise(r => setTimeout(r, 1500));
      const cmp = engine.cmps.find(c => c.name === evt.cmpName);
      let stillShowing = true;
      try {
        stillShowing = !!cmp && cmp.detect() && cmp.isShowing();
      } catch (e) {
        stillShowing = true;
      }
      report(stillShowing ? "needs" : "handled", evt.cmpName);
    } else if (evt.error) {
      report("error", engine.currentCMP?.name || [...engine.triedCMPs].pop());
    } else {
      report("none");
    }
  });
  ConsentEngine.singleton = engine;
})().catch(() => report("error"));
