/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A website in the sidebar (?id=…), or the form that adds one (?add). This page is privileged; the website is not:
// it gets an ordinary remote content <browser> in the panels' own container. createElement only.

const { VeilrynStudioSidebar: store, PANEL_CONTEXT, WIDGETS } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioSidebar.sys.mjs");

const $ = selector => document.querySelector(selector);
const win = window.browsingContext.topChromeWindow;
const params = new URLSearchParams(location.search);

async function show(panel) {
  const uri = Services.io.newURI(panel.url);
  const browser = document.createXULElement("browser");
  // All of this must be in place before the browser enters the document.
  for (const [name, value] of Object.entries({
    id: "panel-browser",
    type: "content",
    remote: "true",
    maychangeremoteness: "true",
    usercontextid: PANEL_CONTEXT,
    disableglobalhistory: "true",
    messagemanagergroup: "browsers",
    remoteType: ChromeUtils.predictRemoteTypeForURI(uri, { window: win, userContextId: PANEL_CONTEXT }),
  })) {
    browser.setAttribute(name, value);
  }
  $("#bar").hidden = false;
  $("#view").hidden = false;
  // alert(), confirm() and prompt() have nowhere to appear here and would freeze the page: they return at once.
  const quiet = () =>
    browser.messageManager?.loadFrameScript('data:,addEventListener("DOMWindowCreated",e=>e.target.defaultView.windowUtils.disableDialogs(),true);content?.windowUtils.disableDialogs()', true);
  browser.addEventListener("XULFrameLoaderCreated", quiet);
  $("#view").append(browser);
  // The browser can load only once its element has been set up, a moment after it enters the document.
  for (let i = 0; !browser.webNavigation && i < 250; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  quiet();
  // The sidebar calls this when it moves, so the page's popups open next to their fields.
  window.updatePosition = () => requestAnimationFrame(() => setTimeout(() => browser.frameLoader?.requestUpdatePosition(), 0));
  const attributes = { userContextId: PANEL_CONTEXT };
  if (browser.browsingContext?.usePrivateBrowsing) {
    attributes.privateBrowsingId = 1;
  }
  browser.fixupAndLoadURIString(panel.url, { triggeringPrincipal: Services.scriptSecurityManager.createContentPrincipal(uri, attributes) });

  const buttons = () => {
    $("#back").disabled = !browser.canGoBack;
    $("#forward").disabled = !browser.canGoForward;
  };
  browser.addEventListener("pagetitlechanged", buttons);
  const timer = setInterval(buttons, 500);
  window.addEventListener("unload", () => clearInterval(timer), { once: true });
  buttons();
  $("#back").addEventListener("click", () => browser.goBack());
  $("#forward").addEventListener("click", () => browser.goForward());
  $("#reload").addEventListener("click", () => browser.reload());
  // A normal tab: the panel's sign-ins stay in the panel.
  $("#open").addEventListener("click", () => {
    const address = browser.currentURI?.spec ?? panel.url;
    if (/^https?:/.test(address)) {
      // userContextId 0, or the tab would take the container of whichever tab is selected.
      win.openWebLinkIn(address, "tab", { userContextId: 0, triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) });
    }
  });
  $("#remove").addEventListener("click", () => {
    win.SidebarController.hide();
    store.remove(panel.id);
  });
}

function offer() {
  $("#add").hidden = false;
  $("#widgets").hidden = false;
  const added = new Set(store.widgets());
  $("#choices").append(
    ...Object.entries(WIDGETS).map(([id, { l10nId }]) => {
      const label = document.createElement("label");
      const box = Object.assign(document.createElement("input"), { type: "checkbox", id: `widget-${id}`, checked: added.has(id) });
      box.addEventListener("change", () => store.setWidget(id, box.checked));
      const name = document.createElement("span");
      name.setAttribute("data-l10n-id", l10nId);
      label.append(box, " ", name);
      return label;
    })
  );
  const done = (address, title) => {
    const command = store.add(address, title);
    if (command) {
      win.SidebarController.show(command);
    } else {
      document.l10n.setAttributes($("#status"), "veilryn-webpanel-refused");
    }
  };
  $("#add").addEventListener("submit", event => {
    event.preventDefault();
    done($("#address").value, $("#name").value);
  });
  $("#current").addEventListener("click", () => done(win.gBrowser.currentURI.spec, win.gBrowser.selectedTab.label));
}

if (params.has("add")) {
  offer();
} else {
  const panel = store.panels().find(p => p.id == params.get("id"));
  if (panel) {
    show(panel).catch(console.error);
  } else {
    offer();
  }
}
