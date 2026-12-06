/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio, stage 11: toolbar icon styles and the user's own icons. Parent process only.
 *
 * An uploaded SVG is untrusted. It is never used as given: rebuildSvg() writes a new file out of allowed elements,
 * attributes and values only, and everything else is left behind. That happens when it is imported and again every
 * time the stored file is loaded. The result is only ever an image (a data: list-style-image), where scripts don't
 * run and nothing is fetched. Files live in <profile>/veilryn-studio/icons/; the pref holds only their ids.
 *
 * Gecko gives context paint only to Firefox's own images, not to data: ones, so context-fill, context-stroke and
 * currentColor are written in as the palette's icon colour, and the sheet is rebuilt when the colours change.
 */

export const ICONS_PREF = "veilryn.studio.icons";
export const MAX_BYTES = 64 * 1024;
const MAX_ELEMENTS = 2000;
const MAX_DEPTH = 20;
const FILE_ID = /^ico-[a-z0-9-]{1,40}$/;
const SVG_NS = "http://www.w3.org/2000/svg";

/** button -> the toolbar buttons that show it. */
export const BUTTONS = {
  back: "#back-button",
  forward: "#forward-button",
  reload: "#reload-button",
  stop: "#stop-button",
  home: "#home-button",
  newtab: "#new-tab-button, #tabs-newtab-button, #vertical-tabs-newtab-button",
  sidebar: "#sidebar-button",
  bookmarks: "#bookmarks-menu-button",
  // The downloads button draws its icon in an indicator of its own; while one runs, Firefox shows progress instead.
  downloads: "#downloads-button, #downloads-indicator-anchor, #downloads-indicator-icon",
  extensions: "#unified-extensions-button",
  menu: "#PanelUI-menu-button",
};

// ---- The rebuild. ----

const NUMBER = /^-?(\d+(\.\d*)?|\.\d+)([eE]-?\d+)?(px|%)?$/;
const LIST = /^[0-9eE+\-.,\s%]{1,4000}$/;
const PATH = /^[MmZzLlHhVvCcSsQqTtAa0-9eE+\-.,\s]*$/;
// Each repeat starts at a function's name and owns the separators after it: there is only one way to match, so a
// hostile value cannot make the engine backtrack for ever. Capped as well.
const TRANSFORM = /^\s*(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([0-9eE+\-.,\s]*\)[\s,]*)+$/;
const MAX_TRANSFORM = 1000;
const transform = value => value.length <= MAX_TRANSFORM && TRANSFORM.test(value);
const LOCAL_ID = /^[A-Za-z_][\w.-]{0,60}$/;
const LOCAL_URL = /^url\(#[A-Za-z_][\w.-]{0,60}\)$/;
const COLOUR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*[0-9.\s,%/]{1,40}\)|none|transparent|black|white|currentColor|context-fill|context-stroke)$/i;
const is = pattern => value => pattern.test(value);
const oneOf = (...values) => value => values.includes(value);

const paint = value => COLOUR.test(value) || LOCAL_URL.test(value);
const number = is(NUMBER);
const opacity = value => NUMBER.test(value) || value == "context-fill-opacity" || value == "context-stroke-opacity";
const units = oneOf("userSpaceOnUse", "objectBoundingBox");

const PRESENTATION = {
  fill: paint,
  stroke: paint,
  "stop-color": paint,
  opacity,
  "fill-opacity": opacity,
  "stroke-opacity": opacity,
  "stop-opacity": opacity,
  "fill-rule": oneOf("nonzero", "evenodd"),
  "clip-rule": oneOf("nonzero", "evenodd"),
  "stroke-width": number,
  "stroke-miterlimit": number,
  "stroke-dashoffset": number,
  "stroke-dasharray": value => value == "none" || LIST.test(value),
  "stroke-linecap": oneOf("butt", "round", "square"),
  "stroke-linejoin": oneOf("miter", "round", "bevel"),
  "clip-path": value => value == "none" || LOCAL_URL.test(value),
  mask: value => value == "none" || LOCAL_URL.test(value),
};
const ATTRIBUTES = {
  ...PRESENTATION,
  id: is(LOCAL_ID),
  d: is(PATH),
  x: number,
  y: number,
  width: number,
  height: number,
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fx: number,
  fy: number,
  offset: number,
  points: is(LIST),
  viewBox: is(LIST),
  transform,
  gradientTransform: transform,
  gradientUnits: units,
  clipPathUnits: units,
  maskUnits: units,
  maskContentUnits: units,
  spreadMethod: oneOf("pad", "reflect", "repeat"),
  preserveAspectRatio: is(/^[A-Za-z ]{1,30}$/),
};
const ELEMENTS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask"]);

