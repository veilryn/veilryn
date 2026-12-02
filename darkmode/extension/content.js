/* Veilryn Dark Mode: content script (Dynamic mode).
 * Reads the page's CSS (every stylesheet, adopted stylesheet, shadow root and
 * inline colour) and sends the colour declarations to the engine
 * (engine.wasm, Rust in ../src), which returns override rules with each
 * colour replaced by its dark counterpart. Each sheet's overrides are placed
 * right after it, so the page's own cascade order still decides which rule wins.
 * The structure follows Dark Reader's dynamic theme (src/inject/dynamic-theme:
 * style-manager, inline-style, watch); Copyright (c) 2026 Dark Reader Ltd.,
 * MIT License, see LICENSE-darkreader.
 * Whether a page gets dark mode at all (and its brightness/contrast/...) comes
 * from Veilryn's settings via the background (privacy panel, Rust core). */
"use strict";

const topFrame = window === window.top;
const OWN = "data-vr-dark"; // marks our <style> elements
const INLINE = "data-vr-inline"; // id given to elements with inline colours
// Until the engine has loaded: no white flash (Dark Reader's default colours).
const EARLY_FALLBACK = "html, body, body > :not(iframe) { background-color: #181a1b !important; " +
  "border-color: #545b5e !important; color: #e8e6e3 !important; } html { color-scheme: dark !important; }";

let engine = null;
let active = false;
let forced = false; // the user switched this site on: skip dark-theme detection
let theme = [100, 100, 0, 0]; // brightness, contrast, grayscale, sepia
let run = 0; // newest settings check; older ones stop when it changes

const fallbackStyle = ownStyle("fallback", topFrame ? EARLY_FALLBACK : "");
document.documentElement.append(fallbackStyle);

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
const themeLine = () => theme.join(" ");
// The sandbox's own Promise, not window.queueMicrotask: after a frame navigates to another origin
// a late callback would otherwise reach through the window to a cross-origin object.
const microtask = (fn) => { Promise.resolve().then(fn); };

function ownStyle(kind, text = "") {
  const style = document.createElement("style");
  style.setAttribute(OWN, kind);
  style.textContent = text;
  return style;
}
const isOwnNode = (n) => n?.nodeType === Node.ELEMENT_NODE && n.hasAttribute(OWN);

// --- Reading CSS rules into engine requests ---------------------------------
const WANTED = /color|background|border|outline|shadow|^fill$|^stroke$|text-decoration|column-rule/;
const SHORTHANDS = ["background", "border", "border-top", "border-right", "border-bottom", "border-left",
  "border-block", "border-inline", "border-color", "outline", "text-decoration", "column-rule"];
const clean = (s) => s.replace(/[\t\n\r]/g, " ");

function declarations(style, lines) {
  for (let i = 0; i < style.length; i++) {
    const prop = style[i];
    if (!prop.startsWith("--") && !WANTED.test(prop)) continue;
    const value = style.getPropertyValue(prop);
    // Longhands of a shorthand that uses var() read as "": the shorthand is sent below.
    if (!value) continue;
    lines.push(`D\t${prop}\t${clean(value)}\t${style.getPropertyPriority(prop) ? 1 : 0}`);
  }
  for (const prop of SHORTHANDS) {
    const value = style.getPropertyValue(prop);
    if (value && value.includes("var(")) {
      lines.push(`D\t${prop}\t${clean(value)}\t${style.getPropertyPriority(prop) ? 1 : 0}`);
    }
  }
}

// Firefox can't serialise `background: ... var(--x)` once the same rule also sets a
// background longhand: every background value then reads as "". Recover it from the
// <style> element's source text; a <link>ed sheet has none, so fall back to a plain
// page-coloured background, as Dark Reader does (css-rules.ts, handleEmptyShorthand).
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function emptyShorthands(rule, lines) {
  const style = rule.style;
  const text = style.cssText;
  const missing = [];
  if ((text.includes("background-color: ;") || text.includes("background-image: ;")) && !style.getPropertyValue("background")) {
    missing.push("background");
  }
  if (/border-[a-z-]*color: ;/.test(text) && !style.getPropertyValue("border")) missing.push("border");
  if (!missing.length) return;
  const source = rule.parentStyleSheet?.ownerNode?.localName === "style" ? rule.parentStyleSheet.ownerNode.textContent : "";
  for (const prop of missing) {
    const sel = escapeRe(rule.selectorText).replace(/\s+/g, "\\s*").replace(/::/g, "::?");
    const m = source && source.match(new RegExp(`${sel}\\s*{[^}]*?(?:^|[;{\\s])${prop}:\\s*([^;}]+)`));
    if (m) {
      lines.push(`D\t${prop}\t${clean(m[1].replace(/\s*!important\s*$/, ""))}\t${/!important/.test(m[1]) ? 1 : 0}`);
    } else if (prop === "background") {
      lines.push("D\tbackground-color\t#ffffff\t0", "D\tbackground-image\tnone\t0");
    }
  }
}

