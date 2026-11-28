/* Veilryn Dark Mode: background.
 *  - Answers each frame's "should this page be dark?" from Veilryn's settings
 *    (browser.veilrynDarkMode, decided by the browser's Rust privacy core),
 *    always for the tab's top-level page, so frames follow their page.
 *  - Relays the top page's on/off state to its frames, so embedded frames on
 *    an already-dark site don't re-invert their media.
 *  - Tells every tab to re-check when a setting changes. */
"use strict";

const tabState = new Map(); // tab id -> "on" | "off"

// Site fixes (Dark Reader's dynamic-theme-fixes.config, MIT): parsed once here
// by the engine, then each frame asks for the ones matching its URL.
let fixesEngine = null;
function loadFixesEngine() {
  fixesEngine ??= (async () => {
    const [wasm, text] = await Promise.all([
      fetch(browser.runtime.getURL("engine.wasm")).then((r) => r.arrayBuffer()),
      fetch(browser.runtime.getURL("dynamic-theme-fixes.config")).then((r) => r.text()),
    ]);
    const e = (await WebAssembly.instantiate(wasm)).instance.exports;
    const bytes = new TextEncoder().encode(text);
    const ptr = e.alloc(bytes.length);
    new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
    e.load_fixes(ptr, bytes.length);
    e.dealloc(ptr, bytes.length);
    return e;
  })();
  return fixesEngine;
}
async function fixesFor(request) {
  const e = await loadFixesEngine();
  const bytes = new TextEncoder().encode(request);
  const ptr = e.alloc(bytes.length);
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
  const packed = BigInt.asUintN(64, e.fixes_css(ptr, bytes.length));
  e.dealloc(ptr, bytes.length);
  const outPtr = Number(packed >> 32n), outLen = Number(packed & 0xffffffffn);
  const out = new TextDecoder().decode(new Uint8Array(e.memory.buffer, outPtr, outLen));
  e.dealloc(outPtr, outLen);
  const [css, ignore] = out.split("\n\u0001\n");
  return { css, ignoreInline: ignore ? ignore.split("\n").filter(Boolean) : [] };
}

browser.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab?.id;
  if (tabId == null || !msg.veilrynDarkMode) return;
  switch (msg.veilrynDarkMode) {
    case "settings":
      return browser.veilrynDarkMode.getSettings(sender.tab.url || sender.url || "", sender.tab.incognito === true);
    case "query":
      return Promise.resolve(tabState.get(tabId));
    case "fixes":
      return fixesFor(String(msg.request || ""));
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