/** Refused outright, before any parsing: entity definitions and linked stylesheets. */
export const forbiddenText = text => /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text);

/**
 * A parsed SVG written out again from allowed parts: {svg, dropped: [names of what was left behind]}, or null when it
 * is not an SVG, is too large or deep, or nothing drawable is left. `root` needs only localName, namespaceURI,
 * attributes [{name, value}] and children.
 */
export function rebuildSvg(root) {
  if (root?.localName != "svg" || root.namespaceURI != SVG_NS) {
    return null;
  }
  const dropped = new Set();
  let count = 0;
  let shapes = 0;
  const write = (node, depth) => {
    if (++count > MAX_ELEMENTS || depth > MAX_DEPTH) {
      throw new RangeError("too complex");
    }
    const tag = node.localName;
    const kept = new Map();
    const keep = (name, value) => {
      const check = Object.hasOwn(ATTRIBUTES, name) ? ATTRIBUTES[name] : null;
      if (check && value.length <= MAX_BYTES && check(value)) {
        kept.set(name, value);
      } else {
        dropped.add(name);
      }
    };
    let style = null;
    for (const { name, value } of Array.from(node.attributes)) {
      if (name == "style") {
        style = String(value);
      } else if (name != "xmlns" && !name.startsWith("xmlns:")) {
        keep(name, String(value).trim());
      }
    }
    // Editors write colours as style="…": the allowed properties become attributes, checked the same way.
    for (const declaration of style?.split(";") ?? []) {
      const [property, ...rest] = declaration.split(":");
      const name = property.trim();
      if (name && Object.hasOwn(PRESENTATION, name)) {
        keep(name, rest.join(":").trim());
      } else if (name) {
        dropped.add(`style ${name.slice(0, 30)}`);
      }
    }
    if (depth == 0) {
      if (!kept.has("viewBox")) {
        const [w, h] = ["width", "height"].map(name => parseFloat(kept.get(name)));
        if (!(w > 0 && h > 0)) {
          throw new RangeError("no size");
        }
        kept.set("viewBox", `0 0 ${w} ${h}`);
      }
      // A toolbar icon, whatever size it was drawn at.
      kept.set("width", "16");
      kept.set("height", "16");
    }
    if (!["svg", "g", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask"].includes(tag)) {
      shapes++;
    }
    let inner = "";
    for (const child of Array.from(node.children)) {
      if (child.namespaceURI == SVG_NS && ELEMENTS.has(child.localName) && child.localName != "svg") {
        inner += write(child, depth + 1);
      } else {
        dropped.add(`<${String(child.localName).slice(0, 30)}>`);
      }
    }
    const attributes = [...kept].map(([name, value]) => ` ${name}="${value}"`).join("");
    const namespace = depth == 0 ? ` xmlns="${SVG_NS}"` : "";
    return `<${tag}${namespace}${attributes}>${inner}</${tag}>`;
  };
  try {
    const svg = write(root, 0);
    return shapes && svg.length <= MAX_BYTES ? { svg, dropped: [...dropped].sort() } : null;
  } catch (e) {
    if (e instanceof RangeError) {
      return null;
    }
    throw e;
  }
}

/** The whole check on a file's text. `parse` is DOMParser's (injected so Node can test around it). */
export function cleanSvgText(text, parse = t => new DOMParser().parseFromString(t, "image/svg+xml")) {
  if (typeof text != "string" || text.length > MAX_BYTES || forbiddenText(text)) {
    return null;
  }
  const root = parse(text)?.documentElement;
  return root && root.localName != "parsererror" ? rebuildSvg(root) : null;
}

// ---- Built-in style: "Line", drawn for Veilryn. ----

const line = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="context-fill" stroke-width="1.3" stroke-linecap="square">${body}</svg>`;
const path = d => line(`<path d="${d}"></path>`);
export const STYLES = {
  veilryn: null,
  line: {
    back: path("M8.5 3 3.5 8l5 5M4 8h9"),
    forward: path("M7.5 3l5 5-5 5M12 8H3"),
    reload: path("M12.5 5.5A5 5 0 1 0 13 8M13 2.5v3.5H9.5"),
    stop: path("M4 4l8 8M12 4l-8 8"),
    home: path("M2.5 7.5 8 2.5l5.5 5M4 7v6.5h8V7"),
    newtab: path("M8 3v10M3 8h10"),
    sidebar: line('<rect x="2" y="3" width="12" height="10"></rect><path d="M6.5 3v10"></path>'),
    bookmarks: path("M4 2.5h8v11L8 10.5l-4 3z"),
    downloads: path("M8 2v8M4.5 7 8 10.5 11.5 7M3 13.5h10"),
    extensions: line('<rect x="2.5" y="2.5" width="4.5" height="4.5"></rect><rect x="9" y="9" width="4.5" height="4.5"></rect><rect x="2.5" y="9" width="4.5" height="4.5"></rect><path d="M11.2 2v5M8.7 4.5h5"></path>'),
    menu: path("M2.5 4h11M2.5 8h11M2.5 12h11"),
  },
};

/** {style, custom: {button: file id}}; invalid parts become the default. */
export function parseIcons(json) {
  let obj = null;
  try {
    obj = typeof json == "string" && json.length <= 4096 ? JSON.parse(json) : null;
  } catch (e) {}
  const custom = {};
  for (const button of Object.keys(BUTTONS)) {
    const id = obj?.custom?.[button];
    if (typeof id == "string" && FILE_ID.test(id)) {
      custom[button] = id;
    }
  }
  return { style: Object.hasOwn(STYLES, obj?.style) ? obj.style : "veilryn", custom };
}

export const DEFAULT_COLOUR = "#A0A0A5";

/** An icon as an image address, with its theme paints written in as `colour` (anything else than a plain colour is ignored). */
export function iconUri(svg, colour = DEFAULT_COLOUR) {
  const ink = /^(#[0-9a-f]{3,8}|rgba?\([0-9.\s,%/]{1,40}\))$/i.test(colour) ? colour : DEFAULT_COLOUR;
  const painted = svg.replace(/="context-(fill|stroke)-opacity"/g, '="1"').replace(/="(context-fill|context-stroke|currentColor)"/gi, `="${ink}"`);
  return `data:image/svg+xml,${encodeURIComponent(painted)}`;
}

/** The sheet for the chosen icons, browser windows only; "" when everything is Veilryn's own. `own` is {button: svg}. */
export function buildIconSheet(config, own = {}, colour = DEFAULT_COLOUR) {
  const rules = [];
  for (const [button, selector] of Object.entries(BUTTONS)) {
    const svg = own[button] ?? STYLES[config.style]?.[button];
    if (!svg) {
      continue;
    }
    rules.push(`${selector} { list-style-image: url("${iconUri(svg, colour)}") !important; }`);
  }
  // In Windows high contrast, Firefox's own icons follow the system colours; ours carry a fixed one.
  return rules.length ? `@-moz-document url("chrome://browser/content/browser.xhtml") { @media not (forced-colors) { ${rules.join(" ")} } }` : "";
}

// ---- Storage and the sheet. ----

const folder = () => PathUtils.join(PathUtils.profileDir, "veilryn-studio", "icons");
function fileOf(id) {
  if (!FILE_ID.test(id)) {
    throw new Error("Bad icon id");
  }
  return PathUtils.join(folder(), `${id}.svg`);
}
const current = () => parseIcons(Services.prefs.getStringPref(ICONS_PREF, "{}"));
const write = config => Services.prefs.setStringPref(ICONS_PREF, JSON.stringify(config));

let registered = null;
let latest = 0;

export const VeilrynStudioIcons = {
  /** Called from VeilrynStudio.init, so not in Troubleshoot Mode. */
  init() {
    const again = () => this.apply().catch(console.error);
    // The icons carry the palette's colour.
    ["veilryn.studio.icons", "veilryn.studio.palette", "veilryn.studio.colors"].forEach(pref => Services.prefs.addObserver(pref, again));
    return this.sweep().then(() => this.apply());
  },

  config: current,

  /** The colour toolbar icons take under the chosen palette. */
  colour() {
    const { VeilrynStudio, resolveTokens, parseColors, COLORS_PREF } = ChromeUtils.importESModule("resource:///modules/VeilrynStudio.sys.mjs");
    const tokens = resolveTokens(VeilrynStudio.paletteId, parseColors(Services.prefs.getStringPref(COLORS_PREF, "{}")));
    return tokens.icon ?? tokens["text-secondary"] ?? DEFAULT_COLOUR;
  },

  /** A stored icon, checked again, or null. */
  async read(id) {
    try {
      return cleanSvgText(await IOUtils.readUTF8(fileOf(id), { maxBytes: MAX_BYTES }))?.svg ?? null;
    } catch (e) {
      console.error("Veilryn Studio: icon not loaded", e);
      return null;
    }
  },

  /** Rebuilds the icon sheet. Reading files takes a moment: only the newest call registers. */
  async apply() {
    const turn = ++latest;
    const config = current();
    const own = {};
    for (const [button, id] of Object.entries(config.custom)) {
      const svg = await this.read(id);
      if (svg) {
        own[button] = svg;
      }
    }
    if (turn != latest) {
      return;
    }
    const css = buildIconSheet(config, own, this.colour());
    const next = css ? Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css)) : null;
    if (next?.spec == registered?.spec) {
      return;
    }
    const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
    if (next) {
      sss.loadAndRegisterSheet(next, sss.USER_SHEET);
    }
    if (registered) {
      sss.unregisterSheet(registered, sss.USER_SHEET);
    }
    registered = next;
  },

  async files() {
    try {
      return (await IOUtils.getChildren(folder())).map(p => /^(ico-[a-z0-9-]{1,40})\.svg$/.exec(PathUtils.filename(p))?.[1]).filter(Boolean);
    } catch (e) {
      return [];
    }
  },

  /** Deletes stored icons no button uses, as after a reset. */
  async sweep() {
    const used = new Set(Object.values(current().custom));
    for (const id of await this.files()) {
      if (!used.has(id)) {
        await IOUtils.remove(fileOf(id), { ignoreAbsent: true });
      }
    }
  },

  /** Checks a file's text and gives the rebuilt icon to a button. Returns what was left out; throws if refused. */
  async setCustom(button, text) {
    const clean = Object.hasOwn(BUTTONS, button) ? cleanSvgText(text) : null;
    if (!clean) {
      throw new Error("Not a usable SVG icon");
    }
    await this.sweep();
    const id = `ico-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    await IOUtils.makeDirectory(folder(), { createAncestors: true, ignoreExisting: true });
    await IOUtils.writeUTF8(fileOf(id), clean.svg);
    const config = current();
    config.custom[button] = id;
    write(config);
    await this.sweep();
    return clean.dropped;
  },

  /** Back to the style's icon; the user's file is deleted. */
  async clearCustom(button) {
    const config = current();
    if (!config.custom[button]) {
      return;
    }
    delete config.custom[button];
    write(config);
    await this.sweep();
  },

  setStyle(style) {
    if (Object.hasOwn(STYLES, style)) {
      write({ ...current(), style });
    }
  },
};
