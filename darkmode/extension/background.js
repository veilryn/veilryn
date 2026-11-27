/* Veilryn Dark Mode: background.
 *  - Answers each frame's "should this page be dark?" from Veilryn's settings
 *    (browser.veilrynDarkMode, decided by the browser's Rust privacy core),
 *    always for the tab's top-level page, so frames follow their page.
 *  - Relays the top page's on/off state to its frames, so embedded frames on
 *    an already-dark site don't re-invert their media.
 *  - Tells every tab to re-check when a setting changes. */
"use strict";

const tabState = new Map(); // tab id -> "on" | "off"

browser.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab?.id;
  if (tabId == null || !msg.veilrynDarkMode) return;
  switch (msg.veilrynDarkMode) {
    case "settings":
      return browser.veilrynDarkMode.getSettings(sender.tab.url || sender.url || "", sender.tab.incognito === true);
    case "query":
      return Promise.resolve(tabState.get(tabId));
    case "on":
    case "off":
      tabState.set(tabId, msg.veilrynDarkMode);
      if (msg.veilrynDarkMode === "off") {
        browser.tabs.sendMessage(tabId, msg).catch(() => {});
      }
      return;
  }
});

browser.veilrynDarkMode.onChanged.addListener(async () => {
  for (const tab of await browser.tabs.query({})) {
    browser.tabs.sendMessage(tab.id, { veilrynDarkMode: "refresh" }).catch(() => {});
  }
});

browser.tabs.onRemoved.addListener((tabId) => tabState.delete(tabId));
