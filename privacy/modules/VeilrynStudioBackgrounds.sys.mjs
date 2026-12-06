/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio: wallpapers (docs/customization-studio-plan.md, stage 6). Plain colours and gradients are
 * colour slots (VeilrynStudio.sys.mjs); this adds images, on their own layer above those, with filters.
 *
 * Safety: the sheet is built from constants, validated numbers, a sanitized colour and image data this module read
 * and checked itself. Settings are parsed as untrusted. An image is a built-in gradient or a re-encoded WebP in the
 * profile; its bytes are checked on every load and the MIME type is set here, never taken from a file. Nothing is
 * downloaded. The sheet is scoped to browser windows and Veilryn's own pages, like the others.
 */

import { sanitizeColor } from "./VeilrynStudio.sys.mjs";

export const BACKGROUNDS_PREF = "veilryn.studio.backgrounds";
export const MAX_IMAGE_BYTES = 1536 * 1024;
export const MAX_IMAGES = 12;
export const MAX_PIXELS = 80e6;
const ID = /^[a-z0-9-]{1,40}$/;
const DATA_URI = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/;

/** Built-in wallpapers: constants, so no files to ship or load. */
export const BUILTINS = {
  grid: "repeating-linear-gradient(0deg, #ffffff0d 0 1px, #0000 1px 48px), repeating-linear-gradient(90deg, #ffffff0d 0 1px, #0000 1px 48px), linear-gradient(160deg, #14161c, #07070a)",
  aurora: "radial-gradient(60% 50% at 20% 20%, #1f6f6a99, #0000 70%), radial-gradient(50% 60% at 80% 30%, #4b3b9a99, #0000 70%), linear-gradient(180deg, #050608, #0b1016)",
  nebula: "radial-gradient(45% 55% at 75% 65%, #8a2d6c80, #0000 70%), radial-gradient(40% 40% at 25% 75%, #24408c80, #0000 70%), linear-gradient(135deg, #0a0610, #120a1c)",
  horizon: "linear-gradient(180deg, #05060b 0%, #0d1326 55%, #43306e 68%, #0a0812 69%, #050508 100%)",
  carbon: "repeating-linear-gradient(45deg, #ffffff08 0 2px, #0000 2px 8px), repeating-linear-gradient(-45deg, #00000040 0 2px, #0000 2px 8px), linear-gradient(#131315, #0a0a0b)",
  pulse: "radial-gradient(circle at 50% 50%, #0000 0 18%, #ffffff14 18.2%, #0000 18.5%), radial-gradient(circle at 50% 50%, #0000 0 34%, #ffffff0f 34.2%, #0000 34.5%), radial-gradient(circle at 50% 50%, #16181f, #060608 75%)",
  scanline: "repeating-linear-gradient(180deg, #ffffff0a 0 1px, #0000 1px 4px), linear-gradient(200deg, #101a18, #050707)",
  ember: "radial-gradient(70% 45% at 50% 105%, #8c3a1a99, #0000 70%), linear-gradient(180deg, #08080a, #120b0a)",
};

export const SURFACES = ["newtab", "pages", "sidebar"];
export const FITS = { cover: ["cover", "no-repeat"], contain: ["contain", "no-repeat"], tile: ["auto", "repeat"] };
export const POSITIONS = ["center", "top", "bottom", "left", "right"];
export const MOTIONS = ["none", "drift", "breathe"];
/** [min, max, default] of the numeric settings. */
export const RANGES = {
  opacity: [0, 100, 100],
  blur: [0, 40, 0],
  brightness: [20, 200, 100],
  contrast: [20, 200, 100],
  saturate: [0, 200, 100],
};
export const DEFAULT_OVERLAY = "#00000066";

function cleanSource(value) {
  if (typeof value != "string") {
    return "none";
  }
  const [kind, id, extra] = value.split(":");
  if (extra !== undefined || !id) {
    return "none";
  }
  if (kind == "builtin" && Object.hasOwn(BUILTINS, id)) {
    return value;
  }
  return kind == "upload" && ID.test(id) ? value : "none";
}

