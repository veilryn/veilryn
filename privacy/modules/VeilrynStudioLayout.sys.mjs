/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio, stage 10b: the size and shape of tabs, toolbar, address bar, sidebar and menus.
 *
 * Mostly the --veil-* tokens veilryn-chrome.css already reads. Every setting is unset by default and then writes
 * nothing. The engine (VeilrynStudio.sys.mjs) puts these rules in its sheet, scoped to browser windows; only
 * constant text and numbers clamped here go in.
 */

export const TABS_PREF = "veilryn.studio.tabs";
export const CHROME_PREF = "veilryn.studio.chrome";

/** numbers: name -> [least, most] in px. choices: name -> allowed values, the first being "leave it alone". */
export const GROUPS = {
  tabs: {
    pref: TABS_PREF,
    numbers: { height: [22, 48], minWidth: [50, 200], maxWidth: [100, 400], spacing: [0, 10], font: [9, 16], icon: [12, 24], cut: [0, 14] },
    choices: { layout: ["default", "minimal", "icons"], close: ["default", "always", "hover", "never"], marker: ["default", "side", "glow", "none"], separators: ["default", "lines"] },
  },
  chrome: {
    pref: CHROME_PREF,
    numbers: { corners: [0, 14], toolbarPadding: [0, 12], toolbarGap: [0, 10], toolbarIcon: [12, 24], urlHeight: [22, 44], urlRadius: [0, 22], sidebarIcon: [22, 44], menuRadius: [0, 18], menuPadding: [0, 16] },
    choices: { buttons: ["default", "outlined", "filled"], urlFocus: ["default", "glow", "thin"] },
  },
};

/** One group's settings: every number an integer in range or null (unset), every choice an allowed value. */
export function parseGroup(group, json) {
  let obj = null;
  try {
    obj = typeof json == "string" && json.length <= 2048 ? JSON.parse(json) : null;
  } catch (e) {}
  const { numbers, choices } = GROUPS[group];
  const out = {};
  for (const [name, [least, most]] of Object.entries(numbers)) {
    const value = obj?.[name];
    out[name] = Number.isFinite(value) ? Math.round(Math.min(most, Math.max(least, value))) : null;
  }
  for (const [name, allowed] of Object.entries(choices)) {
    out[name] = allowed.includes(obj?.[name]) ? obj[name] : allowed[0];
  }
  return out;
}

export const parseLayout = (tabs, chrome) => ({ tabs: parseGroup("tabs", tabs), chrome: parseGroup("chrome", chrome) });

const ROW = '#tabbrowser-tabs[orient="horizontal"]';
// Firefox hides the tabs of a collapsed group by shrinking them to nothing; a user sheet would beat that.
const HIDDEN = ":not(tab-group[collapsed] .tabbrowser-tab:not([visuallyselected], [multiselected]))";
const SHOWN = `${ROW} .tabbrowser-tab:not([pinned])${HIDDEN}`;
// [fadein] keeps a closing tab free to shrink away.
const OPEN_TAB = `${ROW} .tabbrowser-tab[fadein]:not([pinned])${HIDDEN}`;
const MARKED = `${ROW} .tab-background[selected]`;
// Selected with the active tab, but not it: the same shape, dimmed.
const ALSO_MARKED = `${ROW} .tab-background[multiselected]:not([selected])`;
// Not the app menu button: it sits in the tab strip, whose height it must keep to.
const NAV_BUTTONS = "#nav-bar .toolbarbutton-1:not(#PanelUI-menu-button)";
const NAV_ICON = `${NAV_BUTTONS} > .toolbarbutton-icon, ${NAV_BUTTONS} > .toolbarbutton-badge-stack > .toolbarbutton-icon`;
const NAV_RESTING = "#nav-bar .toolbarbutton-1:not(:hover, [open], [checked]) > :is(.toolbarbutton-icon, .toolbarbutton-badge-stack)";

