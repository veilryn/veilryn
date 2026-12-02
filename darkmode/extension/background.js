/* Veilryn Dark Mode: background.
 *  - Answers each frame's "should this page be dark?" from Veilryn's settings
 *    (browser.veilrynDarkMode, decided by the browser's Rust privacy core),
 *    always for the tab's top-level page, so frames follow their page.
 *  - Relays the top page's on/off state to its frames, so embedded frames on
 *    an already-dark site don't re-invert their media.
 *  - Tells every tab to re-check when a setting changes. */
"use strict";

const tabState = new Map(); // tab id -> "on" | "off"

// Site fixes, detector hints and the dark-sites list (Dark Reader's dynamic-theme-fixes.config,
// detector-hints.config and dark-sites.config, MIT): parsed once here by the engine, then each
// frame asks for the ones matching its URL.
const LISTS = [
  ["dynamic-theme-fixes.config", "load_fixes"],
  ["detector-hints.config", "load_hints"],
  ["dark-sites.config", "load_dark_sites"],
];
let fixesEngine = null;
function withText(e, text, fn) {
  const bytes = new TextEncoder().encode(text);
  const ptr = e.alloc(bytes.length);
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
  try {
    return fn(ptr, bytes.length);
  } finally {
    e.dealloc(ptr, bytes.length);
  }
}
function loadFixesEngine() {
  fixesEngine ??= (async () => {
    const [wasm, ...texts] = await Promise.all([
      fetch(browser.runtime.getURL("engine.wasm")).then((r) => r.arrayBuffer()),
      ...LISTS.map(([file]) => fetch(browser.runtime.getURL(file)).then((r) => r.text())),
    ]);
    const e = (await WebAssembly.instantiate(wasm)).instance.exports;
    LISTS.forEach(([, load], i) => withText(e, texts[i], (ptr, len) => e[load](ptr, len)));
    return e;
  })();
  return fixesEngine;
}
function textCall(e, fn, request) {
  const packed = BigInt.asUintN(64, withText(e, request, (ptr, len) => e[fn](ptr, len)));
  const outPtr = Number(packed >> 32n), outLen = Number(packed & 0xffffffffn);
  const out = new TextDecoder().decode(new Uint8Array(e.memory.buffer, outPtr, outLen));
  e.dealloc(outPtr, outLen);
  return out;
}
const list = (text) => (text ? text.split("\n").filter(Boolean) : []);
async function fixesFor(request) {
  const e = await loadFixesEngine();
  const [css, invert, ignoreInline, ignoreImages] = textCall(e, "fixes_css", request).split("\n\u0001\n");
  // The same request minus its theme line: host, path, protocol, port.
  const hints = list(textCall(e, "detector_hints", request.slice(request.indexOf("\n") + 1))).map((l) => {
    const [target, match, flags] = l.split("\t");
    return { target, match: match || "", noDarkTheme: flags.includes("n"),
      systemTheme: flags.includes("s"), iframe: flags.includes("i") };
  });
  return { css, invert: list(invert), ignoreInline: list(ignoreInline), ignoreImages: list(ignoreImages), hints };
}
// Sites Dark Reader lists as dark already get no dark mode unless the user switched it on there
// (isURLEnabled: isInDarkList). Decided by the tab's page, so its frames follow it.
async function isDarkSite(href) {
  let u;
  try { u = new URL(href); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false;
  const e = await loadFixesEngine();
  return withText(e, [u.hostname, u.pathname, u.protocol, u.port].join("\n"), (ptr, len) => e.is_dark_site(ptr, len)) === 1;
}
async function settingsFor(tab, frameUrl) {
  const s = await browser.veilrynDarkMode.getSettings(tab.url || frameUrl || "", tab.incognito === true);
  if (s && s.enabled && !s.forced && await isDarkSite(tab.url || frameUrl || "")) return { ...s, enabled: false };
  return s;
}

browser.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab?.id;
  if (tabId == null || !msg.veilrynDarkMode) return;
  switch (msg.veilrynDarkMode) {
    case "settings":
      return settingsFor(sender.tab, sender.url);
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
