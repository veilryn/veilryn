/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: size and shape (VeilrynStudioLayout.sys.mjs). Rows are built from its list of settings.

const { GROUPS, parseGroup } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioLayout.sys.mjs");

const $ = selector => document.querySelector(selector);
const rows = [];
const read = group => parseGroup(group, Services.prefs.getStringPref(GROUPS[group].pref, "{}"));

function write(group, name, value) {
  const now = read(group);
  now[name] = value;
  Services.prefs.setStringPref(GROUPS[group].pref, JSON.stringify(now));
}

function el(tag, props = {}, l10nId) {
  const node = Object.assign(document.createElement(tag), props);
  if (l10nId) {
    node.setAttribute("data-l10n-id", l10nId);
  }
  return node;
}

function row(group, name) {
  const id = `look-${group}-${name}`;
  const item = el("div", { className: "control" });
  const label = el("label", { id: `${id}-label`, htmlFor: id }, `veilryn-studio-look-${name}`);
  const { numbers, choices } = GROUPS[group];
  if (choices[name]) {
    const select = el("select", { id });
    select.append(...choices[name].map(value => el("option", { value }, `veilryn-studio-look-${name}-${value}`)));
    select.addEventListener("change", () => write(group, name, select.value));
    item.append(label, select);
    rows.push(() => (select.value = read(group)[name]));
    return item;
  }
  const [least, most] = numbers[name];
  const input = el("input", { type: "range", id, min: least, max: most });
  const end = el("span", { className: "unset" });
  const value = el("output");
  const clear = el("button", { type: "button", className: "bar mini", id: `${id}-clear` }, "veilryn-studio-look-default");
  clear.setAttribute("aria-describedby", label.id);
  input.addEventListener("input", () => (value.textContent = input.value));
  input.addEventListener("change", () => write(group, name, Number(input.value)));
  clear.addEventListener("click", () => write(group, name, null));
  end.append(value, clear);
  item.append(label, input, end);
  rows.push(() => {
    const now = read(group)[name];
    if (input != document.activeElement) {
      input.value = now ?? Math.round((least + most) / 2);
    }
    input.classList.toggle("idle", now === null);
    value.textContent = now ?? "—";
    clear.disabled = now === null;
  });
  return item;
}

const VERTICAL_PREF = "sidebar.verticalTabs";

export function renderLayout() {
  rows.forEach(update => update());
  // With vertical tabs the sidebar's buttons are sized with the tabs.
  $("#look-chrome-sidebarIcon").closest(".control").hidden = Services.prefs.getBoolPref(VERTICAL_PREF, false);
}

export function initLayout() {
  for (const group of Object.keys(GROUPS)) {
    const { numbers, choices } = GROUPS[group];
    $(`#look-${group}`).append(...[...Object.keys(choices), ...Object.keys(numbers)].map(name => row(group, name)));
  }
  // Firefox's own modes for moving buttons around.
  const win = () => window.browsingContext.topChromeWindow;
  $("#look-toolbar-edit").addEventListener("click", () => win().gCustomizeMode.enter());
  $("#look-sidebar-edit").addEventListener("click", () => win().SidebarController.show("viewCustomizeSidebar"));
}
