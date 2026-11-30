/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn Privacy Panel: the view (DOM only).
 *
 * Builds the panel's markup inside a browser window's <panelview> and redraws
 * it from a plain state object supplied by VeilrynPrivacy.sys.mjs. It holds
 * no browser logic. Interactive elements carry data-action attributes that
 * the hub handles; a control that can't apply to the current page is
 * rendered disabled with the reason, never faked.
 */

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

/* Monochrome 16x16 stroke icons (drawn for Veilryn). */
const ICONS = {
  shield: "M8 1.5 13.5 3.3v4c0 3.2-2.2 5.8-5.5 7.2C4.7 13.1 2.5 10.5 2.5 7.3v-4Z|M5.6 8 7.3 9.7 10.6 6.3",
  moon: "M12.8 10.2A5.5 5.5 0 0 1 5.8 3.2a5.5 5.5 0 1 0 7 7Z",
  lock: "M4 7.5h8v6H4Z|M5.7 7.5V5.3a2.3 2.3 0 0 1 4.6 0v2.2",
  unlink: "M6.5 9.5 9.5 6.5|M7 4.5l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L10.7 8.2|M9 11.5l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7L5.3 7.8|M2 2l12 12",
  picker: "M8 1.5v3|M8 11.5v3|M1.5 8h3|M11.5 8h3|M8 5a3 3 0 1 0 .01 0Z",
  zapper: "M9 1.5 3.5 9H8l-1 5.5L12.5 7H8Z",
  logger: "M2.5 3.5h11|M2.5 6.5h11|M2.5 9.5h7|M2.5 12.5h9",
  sliders: "M3 2v12|M8 2v12|M13 2v12|M1.5 10h3|M6.5 5h3|M11.5 8h3",
  keyboard: "M1.5 4.5h13v7h-13Z|M4 7h1|M7 7h1|M10 7h1|M4.5 9.5h7",
  reset: "M3 3v3.5h3.5|M3.4 6.3A5 5 0 1 1 3 9",
  gear: "M8 5.6a2.4 2.4 0 1 0 .01 0Z|M8 1.5v2|M8 12.5v2|M1.5 8h2|M12.5 8h2|M3.4 3.4l1.4 1.4|M11.2 11.2l1.4 1.4|M3.4 12.6l1.4-1.4|M11.2 4.8l1.4-1.4",
  chevron: "M6 3.5 10.5 8 6 12.5",
  back: "M10 3.5 5.5 8 10 12.5",
  globe: "M8 1.5a6.5 6.5 0 1 0 .01 0Z|M1.5 8h13|M8 1.5c-2 2.2-2 10.8 0 13|M8 1.5c2 2.2 2 10.8 0 13",
  external: "M9 2.5h4.5V7|M13.5 2.5 7.5 8.5|M11.5 9v4.5h-9v-9H7",
  // Permissions
  geo: "M8 14.5s4.5-4.6 4.5-8a4.5 4.5 0 0 0-9 0c0 3.4 4.5 8 4.5 8Z|M8 4.8a1.7 1.7 0 1 0 .01 0Z",
  camera: "M1.5 4.5h9v7h-9Z|M10.5 7l4-2.2v6.4l-4-2.2",
  microphone: "M6 2.5h4v6.5H6Z|M3.5 7.5a4.5 4.5 0 0 0 9 0|M8 12v2.5",
  "desktop-notification": "M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3Z|M6.6 13.8a1.5 1.5 0 0 0 2.8 0",
  "autoplay-media": "M5 3.5v9l7-4.5Z",
  popup: "M1.5 3.5h13v9h-13Z|M1.5 6h13|M8.5 8.5h4v2.5h-4Z",
  cookie: "M13.5 8.5A5.5 5.5 0 1 1 7.5 2.5a2 2 0 0 0 2.5 2.4 2 2 0 0 0 2.5 2.5c.4.3.8.7 1 1.1Z|M5.5 7h.01|M7.5 10.5h.01|M10.5 10h.01",
  "persistent-storage": "M2.5 4c0-1.1 2.5-2 5.5-2s5.5.9 5.5 2v8c0 1.1-2.5 2-5.5 2s-5.5-.9-5.5-2Z|M2.5 4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2|M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2",
  xr: "M1.5 5h13v6h-4L9 9.5H7L5.5 11h-4Z",
  install: "M8 1.5v8.5|M4.5 7 8 10.5 11.5 7|M2.5 12.5h11",
  screen: "M1.5 2.5h13v8.5h-13Z|M5.5 14h5|M8 11v3",
  shortcuts: "M1.5 4.5h13v7h-13Z|M4.5 9.5h7",
  "open-protocol-handler": "M9 2.5h4.5V7|M13.5 2.5 7.5 8.5|M11.5 9v4.5h-9v-9H7",
  "register-protocol-handler": "M2.5 2.5h11v11h-11Z|M5 6h6|M5 9h4",
  "local-network": "M8 2v4|M3 10V8h10v2|M1.5 10h3v4h-3Z|M6.5 10h3v4h-3Z|M11.5 10h3v4h-3Z",
  "loopback-network": "M3 6a5 5 0 0 1 10 0v4a5 5 0 0 1-10 0Z|M8 4v8",
  midi: "M2 3.5h12v9H2Z|M5 3.5v5|M8 3.5v5|M11 3.5v5",
  "midi-sysex": "M2 3.5h12v9H2Z|M5 3.5v5|M8 3.5v5|M11 3.5v5",
  serial: "M3 5.5h10v5H3Z|M5.5 8h.01|M8 8h.01|M10.5 8h.01",
  speaker: "M2.5 6h3l4-3v10l-4-3h-3Z|M12 5.5a3.5 3.5 0 0 1 0 5",
  canvas: "M2 2.5h12v11H2Z|M2 10l3.5-3.5L9 10l2-2 3 3",
  "focus-tab-by-prompt": "M1.5 4.5h13v9h-13Z|M1.5 4.5 3.5 2h5l2 2.5",
  "persist-data-on-shutdown": "M2.5 4c0-1.1 2.5-2 5.5-2s5.5.9 5.5 2v8c0 1.1-2.5 2-5.5 2s-5.5-.9-5.5-2Z|M2.5 4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2",
  erase: "M6 13.5h8|M2.5 9.5 8.5 3.5a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2l-6 6H5.5l-3-3a1.4 1.4 0 0 1 0-2Z|M5.5 6.5l4 4",
  default: "M8 1.5a6.5 6.5 0 1 0 .01 0Z|M8 5v3.5|M8 11h.01",
};