function hasMask(style) {
  const m = style.getPropertyValue("mask-image") || style.getPropertyValue("mask");
  return !!m && !m.startsWith("none");
}

const has = (name) => typeof window[name] === "function";
function serialize(rules, lines) {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      lines.push(`R\t${clean(rule.selectorText)}\t${hasMask(rule.style) ? "m" : ""}`);
      declarations(rule.style, lines);
      emptyShorthands(rule, lines);
      if (rule.cssRules?.length) serialize(rule.cssRules, lines); // CSS nesting
      lines.push("}");
    } else if (has("CSSNestedDeclarations") && rule instanceof CSSNestedDeclarations) {
      lines.push(`R\t&\t${hasMask(rule.style) ? "m" : ""}`);
      declarations(rule.style, lines);
      lines.push("}");
    } else if (rule instanceof CSSMediaRule) {
      group(`@media ${rule.media.mediaText}`, rule.cssRules, lines);
    } else if (rule instanceof CSSSupportsRule) {
      group(`@supports ${rule.conditionText}`, rule.cssRules, lines);
    } else if (has("CSSLayerBlockRule") && rule instanceof CSSLayerBlockRule) {
      group(`@layer ${rule.name}`, rule.cssRules, lines);
    } else if (has("CSSContainerRule") && rule instanceof CSSContainerRule) {
      group(`@container ${rule.containerName} ${rule.containerQuery}`, rule.cssRules, lines);
    } else if (has("CSSScopeRule") && rule instanceof CSSScopeRule) {
      group(`@scope${rule.start ? ` (${rule.start})` : ""}${rule.end ? ` to (${rule.end})` : ""}`, rule.cssRules, lines);
    } else if (has("CSSStartingStyleRule") && rule instanceof CSSStartingStyleRule) {
      group("@starting-style", rule.cssRules, lines);
    } else if (rule instanceof CSSImportRule && rule.styleSheet) {
      let inner;
      try {
        inner = rule.styleSheet.cssRules;
      } catch (e) {
        // A cross-origin @import: its copy, as for a <link> (processed again once loaded).
        if (e.name !== "SecurityError") continue;
        inner = corsRules(rule.styleSheet.href, currentRec, currentOwner);
        if (!inner) continue;
      }
      const media = rule.media?.mediaText;
      if (media) lines.push(`@\t@media ${media}`);
      if (rule.layerName !== null && rule.layerName !== undefined) lines.push(`@\t@layer ${rule.layerName}`);
      serialize(inner, lines);
      if (rule.layerName !== null && rule.layerName !== undefined) lines.push("}");
      if (media) lines.push("}");
    }
  }
}
function group(prelude, rules, lines) {
  lines.push(`@\t${clean(prelude)}`);
  serialize(rules, lines);
  lines.push("}");
}

// --- Cross-origin stylesheets ---------------------------------------------------
// A stylesheet from another origin (a CDN) can't be read through cssRules. Like Dark Reader
// (style-manager.ts getRulesAsync, loadText, replaceCSSImports; utils/network.ts), fetch its
// text, inline its @imports, make its url()s absolute, and read the rules from a detached copy.
// Unlike Dark Reader the fetch is made here, not in the background page: a content script's
// request keeps the page's partition (private browsing, first-party isolation, Tor mode), and
// with the page's own credentials and force-cache it is normally answered from the copy the page
// just downloaded, so no second request leaves the browser.
const MAX_CORS_HOSTS = 16;
const MAX_IMPORT_DEPTH = 32;
const LOCAL_ALIASES = ["127-0-0-1.org.uk", "42foo.com", "domaincontrol.com", "fbi.com", "fuf.me", "lacolhost.com",
  "local.sisteminha.com", "localfabriek.nl", "localhost", "localhst.co.uk", "localmachine.info", "localmachine.name",
  "localtest.me", "lvh.me", "mouse-potato.com", "nip.io", "sslip.io", "vcap.me", "xip.io", "yoogle.com"];
const LOCAL_SUFFIXES = [".corp", ".direct", ".home", ".internal", ".intranet", ".lan", ".local", ".localdomain",
  ".test", ".zz", ...LOCAL_ALIASES.map((a) => `.${a}`)];
const corsHosts = new Set();
const checkedOrigins = new Set();
const corsCache = new Map(); // absolute URL -> { sheet: CSSStyleSheet | null, done, waiting: Set(rec) }

function corsAllowed(url) {
  if (url.origin === location.origin || checkedOrigins.has(url.origin)) return true;
  const host = url.hostname.replace(/\.$/, "");
  corsHosts.add(url.host);
  if (corsHosts.size > MAX_CORS_HOSTS || url.protocol !== "https:" || url.port !== "" ||
      LOCAL_ALIASES.includes(host) || LOCAL_SUFFIXES.some((s) => host.endsWith(s)) ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith("[")) {
    return false;
  }
  checkedOrigins.add(url.origin);
  return true;
}

