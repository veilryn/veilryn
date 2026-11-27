/* Veilryn Dark Mode: content script glue.
 * The engine (engine.wasm, Rust in ../src) makes every decision. This file
 * only passes page facts in, and attaches the stylesheets it returns:
 *  - the page stylesheet (filter mode),
 *  - the same media re-invert rules inside shadow DOM components, which
 *    page-level stylesheets can't reach,
 *  - and removes both if the engine says the page already has a dark theme.
 * Whether a page gets dark mode at all (and its brightness/contrast/...) comes
 * from Veilryn's settings via the background (privacy panel, Rust core). */
"use strict";

const topFrame = window === window.top;
const FALLBACK = "html { filter: invert(100%) hue-rotate(180deg) !important; }";

const pageStyle = document.createElement("style");
pageStyle.media = "screen";
if (topFrame) {
  pageStyle.textContent = FALLBACK; // until the engine has loaded: no white flash
}
(document.head || document.documentElement).append(pageStyle);

let engine = null;
let shadowCss = "";
let active = true;
let shadowsOn = false;
let forced = false; // the user switched this site on: skip dark-theme detection
let theme = [100, 100, 0, 0]; // brightness, contrast, grayscale, sepia
let run = 0; // newest settings check; older ones stop when it changes
const shadowStyles = new Map(); // shadow root -> our <style> in it

// --- Engine calls: UTF-8 text in and out of WebAssembly memory -------------
function writeText(text) {
  const bytes = new TextEncoder().encode(text);
  const ptr = engine.alloc(bytes.length);
  new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes);
  return [ptr, bytes.length];
}
function callText(fn, input) {
  const [ptr, len] = writeText(input);
  const packed = BigInt.asUintN(64, engine[fn](ptr, len));
  engine.dealloc(ptr, len);
  const outPtr = Number(packed >> 32n), outLen = Number(packed & 0xffffffffn);
  const out = new TextDecoder().decode(new Uint8Array(engine.memory.buffer, outPtr, outLen));
  engine.dealloc(outPtr, outLen);
  return out;
}
function callBool(fn, input) {
  const [ptr, len] = writeText(input);
  const result = engine[fn](ptr, len);
  engine.dealloc(ptr, len);
  return result === 1;
}
function locationRequest(isTop) {
  return [location.hostname, location.pathname, location.protocol, location.port, isTop ? "1" : "0", ...theme].join("\n");
}

// --- Shadow DOM: re-invert media inside every component --------------------
function addShadowStyle(root) {
  if (!active || shadowStyles.has(root)) return;
  const style = document.createElement("style");
  style.textContent = shadowCss;
  root.append(style);
  shadowStyles.set(root, style);
  shadowObserver.observe(root, { childList: true, subtree: true });
  scanForShadowRoots(root);
}
function scanForShadowRoots(root) {
  for (const el of root.querySelectorAll("*")) {
    // Extension scripts can reach closed shadow roots too (Firefox only).
    const shadow = el.openOrClosedShadowRoot;
    if (shadow) {
      addShadowStyle(shadow);
    } else if (el.localName.includes("-") && !customElements.get(el.localName)) {
      // A custom element not defined yet may attach its shadow root later.
      customElements.whenDefined(el.localName).then(() => setTimeout(() => {
        if (el.openOrClosedShadowRoot) addShadowStyle(el.openOrClosedShadowRoot);
      }));
    }
  }
}
const shadowObserver = new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.openOrClosedShadowRoot) addShadowStyle(node.openOrClosedShadowRoot);
      scanForShadowRoots(node);
    }
  }
});

// --- Turning dark mode off for this page ------------------------------------
function deactivate() {
  if (!active) return;
  active = false;
  shadowsOn = false;
  shadowObserver.disconnect();
  pageStyle.remove();
  for (const style of shadowStyles.values()) style.remove();
  shadowStyles.clear();
}

