/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio, stage 11: fonts for parts of Veilryn's own interface. Never websites, so the choice is not
 * something a page can measure.
 *
 * A family name is safe by its characters (it is quoted into the sheet), not by being installed: a font removed later
 * just falls back. The engine (VeilrynStudio.sys.mjs) puts these rules in its sheet.
 */

export const FONTS_PREF = "veilryn.studio.fonts";

const SIZE = [9, 20];
const WEIGHT = [300, 700];
const SPACING = [-5, 20]; // tenths of a pixel
const LINE = [100, 180]; // percent

/** area -> which settings it has. */
export const AREAS = {
  ui: ["family", "weight", "spacing"],
  tabs: ["family", "weight", "spacing"],
  urlbar: ["family", "size", "weight", "spacing"],
  menus: ["family", "size", "weight", "spacing"],
  settings: ["family", "size", "weight", "spacing", "lineHeight"],
  mono: ["family"],
};
export const NUMBERS = { size: SIZE, weight: WEIGHT, spacing: SPACING, lineHeight: LINE };

/** A usable family name, or null. Letters, digits, spaces and - _ . only: nothing that could end the CSS string. */
export function cleanFamily(name) {
  return typeof name == "string" && /^[\p{L}\p{M}\p{N}_.-][\p{L}\p{M}\p{N} _.-]{0,63}$/u.test(name) && name.trim() == name ? name : null;
}

/** {area: {family: string|null, size: number|null, …}}; anything unknown or invalid is unset. */
export function parseFonts(json) {
  let obj = null;
  try {
    obj = typeof json == "string" && json.length <= 4096 ? JSON.parse(json) : null;
  } catch (e) {}
  return Object.fromEntries(
    Object.entries(AREAS).map(([area, names]) => {
      const raw = obj?.[area];
      const settings = {};
      for (const name of names) {
        if (name == "family") {
          settings.family = cleanFamily(raw?.family);
          continue;
        }
        const [least, most] = NUMBERS[name];
        const value = raw?.[name];
        const step = name == "weight" ? 100 : 1;
        settings[name] = Number.isFinite(value) ? Math.round(Math.min(most, Math.max(least, value)) / step) * step : null;
      }
      return [area, settings];
    })
  );
}

const CODE = 'code, pre, kbd, samp, tt, .monospace, [class*="mono"]';
// As section 9 of veilryn-chrome.css: the privacy panel has its own fonts, the Windows caption buttons are glyphs.
const NOT_CHROME = `:not(${CODE}, .vp-root, .vp-root *, .titlebar-button)`;
const NOT_PAGE = `:not(${CODE})`;
// :not(#_) matches everything and outweighs the interface-wide rule.
const within = (selector, not) => `:is(${selector}, :is(${selector}) *)${not}:not(#_)`;

function declarations(settings, fallback = "system-ui, sans-serif") {
  const { family, size, weight, spacing, lineHeight } = settings;
  return [
    family && `font-family: "${family}", ${fallback} !important;`,
    size != null && `font-size: ${size}px !important;`,
    weight != null && `font-weight: ${weight} !important;`,
    spacing != null && `letter-spacing: ${spacing / 10}px !important;`,
    lineHeight != null && `line-height: ${lineHeight / 100} !important;`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** CSS rules per sheet scope: browser windows and dialogs, Veilryn's Settings pages, and its pages in general. */
export function fontRules(fonts) {
  const out = { ui: [], settings: [], pages: [] };
  const rule = (list, selector, body) => body && list.push(`${selector} { ${body} }`);
  const whole = declarations(fonts.ui);
  rule(out.ui, `:root, *${NOT_CHROME}`, whole);
  rule(out.pages, `:root, *${NOT_PAGE}`, whole);
  rule(out.ui, within(".tabbrowser-tab", NOT_CHROME), declarations(fonts.tabs));
  rule(out.ui, within(".urlbar-input, .urlbarView", NOT_CHROME), declarations(fonts.urlbar));
  rule(out.ui, within("menupopup, panel", NOT_CHROME), declarations(fonts.menus));
  // Size and line height go on the root, so headings keep their proportions.
  const { size, lineHeight, ...face } = fonts.settings;
  rule(out.settings, `*${NOT_PAGE}:not(#_)`, declarations(face));
  rule(out.settings, ":root:not(#_)", declarations({ size, lineHeight }));
  const mono = declarations(fonts.mono, "monospace");
  rule(out.ui, `:is(${CODE}):not(.vp-root *):not(#_)`, mono);
  rule(out.settings, `:is(${CODE}):not(#_)`, mono);
  return out;
}