async function fetchCSS(href) {
  const url = new URL(href);
  if (url.protocol === "data:") return (await fetch(href)).text();
  if (!corsAllowed(url)) throw new Error(`not fetched: ${url.origin}`);
  const response = await fetch(href, { cache: "force-cache", credentials: "include" });
  if (!response.ok) throw new Error(`${response.status} ${href}`);
  const type = response.headers.get("Content-Type") || "";
  if (!/^text\/css(\s*;|$)/i.test(type)) throw new Error(`not CSS: ${href}`);
  return response.text();
}

const CSS_URL = /url\((('.*?')|(".*?")|([^)]*?))\)/g;
const CSS_IMPORT = /@import\s*(url\()?(('.+?')|(".+?")|([^)]*?))\)? ?(screen)?;?/gi;
const cssURLValue = (s) => s.trim().replace(/[\n\r\\]+/g, "").replace(/^url\((.*)\)$/, "$1").trim()
  .replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
const absolute = (base, rel) => (/^data\\?:/.test(rel) ? rel : new URL(rel, base).href);

async function inlineCSS(text, base, depth, seen) {
  text = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face\s*{[^}]*}/g, "");
  text = text.replace(CSS_URL, (m) => {
    try { return `url('${absolute(base, cssURLValue(m)).replaceAll("'", "\\'")}')`; } catch { return m; }
  });
  const imports = [...text.matchAll(CSS_IMPORT)];
  const bodies = await Promise.all(imports.map(async (m) => {
    // @import is only valid before the first rule; Dark Reader drops any after it.
    if (text.slice(0, m.index).includes("}")) return "";
    let href;
    try {
      href = absolute(base, cssURLValue(m[2]));
    } catch {
      return "";
    }
    if (depth >= MAX_IMPORT_DEPTH || seen.has(href)) return "";
    seen.add(href);
    try {
      return await inlineCSS(await fetchCSS(href), href, depth + 1, seen);
    } catch {
      return "";
    }
  }));
  for (let i = imports.length - 1; i >= 0; i--) {
    const m = imports[i];
    text = text.slice(0, m.index) + bodies[i] + text.slice(m.index + m[0].length);
  }
  return text;
}

// Fetch only once the page's own download has finished: the copy then comes from the cache
// entry the page just wrote, instead of a second download running alongside it (as Dark Reader
// awaits linkLoading). Load events are recorded from document_start, before anything is parsed.
const startedEarly = document.readyState === "loading";
const loadedStyles = new WeakSet();
const markLoaded = (e) => {
  const t = e.target;
  if (t?.localName === "link" || t?.localName === "style") loadedStyles.add(t);
};
document.addEventListener("load", markLoaded, true);
document.addEventListener("error", markLoaded, true);
function styleLoaded(owner, rec) {
  if (!owner || !startedEarly || loadedStyles.has(owner)) return true;
  // In case the page stops the event before it reaches us: fetch anyway after a while.
  if (!rec.loadTimer) {
    rec.loadTimer = setTimeout(() => {
      loadedStyles.add(owner);
      rec.key = null;
      if (active) schedule(rec.root);
    }, 5000);
  }
  return false;
}

// The rules of an unreadable sheet from its copy; null until the copy is ready (the waiting
// records are then processed again) or when it can't be fetched.
function corsRules(href, rec, owner) {
  if (!href) return null;
  let entry = corsCache.get(href);
  if (!entry && !styleLoaded(owner, rec)) return null; // the load event brings us back
  if (!entry) {
    corsCache.set(href, (entry = { sheet: null, done: false, waiting: new Set() }));
    fetchCSS(href)
      .then((text) => inlineCSS(text, href, 0, new Set([href])))
      .then((text) => {
        // An Xray-side constructed sheet: never adopted, and the page's own (possibly hooked)
        // CSSStyleSheet methods are not involved.
        const copy = new CSSStyleSheet();
        copy.replaceSync(text);
        entry.sheet = copy;
      })
      .catch(() => { unreadable++; })
      .finally(() => {
        entry.done = true;
        for (const r of entry.waiting) {
          r.key = null;
          if (active) schedule(r.root);
        }
        entry.waiting.clear();
      });
  }
  if (entry.sheet) return entry.sheet.cssRules;
  if (!entry.done) entry.waiting.add(rec);
  return null;
}

// --- Stylesheets: one override sheet per page sheet ---------------------------
// sheet -> { root, key, el (our <style> after its owner node) | adopted (our constructed sheet) }
const overrides = new Map();
const ownAdopted = new WeakSet();
let unreadable = 0; // cross-origin sheets that couldn't be fetched either
// Print and speech sheets never apply on screen (Dark Reader: style-manager ignoredMedia).
const IGNORED_MEDIA = ["print", "speech"];
let currentRec = null; // the record being processed (for @imports that need a copy)
let currentOwner = null; // and its sheet's owner element

