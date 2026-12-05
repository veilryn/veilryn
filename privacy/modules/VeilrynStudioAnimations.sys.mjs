/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio: a style for each moment (docs/customization-studio-plan.md, stage 9b).
 *
 * The styles are keyframes built here from constant text and clamped numbers; the engine (VeilrynStudio.sys.mjs)
 * puts the result in its sheet, scoped to browser windows and, for the new tab page, to that page. Nothing reaches
 * websites. The Studio's sample tiles play the same keyframes.
 *
 * Right-click and menu-bar menus keep their contents between openings, so a plain CSS animation would run once:
 * while that moment has a style, each browser window marks an open menu with the attribute veil-open.
 */

export const ANIMATIONS_PREF = "veilryn.studio.animations";
export const LENGTH = [50, 2000];
export const STRENGTH = [0, 100];
export const MENU_MARK = "veil-open";

const REST = { opacity: 1, transform: "none", filter: "none" };
const round = n => Math.round(n * 100) / 100;
/** A frame of a one-shot style; whatever it leaves out is at rest. */
const at = (offset, frame) => ({ offset, ...REST, ...frame });
const into = frame => [at(0, frame), at(1)];

/** style -> (k: strength 0..1) -> frames from displaced to rest. Closing plays them backwards. */
export const STYLES = {
  fade: k => into({ opacity: round(1 - k) }),
  pop: k => into({ opacity: round(1 - k), transform: `scale(${round(1 - 0.5 * k)})` }),
  slide: k => into({ opacity: round(1 - k), transform: `translateX(${round(-40 * k)}px)` }),
  drop: k => into({ opacity: round(1 - k), transform: `translateY(${round(-30 * k)}px)` }),
  flip: k => into({ opacity: round(1 - k), transform: `perspective(600px) rotateX(${round(-90 * k)}deg)` }),
  spin: k => into({ opacity: round(1 - k), transform: `rotate(${round(-180 * k)}deg) scale(${round(1 - 0.4 * k)})` }),
  bounce: k => [
    at(0, { opacity: round(1 - k), transform: `scale(${round(1 - 0.5 * k)})` }),
    at(0.6, { transform: `scale(${round(1 + 0.15 * k)})` }),
    at(0.8, { transform: `scale(${round(1 - 0.06 * k)})` }),
    at(1),
  ],
  warp: k => into({ opacity: round(1 - k), transform: `scale(${round(1 + k)}, ${round(1 - 0.5 * k)})`, filter: `blur(${round(8 * k)}px)` }),
  glitch: k => [
    at(0, { opacity: round(1 - k), transform: `translateX(${round(-14 * k)}px)`, filter: `hue-rotate(${round(120 * k)}deg)` }),
    at(0.2, { transform: `translateX(${round(11 * k)}px) skewX(${round(22 * k)}deg)`, filter: `hue-rotate(${round(-90 * k)}deg)` }),
    at(0.4, { transform: `translateX(${round(-7 * k)}px) skewX(${round(-12 * k)}deg)`, filter: `brightness(${round(1 + 1.5 * k)})` }),
    at(0.6, { transform: `translateX(${round(5 * k)}px)`, filter: `hue-rotate(${round(60 * k)}deg)` }),
    at(0.8, { transform: `translateX(${round(-2 * k)}px)` }),
    at(1),
  ],
};

/** Repeating styles for page loading: the first and last frames match. */
export const LOOPS = {
  pulse: k => [at(0), at(0.5, { opacity: round(1 - 0.85 * k) }), at(1)],
  blink: k => [at(0), at(0.49), at(0.5, { opacity: round(1 - k) }), at(0.99, { opacity: round(1 - k) }), at(1)],
  glow: k => [at(0), at(0.5, { filter: `brightness(${round(1 + 2.5 * k)})` }), at(1)],
  // sepia first: the tab is grey, and grey has no hue to turn.
  rainbow: k => [0, 0.25, 0.5, 0.75, 1].map(t => at(t, { filter: `sepia(1) saturate(${round(1 + 7 * k)}) brightness(${round(1 + k)}) hue-rotate(${360 * t}deg)` })),
};

const NAV_ICON = ":is(.toolbarbutton-icon, .toolbarbutton-badge-stack)";
const HORIZONTAL = '#tabbrowser-tabs[orient="horizontal"]';

/** moment -> where it plays. length is its default in ms. */
export const EVENTS = {
  "tab-open": { selector: ".tabbrowser-tab[fadein] > .tab-stack", length: 250 },
  "tab-close": { selector: `${HORIZONTAL} .tabbrowser-tab:not([fadein], [pinned]) > .tab-stack`, length: 200, closing: true },
  "tab-switch": { selector: ".tabbrowser-tab[selected] .tab-content", length: 220 },
  "panel-open": { selector: 'panel[animate="open"]', length: 220 },
  "menu-open": { selector: `menupopup[${MENU_MARK}] > :is(menuitem, menu, menuseparator, menugroup)`, length: 180 },
  urlbar: { selector: ".urlbar[open] > .urlbarView", length: 200 },
  sidebar: { selector: "#sidebar-box:not([hidden])", length: 300 },
  notification: { selector: "notification-message", length: 300 },
  "button-hover": { selector: `.toolbarbutton-1:not([disabled]):hover > ${NAV_ICON}`, length: 250 },
  "button-press": { selector: `.toolbarbutton-1:not([disabled]):hover:active > ${NAV_ICON}`, length: 160 },
  loading: { selector: ".tabbrowser-tab[busy] .tab-background", length: 900, loop: true },
  newtab: { selector: "body", length: 400, scope: "newtab" },
};