// Forget this site, grouped (ids match privacy/core/src/cleanup.rs). Every item
// is one or more of Firefox's per-site clear-data flags, except "logins" and
// "veilryn", which the hub clears itself.
const FORGET_GROUPS = [
  ["Cookies and site storage", [
    ["cookies", "Cookies", "Including ones it set while embedded in other sites"],
    ["storage", "Site storage and service workers", "Local and session storage, IndexedDB, Cache Storage, service workers"],
    ["push", "Push notification subscription", "Lets the site send notifications while it's closed"],
    ["access", "Storage permissions and cross-site access", "Persistent storage, and access to its cookies inside other sites"],
  ]],
  ["Caches", [
    ["cache", "Cached website data", "Network, image, script and style caches, and pages kept for the back button"],
    ["conn", "Connection data", "Secure-connection session tickets and request preflight results"],
  ]],
  ["History", [
    ["history", "Browsing history", "Visits to this site; bookmarks stay"],
    ["downloads", "Downloads list", "Entries for files from this site (the files stay)"],
    ["records", "Tracker records", "What tracking protection blocked here"],
  ]],
  ["Permissions and settings", [
    ["permissions", "Site permissions", "Back to the browser's defaults"],
    ["prefs", "Site settings", "Zoom level and other per-site settings"],
    ["devices", "Camera and microphone choices", "Which devices this site was allowed to use"],
    ["veilryn", "Veilryn settings for this site", "Dark mode, consent and canvas choices"],
  ]],
  ["Security and sign-in", [
    ["hsts", "HTTPS upgrade records", "The site's request to always use HTTPS. Clearing it weakens protection until your next visit."],
    ["certs", "Certificate exceptions", "Certificate warnings you chose to bypass"],
    ["clientcert", "Client certificate choices", "Certificates you chose to identify yourself"],
    ["auth", "Sign-in sessions", "HTTP sign-ins and authentication tokens. You'll be signed out."],
    ["creds", "Account chooser state", "Remembered choices in the browser's sign-in account chooser"],
    ["mls", "Secure messaging keys", "Messaging Layer Security state for this site"],
    ["shutdown", "Keep-on-close exception", "Your choice to keep this site's data when Veilryn closes"],
    ["logins", "Saved logins", "Deletes this site's saved passwords for good.", true],
  ]],
  ["Media and protection state", [
    ["eme", "DRM licences", "Licences for protected video and music"],
    ["fpp", "Fingerprinting noise key", "The site gets new random noise on the next visit"],
    ["bounce", "Bounce-tracking records", "What bounce-tracking protection noted about this site"],
    ["reports", "Network error reports", "Reports the site asked the browser to send"],
  ]],
];
const FORGET_ORDER = FORGET_GROUPS.flatMap(([, items]) => items.map(([id]) => id));
const FORGET_LABELS = Object.fromEntries(FORGET_GROUPS.flatMap(([, items]) => items.map(([id, label]) => [id, label])));


// Consent categories (ids match privacy/core/src/consent_prefs.rs).
const CONSENT_CATEGORIES = [
  { id: "functional", label: "Functional", note: "Remembering choices like language or region" },
  { id: "analytics", label: "Analytics", note: "Measuring how you use the site" },
  { id: "advertising", label: "Advertising and marketing", note: "Ads, ad measurement and device identifiers for ads" },
  { id: "personalization", label: "Personalization", note: "Content picked for you" },
  { id: "social", label: "Social media and third-party", note: "Embeds and other purposes" },
];

function el(doc, tag, attrs = {}, ...children) {
  let node = doc.createElementNS(HTML, tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) {
      continue;
    }
    if (k == "text") {
      node.textContent = v;
    } else {
      node.setAttribute(k, v === true ? "" : v);
    }
  }
  node.append(...children.filter(Boolean));
  return node;
}