// Changes when the sheet needs processing again: its rules, whether it is switched off, its media.
function ruleKey(sheet) {
  let n;
  try { n = `${sheet.cssRules.length}`; } catch { n = "x"; }
  return `${n}|${sheet.disabled ? 1 : 0}|${sheet.media?.mediaText || ""}`;
}

function adoptedOf(root) {
  try { return [...root.adoptedStyleSheets]; } catch { return []; }
}

function sheetsOf(root) {
  const out = [];
  for (const s of root.styleSheets) if (!isOwnNode(s.ownerNode)) out.push(s);
  for (const s of adoptedOf(root)) if (!ownAdopted.has(s)) out.push(s);
  return out;
}

function processSheet(sheet, root) {
  let rec = overrides.get(sheet);
  if (!rec) overrides.set(sheet, (rec = { root, key: null, el: null, adopted: null }));
  rec.key = ruleKey(sheet);
  const media = sheet.media?.mediaText || "";
  let rules = null;
  // A switched-off sheet (alternate stylesheets, theme switchers) or a print sheet gets no
  // overrides: they would apply on screen although the page's own rules don't.
  if (!sheet.disabled && !IGNORED_MEDIA.includes(media.trim().toLowerCase())) {
    try {
      rules = sheet.cssRules;
    } catch (e) {
      // Firefox throws while a <link> is still loading (its load event or the poll brings us
      // back; the previous overrides stay meanwhile) and, as SecurityError, for a cross-origin
      // sheet: those are read from a fetched copy.
      if (e.name !== "SecurityError") return;
      rules = corsRules(sheet.href, rec, sheet.ownerNode);
      if (!rules) return;
    }
  }
  const lines = [themeLine()];
  currentRec = rec;
  currentOwner = sheet.ownerNode;
  try {
    if (rules) serialize(rules, lines);
  } finally {
    currentRec = currentOwner = null;
  }
  const css = lines.length > 1 ? callText("dynamic_css", lines.join("\n")) : "";
  const owner = sheet.ownerNode;
  if (owner) {
    if (!rec.el) rec.el = ownStyle("sheet");
    if (rec.el.textContent !== css) rec.el.textContent = css;
    // Same media as the page's sheet: overrides for a (prefers-color-scheme: dark) or a
    // (max-width: ...) sheet apply exactly when that sheet does.
    if (rec.el.media !== media) rec.el.media = media;
    if (owner.nextSibling !== rec.el) owner.after(rec.el);
  } else {
    // Adopted (constructed) sheet: ours is created in the page's compartment
    // so it can join the page's adoptedStyleSheets array.
    if (!rec.adopted) {
      try {
        rec.adopted = new (window.wrappedJSObject.CSSStyleSheet)();
        ownAdopted.add(XPCNativeWrapper(rec.adopted));
      } catch {
        return;
      }
    }
    // Through the Xray: the page's own (possibly hooked, see hookPage) replaceSync isn't called.
    const ours = XPCNativeWrapper(rec.adopted);
    ours.replaceSync(css);
    if (ours.media.mediaText !== media) ours.media.mediaText = media;
  }
}

function placeAdopted(root) {
  const list = adoptedOf(root);
  if (!list.length) return;
  const page = root.wrappedJSObject;
  const wanted = [];
  for (const s of list) {
    if (ownAdopted.has(s)) continue;
    wanted.push(s);
    const ours = overrides.get(s)?.adopted;
    if (ours) wanted.push(XPCNativeWrapper(ours));
  }
  const same = wanted.length === list.length && wanted.every((s, i) => s === list[i]);
  if (same) return;
  const arr = new window.wrappedJSObject.Array();
  for (const s of wanted) arr.push(XPCNativeWrapper.unwrap(s));
  try { page.adoptedStyleSheets = arr; } catch {}
}

function syncSheets(root) {
  const current = new Set(sheetsOf(root));
  for (const sheet of current) {
    const rec = overrides.get(sheet);
    if (!rec || rec.key !== ruleKey(sheet)) processSheet(sheet, root);
    else if (rec.el && sheet.ownerNode && sheet.ownerNode.nextSibling !== rec.el) sheet.ownerNode.after(rec.el);
  }
  for (const [sheet, rec] of overrides) {
    if (rec.root === root && !current.has(sheet)) {
      rec.el?.remove();
      overrides.delete(sheet);
    }
  }
  placeAdopted(root);
}

// --- Inline colours: style="..." and SVG/HTML colour attributes -------------
const INLINE_SELECTOR = "[style], [fill], [stroke], [stop-color], [flood-color], [lighting-color], [bgcolor], font[color], body[text], body[link]";
const ATTRIBUTES = { fill: "fill", stroke: "stroke", "stop-color": "stop-color", "flood-color": "flood-color",
  "lighting-color": "lighting-color", bgcolor: "background-color" };
