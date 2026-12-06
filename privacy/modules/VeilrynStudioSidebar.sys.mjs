/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio, stage 10: websites in the sidebar, and where the sidebar's buttons sit. Parent process only.
 *
 * A website panel is Veilryn's own page (studio/webpanel.html) holding an ordinary remote content <browser>. The
 * website never loads in the sidebar's own browser, which has browser privileges. All panels share one container of
 * their own (PANEL_CONTEXT), so their cookies and storage are apart from every tab and from the user's containers.
 *
 * Both prefs are untrusted: only https addresses without a user name or password are ever loaded.
 */

export const PANELS_PREF = "veilryn.studio.webpanels";
export const LAYOUT_PREF = "veilryn.studio.sidebar";
export const WIDGETS_PREF = "veilryn.studio.widgets";
// A userContextId far above any the container service hands out, and never registered with it: it appears in no
// container menu. Clearing site data covers it like any other.
export const PANEL_CONTEXT = 0x7ffffff1;
export const MAX_PANELS = 20;
export const ADD_COMMAND = "veil-add";
// The Studio's button opens it in a tab; until the user moves it, it sits by the sidebar settings at the bottom.
export const STUDIO_COMMAND = "veil-w-studio";
const PAGE = "chrome://browser/content/veilryn-studio/webpanel.html";
const PANEL_ID = /^wp-[a-z0-9]{1,16}$/;
const BUTTON_ID = /^[\w@.{}-]{1,100}$/;
const DRAG_TYPE = "application/x-veilryn-sidebar";
const WIDGET_PAGE = "chrome://browser/content/veilryn-studio/widget.html";