/** One surface's settings; anything missing or invalid becomes the default. */
export function cleanSettings(raw) {
  const obj = raw && typeof raw == "object" ? raw : {};
  const out = {
    source: cleanSource(obj.source),
    fit: Object.hasOwn(FITS, obj.fit) ? obj.fit : "cover",
    position: POSITIONS.includes(obj.position) ? obj.position : "center",
    overlay: sanitizeColor(obj.overlay) ?? DEFAULT_OVERLAY,
    motion: MOTIONS.includes(obj.motion) ? obj.motion : "none",
  };
  for (const [name, [min, max, fallback]] of Object.entries(RANGES)) {
    const n = obj[name];
    out[name] = Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
  }
  return out;
}

/** Parses veilryn.studio.backgrounds: {same, all, newtab, pages, sidebar}. */
export function parseBackgrounds(json) {
  let obj = null;
  try {
    obj = typeof json == "string" && json.length <= 16 * 1024 ? JSON.parse(json) : null;
  } catch (e) {}
  const out = { same: obj?.same === true, all: cleanSettings(obj?.all) };
  for (const surface of SURFACES) {
    out[surface] = cleanSettings(obj?.[surface]);
  }
  return out;
}

/** The settings in effect for a surface. */
export const settingsFor = (config, surface) => (config.same ? config.all : config[surface]);

const SCOPES = {
  newtab: 'url("about:newtab"), url("about:home")',
  pages: 'url-prefix("about:preferences"), url-prefix("about:settings"), url-prefix("about:studio")',
  sidebar: 'url("chrome://browser/content/browser.xhtml")',
};
const MOTION_CSS = {
  drift: ["veil-wp-drift", "@keyframes veil-wp-drift { from { transform: translate(-3%, -2%); } to { transform: translate(3%, 2%); } }", "40s"],
  breathe: ["veil-wp-breathe", "@keyframes veil-wp-breathe { from { transform: scale(1); } to { transform: scale(1.08); } }", "24s"],
};

// Pages get their own layers (behind everything, above the colour slots), so filters never blur text.
function pageRules(s, image) {
  const [size, repeat] = FITS[s.fit];
  const motion = MOTION_CSS[s.motion];
  // Blur and movement would show the layer's edges: it reaches past the window then.
  const inset = s.blur || motion ? "-8vmax" : "0";
  const filter = `blur(${s.blur}px) brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturate}%)`;
  const layer = 'content: ""; position: fixed; z-index: -3; pointer-events: none;';
  const rules = [
    `:root::before { ${layer} inset: ${inset}; background-image: ${image}; background-size: ${size}; background-repeat: ${repeat}; ` +
      `background-position: ${s.position}; opacity: ${s.opacity / 100}; filter: ${filter};${motion ? ` animation: ${motion[0]} ${motion[2]} ease-in-out infinite alternate;` : ""} }`,
    `:root::after { ${layer} inset: 0; background-color: ${s.overlay}; }`,
    "body { background: transparent !important; }",
  ];
  if (motion) {
    rules.push(motion[1], "@media (prefers-reduced-motion: reduce) { :root::before { animation: none !important; } }");
  }
  return rules.join(" ");
}

// The sidebar has no free layer: the overlay is a first background layer, and there are no filters or motion.
function sidebarRules(s, image) {
  const [size, repeat] = FITS[s.fit];
  return `sidebar-main, #sidebar-box { background-image: linear-gradient(${s.overlay}, ${s.overlay}), ${image} !important; ` +
    `background-size: ${size} !important; background-repeat: ${repeat} !important; background-position: ${s.position} !important; }`;
}

/**
 * The wallpaper CSS in two parts, [image data, rules], both "" when no surface has an image. Two sheets, so
 * changing a filter doesn't send megabytes of image to every process again. `images` maps upload ids to data: URIs
 * read by this module.
 */