const inline = new Map(); // root -> { style, elements: Map(element -> request lines) }
let inlineCounter = 0;

function inlineRequest(el) {
  const lines = [];
  let id = el.getAttribute(INLINE);
  const ensureId = () => {
    if (!id) {
      id = String(++inlineCounter);
      el.setAttribute(INLINE, id);
    }
    return id;
  };
  const style = el.style;
  if (style && style.length) {
    const decls = [];
    declarations(style, decls);
    if (decls.length) lines.push(`R\t[${INLINE}="${ensureId()}"]\ti${hasMask(style) ? "m" : ""}`, ...decls, "}");
  }
  const attrs = [];
  // Attribute values are raw page text, not parsed CSS: only a single valid colour
  // may reach the stylesheet (anything else could break out of the rule).
  const colourAttr = (prop, v) => {
    if (v && CSS.supports("color", v) && !/[{};<>\\]/.test(v)) attrs.push(`D\t${prop}\t${clean(v)}\t0`);
  };
  for (const [attr, prop] of Object.entries(ATTRIBUTES)) colourAttr(prop, el.getAttribute(attr));
  if (el.localName === "font") colourAttr("color", el.getAttribute("color"));
  if (el.localName === "body") colourAttr("color", el.getAttribute("text"));
  // Presentation attributes rank below every stylesheet rule: zero specificity keeps it so.
  if (attrs.length) lines.push(`R\t:where([${INLINE}="${ensureId()}"])\t`, ...attrs, "}");
  return lines;
}

function inlineFor(root) {
  let rec = inline.get(root);
  if (!rec) inline.set(root, (rec = { style: ownStyle("inline"), elements: new Map(), kept: new Map(), dirty: false }));
  return rec;
}
function trackInline(el) {
  if (ignoreInline) {
    try { if (el.matches(ignoreInline)) return; } catch { ignoreInline = ""; }
  }
  const root = el.getRootNode();
  const rec = inlineFor(root);
  const lines = inlineRequest(el);
  const before = rec.elements.get(el);
  // Pages animate with style="transform: ..." every frame: only colour changes matter.
  if (before ? before.join("\n") === lines.join("\n") : !lines.length) return;
  if (lines.length) rec.elements.set(el, lines);
  else rec.elements.delete(el);
  rec.dirty = true;
}
function scanInline(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  if (node.matches(INLINE_SELECTOR)) trackInline(node);
  for (const el of node.querySelectorAll(INLINE_SELECTOR)) trackInline(el);
}
function flushInline() {
  for (const [root, rec] of inline) {
    if (!rec.dirty) continue;
    rec.dirty = false;
    const lines = [themeLine()];
    for (const map of [rec.elements, rec.kept]) {
      for (const [el, req] of map) {
        if (el.isConnected) lines.push(...req);
        else map.delete(el);
      }
    }
    rec.style.textContent = lines.length > 1 ? callText("dynamic_css", lines.join("\n")) : "";
    const parent = root === document ? (document.head || document.documentElement) : root;
    if (rec.style.parentNode !== parent || rec.style !== parent.lastElementChild) parent.append(rec.style);
  }
}

// --- Shadow DOM ----------------------------------------------------------------
const roots = new Set([document]);
function addRoot(root) {
  if (roots.has(root)) return;
  roots.add(root);
  observer.observe(root, OBSERVE);
  for (const el of root.querySelectorAll(INLINE_SELECTOR)) trackInline(el);
  scanForShadowRoots(root);
  syncSheets(root);
}
function scanForShadowRoots(root) {
  for (const el of root.querySelectorAll("*")) {
    // Extension scripts can reach closed shadow roots too (Firefox only).
    const shadow = el.openOrClosedShadowRoot;
    if (shadow) {
      addRoot(shadow);
    } else if (el.localName.includes("-") && !customElements.get(el.localName)) {
      // A custom element not defined yet may attach its shadow root later.
      customElements.whenDefined(el.localName).then(() => setTimeout(() => {
        if (active && el.openOrClosedShadowRoot) addRoot(el.openOrClosedShadowRoot);
      }));
    }
  }
}

// --- Watching the page -----------------------------------------------------------
const OBSERVE = { childList: true, subtree: true, attributes: true, characterData: true,
  attributeFilter: ["style", "fill", "stroke", "stop-color", "flood-color", "lighting-color", "bgcolor", "color", "text",
    "media", "disabled", "href", "rel"] };