/** CSS rules for browser windows. */
export function layoutRules({ tabs, chrome }) {
  const rules = [];
  const vars = [];
  const token = (name, value) => value !== null && vars.push(`${name}: ${value}px !important;`);

  token("--veil-tab-height", tabs.height ?? (tabs.layout == "minimal" ? 24 : null));
  token("--veil-tab-min-width", tabs.minWidth);
  // A largest width below the smallest would leave Firefox no width at all.
  token("--veil-tab-max-width", tabs.maxWidth === null ? null : Math.max(tabs.maxWidth, tabs.minWidth ?? 0));
  token("--veil-font-size-ui", tabs.font);
  token("--veil-chamfer", tabs.cut);
  token("--veil-radius-md", chrome.corners);
  token("--veil-radius-sm", chrome.corners === null ? null : Math.round(chrome.corners * 0.6));
  token("--veil-toolbarbutton-padding", chrome.toolbarPadding);
  token("--veil-toolbarbutton-gap", chrome.toolbarGap);
  token("--veil-urlbar-height", chrome.urlHeight);
  token("--urlbar-border-radius", chrome.urlRadius);
  if (vars.length) {
    rules.push(`:root { ${vars.join(" ")} }`);
  }
  const menus = [chrome.menuRadius !== null && `--panel-border-radius: ${chrome.menuRadius}px !important;`, chrome.menuPadding !== null && `--panel-padding: ${chrome.menuPadding}px !important;`].filter(Boolean);
  if (menus.length) {
    rules.push(`:root, panel, menupopup { ${menus.join(" ")} }`);
  }

  // The launcher's shadow tree sizes its buttons from this variable of the window.
  if (chrome.sidebarIcon !== null) {
    rules.push(`:root, sidebar-main { --sidebar-launcher-button-size: ${chrome.sidebarIcon}px !important; }`);
  }
  if (tabs.spacing !== null) {
    rules.push(`${SHOWN} { padding-inline: ${tabs.spacing}px !important; }`);
  }
  if (tabs.icon !== null) {
    rules.push(`.tabbrowser-tab .tab-icon-image { width: ${tabs.icon}px !important; height: ${tabs.icon}px !important; }`);
  }
  if (tabs.layout == "icons") {
    rules.push(
      `${OPEN_TAB} { min-width: 46px !important; max-width: 46px !important; }`,
      `${ROW} .tabbrowser-tab:not([pinned]) :is(.tab-label-container, .tab-close-button) { display: none !important; }`,
      `${ROW} .tabbrowser-tab:not([pinned]) .tab-content { justify-content: center !important; }`,
      // A page without an icon must not leave an empty tab.
      `${ROW} .tabbrowser-tab:not([pinned], [busy]) .tab-icon-image:not([src]) { display: flex !important; margin: 0 !important; content: url("chrome://global/skin/icons/defaultFavicon.svg"); -moz-context-properties: fill; fill: currentColor; }`
    );
  } else if (tabs.close == "never" || (tabs.layout == "minimal" && tabs.close == "default")) {
    rules.push(".tabbrowser-tab .tab-close-button { display: none !important; }");
  } else if (tabs.close == "always") {
    rules.push(`${OPEN_TAB} .tab-close-button { display: flex !important; }`);
  } else if (tabs.close == "hover") {
    rules.push(`${ROW} .tabbrowser-tab:not(:hover) .tab-close-button { display: none !important; }`, `${OPEN_TAB}:hover .tab-close-button { display: flex !important; }`);
  }
  const marker = {
    side: ["inset 3px 0 0 var(--veil-accent)", "inset 3px 0 0 var(--veil-graphite)"],
    glow: ["inset 0 0 0 1px var(--veil-accent), inset 0 0 12px -2px var(--veil-accent-strong)", "inset 0 0 0 1px var(--veil-graphite)"],
    none: ["none", "none"],
  }[tabs.marker];
  if (marker) {
    rules.push(`${MARKED} { box-shadow: ${marker[0]} !important; }`, `${ALSO_MARKED} { box-shadow: ${marker[1]} !important; }`);
  }
  if (tabs.separators == "lines") {
    rules.push(`${SHOWN} { border-inline-end: 1px solid var(--veil-border) !important; }`);
  }

  if (chrome.toolbarIcon !== null) {
    const size = `calc(2 * var(--toolbarbutton-padding-inner) + ${chrome.toolbarIcon}px)`;
    rules.push(`${NAV_ICON} { width: ${size} !important; height: ${size} !important; }`);
  }
  if (chrome.buttons == "outlined") {
    rules.push(`${NAV_RESTING} { box-shadow: inset 0 0 0 1px var(--veil-border) !important; }`);
  } else if (chrome.buttons == "filled") {
    rules.push(`${NAV_RESTING} { background-color: var(--veil-bg-elevated) !important; }`);
  }
  // Both keep a visible focus ring: only its look changes.
  const focus = {
    glow: "0 0 0 1px var(--veil-accent-strong), 0 0 12px var(--veil-accent)",
    thin: "0 0 0 1px var(--veil-accent-strong)",
  }[chrome.urlFocus];
  if (focus) {
    rules.push(`.urlbar[focused] > .urlbar-background { outline: none !important; box-shadow: ${focus} !important; }`);
  }
  return rules;
}