function icon(doc, name, cls = "vp-icon") {
  let svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("class", cls);
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (let d of (ICONS[name] || ICONS.default).split("|")) {
    let path = doc.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function switchInput(doc, { id, checked, disabled, label, action, title }) {
  return el(doc, "input", {
    type: "checkbox",
    class: "vp-switch",
    role: "switch",
    id,
    "aria-label": label,
    "data-action": action,
    checked: !!checked,
    disabled: !!disabled,
    title,
  });
}

export const VeilrynPanel = {
  /**
   * Creates the <panelview> for a browser window and places it in the
   * window's panel view cache, where PanelUI.showSubView looks it up. Like
   * Firefox's own extension buttons (ext-browserAction.js), the view goes on
   * the cache element itself, not its template content, so it stays in the
   * live document.
   */
  createView(doc, viewId) {
    let view = doc.createXULElement("panelview");
    view.id = viewId;
    view.setAttribute("role", "group");
    view.setAttribute("aria-label", "Veilryn Privacy");
    view.append(el(doc, "div", { class: "vp-root" }));
    doc.getElementById("appMenu-viewCache").appendChild(view);
    return view;
  },

  /**
   * Redraws the whole panel from `state` (see VeilrynPrivacy.sys.mjs for its
   * shape). Interactive elements carry data-action attributes; the hub
   * handles them.
   */
  render(view, state, { keepScroll = false } = {}) {
    let doc = view.ownerDocument;
    let root = view.querySelector(".vp-root");
    // Redraws replace the columns; keep where the user had scrolled to.
    let scrolled = keepScroll ? [...root.querySelectorAll(".vp-scroll")].map(n => n.scrollTop) : [];
    let main = el(doc, "div", { class: "vp-column vp-main vp-frame" },
      el(doc, "div", { class: "vp-scroll" },
        ...(state.view == "forget" ? this._forgetView(doc, state) : this._menu(doc, state)),
      ),
    );
    let side = state.side == "shortcuts" ? this._shortcutsPanel(doc, state)
      : state.side == "dark" ? this._darkSettingsPanel(doc, state)
      : state.side == "consent" ? this._consentPanel(doc, state)
      : state.side == "canvas" ? this._canvasPanel(doc, state)
      : state.side == "permissions" ? this._permissionsPanel(doc, state)
      : null;
    if (side) {
      side = el(doc, "div", { class: "vp-column vp-side vp-frame" }, el(doc, "div", { class: "vp-scroll" }, side));
    }
    root.replaceChildren(main, ...(side ? [side] : []));
    [...root.querySelectorAll(".vp-scroll")].forEach((n, i) => {
      n.scrollTop = scrolled[i] || 0;
    });
  },

  // --- Main column (Gauge) --------------------------------------------------------

  _menu(doc, state) {
    return [
      this._gauge(doc, state),
      this._section(doc, "This site", this._chips(doc, state)),
      this._cleanerNote(doc, state),
      this._presets(doc, state),
      this._section(doc, "Tools", this._tools(doc, state)),
      this._section(doc, "Site data", this._siteData(doc, state)),
      this._footer(doc, state),
    ];
  },

  _section(doc, title, ...children) {
    return el(doc, "section", { class: "vp-sec", "aria-label": title },
      el(doc, "span", { class: "vp-cap", text: title }),
      ...children,
    );
  },

  /** The ring: one segment per protection, uBlock's blocked count in the middle. */
  _gauge(doc, state) {
    let list = state.protections;
    let on = list.filter(p => p.on).length;
    let d = state.dashboard;
    let ub = state.ublock;
    let count = d.ublock.kind == "exact" ? String(d.ublock.value)
      : d.ublock.kind == "atLeast" ? d.ublock.text
      : "—";
    let countTip = !ub.installed ? "uBlock Origin isn't installed"
      : !ub.active ? "uBlock Origin is disabled"
      : d.ublock.kind == "unavailable" ? "uBlock Origin shows no count for this tab"
      : "Requests blocked by uBlock Origin in this tab";

    let c = 100, r = 84, gap = 3, span = 270 / list.length;
    let svg = doc.createElementNS(SVG, "svg");
    svg.setAttribute("class", "vp-ring-svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    svg.setAttribute("aria-hidden", "true");
    let pt = (rad, a) => [c + rad * Math.cos(a * Math.PI / 180), c + rad * Math.sin(a * Math.PI / 180)];
    for (let i = 0; i < 28; i++) {
      let a = 135 + i * 10;
      let [x1, y1] = pt(70, a), [x2, y2] = pt(73, a);
      let line = doc.createElementNS(SVG, "line");
      line.setAttribute("class", "vp-ring-tick");
      Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => line.setAttribute(k, v.toFixed(1)));
      svg.append(line);
    }
    list.forEach((p, i) => {
      let a0 = 135 + i * span + gap / 2, a1 = a0 + span - gap;
      let [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1);
      let path = doc.createElementNS(SVG, "path");
      path.setAttribute("class", `vp-ring-seg${p.on ? " vp-on" : ""}`);
      path.setAttribute("d", `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`);
      svg.append(path);
    });

    let breakdown = [
      ["total", "tracker sites"], ["fingerprinters", "fingerprinters"], ["social", "social"],
      ["cryptominers", "cryptominers"], ["email", "email trackers"], ["bounce", "bounce trackers"],
    ].filter(([k]) => d.firefox[k] > 0).slice(0, 3);
    let stats = !state.site.isWeb ? [el(doc, "span", { text: "Protections apply to websites" })]
      : !d.etpApplies ? [el(doc, "span", { text: "Tracking protection is off for this site" })]
      : breakdown.length ? breakdown.map(([k, label]) => el(doc, "span", {},
          el(doc, "b", { text: String(d.firefox[k]) }), el(doc, "span", { text: label })))
      : [el(doc, "span", { text: "No trackers found on this page" })];

    return el(doc, "div", { class: "vp-gauge" },
      el(doc, "div", {
        class: "vp-ring",
        role: "img",
        "aria-label": `${on} of ${list.length} protections on: ${list.map(p => `${p.label} ${p.on ? "on" : "off"}${p.detail ? ` (${p.detail})` : ""}`).join(", ")}`,
        title: list.map(p => `${p.on ? "■" : "□"} ${p.label}${p.on && p.detail ? ` (but ${p.detail})` : ""}`).join("\n"),
      },
        svg,
        el(doc, "div", { class: "vp-ring-core" },
          el(doc, "span", { class: "vp-ring-n vp-display", title: countTip, text: count }),
          el(doc, "span", { class: "vp-ring-l vp-display", text: "Requests blocked" }),
          el(doc, "span", { class: "vp-ring-p vp-display", text: `${on} / ${list.length} on` }),
        ),
      ),
      el(doc, "span", { class: "vp-gauge-site vp-display vp-ellipsis", text: state.site.label }),
      el(doc, "div", { class: "vp-gauge-stats" }, ...stats),
    );
  },

  /** This site: four switches. uBlock's opens its own popup (it has no API to flip). */
  _chips(doc, state) {
    let ub = state.ublock;
    let ubOn = ub.installed && ub.active;
    let dm = state.darkMode;
    let cl = state.cleaner;
    let removed = cl.last?.removed.length || 0;
    let cs = state.consent;
    let consentOn = cs.enabled && !!cs.host && !cs.site?.off;
    let consentSub = !cs.enabled ? "Off everywhere" : !cs.host ? "Websites only" : cs.site?.off ? "Off for this site"
      : { handled: "Banner answered", needs: "Needs your choice", error: "Couldn't answer", searching: "Looking…", none: "No banner found" }[cs.status?.state] || "On";
    // Veilryn's own add-ons are opt-in: until installed the chip says so and a click installs it.
    let notInstalled = key => !state.addons?.[key];
    let chips = [
      {
        name: "uBlock",
        sub: !ub.installed ? "Not installed" : !ub.active ? "Disabled" : "Site switch",
        pressed: ubOn,
        action: "ublock-site-switch",
        disabled: !ubOn,
        title: "Opens uBlock Origin's popup, where you switch it off or on for this site",
      },
      {
        name: "Dark mode",
        sub: notInstalled("darkmode") ? "Add-on not installed" : !dm.supported ? "Websites only" : dm.source == "site" ? "This site" : dm.source == "automatic" ? "Automatic" : "Every site",
        pressed: !notInstalled("darkmode") && !!dm.enabled,
        action: notInstalled("darkmode") ? "addon-install" : "dark-site",
        addon: "darkmode",
        disabled: !notInstalled("darkmode") && !dm.supported,
        title: notInstalled("darkmode") ? "The dark mode add-on is not installed. Click to install it." : dm.supported ? `Dark mode is ${dm.enabled ? "on" : "off"} for ${state.site.label}. Click to switch.` : "Dark mode can be switched per site on websites.",
      },
      {
        name: "Clean links",
        sub: !cl.enabled ? "Off" : removed ? `${removed} removed here` : "On",
        pressed: !!cl.enabled,
        action: "cleaner-toggle",
        title: "Clear Tracking Parameters: remove known trackers from links (every site)",
      },
      {
        name: "Consent",
        sub: notInstalled("consent") ? "Add-on not installed" : consentSub,
        pressed: !notInstalled("consent") && consentOn,
        action: notInstalled("consent") ? "addon-install" : cs.enabled ? "consent-site-off" : "consent-enabled",
        addon: "consent",
        disabled: !notInstalled("consent") && cs.enabled && !cs.host,
        title: notInstalled("consent") ? "The consent add-on is not installed. Click to install it." : cs.showStatus ? this._consentStatusText(cs) : "Automatic Consent Management",
      },
    ];
    return el(doc, "div", { class: "vp-grid" },
      ...chips.map(c => el(doc, "button", {
        class: "vp-chip",
        "aria-pressed": String(c.pressed),
        "data-action": c.action,
        "data-addon": c.addon,
        disabled: !!c.disabled,
        title: c.title,
      },
        el(doc, "span", { class: "vp-chip-text" },
          el(doc, "span", { class: "vp-chip-name vp-display", text: c.name }),
          el(doc, "span", { class: "vp-chip-sub", text: c.sub }),
        ),
        el(doc, "span", { class: "vp-chip-led", "aria-hidden": "true" }),
      )),
    );
  },

  /** Clear Tracking Parameters: what was removed from this page, with Restore. */
  _cleanerNote(doc, state) {
    let c = state.cleaner;
    let n = c.last?.removed.length || 0;
    if (!n) {
      return null;
    }
    return el(doc, "div", { class: "vp-confirm vp-inset" },
      el(doc, "span", { text: `Removed ${n} tracking ${n == 1 ? "parameter" : "parameters"} from this address: ${c.last.removed.join(", ")}` }),
      el(doc, "button", { class: "vp-btn vp-display", "data-action": "cleaner-restore", title: "Reload this page with its original address", text: "Restore" }),
    );
  },

  _presets(doc, state) {
    let ub = state.ublock;
    let p = state.preset;
    let shown = p.confirming || p.current;
    let info = state.presets.find(x => x.id == shown);
    let footer = null;
    if (p.confirming) {
      footer = el(doc, "div", { class: "vp-confirm", role: "alertdialog", "aria-label": "Confirm preset" },
        el(doc, "span", { text: info.warning }),
        el(doc, "div", { class: "vp-confirm-buttons" },
          el(doc, "button", { class: "vp-btn vp-btn-inverse vp-display", "data-action": "preset-confirm", text: `Apply ${info.label}` }),
          el(doc, "button", { class: "vp-btn vp-display", "data-action": "preset-cancel", text: "Cancel" }),
        ),
      );
    } else if (p.pendingRestarts > 0) {
      footer = el(doc, "div", { class: "vp-confirm" },
        el(doc, "span", { text: p.pendingRestarts == 2
          ? "Saved. uBlock picks up preset changes after Veilryn restarts twice."
          : "One more restart and uBlock uses the new preset." }),
        el(doc, "button", { class: "vp-btn vp-btn-inverse vp-display", "data-action": "restart", text: "Restart Veilryn" }),
      );
    }
    return this._section(doc, "Filter preset",
      el(doc, "div", { class: "vp-presets", role: "radiogroup", "aria-label": "uBlock Origin filter preset" },
        ...state.presets.map(x => el(doc, "button", {
          class: "vp-seg vp-display",
          role: "radio",
          "aria-checked": String(x.id == p.current),
          "data-action": "preset",
          "data-preset": x.id,
          disabled: !p.writable || !ub.installed,
          title: !p.writable ? "Veilryn's install folder isn't writable, so presets can't be saved." : x.description,
          text: x.label,
        })),
      ),
      el(doc, "span", { class: "vp-desc", text: info ? info.description : "" }),
      p.error ? el(doc, "span", { class: "vp-error", role: "alert", text: p.error }) : null,
      footer,
    );
  },

  _tools(doc, state) {
    let ubOn = state.ublock.installed && state.ublock.active;
    let tools = [
      ["picker", "Picker", "Element Picker: select an element to hide it permanently", "ublock-command", "launch-element-picker"],
      ["zapper", "Zapper", "Element Zapper: remove an element until the page reloads", "ublock-command", "launch-element-zapper"],
      ["logger", "Logger", "Request Logger", "ublock-command", "launch-logger"],
      ["sliders", "Advanced", "uBlock Origin advanced settings", "ublock-advanced", null],
    ];
    return el(doc, "div", { class: "vp-tools" },
      ...tools.map(([name, label, tip, action, command]) => el(doc, "button", {
        class: "vp-btn vp-display",
        "data-action": action,
        "data-command": command,
        disabled: !ubOn || (!state.site.isWeb && command && command != "launch-logger"),
        title: tip,
        "aria-label": tip,
      }, icon(doc, name), el(doc, "span", { text: label }))),
    );
  },

  _siteData(doc, state) {
    let permCount = state.permissions.items.filter(p => p.isSet).length;
    let cv = state.canvas;
    let canvasLabel = { default: "Default", noise: "Noise", unmodified: "Real", block: "Block", ask: "Ask" }[cv?.mode] || "";
    let side = (action, label, open, opts = {}) => el(doc, "button", {
      class: "vp-btn vp-display",
      "data-action": action,
      "aria-pressed": String(open),
      ...opts,
      text: label,
    });
    return el(doc, "div", { class: "vp-grid" },
      side("toggle-permissions", state.permissions.supported ? `Permissions · ${permCount}` : "Permissions", state.side == "permissions",
        { disabled: !state.permissions.supported, title: state.permissions.supported ? "Site permissions" : "Website permissions don't apply to this page" }),
      side("toggle-canvas", cv?.supported ? `Canvas · ${canvasLabel}` : "Canvas", state.side == "canvas",
        { disabled: !cv?.supported, title: cv?.supported ? `Canvas fingerprinting on ${cv.domain}` : "Canvas settings apply to websites only" }),
      // Veilryn's own add-ons are opt-in: greyed out until installed, with Install / Uninstall beside them.
      ...[
        ["consent", "toggle-consent", "Consent choices", "consent", "Cookie and Consent Management"],
        ["darkmode", "toggle-dark-settings", "Dark mode settings", "dark", "Automatic dark mode, brightness, contrast, sepia, grayscale"],
      ].map(([key, action, label, sideId, tip]) => {
        let on = !!state.addons?.[key];
        return el(doc, "div", { class: "vp-addon-row vp-wide" },
          side(action, label, on && state.side == sideId, { disabled: !on, title: on ? tip : `${tip}. Install the add-on to use this.` }),
          el(doc, "button", {
            class: "vp-btn vp-display",
            "data-action": on ? "addon-uninstall" : "addon-install",
            "data-addon": key,
            title: on ? `Uninstall the ${label.split(" ")[0].toLowerCase()} add-on (your settings are kept)` : "Install this add-on",
            text: on ? "Uninstall" : "Install",
          }),
        );
      }),
      el(doc, "button", {
        class: "vp-btn vp-display vp-wide",
        "data-action": "forget-open",
        disabled: !state.cleanup.supported,
        title: state.cleanup.supported ? `Choose what to forget about ${state.cleanup.site}` : "Forget This Site works on websites only",
        text: "Forget this site…",
      }),
    );
  },

  _footer(doc, state) {
    let items = [
      ["Shortcuts", "Keyboard shortcut settings", "toggle-shortcuts"],
      ["Reset site", "Reset this website's Veilryn settings", "reset-site"],
      ["Settings", "Open Settings > Veilryn", "open-advanced-settings"],
    ];
    let confirm = state.confirmReset ? el(doc, "div", { class: "vp-confirm vp-inset", role: "alertdialog", "aria-label": "Reset site" },
      el(doc, "span", { text: `Reset Veilryn's settings for ${state.site.label}? This removes its site permissions, its dark mode choice, its consent settings and its canvas choice (not its cookies or data: use Forget this site for those).` }),
      el(doc, "div", { class: "vp-confirm-buttons" },
        el(doc, "button", { class: "vp-btn vp-btn-inverse vp-display", "data-action": "reset-site-confirm", text: "Reset" }),
        el(doc, "button", { class: "vp-btn vp-display", "data-action": "reset-site-cancel", text: "Cancel" }),
      ),
    ) : null;
    let error = state.error ? el(doc, "span", { class: "vp-error vp-inset", role: "alert", text: state.error }) : null;
    return el(doc, "div", { class: "vp-foot-wrap" },
      error,
      confirm,
      el(doc, "div", { class: "vp-foot" },
        ...items.map(([label, tip, action]) => el(doc, "button", {
          class: "vp-display",
          "data-action": action,
          "aria-pressed": action == "toggle-shortcuts" ? String(state.side == "shortcuts") : null,
          title: tip,
          text: label,
        })),
      ),
    );
  },

  // --- Forget this site: every kind of data Firefox can clear for one site -----------

  _forgetView(doc, state) {
    let c = state.cleanup;
    let shown = c.scope == "origin" ? c.origin : c.site;
    let busy = c.phase == "running";
    let head = el(doc, "div", { class: "vp-fx-head" },
      el(doc, "button", { class: "vp-iconbtn", "data-action": "forget-close", "aria-label": "Back to the menu", title: "Back" }, icon(doc, "back")),
      el(doc, "div", { class: "vp-row-text" },
        el(doc, "span", { class: "vp-fx-title vp-display", text: "Forget this site" }),
        el(doc, "span", { class: "vp-note vp-ellipsis", text: c.supported ? `Choose what Veilryn removes for ${shown}` : "Works on websites only" }),
      ),
    );
    if (!c.supported) {
      return [head];
    }
    if (c.phase == "done" && c.results) {
      let failed = c.results.filter(r => !r.ok);
      return [
        head,
        el(doc, "div", { class: "vp-sec", role: "status" },
          el(doc, "span", { class: "vp-fx-title vp-display", text: failed.length ? "Partly forgotten" : `Forgot ${shown}` }),
          el(doc, "ul", { class: "vp-results" },
            ...[...c.results].sort((a, b) => FORGET_ORDER.indexOf(a.id) - FORGET_ORDER.indexOf(b.id)).map(r => el(doc, "li", { "data-ok": String(r.ok) },
              el(doc, "span", { text: FORGET_LABELS[r.id] || r.id }),
              el(doc, "span", { text: r.ok ? "Removed" : "Failed" }),
            )),
          ),
          el(doc, "span", { class: "vp-note", text: "The open page still has what it loaded before. Reload it to start fresh; it isn't reloaded automatically." }),
          el(doc, "div", { class: "vp-confirm-buttons" },
            el(doc, "button", { class: "vp-btn vp-btn-inverse vp-display", "data-action": "cleanup-reload", text: "Reload page" }),
            el(doc, "button", { class: "vp-btn vp-display", "data-action": "cleanup-done", text: "Done" }),
          ),
        ),
      ];
    }
    let total = FORGET_GROUPS.reduce((n, [, items]) => n + items.length, 0);
    let scope = el(doc, "div", { class: "vp-presets vp-scope", role: "radiogroup", "aria-label": "What to forget" },
      ...[["site", "Whole website"], ["origin", "Only this address"]].map(([id, text]) => el(doc, "button", {
        class: "vp-seg vp-display",
        role: "radio",
        "aria-checked": String(c.scope == id),
        "data-action": "cleanup-scope",
        "data-scope": id,
        disabled: busy,
        text,
      })),
    );
    let quick = el(doc, "div", { class: "vp-fx-quick" },
      ...[["defaults", "Defaults"], ["all", "Everything"], ["none", "None"]].map(([id, text]) => el(doc, "button", {
        class: "vp-link vp-display", "data-action": "cleanup-pick", "data-pick": id, disabled: busy, text,
      })),
      el(doc, "span", { class: "vp-fx-count", text: `${c.selected.length} of ${total}` }),
    );
    let list = el(doc, "div", { class: "vp-fx-list" },
      ...FORGET_GROUPS.map(([group, items]) => el(doc, "div", { class: "vp-fx-group" },
        el(doc, "span", { class: "vp-cap", text: group }),
        ...items.map(([id, label, note, warn]) => el(doc, "button", {
          class: "vp-fx-item",
          role: "checkbox",
          "aria-checked": String(c.selected.includes(id)),
          "data-action": "cleanup-toggle",
          "data-cat": id,
          disabled: busy,
        },
          el(doc, "span", { class: "vp-fx-box", "aria-hidden": "true" }),
          el(doc, "span", { class: "vp-row-text" },
            el(doc, "span", { class: "vp-fx-name vp-display", text: label }),
            el(doc, "span", { class: warn ? "vp-note vp-warn" : "vp-note", text: note }),
          ),
        )),
      )),
    );
    let scopeNote = c.scope == "origin"
      ? `Only ${c.origin}. Cookies and history are removed for the host ${c.host} (Firefox keeps them per host).`
      : `${c.site} and every subdomain, including its data stored inside other sites. Other websites aren't touched.`;
    let go;
    if (c.phase == "confirm") {
      let names = FORGET_GROUPS.flatMap(([, items]) => items).filter(([id]) => c.selected.includes(id)).map(([, label]) => label);
      go = el(doc, "div", { class: "vp-confirm", role: "alertdialog", "aria-label": "Confirm Forget This Site" },
        el(doc, "span", { text: `Forget ${shown}: ${names.join(", ")}.` }),
        el(doc, "span", { text: "This can't be undone, and removing cookies, storage or sign-in sessions may sign you out." }),
        el(doc, "div", { class: "vp-confirm-buttons" },
          el(doc, "button", { class: "vp-btn vp-btn-inverse vp-display", "data-action": "cleanup-run", text: "Forget" }),
          el(doc, "button", { class: "vp-btn vp-display", "data-action": "cleanup-cancel", text: "Cancel" }),
        ),
      );
    } else {
      let n = c.selected.length;
      go = el(doc, "button", {
        class: "vp-btn vp-btn-inverse vp-display vp-fx-go",
        "data-action": "cleanup-ask",
        disabled: busy || !n,
        text: busy ? "Forgetting…" : n ? `Forget ${n} ${n == 1 ? "item" : "items"}` : "Choose what to forget",
      });
    }
    return [
      head,
      el(doc, "div", { class: "vp-sec" }, scope, el(doc, "span", { class: "vp-note", text: scopeNote }), quick),
      list,
      el(doc, "div", { class: "vp-sec vp-fx-bottom" }, go),
    ];
  },

  // --- Side columns ---------------------------------------------------------------

  _canvasPanel(doc, state) {
    return el(doc, "div", { class: "vp-side-body", id: "vp-canvas" }, this._canvasCard(doc, state));
  },


  _shortcutsPanel(doc, state) {
    let rows = state.shortcuts.map(s => el(doc, "div", { class: "vp-perm" },
      icon(doc, "keyboard"),
      el(doc, "div", { class: "vp-perm-head" },
        el(doc, "span", { class: "vp-perm-name", text: s.label }),
      ),
      el(doc, "div", { class: "vp-shortcut-row" },
        el(doc, "input", {
          class: "vp-shortcut-input",
          type: "text",
          readonly: true,
          "data-shortcut-input": s.id,
          value: s.display,
          placeholder: s.available ? "Click, then press keys" : "uBlock Origin isn't running",
          disabled: !s.available,
          "aria-label": `Shortcut for ${s.label}`,
        }),
        el(doc, "button", {
          class: "vp-btn",
          "data-action": "shortcut-clear",
          "data-shortcut-id": s.id,
          disabled: !s.shortcut,
          title: "Remove this shortcut",
          text: "Clear",
        }),
      ),
      s.error ? el(doc, "span", { class: "vp-error", role: "alert", text: s.error }) : null,
    ));
    return el(doc, "div", { class: "vp-side-body", id: "vp-shortcuts" },
      el(doc, "section", { class: "vp-card", "aria-label": "Keyboard shortcuts" },
        el(doc, "div", { class: "vp-row" },
          icon(doc, "keyboard", "vp-icon vp-icon-lg"),
          el(doc, "div", { class: "vp-row-text" },
            el(doc, "span", { class: "vp-title", text: "Keyboard Shortcuts" }),
            el(doc, "span", { class: "vp-note", text: "uBlock's shortcuts are saved with Firefox's own shortcut settings and also appear in Add-ons > Manage Extension Shortcuts." }),
          ),
        ),
        el(doc, "div", { class: "vp-perm-list" }, ...rows),
      ),
    );
  },

  _darkSettingsPanel(doc, state) {
    let t = state.darkMode.theme;
    let sliders = [
      ["brightness", "Brightness", 50, 150],
      ["contrast", "Contrast", 50, 150],
      ["sepia", "Sepia", 0, 100],
      ["grayscale", "Grayscale", 0, 100],
    ].map(([key, label, min, max]) => el(doc, "label", { class: "vp-slider" },
      el(doc, "span", { class: "vp-slider-head" },
        el(doc, "span", { text: label }),
        el(doc, "span", { class: "vp-slider-value", text: `${t[key]}%` }),
      ),
      el(doc, "input", {
        type: "range",
        min: String(min),
        max: String(max),
        step: "5",
        value: String(t[key]),
        "data-dark-theme": key,
        "aria-label": label,
      }),
    ));
    return el(doc, "div", { class: "vp-side-body", id: "vp-dark-settings" },
      el(doc, "section", { class: "vp-card", "aria-label": "Dark mode settings" },
        el(doc, "div", { class: "vp-row" },
          icon(doc, "gear", "vp-icon vp-icon-lg"),
          el(doc, "div", { class: "vp-row-text" },
            el(doc, "span", { class: "vp-title", text: "Dark Mode Settings" }),
            el(doc, "span", { class: "vp-note", text: "For every dark page. Changes apply to open tabs right away." }),
          ),
        ),
        el(doc, "div", { class: "vp-row" },
          el(doc, "label", { class: "vp-row-text", for: "vp-auto-dark" },
            el(doc, "span", { text: "Automatic Dark Mode" }),
            el(doc, "span", { class: "vp-note", text: "Follow the Windows colour scheme. Your per-site choices still win." }),
          ),
          switchInput(doc, { id: "vp-auto-dark", checked: state.darkMode.automatic, label: "Automatic Dark Mode", action: "dark-automatic" }),
        ),
        ...sliders,
        el(doc, "button", { class: "vp-btn vp-display", "data-action": "dark-theme-reset", text: "Reset to defaults" }),
      ),
    );
  },

  _consentStatusText(c) {
    if (!c.enabled) {
      return "Automatic Consent Management is off";
    }
    if (!c.host) {
      return "Works on websites only";
    }
    if (c.site?.off) {
      return "Off for this site";
    }
    let s = c.status;
    let name = s?.cmp ? `${s.cmp}: ` : "";
    switch (s?.state) {
      case "handled":
        return `${name}Veilryn applied your choices to this banner`;
      case "needs":
        return `${name}recognized, but the banner still needs your choice`;
      case "error":
        return `${name}couldn't be handled; make your choice on the banner`;
      case "searching":
        return "Looking for a supported consent banner…";
      case "none":
        return "No supported consent banner found. If you see one, it needs your choice.";
      default:
        return "Not checked yet on this page";
    }
  },

  _consentPanel(doc, state) {
    let c = state.consent;
    let row = (id, text, note, opts) => el(doc, "div", { class: "vp-row" },
      el(doc, "label", { class: "vp-row-text", for: id },
        el(doc, "span", { text }),
        note ? el(doc, "span", { class: "vp-note", text: note }) : null,
      ),
      switchInput(doc, { id, label: text, ...opts }),
    );
    let catRows = (cats, action, disabled) => [
      row(`vp-consent-${action}-necessary`, "Strictly necessary", "Always accepted: sites need these to work", { checked: true, disabled: true }),
      ...CONSENT_CATEGORIES.map(cat => {
        let r = row(`vp-consent-${action}-${cat.id}`, cat.label, cat.note, { checked: cats[cat.id], disabled, action });
        r.querySelector("input").setAttribute("data-cat", cat.id);
        return r;
      }),
    ];
    let site = c.site;
    let siteCard = c.host && site ? el(doc, "section", { class: "vp-card", "aria-label": "This site's consent settings" },
      el(doc, "div", { class: "vp-row" },
        icon(doc, "globe", "vp-icon vp-icon-lg"),
        el(doc, "div", { class: "vp-row-text" },
          el(doc, "span", { class: "vp-title vp-ellipsis", text: c.host }),
          el(doc, "span", { class: "vp-note", text: c.showStatus ? this._consentStatusText(c) : "" }),
        ),
      ),
      row("vp-consent-site-on", "Automatic consent on this site", null, { checked: !site.off, disabled: !c.enabled, action: "consent-site-off" }),
      row("vp-consent-site-custom", "Custom choices for this site", site.custom ? "This site uses its own choices below" : "This site uses your choices above", { checked: site.custom, disabled: !c.enabled || site.off, action: "consent-site-custom" }),
      ...(site.custom ? catRows(site.categories, "consent-site-cat", !c.enabled || site.off) : []),
      el(doc, "span", { class: "vp-note", text: "These are Veilryn's settings for the site, not the site's own record of your consent. If you clear its cookies, the site may ask again." }),
      el(doc, "button", { class: "vp-btn", "data-action": "consent-site-reset", disabled: !site.off && !site.custom, text: "Reset this site's consent settings" }),
    ) : null;
    return el(doc, "div", { class: "vp-side-body", id: "vp-consent" },
      el(doc, "section", { class: "vp-card", "aria-label": "Cookie and Consent Management" },
        el(doc, "div", { class: "vp-row" },
          icon(doc, "cookie", "vp-icon vp-icon-lg"),
          el(doc, "div", { class: "vp-row-text" },
            el(doc, "span", { class: "vp-title", text: "Cookie and Consent Management" }),
            el(doc, "span", { class: "vp-note", text: "Answers supported consent banners with your choices. Rules from Consent-O-Matic, bundled with Veilryn: pages are handled on this device, nothing is sent anywhere." }),
          ),
        ),
        row("vp-consent-enabled", "Automatic Consent Management", null, { checked: c.enabled, action: "consent-enabled" }),
        row("vp-consent-status", "Show Consent Management Status", null, { checked: c.showStatus, action: "consent-status" }),
        el(doc, "span", { class: "vp-label-caps", text: "Your choices" }),
        ...catRows(c.categories, "consent-cat", !c.enabled),
      ),
      siteCard,
    );
  },

  _permissionsPanel(doc, state, actions) {
    let p = state.permissions;
    let body;
    if (!p.supported) {
      body = el(doc, "div", { class: "vp-notice", text: "Website permissions don't apply to this page (for example built-in pages, local files and extension pages)." });
    } else {
      body = el(doc, "div", { class: "vp-perm-list" },
        ...p.items.map(item => el(doc, "div", { class: "vp-perm" },
          icon(doc, item.id),
          el(doc, "div", { class: "vp-perm-head" },
            el(doc, "span", { class: "vp-perm-name", text: item.label }),
            el(doc, "span", { class: "vp-perm-state", text: item.scopeLabel || "" }),
          ),
          el(doc, "div", { class: "vp-tri", role: "radiogroup", "aria-label": item.label },
            ...item.states.map(s => el(doc, "button", {
              role: "radio",
              "aria-checked": String(s.value == item.state),
              "data-action": "perm-set",
              "data-perm-id": item.id,
              "data-perm-state": String(s.value),
              disabled: item.policy || !p.custom,
              title: item.policy ? "Set by policy" : !p.custom ? "Turn on Custom Permissions to change this" : `${item.label}: ${s.label}`,
              text: s.label,
            })),
          ),
        )),
      );
    }
    return el(doc, "div", { class: "vp-side-body", id: "vp-permissions", hidden: !state.permissionsOpen },
      el(doc, "section", { class: "vp-card", "aria-label": "Site Permissions" },
        el(doc, "div", { class: "vp-row" },
          icon(doc, "lock", "vp-icon vp-icon-lg"),
          el(doc, "div", { class: "vp-row-text" },
            el(doc, "span", { class: "vp-title vp-ellipsis", text: state.site.label }),
            state.site.origin ? el(doc, "span", { class: "vp-origin", text: state.site.origin }) : null,
          ),
        ),
        el(doc, "div", { class: "vp-row" },
          el(doc, "label", { class: "vp-row-text", for: "vp-custom-perms" },
            el(doc, "span", { text: "Custom Permissions" }),
            el(doc, "span", { class: "vp-note", text: p.savedOff
              ? "Off: this site uses the browser's defaults. Your choices come back when you turn this on."
              : "Off: this site uses the browser's defaults" }),
          ),
          switchInput(doc, { id: "vp-custom-perms", checked: p.custom, disabled: !p.supported, label: "Custom Permissions", action: "perm-custom" }),
        ),
        body,
        p.supported ? el(doc, "button", {
          class: "vp-btn",
          "data-action": "perm-reset",
          disabled: !p.custom && !p.savedOff,
          title: "Remove every permission choice for this site",
          text: "Reset permissions for this site",
        }) : null,
      ),
    );
  },

  _canvasCard(doc, state) {
    let c = state.canvas;
    if (!c?.supported) {
      return null;
    }
    let global = !c.rfp ? "lighter fingerprinting protection: readouts get faint noise"
      : c.blockGlobal ? "resistFingerprinting with canvas image reading blocked until allowed"
      : "resistFingerprinting: readouts get faint noise";
    let what = {
      default: c.rfp && c.blockGlobal ? "Follows the global setting: blocked until you allow it" : "Follows the global setting: faint noise",
      noise: "Allowed with faint noise (images work; fingerprints don't match across sites)",
      unmodified: "Real canvas readouts: this site can use canvas to fingerprint you",
      block: "Blocked: readouts are random noise",
      ask: "Firefox asks the first time this site reads a canvas",
    }[c.mode];
    let modes = [
      ["default", "Default", "Follow the global setting"],
      ["noise", "Noise", "Allow with faint noise"],
      ["unmodified", "Real", "Allow real, unmodified readouts (weakens protection)"],
      ["block", "Block", "Block canvas readouts"],
      ["ask", "Ask", "Ask the first time"],
    ];
    return el(doc, "section", { class: "vp-card", "aria-label": "Canvas fingerprinting" },
      el(doc, "div", { class: "vp-row" },
        icon(doc, "canvas", "vp-icon vp-icon-lg"),
        el(doc, "div", { class: "vp-row-text" },
          el(doc, "span", { class: "vp-title", text: "Canvas fingerprinting" }),
          el(doc, "span", { class: "vp-note", text: `Everywhere: ${global}.` }),
        ),
      ),
      el(doc, "div", { class: "vp-tri vp-canvas-modes", role: "radiogroup", "aria-label": `Canvas readouts on ${c.domain}` },
        ...modes.map(([id, label, tip]) => el(doc, "button", {
          role: "radio",
          "aria-checked": String(c.mode == id),
          "data-action": "canvas-mode",
          "data-mode": id,
          disabled: c.isPrivate && (id == "noise" || id == "ask"),
          title: c.isPrivate && (id == "noise" || id == "ask") ? "Not in private windows: it would save this site to disk" : tip,
          text: label,
        })),
      ),
      el(doc, "span", { class: "vp-note", text: `${c.domain}: ${what}.` }),
      c.detected ? el(doc, "span", { class: "vp-note vp-warn", text: "A known canvas-fingerprinting script ran on this page." }) : null,
      el(doc, "div", { class: "vp-row vp-cleanup-go" },
        el(doc, "span", { class: "vp-note", text: "Changes apply to pages loaded afterwards." }),
        el(doc, "button", { class: "vp-btn", "data-action": "canvas-reload", text: "Reload page" }),
      ),
    );
  },
};