const pendingRoots = new Set();
let scheduled = false;
function schedule(root) {
  if (root) pendingRoots.add(root);
  if (scheduled) return;
  scheduled = true;
  microtask(() => {
    scheduled = false;
    if (!active) return;
    for (const r of pendingRoots) syncSheets(r);
    pendingRoots.clear();
    flushInline();
  });
}
const observer = new MutationObserver((mutations) => {
  for (const m of mutations) {
    const target = m.target;
    if (isOwnNode(target) || (target.parentNode && isOwnNode(target.parentNode))) continue;
    const root = target.getRootNode();
    if (m.type === "attributes") {
      if (target.localName === "link" || target.localName === "style") schedule(root);
      else if (target.nodeType === Node.ELEMENT_NODE) trackInline(target);
      schedule(null);
    } else if (m.type === "characterData") {
      if (target.parentNode?.localName === "style") schedule(root);
    } else {
      if (target.localName === "style") schedule(root);
      for (const node of m.addedNodes) {
        if (isOwnNode(node) || node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.localName === "style" || node.localName === "link" || node.querySelector?.("style, link")) schedule(root);
        scanInline(node);
        if (node.openOrClosedShadowRoot) addRoot(node.openOrClosedShadowRoot);
        scanForShadowRoots(node);
        schedule(null);
      }
      for (const node of m.removedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && !isOwnNode(node) &&
            (node.localName === "style" || node.localName === "link" || node.querySelector?.("style, link"))) {
          schedule(root);
        }
      }
    }
  }
});
// --- Stylesheet changes no DOM event reports ------------------------------------
// CSS-in-JS libraries add rules with insertRule() and constructed sheets change with
// replace(Sync)(); web components attach shadow roots after they are inserted. Dark Reader
// wraps these methods in the page (stylesheet-proxy.ts) so it can update at once instead of on
// the next poll, when the new rules would already have painted light. Firefox lets a content
// script do this directly (exportFunction), with no inline script, so it works under any CSP.
let hooked = false;
function sheetChanged(sheet, result) {
  if (!active) return;
  const rec = overrides.get(sheet);
  if (rec) rec.key = null; // replaceSync can keep the rule count: process it again regardless
  const owner = sheet.ownerNode;
  if (owner) {
    if (!isOwnNode(owner)) schedule(owner.getRootNode());
    return;
  }
  if (ownAdopted.has(sheet)) return;
  const all = () => { for (const root of roots) schedule(root); };
  if (result && typeof result.then === "function") result.then(all, all);
  else all();
}
function hookPage() {
  if (hooked) return;
  hooked = true;
  const page = window.wrappedJSObject;
  const wrap = (proto, name, after) => {
    const native = proto?.[name];
    if (typeof native !== "function") return;
    // Named like the original, so the page sees the same function name.
    const hook = { [name](...args) {
      const result = Reflect.apply(native, this, args);
      try { after(this, result); } catch {}
      return result;
    } }[name];
    try { proto[name] = exportFunction(hook, page); } catch {}
  };
  const sheetProto = page.CSSStyleSheet?.prototype;
  for (const name of ["insertRule", "deleteRule", "addRule", "removeRule", "replace", "replaceSync"]) {
    wrap(sheetProto, name, sheetChanged);
  }
  wrap(page.Element?.prototype, "attachShadow", (host) => {
    microtask(() => {
      const shadow = active && host.openOrClosedShadowRoot;
      if (shadow) addRoot(shadow);
    });
  });
}

// A <link> stylesheet's rules exist only once it has loaded.
function onLoad(e) {
  if (!active) return;
  if (e.target?.localName === "link" || e.target?.localName === "style") {
    // Loaded: a sheet that waited for this (cross-origin copy, see styleLoaded) is processed again.
    const rec = e.target.sheet && overrides.get(e.target.sheet);
    if (rec) rec.key = null;
    schedule(e.target.getRootNode());
  }
  else if (e.target?.localName === "img") queuePhoto(e.target);
}