export const stylesFor = event => ["default", ...Object.keys(EVENTS[event].loop ? LOOPS : STYLES)];

/** The frames of an event's style at a strength of 0..100, or null for "default". */
export function framesFor(event, style, strength) {
  const table = EVENTS[event].loop ? LOOPS : STYLES;
  return Object.hasOwn(table, style) ? table[style](strength / 100) : null;
}

const clamp = (value, [least, most], fallback) => (Number.isFinite(value) ? Math.round(Math.min(most, Math.max(least, value))) : fallback);

/** Parses veilryn.studio.animations: {moment: {style, length, strength}}; anything invalid becomes the default. */
export function parseAnimations(json) {
  let obj = null;
  try {
    obj = typeof json == "string" && json.length <= 4096 ? JSON.parse(json) : null;
  } catch (e) {}
  return Object.fromEntries(
    Object.entries(EVENTS).map(([event, { length }]) => {
      const raw = obj?.[event];
      return [
        event,
        {
          style: stylesFor(event).includes(raw?.style) ? raw.style : "default",
          length: clamp(raw?.length, LENGTH, length),
          strength: clamp(raw?.strength, STRENGTH, 60),
        },
      ];
    })
  );
}

const set = (style, length, strength = 60) => ({ style, length, strength });
const all = (moments, length, strength, extra) =>
  Object.fromEntries([...moments.map(([event, style]) => [event, set(style, length, strength)]), ...Object.entries(extra)]);
const MOMENTS = ["tab-open", "tab-close", "tab-switch", "panel-open", "menu-open", "urlbar", "sidebar", "notification", "button-hover", "button-press", "newtab"];

/** Themed sets: every moment at once. */
export const SETS = {
  default: {},
  calm: all(MOMENTS.map(m => [m, "fade"]), 260, 45, { "button-hover": set("default", 250), loading: set("pulse", 1200, 40) }),
  playful: all(MOMENTS.map(m => [m, "bounce"]), 320, 60, { urlbar: set("drop", 260), "tab-close": set("spin", 240), loading: set("pulse", 700, 70) }),
  cyber: all(MOMENTS.map(m => [m, "glitch"]), 280, 70, { urlbar: set("flip", 240, 40), sidebar: set("slide", 300, 80), loading: set("rainbow", 1500, 60) }),
  warp: all(MOMENTS.map(m => [m, "warp"]), 300, 65, { "button-hover": set("pop", 200, 40), loading: set("glow", 800, 70) }),
};

const text = frames =>
  frames.map(({ offset, opacity, transform, filter }) => `${round(offset * 100)}% { opacity: ${opacity}; transform: ${transform}; filter: ${filter}; }`).join(" ");

/** CSS for the chosen styles, per sheet scope. Only constant text and parsed numbers go in. */
export function animationRules(settings) {
  const out = { chrome: [], newtab: [] };
  for (const [event, { selector, loop, closing, scope = "chrome" }] of Object.entries(EVENTS)) {
    const { style, length, strength } = settings[event];
    const frames = framesFor(event, style, strength);
    if (!frames) {
      continue;
    }
    const name = `veil-${event}`;
    const scaled = `calc(${length}ms * var(--veil-motion-scale, 1))`;
    // Firefox gives up waiting for a closing tab after 3 seconds.
    const duration = `max(1ms, ${closing ? `min(1500ms, ${scaled})` : scaled})`;
    const timing = loop ? "linear infinite" : `var(--veil-motion-easing, ease-out) ${closing ? "reverse forwards" : "backwards"}`;
    const rules = [`@keyframes ${name} { ${text(frames)} }`, `${selector} { animation: ${name} ${duration} ${timing} !important; }`];
    if (closing) {
      // Firefox hides a closing tab at once and removes it when its width has shrunk: show it, and take that long.
      rules.push(`${HORIZONTAL} .tabbrowser-tab:not([fadein], [pinned]) { visibility: visible !important; transition: min-width ${duration} ease-in, max-width ${duration} ease-in !important; }`);
    }
    out[scope].push(`@media (prefers-reduced-motion: no-preference) { ${rules.join(" ")} }`);
  }
  return out;
}

// ---- Marking open menus, only while "menu-open" has a style. ----
const watched = new Map(); // window -> undo

export function mark(event) {
  const popup = event.target;
  // A website's <select> list opens as a menu here too: its entries are the page's, and there can be thousands.
  if (popup.localName == "menupopup" && !popup.closest("#ContentSelectDropdown")) {
    popup.toggleAttribute(MENU_MARK, event.type == "popupshowing");
  }
}

function attach(win) {
  if (watched.has(win) || !win.gBrowser) {
    return;
  }
  const types = ["popupshowing", "popuphidden"];
  types.forEach(type => win.addEventListener(type, mark, true));
  watched.set(win, () => {
    types.forEach(type => win.removeEventListener(type, mark, true));
    win.document.querySelectorAll(`menupopup[${MENU_MARK}]`).forEach(popup => popup.removeAttribute(MENU_MARK));
  });
  win.addEventListener("unload", () => watched.delete(win), { once: true });
}

let wanted = false;
let observing = false;

/** Called by the engine at every rebuild. */
export function markMenus(on) {
  wanted = on;
  if (!observing) {
    observing = true;
    Services.obs.addObserver(win => wanted && attach(win), "browser-delayed-startup-finished");
  }
  if (on) {
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      attach(win);
    }
  } else {
    watched.forEach(undo => undo());
    watched.clear();
  }
}
