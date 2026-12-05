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
// A userContextId far above any the container service hands out, and never registered with it: it appears in no
// container menu. Clearing site data covers it like any other.
export const PANEL_CONTEXT = 0x7ffffff1;
export const MAX_PANELS = 20;
export const ADD_COMMAND = "veil-add";
const PAGE = "chrome://browser/content/veilryn-studio/webpanel.html";
const PANEL_ID = /^wp-[a-z0-9]{1,16}$/;
const BUTTON_ID = /^[\w@.{}-]{1,100}$/;
const DRAG_TYPE = "application/x-veilryn-sidebar";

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
  const sorted = [...present].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || 0);
  const bottom = new Set(layout.bottom);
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
  main.getLauncherActions = function () {
    const actions = getLauncherActions.call(this);
    return vertical() ? actions : actions.filter(a => !this.veilBottom?.includes(a.view));
  };
  dragToArrange(win, main);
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
  const wanted = new Map(readPanels().map(p => [command(p.id), p]));
  for (const [id, sidebar] of [...SidebarController.sidebars]) {
    const panel = wanted.get(id);
    if (sidebar.veilryn && id != ADD_COMMAND && (!panel || sidebar.title != panel.title)) {
      SidebarController.removeExtension(id);
    }
  }
  if (SidebarController.sidebars.has(ADD_COMMAND)) {
    SidebarController.removeExtension(ADD_COMMAND);
  }
  for (const [id, panel] of wanted) {
    if (!SidebarController.sidebars.has(id)) {
      register(win, id, panel.title, `${PAGE}?id=${panel.id}`, letterIcon(panel.title));
    }
  }
  register(win, ADD_COMMAND, "Add website", `${PAGE}?add`, ADD_ICON);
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
    windows().forEach(win => attach(win).catch(console.error));
  },

  panels: readPanels,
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
        panel: SidebarController.sidebars.get(id)?.veilryn ? id.slice("veil-".length) : null,
        bottom: bottom.includes(id),
      }));
  },

  move(win, id, before, toBottom) {
    writeLayout(moved(presentIds(win), readLayout(), id, before, toBottom));
  },
};