// --- Text over light photos (Veilryn) -------------------------------------------
// Dynamic mode leaves photos alone, so a light photo with the page's dark text
// on it would get light text: unreadable. When text sits over a large opaque
// photo and the page made that text dark, the photo is light: keep the page's
// own colour there, and the photo reads as a light card on the dark page.
const checkedPhotos = new WeakSet();
const photoQueue = new Set();
let photoTimer = 0;
function queuePhoto(img) {
  if (checkedPhotos.has(img)) return;
  photoQueue.add(img);
  clearTimeout(photoTimer);
  photoTimer = setTimeout(checkPhotos, 150);
}
function isOpaquePhoto(img) {
  // Pixels when the browser lets us read them; otherwise only JPEGs, which have no transparency.
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return false;
    return true;
  } catch {
    return /\.jpe?g(\?|#|$)/i.test(img.currentSrc || img.src);
  }
}
function textOver(img) {
  const r = img.getBoundingClientRect();
  const found = [];
  let box = img.parentElement;
  for (let up = 0; box && up < 5 && found.length === 0; up++, box = box.parentElement) {
    for (const el of box.querySelectorAll("*")) {
      if (el === img || el.contains(img) || found.length >= 40) continue;
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())) continue;
      const t = el.getBoundingClientRect();
      const w = Math.min(t.right, r.right) - Math.max(t.left, r.left);
      const h = Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top);
      if (w > 0 && h > 0 && w * h >= 0.5 * t.width * t.height) found.push(el);
    }
  }
  return found;
}
// True when nothing between the text and the photo paints a background of its own
// (a button or badge on the photo has its own colours, which our styles already adapt).
function directlyOnPhoto(el, img) {
  for (let n = el; n && !n.contains(img); n = n.parentElement) {
    const s = getComputedStyle(n);
    const a = s.backgroundColor.match(/[\d.]+/g)?.map(Number);
    const opaque = a && (a.length < 4 ? true : a[3] > 0.1);
    if (opaque || s.backgroundImage !== "none" || s.boxShadow !== "none" || parseFloat(s.borderTopWidth) > 0) return false;
  }
  return true;
}
function checkPhotos() {
  if (!active) return;
  const candidates = [];
  for (const img of photoQueue) {
    photoQueue.delete(img);
    if (!img.isConnected || !img.complete || !img.naturalWidth) continue;
    const r = img.getBoundingClientRect();
    if (r.width < 200 || r.height < 120) continue;
    checkedPhotos.add(img);
    const texts = textOver(img).filter((el) => directlyOnPhoto(el, img));
    if (texts.length && isOpaquePhoto(img)) candidates.push(...texts);
  }
  if (!candidates.length) return;
  // The page's own colours: our styles off for one synchronous read (nothing is painted meanwhile).
  setOwnDisabled(true);
  const original = candidates.map((el) => getComputedStyle(el).color);
  setOwnDisabled(false);
  candidates.forEach((el, i) => {
    const m = original[i].match(/[\d.]+/g)?.map(Number);
    if (!m) return;
    const lightness = (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
    if (lightness > 0.45) return; // the page made it light: our colours already suit it
    let id = el.getAttribute(INLINE);
    if (!id) {
      id = String(++inlineCounter);
      el.setAttribute(INLINE, id);
    }
    const rec = inlineFor(el.getRootNode());
    rec.kept.set(el, [`R\t[${INLINE}="${id}"]\tik`, `D\tcolor\t${original[i]}\t1`, "}"]);
    rec.dirty = true;
  });
  flushInline();
}
function scanPhotos(root) {
  for (const img of root.querySelectorAll("img")) {
    if (img.complete) queuePhoto(img);
  }
}
// CSS-in-JS libraries add rules with insertRule(), which no DOM event reports:
// recheck rule counts while the page is visible.
let pollTimer = 0;
function poll() {
  if (!active) return;
  if (document.visibilityState === "visible") {
    for (const root of roots) {
      if (root !== document && !root.host?.isConnected) {
        roots.delete(root);
        continue;
      }
      for (const sheet of sheetsOf(root)) {
        const rec = overrides.get(sheet);
        if (!rec || rec.key !== ruleKey(sheet)) schedule(root);
      }
      if (adoptedOf(root).length) placeAdopted(root);
    }
  }
  pollTimer = setTimeout(poll, 500);
}

// --- Turning dark mode on and off --------------------------------------------------
let baseStyle = null;
let fixStyle = null; // the site's fixes, after the page's own styles
let ignoreInline = ""; // selectors whose inline colours the site fixes leave alone
function placeFixes() {
  const parent = document.head || document.documentElement;
  if (fixStyle && fixStyle.textContent && parent.lastElementChild !== fixStyle) parent.append(fixStyle);
}
function placeBase() {
  // First in the document: it stands in for the browser's defaults, so the page's own CSS wins over it.
  const parent = document.head || document.documentElement;
  if (baseStyle.parentNode !== parent || parent.firstChild !== baseStyle) parent.prepend(baseStyle);
}
function removeFallbackWhenStyled() {
  const done = () => {
    if (!active) return;
    syncSheets(document);
    flushInline();
    fallbackStyle.remove();
  };
  if (document.readyState === "complete") return done();
  // Interactive: the HTML is parsed; give render-blocking stylesheets a moment, then show the page.
  const onState = () => {
    if (document.readyState === "complete") {
      document.removeEventListener("readystatechange", onState);
      done();
    }
  };
  document.addEventListener("readystatechange", onState);
  document.addEventListener("DOMContentLoaded", () => setTimeout(done, 300), { once: true });
}

function setOwnDisabled(disabled) {
  for (const s of document.querySelectorAll(`style[${OWN}]`)) s.disabled = disabled;
  for (const root of roots) {
    if (root === document) continue;
    for (const s of root.querySelectorAll(`style[${OWN}]`)) s.disabled = disabled;
  }
  for (const rec of overrides.values()) if (rec.adopted) rec.adopted.disabled = disabled;
}

function deactivate() {
  active = false;
  observer.disconnect();
  clearTimeout(pollTimer);
  document.removeEventListener("load", onLoad, true);
  fallbackStyle.remove();
  baseStyle?.remove();
  fixStyle?.remove();
  for (const rec of overrides.values()) rec.el?.remove();
  for (const root of roots) {
    const list = adoptedOf(root);
    if (list.some((s) => ownAdopted.has(s))) {
      const arr = new window.wrappedJSObject.Array();
      for (const s of list) if (!ownAdopted.has(s)) arr.push(XPCNativeWrapper.unwrap(s));
      try { root.wrappedJSObject.adoptedStyleSheets = arr; } catch {}
    }
  }
  for (const rec of inline.values()) rec.style.remove();
  for (const root of roots) for (const el of root.querySelectorAll(`[${INLINE}]`)) el.removeAttribute(INLINE);
  overrides.clear();
  inline.clear();
  roots.clear();
  roots.add(document);
}

async function activate() {
  if (!engine) {
    const bytes = await (await fetch(browser.runtime.getURL("engine.wasm"))).arrayBuffer();
    engine = (await WebAssembly.instantiate(bytes)).instance.exports;
  }
  const fixes = await browser.runtime.sendMessage({
    veilrynDarkMode: "fixes",
    request: [themeLine(), location.hostname, location.pathname, location.protocol, location.port].join("\n"),
  }).catch(() => null);
  const wasActive = active;
  deactivate(); // start clean: new settings mean every colour changes
  active = true;
  ignoreInline = fixes?.ignoreInline?.join(", ") || "";
  fixStyle = ownStyle("fixes", fixes?.css || "");
  placeFixes();
  if (topFrame && !wasActive && document.readyState !== "complete") {
    fallbackStyle.textContent = callText("fallback_css", themeLine());
    document.documentElement.append(fallbackStyle);
    removeFallbackWhenStyled();
  }
  baseStyle = ownStyle("base", callText("base_css", `${themeLine()}\n${topFrame ? 1 : 0}`));
  placeBase();
  document.addEventListener("load", onLoad, true);
  observer.observe(document, OBSERVE);
  hookPage();
  scanInline(document.documentElement);
  scanForShadowRoots(document);
  syncSheets(document);
  flushInline();
  const place = () => {
    if (!active) return;
    placeBase();
    placeFixes();
    scanPhotos(document);
  };
  if (document.readyState !== "loading") place();
  else document.addEventListener("DOMContentLoaded", place, { once: true });
  poll();
}

// --- Dark theme detection (top frame) ----------------------------------------
// Dark Reader's detector.ts: a theme the markup declares is read without layout (forcing layout
// before the page's stylesheets load makes Firefox paint it unstyled); otherwise wait until the
// page has content and a stylesheet of its own (canCheckForStyle, hasSomeStyle), then measure.
function declaredLines() {
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="color-scheme"]');
  const darkClass = root.classList.contains("dark") || !!document.body?.classList.contains("dark") ||
    root.dataset.theme?.toLowerCase() === "dark";
  return [meta ? meta.content : "", darkClass ? "1" : "0"];
}
function declaredTheme() { // 1 dark, 0 light, 2 not declared
  const [ptr, len] = writeText(declaredLines().join("\n"));
  const result = engine.declared_theme(ptr, len);
  engine.dealloc(ptr, len);
  return result;
}
function hasSomeStyle() {
  if (document.querySelector('meta[name="color-scheme"]')) return true;
  if (document.documentElement.style.backgroundColor || document.body?.style.backgroundColor) return true;
  for (const s of document.styleSheets) if (s.ownerNode && !isOwnNode(s.ownerNode)) return true;
  return false;
}
function pageIsReady() {
  const body = document.body;
  if (!body) return false;
  if (declaredTheme() !== 2) return true;
  return body.scrollHeight >= 32 && body.clientHeight >= 32 && body.childElementCount > 0 && hasSomeStyle() &&
    [...body.children].some((c) => !["SCRIPT", "STYLE", "LINK"].includes(c.tagName));
}
function describePage() {
  const root = document.documentElement;
  const rootStyle = getComputedStyle(root);
  const lines = [
    ...declaredLines(),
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
  const declared = declaredTheme();
  let dark;
  if (declared !== 2) {
    dark = declared === 1; // no layout needed
  } else {
    setOwnDisabled(true); // measure the page's own colours
    const fallbackWasOn = fallbackStyle.isConnected;
    fallbackStyle.remove();
    dark = callBool("page_is_dark", describePage());
    if (fallbackWasOn && !dark) document.documentElement.append(fallbackStyle);
    setOwnDisabled(false);
  }
  if (dark) {
    deactivate();
    browser.runtime.sendMessage({ veilrynDarkMode: "off" });
  }
}
function whenPageReady(callback) {
  if (pageIsReady()) return callback();
  let done = false;
  const check = () => {
    if (done || !(pageIsReady() || document.readyState === "complete")) return;
    done = true;
    readyObserver.disconnect();
    document.removeEventListener("readystatechange", check);
    callback();
  };
  // As Dark Reader: re-check when <html> gets a child (the body), else when the page is complete.
  const readyObserver = new MutationObserver(check);
  readyObserver.observe(document.documentElement, { childList: true });
  document.addEventListener("readystatechange", check);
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
