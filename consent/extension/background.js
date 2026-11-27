/* Veilryn Cookie & Consent Management: background.
 * Relays between the content scripts and the browser's privacy panel
 * (browser.veilrynConsent, an experiment API only this built-in add-on has).
 * No network, no storage: settings live in Veilryn's prefs, statuses in the
 * browser's memory. */
"use strict";

browser.runtime.onMessage.addListener((msg, sender) => {
  const tab = sender.tab;
  if (!tab || tab.id == null) return;
  // Consent-O-Matic's engine asks for the top page's address (iframes).
  if (msg === "GetTabUrl") return Promise.resolve(tab.url || "");
  if (!msg || typeof msg !== "object") return;
  switch (msg.veilrynConsent) {
    case "settings":
      return browser.veilrynConsent.getSettings(tab.url || "", tab.incognito === true);
    case "status":
      return browser.veilrynConsent.reportStatus(tab.id, {
        state: String(msg.state),
        cmp: String(msg.cmp || "").slice(0, 100),
        top: msg.top === true,
      });
  }
});