/** Veilryn's own panels the user can add to the sidebar (studio/widget.mjs). */
export const WIDGETS = {
  studio: { l10nId: "veilryn-widget-name-studio", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#B5B6BB"><path transform="rotate(45 12 12)" fill-rule="evenodd" d="M7 .8h10a1 1 0 0 1 1 1v10.6l-3.9 1.8a1.2 1.2 0 0 0-.7 1.1v.9a3.6 3.6 0 1 1-2.8 0v-.9a1.2 1.2 0 0 0-.7-1.1L6 12.4V1.8a1 1 0 0 1 1-1zM7.5 2.3v4.9c1 0 1.2-1.2 2.1-1.2s.9 2.1 2.1 2.1.9-3.2 2.4-3.2.8 2 2.4 2V2.3zM12 18.3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"/></svg>' },
  shield: { l10nId: "veilryn-widget-name-shield", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#B5B6BB" stroke-width="1.4"><path d="M8 1.5 13.5 4v4c0 3.2-2.4 5.4-5.5 6.5C4.9 13.4 2.5 11.2 2.5 8V4z"/></svg>' },
  security: { l10nId: "veilryn-widget-name-security", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#B5B6BB" stroke-width="1.4"><rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>' },
  style: { l10nId: "veilryn-widget-name-style", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#B5B6BB" stroke-width="1.4"><circle cx="8" cy="8" r="6"/><path d="M8 2v12a6 6 0 0 0 0-12z" fill="#B5B6BB"/></svg>' },
  sounds: { l10nId: "veilryn-widget-name-sounds", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#B5B6BB" stroke-width="1.4"><path d="M2.5 6h2.5L9 3v10L5 10H2.5z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/></svg>' },
  cleanup: { l10nId: "veilryn-widget-name-cleanup", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#B5B6BB" stroke-width="1.4"><path d="M3 4.5h10M6 4V2.5h4V4M4.5 4.5l.7 9h5.6l.7-9M8 7v4"/></svg>' },
  updates: { l10nId: "veilryn-widget-name-updates", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#B5B6BB" stroke-width="1.4"><path d="M8 2v8M4.5 7 8 10.5 11.5 7M3 13.5h10"/></svg>' },
};

// The browser window doesn't load the Studio's strings; the rail's tooltips are formatted here.
let strings = null;
const text = id => (strings ??= new Localization(["branding/veilryn-studio.ftl"], true)).formatValueSync(id);

/** The added widgets: known ids, each once. */
export function parseWidgets(json) {
  const list = parseJson(json);
  return [...new Set(Array.isArray(list) ? list.filter(id => typeof id == "string" && Object.hasOwn(WIDGETS, id)) : [])];
}

/** Which group a button belongs to: Firefox's tools, the user's websites, or widgets. */
export function kindOf(id) {
  if (id.startsWith("veil-w-")) {
    return 2;
  }
  return id == ADD_COMMAND || id.startsWith("veil-wp-") ? 1 : 0;
}

/** The https address meant by what was typed or stored, or null. A bare "example.com" gets https. */
export function checkUrl(input) {
  if (typeof input != "string" || input.length > 2000) {
    return null;
  }
  let text = input.trim();
  if (text && !/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    text = `https://${text}`;
  }
  try {
    const url = new URL(text);
    return url.protocol == "https:" && !url.username && !url.password && url.hostname ? url.href : null;
  } catch (e) {
    return null;
  }
}

export function cleanTitle(title, url) {
  const text = typeof title == "string" ? title.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, "").trim() : "";
  return [...(text || new URL(url).hostname.replace(/^www\./, ""))].slice(0, 40).join("");
}

function parseJson(json) {
  try {
    return typeof json == "string" && json.length <= 64 * 1024 ? JSON.parse(json) : null;
  } catch (e) {
    return null;
  }
}

/** [{id, url, title}], invalid and repeated entries dropped. */
export function parsePanels(json) {
  const list = parseJson(json);
  const seen = new Set();
  const panels = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const url = checkUrl(raw?.url);
    if (url && /^https:/i.test(raw.url) && PANEL_ID.test(raw.id) && !seen.has(raw.id) && panels.length < MAX_PANELS) {
      seen.add(raw.id);
      panels.push({ id: raw.id, url, title: cleanTitle(raw.title, url) });
    }
  }
  return panels;
}

/** {order: [button id], bottom: [button id]} */
export function parseLayout(json) {
  const obj = parseJson(json);
  const ids = list => [...new Set((Array.isArray(list) ? list : []).filter(id => typeof id == "string" && BUTTON_ID.test(id)))].slice(0, 100);
  return { order: ids(obj?.order), bottom: ids(obj?.bottom) };
}

/** The buttons that exist, split into top and bottom, in the saved order; new ones go last in the top group. */
export function arrange(present, layout) {
  const rank = new Map(layout.order.map((id, i) => [id, i]));
  const sorted = present.filter(id => rank.has(id)).sort((a, b) => rank.get(a) - rank.get(b));
  // A button without a saved place joins its group: after the last of its kind, else before any later kind.
  for (const id of present.filter(id => !rank.has(id))) {
    const after = sorted.findLastIndex(other => kindOf(other) == kindOf(id));
    const before = sorted.findIndex(other => kindOf(other) > kindOf(id));
    // A new website goes ahead of the "add" button, not after it.
    const next = sorted[after] == ADD_COMMAND ? after : after + 1;
    sorted.splice(after >= 0 ? next : before >= 0 ? before : sorted.length, 0, id);
  }
  const bottom = new Set(layout.bottom);
  if (!rank.has(STUDIO_COMMAND)) {
    bottom.add(STUDIO_COMMAND);
  }
  return { top: sorted.filter(id => !bottom.has(id)), bottom: sorted.filter(id => bottom.has(id)) };
}

/** A layout with `id` moved before `before` (null: the end) in the top or bottom group. */
export function moved(present, layout, id, before, toBottom) {
  const { top, bottom } = arrange(present, layout);
  if (!present.includes(id) || id == before) {
    return { order: [...top, ...bottom], bottom };
  }
  const groups = [top, bottom].map(list => list.filter(other => other != id));
  const group = groups[toBottom ? 1 : 0];
  const at = group.indexOf(before);
  group.splice(at < 0 ? group.length : at, 0, id);
  // Buttons not present now (a removed extension, say) keep their place at the end of the saved order.
  const absent = list => list.filter(other => !present.includes(other));
  return { order: [...groups[0], ...groups[1], ...absent(layout.order)], bottom: [...groups[1], ...absent(layout.bottom)] };
}

/** A square with the name's first letter: no icon is ever fetched for a panel from outside its container. */
export function letterIcon(title) {
  const letter = [...title][0]?.toUpperCase().replace(/[<>&'"]/, "?") ?? "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="#38383E"/><text x="8" y="12" font-family="sans-serif" font-size="11" font-weight="700" text-anchor="middle" fill="#E6E6E8">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const ADD_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path stroke="#B5B6BB" stroke-width="1.6" d="M8 3v10M3 8h10"/></svg>')}`;

const readPanels = () => parsePanels(Services.prefs.getStringPref(PANELS_PREF, "[]"));
const readLayout = () => parseLayout(Services.prefs.getStringPref(LAYOUT_PREF, "{}"));
const readWidgets = () => parseWidgets(Services.prefs.getStringPref(WIDGETS_PREF, "[]"));
const writePanels = list => Services.prefs.setStringPref(PANELS_PREF, JSON.stringify(list));
const writeLayout = value => Services.prefs.setStringPref(LAYOUT_PREF, JSON.stringify(value));

const command = id => `veil-${id}`;

function register(win, commandID, title, url, iconUrl) {
  const { SidebarController, document } = win;
  const sidebar = { title, label: title, url, menuId: `menu_${commandID}`, switcherMenuId: `sidebarswitcher_${commandID}`, iconUrl, name: commandID, veilryn: true };
  SidebarController.sidebars.set(commandID, sidebar);
  const menuitem = SidebarController.createMenuItem(commandID, sidebar);
  menuitem.setAttribute("label", title);
  document.getElementById("viewSidebarMenu")?.appendChild(menuitem);
  SidebarController.toolsAndExtensions.set(commandID, {
    commandID,
    view: commandID,
    name: commandID,
    iconUrl,
    tooltiptext: title,
    // Not one of Firefox's tools: sidebar.main.tools has no say.
    get disabled() {
      return false;
    },
    set disabled(_value) {},
  });
}

/** The ids of the buttons in a window's launcher, apart from Firefox's own Customize button. */
const presentIds = win => [...win.SidebarController.toolsAndExtensions.keys()];

function layOut(win) {
  const { SidebarController } = win;
  const main = SidebarController.sidebarMain;
  const tools = SidebarController.toolsAndExtensions;
  const { top, bottom } = arrange(presentIds(win), readLayout());
  const entries = [...top, ...bottom].map(id => [id, tools.get(id)]);
  tools.clear();
  entries.forEach(([id, tool]) => tools.set(id, tool));
  if (main) {
    main.veilBottom = bottom;
    main.setCustomize?.();
    main.requestUpdate();
  }
}

// The launcher puts its own Customize button at the bottom; the user's bottom group joins it there. With vertical
// tabs the launcher has one list only, so the bottom group is simply last in it.
function patchLauncher(win) {
  const main = win.SidebarController.sidebarMain;
  if (!main || main.veilPatched) {
    return;
  }
  main.veilPatched = true;
  const vertical = () => win.SidebarController.sidebarVerticalTabsEnabled;
  const { setCustomize, getLauncherActions } = main;
  main.setCustomize = function () {
    setCustomize.call(this);
    const tools = win.SidebarController.toolsAndExtensions;
    if (!vertical()) {
      this.bottomActions = [...(this.veilBottom ?? []).map(id => tools.get(id)).filter(t => t && !t.disabled && !t.hidden), ...this.bottomActions];
    }
  };
  const { showView } = main;
  main.showView = function (view, triggerNode) {
    return view == STUDIO_COMMAND ? openStudio(win) : showView.call(this, view, triggerNode);
  };
  linkFromSettings(win);
  main.getLauncherActions = function () {
    const actions = getLauncherActions.call(this);
    return vertical() ? actions : actions.filter(a => !this.veilBottom?.includes(a.view));
  };
  dragToArrange(win, main);
  groupButtons(win, main);
}

// Like Opera GX: the buttons sit in the middle of the rail, with a line between the groups. With vertical tabs the
// rail belongs to the tabs, so nothing is moved.
const RAIL_CSS = `
:host([veil-centered]) .wrapper { grid-template-rows: minmax(0, 1fr) min-content min-content; }
:host([veil-centered]) .buttons-wrapper { min-height: 0; overflow: hidden; }
/* Auto margins centre the buttons while they fit; when they don't, the list scrolls (Firefox gives it no overflow menu here). */
:host([veil-centered]) .buttons-wrapper > .tools-and-extensions { margin-block: auto; min-height: 0; overflow: hidden auto; scrollbar-width: none; }
:host([veil-centered]) .buttons-wrapper > .tools-and-extensions > moz-button { flex-shrink: 0; }
:host([veil-centered]) .bottom-actions { flex-shrink: 0; }
:host([veil-centered]) moz-button[veil-sep] { margin-block-start: 15px; position: relative; }
:host([veil-centered]) moz-button[veil-sep]::before { content: ""; position: absolute; inset-inline: 22%; inset-block-start: -8px; height: 1px; background: var(--veil-text-secondary); opacity: 0.45; }
`;

function groupButtons(win, main) {
  const root = main.shadowRoot;
  const style = win.document.createElementNS("http://www.w3.org/1999/xhtml", "style");
  style.textContent = RAIL_CSS;
  root.append(style);
  const mark = () => {
    main.toggleAttribute("veil-centered", !win.SidebarController.sidebarVerticalTabsEnabled);
    let last = null;
    for (const button of root.querySelectorAll(".buttons-wrapper > .tools-and-extensions > moz-button[view]")) {
      const kind = kindOf(button.getAttribute("view"));
      button.toggleAttribute("veil-sep", last !== null && kind != last);
      last = kind;
    }
  };
  new win.MutationObserver(mark).observe(root, { childList: true, subtree: true });
  mark();
}

function openStudio(win) {
  win.switchToTabHavingURI("about:studio", true, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
}

// Firefox's "Customize sidebar" panel, behind the gear, gets a way into the Studio too.
function linkFromSettings(win) {
  const { browser } = win.SidebarController;
  const add = async () => {
    const panel = browser.contentDocument?.querySelector("sidebar-customize");
    await panel?.updateComplete;
    const place = panel?.shadowRoot.querySelector(".sidebar-panel-scrollable-content");
    if (!place || place.querySelector("#veil-open-studio")) {
      return;
    }
    const button = browser.contentDocument.createElement("moz-button");
    button.id = "veil-open-studio";
    button.setAttribute("label", text("veilryn-widget-studio"));
    button.setAttribute("iconsrc", "chrome://branding/content/veilryn-studio-icon.svg");
    button.addEventListener("click", () => openStudio(win));
    place.append(button);
  };
  browser.addEventListener("load", () => add().catch(console.error), true);
  add().catch(console.error);
}

function dragToArrange(win, main) {
  const root = main.shadowRoot;
  const buttonOf = event => event.composedPath().find(node => node.localName == "moz-button" && node.getAttribute?.("view"));
  const mark = () => root.querySelectorAll("moz-button[view]").forEach(b => (b.draggable = true));
  new win.MutationObserver(mark).observe(root, { childList: true, subtree: true });
  mark();
  root.addEventListener("dragstart", event => {
    const button = buttonOf(event);
    if (button && presentIds(win).includes(button.getAttribute("view"))) {
      event.dataTransfer.setData(DRAG_TYPE, button.getAttribute("view"));
      event.dataTransfer.effectAllowed = "move";
    }
  });
  root.addEventListener("dragover", event => {
    if (event.dataTransfer.types.includes(DRAG_TYPE) && buttonOf(event)) {
      event.preventDefault();
    }
  });
  root.addEventListener("drop", event => {
    const target = buttonOf(event)?.getAttribute("view");
    const id = event.dataTransfer.getData(DRAG_TYPE);
    if (!id || !target) {
      return;
    }
    event.preventDefault();
    const present = presentIds(win);
    const current = arrange(present, readLayout());
    const customize = !present.includes(target);
    const toBottom = customize || current.bottom.includes(target);
    const group = toBottom ? current.bottom : current.top;
    // Moving down within a group lands after the button dropped on, moving up before it.
    const down = group.includes(id) && group.indexOf(id) < group.indexOf(target);
    const before = customize ? null : down ? (group[group.indexOf(target) + 1] ?? null) : target;
    writeLayout(moved(present, readLayout(), id, before, toBottom));
  });
}

function sync(win) {
  const { SidebarController } = win;
  const wanted = new Map(readPanels().map(p => [command(p.id), { title: p.title, url: `${PAGE}?id=${p.id}`, icon: letterIcon(p.title) }]));
  const widgets = new Map(readWidgets().map(id => [command(`w-${id}`), { title: text(WIDGETS[id].l10nId), url: `${WIDGET_PAGE}?w=${id}`, icon: `data:image/svg+xml,${encodeURIComponent(WIDGETS[id].icon)}` }]));
  widgets.forEach((entry, id) => wanted.set(id, entry));
  for (const [id, sidebar] of [...SidebarController.sidebars]) {
    const panel = wanted.get(id);
    if (sidebar.veilryn && id != ADD_COMMAND && (!panel || sidebar.title != panel.title)) {
      SidebarController.removeExtension(id);
    }
  }
  for (const [id, entry] of wanted) {
    if (!SidebarController.sidebars.has(id)) {
      register(win, id, entry.title, entry.url, entry.icon);
    }
  }
  // Registered once: removing it would close the sidebar while the user ticks widgets on its page.
  if (!SidebarController.sidebars.has(ADD_COMMAND)) {
    register(win, ADD_COMMAND, text("veilryn-widget-add-button"), `${PAGE}?add`, ADD_ICON);
  }
  patchLauncher(win);
  layOut(win);
  win.dispatchEvent(new win.CustomEvent("SidebarItemAdded"));
}

async function attach(win) {
  if (!win.gBrowser || !win.SidebarController || !win.toolbar.visible) {
    return;
  }
  await win.SidebarController.promiseInitialized;
  if (!win.closed && win.SidebarController.sidebarRevampEnabled) {
    await win.customElements.whenDefined("sidebar-main");
    await win.SidebarController.sidebarMain?.updateComplete;
    sync(win);
  }
}

const windows = () => [...Services.wm.getEnumerator("navigator:browser")];

/** Whether a page runs in the panels' container: a panel, or a window one opened. */
export const inPanel = browsingContext => browsingContext?.originAttributes?.userContextId == PANEL_CONTEXT;

// Firefox saves site permissions without the container, so a camera or microphone allowed for a site in a tab would
// start in its panel with no prompt and no indicator. Every capture request from the panels' container is refused.
export function refuseCapture(proto) {
  const { receiveMessage } = proto;
  if (typeof receiveMessage != "function" || typeof proto.denyRequest != "function") {
    throw new Error("Veilryn: cannot guard the camera and microphone; website panels stay off");
  }
  proto.receiveMessage = function (message) {
    if (message.name == "webrtc:Request" && inPanel(this.browsingContext)) {
      this.denyRequest(message.data);
      return undefined;
    }
    return receiveMessage.call(this, message);
  };
}

function refresh() {
  for (const win of windows()) {
    if (win.SidebarController?.sidebars.has(ADD_COMMAND)) {
      sync(win);
    }
  }
}

export const VeilrynStudioSidebar = {
  /** Called from VeilrynStudio.init, so not in Troubleshoot Mode. */
  init() {
    // First, and throwing: without the guard no panel is registered.
    refuseCapture(ChromeUtils.importESModule("resource:///actors/WebRTCParent.sys.mjs").WebRTCParent.prototype);
    Services.obs.addObserver(win => attach(win).catch(console.error), "browser-delayed-startup-finished");
    Services.prefs.addObserver(PANELS_PREF, refresh);
    Services.prefs.addObserver(LAYOUT_PREF, refresh);
    Services.prefs.addObserver(WIDGETS_PREF, refresh);
    windows().forEach(win => attach(win).catch(console.error));
  },

  panels: readPanels,
  widgets: readWidgets,

  /** Adds or removes a widget; returns its command id when it is added. */
  setWidget(id, on) {
    if (!Object.hasOwn(WIDGETS, id)) {
      return null;
    }
    const others = readWidgets().filter(other => other != id);
    Services.prefs.setStringPref(WIDGETS_PREF, JSON.stringify(on ? [...others, id] : others));
    return on ? command(`w-${id}`) : null;
  },
  layout: readLayout,

  /** Adds a website; returns its command id, or null for an address that is not allowed or a full list. */
  add(address, title) {
    const url = checkUrl(address);
    const list = readPanels();
    if (!url || list.length >= MAX_PANELS) {
      return null;
    }
    const id = `wp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    writePanels([...list, { id, url, title: cleanTitle(title, url) }]);
    return command(id);
  },

  remove(id) {
    writePanels(readPanels().filter(p => p.id != id));
  },

  /** A window's sidebar buttons in their order, for the Studio: [{id, title, l10nId, panel, bottom}]. */
  buttons(win) {
    const { SidebarController } = win;
    const { top, bottom } = arrange(presentIds(win), readLayout());
    return [...top, ...bottom]
      .map(id => ({ id, tool: SidebarController.toolsAndExtensions.get(id) }))
      .filter(({ id, tool }) => !tool.disabled && !tool.hidden && id != ADD_COMMAND)
      .map(({ id, tool }) => ({
        id,
        title: tool.tooltiptext ?? SidebarController.sidebars.get(id)?.title ?? null,
        l10nId: tool.l10nId ?? null,
        panel: id.startsWith("veil-wp-") ? id.slice("veil-".length) : null,
        widget: id.startsWith("veil-w-") ? id.slice("veil-w-".length) : null,
        bottom: bottom.includes(id),
      }));
  },

  move(win, id, before, toBottom) {
    writeLayout(moved(presentIds(win), readLayout(), id, before, toBottom));
  },
};
