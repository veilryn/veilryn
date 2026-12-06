/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: websites in the sidebar and the order of its buttons. Rules: VeilrynStudioSidebar.sys.mjs.

const { VeilrynStudioSidebar: store, PANELS_PREF, LAYOUT_PREF, WIDGETS_PREF, WIDGETS } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioSidebar.sys.mjs");

const SIDE_PREF = "sidebar.position_start";
const $ = selector => document.querySelector(selector);
const win = () => window.browsingContext.topChromeWindow;

function el(tag, props = {}, l10nId) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    node.setAttribute("data-l10n-id", l10nId);
  }
  return node;
}

// Firefox's own buttons are named by the browser window's strings.
async function nameOf({ title, l10nId }) {
  if (title || !l10nId) {
    return title ?? "";
  }
  const [message] = await win().document.l10n.formatMessages([{ id: l10nId }]);
  const attribute = ["label", "title", "tooltiptext", "heading"].map(n => message?.attributes?.find(a => a.name == n)).find(Boolean);
  return attribute?.value ?? message?.value ?? l10nId;
}

let drawing = 0;
export async function renderSidebar() {
  const added = new Set(store.widgets());
  for (const id of Object.keys(WIDGETS)) {
    $(`#side-widget-${id}`).checked = added.has(id);
  }
  $("#side-position").value = Services.prefs.getBoolPref(SIDE_PREF, true) ? "left" : "right";
  const turn = ++drawing;
  const buttons = store.buttons(win());
  const names = await Promise.all(buttons.map(nameOf));
  if (turn != drawing) {
    return;
  }
  const focused = document.activeElement?.id;
  $("#side-list").replaceChildren(
    ...buttons.map((button, i) => {
      const group = buttons.filter(b => b.bottom == button.bottom);
      const at = group.indexOf(button);
      const item = el("li", { className: "sidebutton" });
      const name = el("span", { id: `side-name-${i}`, textContent: names[i] });
      const place = el("span", { className: "hint" }, button.bottom ? "veilryn-studio-side-in-bottom" : "veilryn-studio-side-in-top");
      const act = (kind, l10nId, disabled, run) => {
        const control = el("button", { type: "button", className: "bar mini", id: `side-${kind}-${button.id}`, disabled }, l10nId);
        control.setAttribute("aria-describedby", name.id);
        control.addEventListener("click", run);
        return control;
      };
      item.append(
        name,
        place,
        act("up", "veilryn-studio-side-up", at == 0, () => store.move(win(), button.id, group[at - 1].id, button.bottom)),
        act("down", "veilryn-studio-side-down", at == group.length - 1, () => store.move(win(), button.id, group[at + 2]?.id ?? null, button.bottom)),
        act("pin", button.bottom ? "veilryn-studio-side-to-top" : "veilryn-studio-side-to-bottom", false, () => store.move(win(), button.id, null, !button.bottom))
      );
      if (button.widget) {
        item.append(act("remove", "veilryn-studio-side-remove", false, () => store.setWidget(button.widget, false)));
      }
      if (button.panel) {
        item.append(act("remove", "veilryn-studio-side-remove", false, () => store.remove(button.panel)));
      }
      return item;
    })
  );
  if (focused?.startsWith("side-")) {
    document.getElementById(focused)?.focus();
  }
}

export function initSidebar() {
  $("#side-widgets").append(
    ...Object.entries(WIDGETS).map(([id, { l10nId }]) => {
      const label = el("label", { className: "inline" });
      const box = el("input", { type: "checkbox", id: `side-widget-${id}` });
      box.addEventListener("change", () => store.setWidget(id, box.checked));
      label.append(box, el("span", {}, l10nId));
      return label;
    })
  );
  $("#side-position").addEventListener("change", event => Services.prefs.setBoolPref(SIDE_PREF, event.target.value == "left"));
  $("#side-add").addEventListener("submit", event => {
    event.preventDefault();
    const added = store.add($("#side-address").value, $("#side-name").value);
    document.l10n.setAttributes($("#side-status"), added ? "veilryn-studio-side-added" : "veilryn-webpanel-refused");
    if (added) {
      event.target.reset();
    }
  });
  // The window redraws its buttons after the same change: read them afterwards.
  const redraw = () => setTimeout(() => renderSidebar().catch(console.error), 100);
  const prefs = [PANELS_PREF, LAYOUT_PREF, WIDGETS_PREF, SIDE_PREF];
  prefs.forEach(pref => Services.prefs.addObserver(pref, redraw));
  window.addEventListener("unload", () => prefs.forEach(pref => Services.prefs.removeObserver(pref, redraw)), { once: true });
}