export function buildWallpaperParts(config, images = new Map()) {
  const vars = new Map(); // source -> [variable, value], so each image appears once however many surfaces use it
  const blocks = [];
  const used = [];
  for (const surface of SURFACES) {
    const settings = settingsFor(config, surface);
    const [kind, id] = settings.source.split(":");
    let value = null;
    if (kind == "builtin" && Object.hasOwn(BUILTINS, id)) {
      value = BUILTINS[id];
    } else if (kind == "upload" && DATA_URI.test(images.get(id) ?? "")) {
      value = `url("${images.get(id)}")`;
    }
    if (!value) {
      continue;
    }
    if (!vars.has(settings.source)) {
      vars.set(settings.source, [`--veil-wallpaper-${vars.size + 1}`, value]);
    }
    const image = `var(${vars.get(settings.source)[0]})`;
    used.push(SCOPES[surface]);
    blocks.push(`@-moz-document ${SCOPES[surface]} { ${surface == "sidebar" ? sidebarRules(settings, image) : pageRules(settings, image)} }\n`);
  }
  if (!blocks.length) {
    return ["", ""];
  }
  const declared = [...vars.values()].map(([name, value]) => `${name}: ${value};`).join(" ");
  return [`@-moz-document ${used.join(", ")} { :root { ${declared} } }\n`, blocks.join("")];
}

/** Both parts as one stylesheet. */
export const buildWallpaperSheet = (config, images) => buildWallpaperParts(config, images).join("");

/** The image type of these bytes by their magic number: "png", "jpeg", "gif", "webp" or null (SVG included). */
export function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) {
    return null;
  }
  const ascii = (at, text) => [...text].every((c, i) => bytes[at + i] == c.charCodeAt(0));
  if (bytes[0] == 0x89 && ascii(1, "PNG")) {
    return "png";
  }
  if (bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff) {
    return "jpeg";
  }
  if (ascii(0, "GIF8")) {
    return "gif";
  }
  return ascii(0, "RIFF") && ascii(8, "WEBP") ? "webp" : null;
}

/**
 * The width and height an image's header declares, or null. Checked before decoding: a small file can declare
 * an enormous picture, and decoding it would take the memory.
 */
export function imageSize(bytes) {
  const type = sniffImage(bytes);
  const be16 = at => (bytes[at] << 8) | bytes[at + 1];
  const le16 = at => bytes[at] | (bytes[at + 1] << 8);
  const le24 = at => le16(at) | (bytes[at + 2] << 16);
  const size = (width, height) => (width > 0 && height > 0 ? { width, height } : null);
  const tag = at => String.fromCharCode(...bytes.slice(at, at + 4));
  if (type == "png") {
    return bytes.length >= 24 && tag(12) == "IHDR" ? size(be16(16) * 65536 + be16(18), be16(20) * 65536 + be16(22)) : null;
  }
  if (type == "gif") {
    return size(le16(6), le16(8));
  }
  if (type == "webp" && bytes.length >= 30) {
    if (tag(12) == "VP8X") {
      return size(le24(24) + 1, le24(27) + 1);
    }
    if (tag(12) == "VP8 ") {
      return size(le16(26) & 0x3fff, le16(28) & 0x3fff);
    }
    if (tag(12) == "VP8L" && bytes[20] == 0x2f) {
      const bits = le16(21) + le16(23) * 65536;
      return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    return null;
  }
  if (type == "jpeg") {
    // Walk the segments to the first start-of-frame (C0-CF, not the C4, C8 and CC tables).
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] != 0xff) {
        return null;
      }
      const marker = bytes[at + 1];
      if (marker == 0xff) {
        at++;
      } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return size(be16(at + 7), be16(at + 5));
      } else if (marker == 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        at += 2;
      } else {
        at += 2 + be16(at + 2);
      }
    }
  }
  return null;
}

