/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Settings: the "Vector" look for every Settings pane. Loaded by preferences.xhtml.
// Document styles are in veilryn-content.css (section 15); the control internals are in
// veilryn-vector.css, linked into each control's shadow root.
//
// about:preferences is a privileged page: build nodes with createElement and textContent only
// (never markup strings), and load nothing but packaged chrome:// files.

const SHEET = "chrome://branding/content/veilryn-vector.css";
const ROWS = "moz-checkbox, moz-toggle, moz-select, moz-box-button, .veilryn-addon";
const SVG = "http://www.w3.org/2000/svg";
// Re-run while panes and shadow roots finish rendering.
const SETTLE_MS = [60, 250, 800, 1800];

let focused = null;
let timers = [];
let svg, path, foot, footMain, footGroup, up, down;

const root = document.documentElement;
const visiblePane = () => document.querySelector("setting-pane:not([hidden])");
const navButtons = () =>
  [...document.querySelectorAll("#categories > moz-page-nav-button:not([slot])")].filter(
    b => !b.hidden && getComputedStyle(b).display != "none"
  );
const rows = () =>
  [...(visiblePane()?.querySelectorAll(ROWS) ?? [])].filter(el => el.getClientRects().length);

function link(el) {
  const shadow = el?.shadowRoot;
  if (!shadow || shadow.querySelector("link[data-veilryn]")) {
    return;
  }
  const node = document.createElement("link");
  node.rel = "stylesheet";
  node.href = SHEET;
  node.dataset.veilryn = "";
  shadow.append(node);
}

function build() {
  svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "veilryn-connector");
  svg.setAttribute("aria-hidden", "true");
  path = document.createElementNS(SVG, "path");
  svg.append(path);

  // A copy of the focused setting's description. Hidden from screen readers, which already read
  // the original on the control.
  foot = document.createElement("div");
  foot.className = "veilryn-foot";
  foot.setAttribute("aria-hidden", "true");
  footMain = document.createElement("p");
  footGroup = document.createElement("p");
  footGroup.className = "veilryn-foot-group";
  foot.append(footMain, footGroup);
  document.body.append(svg, foot);
}

// Previous / next section bars above and below the navigation list.
function buildChevrons(nav) {
  const list = nav.shadowRoot?.querySelector("nav");
  if (!list || up) {
    return;
  }
  const chevron = (glyph, l10nId, step) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "veilryn-chevron";
    button.textContent = glyph;
    // The nav's shadow root isn't translated by the document, so translate by hand.
    document.l10n.formatValue(l10nId).then(text => text && button.setAttribute("aria-label", text));
    button.addEventListener("click", () => move(step));
    return button;
  };
  up = chevron("▲", "veilryn-vector-previous", -1);
  down = chevron("▼", "veilryn-vector-next", 1);
  const primary = list.querySelector(".primary-nav-group") ?? list;
  list.before(up);
  primary.after(down);
}

function move(step) {
  const buttons = navButtons();
  const at = buttons.findIndex(b => b.hasAttribute("data-selected"));
  const next = buttons[(at + step + buttons.length) % buttons.length];
  if (next) {
    window.gotoPref(next.getAttribute("view"));
    schedule();
  }
}

function sync() {
  const nav = document.getElementById("categories");
  // The nav knows the open section, also on plain about:preferences, which has no hash.
  const view = nav.currentView;
  root.setAttribute("data-vector", "");
  link(nav);
  nav.setAttribute("data-vector", "");
  buildChevrons(nav);

  let selected = null;
  navButtons().forEach((button, i) => {
    link(button);
    button.setAttribute("data-vector", "");
    const on = button.getAttribute("view") == view;
    if (on && !button.hasAttribute("data-selected")) {
      selected = button;
    }
    button.toggleAttribute("data-selected", on);
    button.dataset.num = String(i + 1).padStart(2, "0");
  });
  selected?.scrollIntoView({ block: "nearest" });
  visiblePane()?.querySelectorAll(`moz-fieldset, ${ROWS}`).forEach(link);
  const list = rows();
  if (!list.includes(focused)) {
    select(list[0] ?? null);
    return;
  }
  draw();
}

function select(row) {
  focused?.removeAttribute("data-vfocus");
  focused = row;
  focused?.setAttribute("data-vfocus", "");
  draw();
}

function describe(el) {
  return el?.getAttribute("description") || "";
}

function draw() {
  const from = document.querySelector("#categories > moz-page-nav-button[data-selected]");
  const pane = visiblePane();
  svg.style.display = "none";
  foot.style.display = "none";
  if (!from || !pane || !focused?.isConnected) {
    return;
  }

  const main = describe(focused);
  const group = describe(focused.closest("setting-group")?.querySelector("moz-fieldset"));
  if (main || group) {
    footMain.textContent = main;
    footGroup.textContent = group;
    const box = (focused.closest("setting-group") ?? pane).getBoundingClientRect();
    foot.style.display = "";
    foot.style.left = `${box.left}px`;
    foot.style.width = `${box.width}px`;
  }

  const a = from.getBoundingClientRect();
  const b = focused.getBoundingClientRect();
  const y1 = a.top + a.height / 2;
  const y2 = b.top + Math.min(b.height, 60) / 2;
  const bottom = foot.style.display ? innerHeight : foot.getBoundingClientRect().top;
  // Only while both ends are on screen.
  if (y2 < 120 || y2 > bottom || y1 < 0 || y1 > innerHeight) {
    return;
  }
  const middle = (a.right + b.left) / 2;
  svg.style.display = "";
  path.setAttribute("d", `M${a.right} ${y1} H${middle} V${y2} H${b.left}`);
}

function schedule() {
  timers.forEach(clearTimeout);
  requestAnimationFrame(sync);
  timers = SETTLE_MS.map(ms => setTimeout(sync, ms));
}

function onPick(event) {
  const row = event.target.closest?.(ROWS);
  if (row && visiblePane()?.contains(row)) {
    select(row);
  }
}

function init() {
  build();
  document.addEventListener("focusin", onPick);
  document.addEventListener("click", onPick);
  document.addEventListener("scroll", () => draw(), true);
  window.addEventListener("resize", draw);
  window.addEventListener("hashchange", schedule);
  const nav = document.getElementById("categories");
  nav.addEventListener("change-view", schedule);
  new MutationObserver(schedule).observe(document.querySelector(".main-content"), {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });
  schedule();
}

if (document.readyState == "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