// --- Dark theme detection (top frame) ----------------------------------------
// Waits until the page has content and styles, like Dark Reader's canCheckForStyle.
function pageIsReady() {
  const body = document.body;
  if (!body) return false;
  if (document.querySelector('meta[name="color-scheme"]')) return true;
  return body.scrollHeight >= 32 && body.clientHeight >= 32 &&
    [...body.children].some((c) => !["SCRIPT", "STYLE", "LINK"].includes(c.tagName));
}
function describePage() {
  const root = document.documentElement;
  const rootStyle = getComputedStyle(root);
  const meta = document.querySelector('meta[name="color-scheme"]');
  const darkClass = root.classList.contains("dark") || !!document.body?.classList.contains("dark") ||
    root.dataset.theme?.toLowerCase() === "dark";
  const lines = [
    meta ? meta.content : "",
    darkClass ? "1" : "0",
    rootStyle.filter,
    rootStyle.colorScheme,
    rootStyle.backgroundColor,
    rootStyle.color,
    document.body ? getComputedStyle(document.body).backgroundColor : "",
  ];
  // Sample a grid of up to 4x4 points across the viewport (Dark Reader's method).
  const cell = 256, maxRows = 4;
  const stepX = Math.floor(innerWidth / Math.min(maxRows, Math.ceil(innerWidth / cell)));
  const stepY = Math.floor(innerHeight / Math.min(maxRows, Math.ceil(innerHeight / cell)));
  const seen = new Set();
  for (let y = Math.floor(stepY / 2); y < innerHeight; y += stepY) {
    for (let x = Math.floor(stepX / 2); x < innerWidth; x += stepX) {
      const el = document.elementFromPoint(x, y);
      if (!el || seen.has(el) || el.localName === "img") continue;
      seen.add(el);
      const s = getComputedStyle(el);
      lines.push(s.backgroundColor + "\t" + s.color);
    }
  }
  return lines.join("\n");
}
function checkForDarkTheme() {
  if (!active || forced) return; // settings changed while waiting for the page
  pageStyle.disabled = true; // measure the page's own colours
  const dark = callBool("page_is_dark", describePage());
  pageStyle.disabled = false;
  if (dark) {
    deactivate();
    browser.runtime.sendMessage({ veilrynDarkMode: "off" });
  }
}
function whenPageReady(callback) {
  if (pageIsReady()) return callback();
  let done = false;
  const run = () => {
    if (done || !(pageIsReady() || document.readyState === "complete")) return;
    done = true;
    observer.disconnect();
    document.removeEventListener("readystatechange", run);
    callback();
  };
  const observer = new MutationObserver(run);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("readystatechange", run);
}

// --- Turning dark mode on (again) with the current settings -----------------
async function activate() {
  if (!engine) {
    const bytes = await (await fetch(browser.runtime.getURL("engine.wasm"))).arrayBuffer();
    engine = (await WebAssembly.instantiate(bytes)).instance.exports;
  }
  pageStyle.textContent = callText("filter_css", locationRequest(topFrame));
  shadowCss = callText("filter_css", locationRequest(false)); // media rules only
  for (const style of shadowStyles.values()) style.textContent = shadowCss;
  active = true;
  if (!pageStyle.isConnected) (document.head || document.documentElement).append(pageStyle);
  if (!shadowsOn) {
    shadowsOn = true;
    shadowObserver.observe(document, { childList: true, subtree: true });
    scanForShadowRoots(document);
  }
}

// --- Settings: on start, and whenever they change ----------------------------
async function evaluate() {
  const me = ++run;
  const s = await browser.runtime.sendMessage({ veilrynDarkMode: "settings" }).catch(() => null);
  if (me !== run) return;
  if (!s || !s.enabled) return deactivate();
  forced = !!s.forced;
  theme = [s.theme.brightness, s.theme.contrast, s.theme.grayscale, s.theme.sepia];
  if (topFrame) {
    browser.runtime.sendMessage({ veilrynDarkMode: "on" });
  } else if (!forced) {
    // Frames follow the top page: if it already had a dark theme, so do we.
    const state = await browser.runtime.sendMessage({ veilrynDarkMode: "query" });
    if (me !== run) return;
    if (state === "off") return deactivate();
  }
  await activate();
  if (me !== run) return;
  if (topFrame && !forced) whenPageReady(checkForDarkTheme);
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg.veilrynDarkMode === "refresh") evaluate();
  else if (msg.veilrynDarkMode === "off" && !topFrame && !forced) deactivate();
});
evaluate();