const folder = () => PathUtils.join(PathUtils.profileDir, "veilryn-studio", "wallpapers");
function fileOf(id) {
  if (!ID.test(id)) {
    throw new Error("Bad wallpaper id");
  }
  return PathUtils.join(folder(), `${id}.webp`);
}

// A stored upload, checked each time: the profile folder is not trusted either.
async function readBytes(id) {
  const bytes = await IOUtils.read(fileOf(id), { maxBytes: MAX_IMAGE_BYTES + 1 });
  if (bytes.length > MAX_IMAGE_BYTES || sniffImage(bytes) != "webp") {
    throw new Error("Not a stored wallpaper");
  }
  return bytes;
}
async function readImage(id) {
  return `data:image/webp;base64,${(await readBytes(id)).toBase64()}`;
}

const cache = new Map(); // upload id -> data: URI
const registered = [null, null]; // image data, rules
let latest = 0;

const current = () => parseBackgrounds(Services.prefs.getStringPref(BACKGROUNDS_PREF, "{}"));

export const VeilrynStudioBackgrounds = {
  /** Called from VeilrynStudio.init, so not in Troubleshoot Mode. */
  init() {
    Services.prefs.addObserver(BACKGROUNDS_PREF, () => this.apply().catch(console.error));
    return this.apply();
  },

  /** Rebuilds the wallpaper sheet. Reading images takes a moment: only the newest call registers. */
  async apply() {
    const turn = ++latest;
    const config = current();
    const wanted = new Set(
      SURFACES.map(s => settingsFor(config, s).source).filter(s => s.startsWith("upload:")).map(s => s.slice(7))
    );
    for (const id of wanted) {
      if (!cache.has(id)) {
        await readImage(id).then(uri => cache.set(id, uri), e => console.error("Veilryn Studio: wallpaper not loaded", e));
      }
    }
    for (const id of cache.keys()) {
      if (!wanted.has(id)) {
        cache.delete(id);
      }
    }
    if (turn != latest) {
      return;
    }
    const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
    buildWallpaperParts(current(), cache).forEach((css, part) => {
      const old = registered[part];
      const next = css ? Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css)) : null;
      if (next?.spec == old?.spec) {
        return;
      }
      // The new sheet goes in before the old one comes out, so there is no flash of plain background.
      if (next) {
        sss.loadAndRegisterSheet(next, sss.USER_SHEET);
      }
      if (old) {
        sss.unregisterSheet(old, sss.USER_SHEET);
      }
      registered[part] = next;
    });
  },

  /** The checked bytes of one stored upload (for a colour suggestion); throws if it is not a stored wallpaper. */
  bytes: id => readBytes(id),

  /** The ids of the stored uploads. */
  async images() {
    try {
      return (await IOUtils.getChildren(folder()))
        .map(path => /^([a-z0-9-]{1,40})\.webp$/.exec(PathUtils.filename(path))?.[1])
        .filter(Boolean)
        .sort();
    } catch (e) {
      return [];
    }
  },

  /** Stores an image already re-encoded to WebP. Returns its id; throws if it isn't one, is too big or there are too many. */
  async addImage(bytes) {
    if (bytes.length > MAX_IMAGE_BYTES || sniffImage(bytes) != "webp") {
      throw new Error("Not a WebP image within the size limit");
    }
    if ((await this.images()).length >= MAX_IMAGES) {
      throw new Error("Too many wallpapers");
    }
    const id = `wp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    await IOUtils.makeDirectory(folder(), { createAncestors: true, ignoreExisting: true });
    await IOUtils.write(fileOf(id), bytes);
    return id;
  },

  /** Deletes an upload and takes it off every surface that used it. */
  async removeImage(id) {
    const config = current();
    for (const key of ["all", ...SURFACES]) {
      if (config[key].source == `upload:${id}`) {
        config[key].source = "none";
      }
    }
    cache.delete(id);
    await IOUtils.remove(fileOf(id), { ignoreAbsent: true });
    Services.prefs.setStringPref(BACKGROUNDS_PREF, JSON.stringify(config));
  },
};
