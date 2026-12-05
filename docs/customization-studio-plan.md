# Veilryn Customization Studio: plan and hand-off

The Customization Studio makes almost every part of Veilryn's own interface customizable (colours, CSS, sounds, wallpapers, motion,
tabs, toolbars, fonts, icons), with profiles and shareable theme packs. Websites are never affected.
This document is the plan, the architecture every stage must follow, and a self-contained brief for each stage so it can be
handed to another model.

Status: **stages 1–5 are done** (theme engine, palettes, the Studio page, custom colours, custom CSS, style profiles). Stages 6–15 are below, in order.

**Where it lives now:** `about:studio` (`studio/`, patch 0025), opened from Settings › Customization Studio › Open Customization Studio. The Settings pane keeps the same Look settings. Extensions and Plugins are their own Settings panes. Settings uses the Vector look (`veilryn-vector.mjs`), and about:studio follows it.

---

## 0. What exists today (inspected 2026-12-03)

| Area | How it works now | File(s) |
|---|---|---|
| Interface styling | Two **user stylesheets** registered at startup with `nsIStyleSheetService` (patch 0001, `BrowserGlue.sys.mjs`). `veilryn-chrome.css` is scoped to `chrome://` with `@-moz-document`; `veilryn-content.css` to Veilryn's own about: pages (new tab, Settings, about:config …). Websites never match those scopes. | `branding/firefox/content/veilryn-chrome.css`, `veilryn-content.css` |
| Design tokens | `--veil-*` custom properties (section 1 of both sheets). Section 2 maps them onto Firefox's own tokens (`--toolbar-*`, `--tab-*`, `--panel-*`, `--button-*` …), so one token restyles many components. | same |
| Live switches | `@media -moz-pref("veilryn.accent", "crimson")` and similar: changing a pref restyles every window instantly, no JS. Existing: `veilryn.accent`, `veilryn.density.compact`, `veilryn.tabs.square`, `veilryn.font.chakra`. | same, `branding/firefox/pref/firefox-branding.js` |
| Settings | Settings › Veilryn pane (patch 0002) built with Firefox's config-driven settings (`Preferences.addSetting` + `SettingGroupManager.registerGroups`; controls: `moz-toggle`, `moz-select`, `moz-button`, `moz-box-button`). Strings in Fluent. | `branding/firefox/content/veilryn-settings.mjs`, `branding/firefox/locales/en-US/veilryn-settings.ftl` |
| Persistence | Prefs (default values in `firefox-branding.js`; user values in the profile's prefs.js). | |
| Veilryn modules | `privacy/modules/*.sys.mjs` → `resource:///modules/` (listed in `privacy/moz.build`; copied into the tree by `privacy/build.ps1` on Windows and `build/linux/prepare-tree.sh` on Linux/macOS). | |
| Privacy panel | Its own styles and fonts. | `privacy/panel/panel.css` |
| Name clash | "Privacy profile" already exists (Settings › Veilryn, presets of privacy prefs). Customization profiles are therefore called **Style profiles** everywhere. | |

### Firefox 161 features to reuse instead of rebuilding
- **Toolbar layout**: `CustomizableUI` and Customize mode (`gCustomizeMode.enter()`): move, add, hide and reorder buttons, safely limited to real widgets. The Studio links to it and stores its state in style profiles (`CustomizableUI` serializes to the `browser.uiCustomization.state` pref).
- **Vertical tabs and sidebar**: `sidebar.verticalTabs`, `sidebar.position_start`, `sidebar.main.tools` (which panels appear in the sidebar, in order), `sidebar.revamp`.
- **Density**: `browser.uidensity` (0 normal, 1 compact, 2 touch), alongside Veilryn's `veilryn.density.compact`.
- **New-tab wallpapers**: `browser.newtabpage.activity-stream.newtabWallpapers.*` with local custom upload. Mozilla's built-in wallpaper list comes from Remote Settings (Mozilla's servers), which Veilryn's allowlist (patch 0013) blocks, so Veilryn ships its own built-ins (stage 6).
- **Code editor**: CodeMirror 6 ships with devtools (`devtools/client/shared/sourceeditor/codemirror6`, CSS mode, autocomplete in `css-autocompleter.js`). Reuse it for the CSS editor: no new dependency.
- **Colour picker**: `<input type="color">` opens the OS picker (macOS's picker has an eyedropper; Windows' and GTK's don't). No custom eyedropper: reading screen pixels would need a screenshot permission, not worth it.
- **Reduced motion**: `prefers-reduced-motion` is already honoured (veilryn-chrome.css section 8).

---

## 1. Architecture rules (every stage)

1. **Tokens, not hardcoded colours.** Every customizable property is a `--veil-*` token with its default in section 1 of the Veilryn sheets. Rules use the token. No new hex values in rules.
2. **The engine owns generated CSS.** `privacy/modules/VeilrynStudio.sys.mjs` builds one sheet from validated values only (allow-listed token names, values passing a strict validator such as `sanitizeColor`). It is registered as a user sheet after the Veilryn sheets, inside the same `@-moz-document` scopes. Nothing user-supplied is ever concatenated into CSS without a validator that rejects `;`, `{`, `}`, `url(`, quotes, comments and backslashes.
3. **Websites are never touched.** Generated sheets use only the `chrome://` and Veilryn about: page scopes (`CONTENT_SCOPE` in the engine). Free-form user CSS (stage 4) never goes in a global sheet; it is loaded per browser window with `windowUtils.loadSheetUsingURIString(…, AUTHOR_SHEET)`.
4. **Scalar settings are prefs** under `veilryn.studio.*` (defaults in `firefox-branding.js`). Use `-moz-pref()` media queries for on/off and enum switches (zero JS, live). The engine observes `veilryn.studio.` and rebuilds.
5. **Files live in the profile**, in `<profile>/veilryn-studio/` (`IOUtils`/`PathUtils`): `profiles/*.json`, `css/*.css`, `sounds/`, `wallpapers/`, `icons/`. Nothing is uploaded. Every file read is validated as if untrusted (it may come from a pack).
6. **No network.** No `url()` except `data:` that the engine produced itself and `chrome://branding/` assets. Never `http(s):`, `file:`, `moz-extension:` or `@import`. In Tor mode the same holds: the Tor-mode profile starts with the default look (separate profile directory).
7. **No new dependencies.** Firefox, devtools CodeMirror and the platform only.
8. **Accessibility**: every control has a Fluent label, is keyboard-reachable, and works with a screen reader; colour pairs keep WCAG AA contrast where the Studio picks them; motion respects `prefers-reduced-motion`.
9. **Every control works.** A feature that can't be finished is left out of the UI and listed in section 4 of this document, not shown as a disabled placeholder.
10. **Tests**: pure logic (validators, parsers, pack manifests) gets `node --test` tests in `privacy/tests/` (see `studio.test.mjs`). UI is checked in a real build with Marionette (see "Testing" below).
11. **Commits**: only when the owner asks, as `Veilryn <veilryn@users.noreply.github.com>` with UTC dates. Gecko changes go into the Windows tree `C:\mozilla-source\firefox-161.0` (branch `veilryn-161`) as a commit, exported with `git format-patch -1 --start-number <n> -o C:\Projects\Veilryn\patches`; afterwards check that the patch series reproduces the tree (apply all patches to `e467a71838` in a temporary index and compare `git write-tree` with `HEAD^{tree}`).

### Building and testing (Windows)
- Build: `C:\mozilla-source\mach-full.cmd build` from `C:\mozilla-source\firefox-161.0` (it runs `privacy/build.ps1` and the other component scripts). CSS-only changes: `mach-full.cmd build faster`.
- Unit tests: `node --test privacy/tests/`.
- Live check: start `obj-full/dist/bin/firefox.exe --marionette --new-instance --profile <temp>` with the environment variable `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`, then run chrome-context scripts (a minimal client: a length-prefixed JSON protocol on port 2828, or `marionette.port` in user.js). Read computed styles with `getComputedStyle`, take screenshots with `ctx.drawWindow`.

---

## 2. Model guidance

| Model | Use for | Why |
|---|---|---|
| **Opus** | Stages that set architecture or guard a security boundary: 1 (done), 2a (about:studio registration), 4 (CSS sandbox and validation), 8 (keyboard sounds gating), 13 (theme-pack import), final security review | Mistakes there leak data, break isolation or let packs run code |
| **Sonnet** | Feature stages with UI and wiring: 2b, 3, 5, 6, 7, 9, 10, 11, 12, 14, 15 | Needs judgement across several files, but inside rules already set |
| **Haiku** | Mechanical sub-tasks named in a stage: Fluent strings, palette and preset data, generating sound files from a fixed spec, selector documentation tables, test boilerplate | Exact instructions, little judgement |

Claude Code can't switch the model of the session you're in by itself. Start each stage in a new session and choose its model there. Alternatively, a session can delegate a stage to a subagent with a chosen model (Sonnet or Haiku) and review the result; ask for that explicitly.

Each brief below is self-contained: give the model this whole document and say "do stage N".

---

## 3. Stages

### Stage 1: theme engine and palettes — DONE (Opus)
- `privacy/modules/VeilrynStudio.sys.mjs`: `SLOTS` (21 colour tokens), `PALETTES` (Veilryn default + 10: Midnight Black, Obsidian, Arctic Blue, Cyberpunk, Crimson, Emerald, Violet, Monochrome, OLED Black, Synthwave), `sanitizeColor`, `parseColors`, `resolveTokens`, `buildSheet`, and `VeilrynStudio.init()/apply()` (registers the generated sheet; re-applies on any `veilryn.studio.*` change).
- Prefs: `veilryn.studio.palette` (palette id), `veilryn.studio.colors` (JSON `{slot: colour}` on top of the palette; the "Custom" palette of stage 3 writes here).
- Started from `BrowserGlue` by **patch 0022**, after the Veilryn sheets, skipped in Troubleshoot Mode.
- New chrome tokens, each defaulting to the old value: `--veil-separator`, `--veil-icon`, `--veil-sidebar-bg`, `--veil-urlbar-bg`, `--veil-urlbar-text`, `--veil-tab-active-bg`, `--veil-tab-hover-bg`, `--veil-bg-warning/critical/success`. Hardcoded shades in both sheets became `color-mix()` of tokens, so every palette (and the accent setting) recolours hover, pressed, alternate-row and primary-button states too.
- Settings › Veilryn › Look: **Colour palette** select. The accent select applies to the Veilryn palette only (disabled otherwise; the other palettes bring their accent).
- Tests: `privacy/tests/studio.test.mjs`.

### Stage 2: Customization Studio page — DONE
Built with these differences from the brief below, which is kept for reference:
- Categories shipped: Colours and themes (palette cards and accent), Tabs and density, Typography. No separate Discover category: the palette cards are the gallery.
- The page is packaged through the Veilryn component (`privacy/jar.mn`, `privacy/build.ps1`, `build/linux/prepare-tree.sh`). Strings are in `veilryn-studio.ftl`.
- Look: the Vector look and the Veilryn (Aquire) font, instead of Chakra Petch. The content policy has no `'unsafe-inline'`.
- Not checked: the "Reset everything" dialog, a keyboard and screen-reader walkthrough, and Linux and macOS builds.

**Goal**: a dedicated, polished page for all customization, reachable from Settings.

2a — registration (Opus):
- Gecko patch: register `about:studio` in `browser/components/about/AboutRedirector.cpp` (copy the `preferences` entry's flags: loads in the parent process, privileged, `ALLOW_SCRIPT`, hidden from `about:about` not required) mapped to `chrome://browser/content/veilryn-studio/studio.html`.
- Page files in a new `studio/` folder of this repo, packaged with a `jar.mn` into `chrome://browser/content/veilryn-studio/`; copy step added to `privacy/build.ps1` and `build/linux/prepare-tree.sh` (follow how `privacy/panel` is copied).
- Content Security Policy on the page: `default-src chrome: resource:; img-src chrome: resource: data: blob:; media-src chrome: data: blob:; style-src chrome: resource: 'unsafe-inline'; object-src 'none'`. No remote loads.
- Settings › Veilryn › Look gets a `moz-box-button` "Open Customization Studio" (`openTrustedLinkIn("about:studio", "tab")`).
- Add `about:studio` to `CONTENT_SCOPE` in the engine and to the scope list in `veilryn-content.css` section 0, so the page uses the live tokens.

2b — shell (Sonnet):
- Layout: left category rail (the 16 categories in the request, grouped: Look · Colours & Themes · Backgrounds · Icons & Typography; Layout · Tabs · Toolbar · Menus & Panels · Sidebar; Feel · Animations · Sounds · Keyboard; Manage · Style profiles · Presets/Discover · Import & Export · Custom CSS · Advanced), a search box that filters settings by label and keywords, and the main area.
- Show a category only once its stage has shipped (rule 9). Stage 2b ships the shell with Colours & Themes (palette picker cards with live mini-previews using the palette's colours) and Discover (palette gallery).
- Live preview: changes write prefs immediately (safe: visual only); the whole browser is the preview. Add a compact preview card at the top (a mock tab strip, toolbar and menu drawn with the tokens) for categories whose effect is off-screen.
- Reset: per-category "Reset" (clears that category's prefs with `Services.prefs.clearUserPref`) and "Reset everything" behind a confirmation dialog.
- Accessibility: landmarks, `aria-current` on the rail, every control labelled, focus visible, full keyboard use.
- Strings in a new `branding/firefox/locales/en-US/veilryn-studio.ftl` (Haiku can write them from a list).
- Look: Veilryn's dark design, Chakra Petch, chamfered corners, thin accent lines.

Acceptance: about:studio opens from Settings; search filters; palette cards change the whole browser live; per-category and global reset work; keyboard and screen-reader walkthrough passes.

### Stage 3: full colour customization — DONE
Built with these differences from the brief below, which is kept for reference:
- The new slots have no default token in the sheets. The engine writes their rule (`RULES` in the engine) only once one is set, so the default look is untouched. Gradients (`GRADIENT_TARGETS`) are only ever a background image: tab bar, active tab, sidebar, Settings, new tab.
- Downloads and bookmarks panels follow "Menus and panels". The privacy panel's own variables follow the surface and text colours.
- The editor is its own category, Custom colours (`studio/colors.mjs`). Saved palettes are in `veilryn.studio.userPalettes`; resets never delete them.
- Not checked in the browser: the export and import file dialogs and the delete confirmation (their file format is unit-tested); and, visually, the sidebar, highlight, notification bar, new tab gradient and privacy panel colours.

- Extend `SLOTS` with the remaining slots from the request and wire each to real selectors/Firefox tokens in `veilryn-chrome.css`. Each new token gets a default equal to today's look. Wiring map (verify each in the Browser Toolbox):
  - main/secondary/toolbar/sidebar/address bar: done in stage 1.
  - inactive tab background → `.tabbrowser-tab:not([selected]) .tab-background { background-color }`; tab bar background → `#TabsToolbar` background.
  - highlight → `--veil-accent-soft` (urlbar results selected, selected buttons).
  - button background/hover/active → `--veil-button-bg` on toolbar buttons (`#nav-bar .toolbarbutton-1:not(:hover, [open], [checked]) > :is(.toolbarbutton-icon, .toolbarbutton-badge-stack)`), `--veil-hover`, `--veil-pressed`.
  - menus (app/panels) vs context menus → `--veil-menu-bg` on `panel`, `--veil-contextmenu-bg` on `menupopup` (`--panel-background-color` is set per element, see section 2 of the sheet).
  - settings pages → `--veil-settings-bg` in `veilryn-content.css` (`--background-color-canvas`).
  - popups (permission/notification doorhangers) → `#notification-popup` panel tokens.
  - scrollbars → `scrollbar-color: var(--veil-scrollbar-thumb) var(--veil-scrollbar-track)` on `:root` in chrome.
  - progress (tab throbber, download progress) → `--tab-loading-fill`, `#downloads-indicator-progress-inner`.
  - focus → `--focus-outline-color`; selection → `::selection` in chrome.
  - notification background → `--veil-bg-panel` on `notification-message`, plus the status tokens.
  - privacy dashboard → tokens in `privacy/panel/panel.css` (replace its hardcoded colours with `--veil-*` with fallbacks).
  - downloads panel → `#downloadsPanel`; bookmarks panel/menus → `#BMB_bookmarksPopup`, `#editBookmarkPanel`.
- Studio UI (Colours & Themes): grouped slot list (Surfaces, Text, Accent, Tabs, Address bar, Menus, Status, Panels), each with swatch + `<input type="color">` + hex field + RGB fields + opacity slider (alpha written as `#rrggbbaa`), reset per slot. Writes `veilryn.studio.colors`.
- "Custom" palette: selecting a built-in palette then editing any slot keeps the palette as the base and the edits as overrides; "Save as palette" stores `{name, colors}` in `veilryn.studio.userPalettes` (JSON, validated with `parseColors`, max 50).
- Gradients: allow `linear-gradient(<angle>deg, <colour> <pct>%, …)` for background slots only (tab active, toolbox, sidebar, new tab), via a separate validator `sanitizeGradient` that rebuilds the string from parsed parts (2–5 stops, angle 0–360). Tests required.
- Export/import a palette as a `.veilryn-palette.json` file (`{format: "veilryn-palette", schema: 1, name, colors}`), validated on import.
- Contrast hint: warn (not block) when text/background contrast drops below 4.5:1.

### Stage 4: Custom CSS editor — DONE (security reviewed on Opus)
Built: `VeilrynStudioCSS.sys.mjs` (validator, named stylesheets, per-window loading), `veilryn-guard.css`, the Custom CSS category in about:studio (`studio/css.mjs`). Tests: `privacy/tests/studio-css.test.mjs`.
- Stylesheets: the list is `veilryn.studio.css.profiles` (`[{id, name, enabled}]`, parsed as untrusted, at most 20); the text is `<profile>/veilryn-studio/css/<id>.css`, up to 256 KB each. Ids are generated and checked, never built from names. The enabled ones are joined and validated again as one (limit 256 KB × 20). An oversized file is refused, never cut and loaded. Master switch `veilryn.studio.css.enabled`, asked for confirmation each time it is turned on.
- Loading: custom CSS is a per-window **user** sheet (Veilryn's own user `!important` rules beat anything at author level), the guard a per-window **agent** sheet, which beats both. Nothing is registered globally; nothing applies in Troubleshoot Mode, not even a preview; about:studio itself is never styled.
- Validator (text-based): no backslash escapes or control characters; at-rules from an allow-list; `url()` only for `data:image/...` and `chrome://branding/content/`; no `image-set()`, `cross-fade()`, `element()`, `image()`, `src()`, `paint()`, `attr()` (its typed form could turn the address into a fetch). Positions are UTF-16 units throughout: counting code points let emoji hide a `url(` (found in review, fixed, tested). Errors are `{line, id, args}`, shown as `veilryn-studio-css-error-*` strings.
- Guard: from the window root down to the address bar input, plus the identity and protection icons, permission popups, notification bars, the Tor button and the menu button: visible, opaque, no filter, clip, mask, transform or zoom; the input keeps fixed colours. It is off on purpose in video fullscreen and customize mode, which hide or move these elements; it stays on in F11 fullscreen. Checked in a build: the guard alone changes no layout in a normal, a narrow (520 px), an F11 (toolbox hidden and shown) or a popup window (Firefox 161 marks those with `popup-window`, not `chromehidden`); hostile CSS on every element of the chain, also in F11, changed nothing.
- Editor: CodeMirror 6 from devtools, mounted in a shadow root (there it styles itself with constructed stylesheets; in the page its `<style>` element is blocked by the page policy). Tab is not captured. The textarea stays if CodeMirror can't load. Errors are links to their line. A variable table lists every `--veil-*` slot and its current value.
- Not built: the plan's line-level error marks (the list links to the lines instead).
- Not checked: the file dialogs, real video fullscreen and customize mode with custom CSS on (the guard is off there), Linux and macOS.
- Limit, stated in the guard and the warning: it can't stop another element drawn over the address bar (even one letting clicks through), changes of size or position, or restyled buttons inside permission popups. Theme packs (stage 13) must keep CSS off by default.

Security model (the core of this stage):
- Free-form CSS from the user is applied **per browser window** with `windowUtils.loadSheetUsingURIString(dataURI, AUTHOR_SHEET)` (author level), only to browser windows (`navigator:browser`) and about:studio, re-applied on `browser-delayed-startup-finished` for new windows, removed with `removeSheetUsingURIString`. Never through `nsIStyleSheetService`. So it can't reach websites.
- Validation before applying, with line/column errors (use `InspectorUtils.getCSSLexer`, or the devtools lexer `devtools/shared/css/lexer.js`):
  - reject `@import`, `@namespace`, `@-moz-document`, `@font-face` with any `src` that is not `local(...)`, and any `url()`/`image-set()`/`-moz-image-rect` whose URL is not `data:image/(png|jpeg|webp|gif|svg+xml)` or `chrome://branding/`;
  - reject `-moz-binding`, `behavior`, `expression(`;
  - size limit 256 KB; report the first 20 errors with line numbers;
  - then parse with a constructable `CSSStyleSheet` (`replaceSync`) in the Studio document to catch syntax errors (rules that were dropped).
- **Security guard sheet**: a new `branding/firefox/content/veilryn-guard.css`, registered as a user sheet last (after the Studio sheet), with `!important` rules that keep security UI visible and in place: `#identity-box`, `#tracking-protection-icon-container`, `#urlbar-input` text, `#notification-popup` and permission prompts, tab-modal dialogs, the Tor-mode indicator, the update bar: `visibility: visible; opacity: 1; transform: none; clip-path: none; filter: none` and no `::before/::after` content over `#urlbar`. User `!important` beats author `!important`, so custom CSS can't hide or spoof them. Document the protected list.
- Theme-pack CSS (stage 13) is off unless the user turns it on for that pack after a warning.
Editor (Sonnet):
- CodeMirror 6 from devtools (`resource://devtools/client/shared/sourceeditor/codemirror6/codemirror6.bundle.mjs` or the `Editor` wrapper `devtools/client/shared/sourceeditor/editor.js` with mode `css`): syntax highlighting, line numbers, autocomplete from `css-autocompleter.js`, inline errors from the validator.
- Named CSS profiles in `<profile>/veilryn-studio/css/<id>.css` plus an index JSON; per-profile enable; master on/off pref `veilryn.studio.css.enabled`; live preview (debounced 300 ms; Apply makes it persistent, Revert returns to the saved text); import/export `.css` via `FilePicker`; reset.
- Documentation page in the Studio: the stable hooks. Add stable attributes/classes for customization in a Gecko patch only where ids are unstable; otherwise document Firefox's ids (`#navigator-toolbox`, `#TabsToolbar`, `.tabbrowser-tab`, `#urlbar`, `#nav-bar`, `sidebar-main`, `#sidebar-box`, `menupopup`, `panel`, `#PanelUI-menu-button`, `findbar`, `notification-message`) and every `--veil-*` token with its meaning. Haiku can produce the token table from the CSS.
Tests: validator unit tests (escape attempts, every forbidden construct, url schemes), Marionette: custom CSS changes `#nav-bar` in a browser window and changes nothing in a web page (`getComputedStyle` in a content tab over `example.com`-like local page served by a test server, or `data:text/html`), guard sheet keeps `#identity-box` visible against `display:none`/`opacity:0`/`visibility:hidden` attempts.

### Stage 5: Style profiles — DONE (built on Haiku, which the plan does not assign to this stage)
Built: `privacy/modules/VeilrynStudioProfiles.sys.mjs` (allow-list, checks, list, switch, default), the Profiles category in about:studio (`studio/profiles.mjs`), 8 built-in profiles. Tests: `privacy/tests/studio-profiles.test.mjs`.
- A profile is `{format, schema: 1, id, name, created, prefs}`, where `prefs` holds exactly the six appearance settings: palette, custom colours, accent, compact, square tabs and font. The plan's other fields are left out (see below).
- Any other key is an error, not something skipped: privacy, security, network, extension and custom-CSS settings are all refused, tested in unit tests and in the browser (`network.proxy.type` in a saved profile was refused and changed nothing).
- Saved profiles live in `<profile>/veilryn-studio/profiles/<id>.json`; the list is `veilryn.studio.profile.list`, the one in use `…active`, the one applied at startup `…default` (applied before the sheet is built; skipped in Troubleshoot Mode).
- Operations: save current, use, duplicate, rename, delete (asks first), use at startup. Built-in profiles are read-only; they can be used and duplicated. Switching only writes preferences; nothing restarts; custom CSS is never switched on or off by a profile.
- Built-in profiles change colours and layout only. "Privacy Focused" does not touch privacy settings.
- Left out, with reasons: toolbar and sidebar layout (the plan asks to verify `CustomizableUI` in code first, and I have not); export and import (stage 12); profiles carrying custom CSS or user palettes (a profile must not turn on CSS, and user palettes are kept separate).
- Checked in a build: saving, using, duplicating, renaming and deleting from the page; a saved default applied after a restart; a hostile profile refused with nothing changed. Not checked: Linux and macOS. A hand-made profile that fails its checks stays in the list with no warning; only Use refuses it.
### Stage 6: wallpapers and backgrounds (Sonnet)
- Sources: solid colour, gradient (stage 3 validator), built-in wallpapers, uploaded image.
- Uploaded images: chosen with `FilePicker`; decoded in the parent (`createImageBitmap` on a hidden/Studio document), downscaled to max 2560 px, re-encoded to WebP/JPEG with `OffscreenCanvas.convertToBlob` (this strips metadata and turns SVG into pixels: no script survives), size cap 1.5 MB after encoding, saved to `<profile>/veilryn-studio/wallpapers/`. Never uploaded anywhere.
- Applied through the engine as `data:` URIs in the generated sheet (engine-produced only): new tab (`about:newtab`, `about:home` body/`--newtab-*`), sidebar (`sidebar-main`, `#sidebar-box`), panels, Settings and about:studio pages. Option "same background everywhere" or per section.
- Filters per section: blur, brightness, contrast, saturation, opacity, position, scale (cover/contain/tile), overlay colour — as numeric prefs validated by range, emitted as `filter:`/`background-*` with a pseudo-element layer so text stays sharp.
- Built-in wallpapers: 8–12 futuristic minimal designs as small SVG/CSS gradients in `branding/firefox/content/wallpapers/` (own work, MPL). Haiku can produce the SVGs from a spec.
- Animated backgrounds: CSS-only slow gradient drift presets, paused under `prefers-reduced-motion` and when the new tab isn't visible. **Video backgrounds: not implemented** (see section 4).
- Firefox's own new-tab wallpaper feature keeps working; the Studio's new-tab background takes precedence only when set.

### Stage 7: interface sounds (Sonnet)
- Module `privacy/modules/VeilrynStudioSounds.sys.mjs` (parent process only).
- Events: startup/shutdown (`browser-delayed-startup-finished` once, `quit-application-granted`), tab open/close/switch (`TabOpen`, `TabClose`, `TabSelect` on `gBrowser.tabContainer`), window open/close, downloads started/finished/failed (`Downloads.getList(Downloads.ALL)` view), bookmark added/removed (`PlacesUtils.observers` `bookmark-added/removed`), navigation start/finish (`gBrowser.addTabsProgressListener`, **only** `STATE_START|STATE_IS_NETWORK` for the selected tab; never read or keep the URL), notifications (`notification-message` shown), button clicks/hover (opt-in, off by default).
- Playback: one `AudioContext` in the hidden window, decoded buffers cached per sound, gain per sound × global volume; rate limit (same sound at most every 80 ms; at most 8 sounds/s); master mute `veilryn.studio.sounds.enabled` (default **off**); nothing plays while the OS/browser is muted or in a background window for hover/click.
- Sound packs: built-in Minimal, Futuristic, Cyberpunk, Mechanical, Soft, Retro, Sci-fi, Silent — generated by a script `build/studio/gen-sounds.mjs` (deterministic synthesis: sine/square/noise with envelopes, 44.1 kHz 16-bit mono WAV, < 40 KB each) into `branding/firefox/content/sounds/<pack>/<event>.wav`. Haiku can write the generator from a table of event → waveform/frequency/envelope.
- Custom sounds: WAV/OGG/MP3/FLAC; validate magic bytes, ≤ 2 MB, `decodeAudioData` succeeds, ≤ 4 s; stored in `<profile>/veilryn-studio/sounds/`.
- UI: per event enable, volume, preview, replace, restore default; global volume; profiles; import/export packs (stage 12).

### Stage 8: keyboard sounds (Opus)
- Separate module or a section of the sounds module, off by default (`veilryn.studio.keyboard.enabled`).
- Listener: one `keydown` listener (capture) on each browser window's document and on about:studio. Play only when **all** hold:
  - `event.target` is an `HTMLInputElement` or `HTMLTextAreaElement` (or the URL bar's input) whose `ownerDocument` is that chrome document — events from web content arrive with the `<browser>` element as target and are ignored;
  - the input is not `type=password`, has no `autocomplete` containing `password` or `one-time-code`, and is not inside a login/password manager dialog;
  - not `event.isComposing` (IME), not a modifier-only key, not a shortcut (`ctrlKey/metaKey/altKey`);
  - `event.repeat` played at most every 60 ms.
- The key itself is reduced to a class (`space`, `enter`, `backspace`, `other`) to pick a variant; nothing about the key is stored, logged, counted or sent.
- Packs: Mechanical, Membrane, Retro, Typewriter, Digital (generated like stage 7), custom uploads; options: volume, pitch (playbackRate 0.8–1.2), random variation, intensity (subset of events).
- Tests (Marionette): typing in the URL bar plays (spy on the play function); typing in a web page input, a password field and the Studio's password-type test field does not.

### Stage 9: animations and effects (Sonnet)
- Tokens: `--veil-transition` (exists), plus `--veil-motion-fast/normal/slow`, `--veil-hover-intensity`, `--veil-glow`, `--veil-shadow`, `--veil-blur`, `--veil-panel-opacity`, `--veil-radius-*` (exist), `--veil-space-*` (exist).
- Use them in tab open/close (Firefox's `.tabbrowser-tab[fadein]` transitions), menus/panels (`panel` `-moz-window-*` transitions where supported), sidebar, buttons, notifications, the Studio's own navigation.
- Presets None, Minimal, Smooth, Fast, Fluid, Futuristic, Custom via `@media -moz-pref("veilryn.studio.motion", "...")`; numeric custom values through the engine (validated ranges). Global off pref; `prefers-reduced-motion` forces None.
- Transparency/blur of panels: only where the OS supports translucent popups (`-moz-window-transparency`, macOS vibrancy, Windows Mica); otherwise hide those controls (rule 9).
- Never animate layout-heavy properties in hot paths; only `opacity`, `transform`, colour.

### Stage 10: tabs, toolbar, sidebar and panels (Sonnet)
- Tabs: tokens for height, min/max width, spacing, radius/chamfer, font size, icon size, close-button style (always/hover/never), separators, shadows, borders, active indicator (bottom line / side line / glow / none). Layouts: horizontal, compact, minimal (no close buttons, thin), icon-only (labels hidden, fixed width), vertical (`sidebar.verticalTabs`). Pinned tabs styled separately (`.tabbrowser-tab[pinned]`).
- Toolbar: button "Customize toolbar…" opens Firefox's Customize mode (`gCustomizeMode.enter()`) for moving/adding/hiding buttons; Studio controls for icon size, button spacing, toolbar height, button style, URL bar height/width/radius/border/focus effect; compact vs expanded.
- Sidebar: width, position (`sidebar.position_start`), visible panels and order (`sidebar.main.tools`), icon size, background (stage 6), animations.
- Menus and panels: radius, padding, border, background opacity.
- All tab features keep working (drag, groups, multiselect, containers, pinning).

### Stage 11: typography and icons (Sonnet; icon validation reviewed by Opus)
- Fonts: list installed fonts with `Cc["@mozilla.org/gfx/fontenumerator;1"]` (chrome only: websites never learn the choice, so no fingerprinting effect). Prefs for UI, monospace, address bar, tabs, menus, Settings: family must be one of the enumerated names (validated, then quoted), size/weight/letter-spacing/line-height in validated ranges. Chakra Petch stays the default.
- Icon packs: SVG files mapped to documented button ids (`list-style-image` on `#back-button`, `#forward-button`, `#reload-button`, …). Validation: parse with `DOMParser` as `image/svg+xml`, reject `<script>`, `<foreignObject>`, `on*` attributes, any `href`/`xlink:href` not starting with `#`, `<style>` with `url(`/`@import`, size > 64 KB; re-serialize and embed as `data:image/svg+xml` (images never run scripts, this is defence in depth).
- Built-in icon styles: ship the Veilryn style (current) and one full alternative set designed in-house first; adding all six named styles is design work tracked separately (section 4).

### Stage 12: import and export (Sonnet)
- Archive format `.veilryn` (zip via `nsIZipWriter`/`nsIZipReader`): `manifest.json` `{format: "veilryn-export", schema: 1, kind: "style-profile"|"palette"|"css"|"sounds"|"wallpapers"|"icons"|"theme", name, veilrynMin, created}` plus the kind's files.
- Import: validate everything with the same validators; path traversal check on every entry (no `..`, absolute paths or backslashes); limits (≤ 50 MB total, ≤ 500 entries, per-type sizes); unknown schema → clear message; newer schema → import known fields and say which were skipped. Never overwrite without a confirmation that names what will be replaced.

### Stage 13: theme packs (Opus)
- A theme pack is a `.veilryn` archive of `kind: "theme"` with metadata (name, author, version, description, licence, preview image, compatibility range) and any of: palette, gradients, wallpapers, sounds, icons, typography, animation settings, a style profile, CSS.
- Installs from local files only for now; the format includes an optional `source` field for a future online catalogue (signed manifests would be required then: design note, not built).
- Install dialog: preview, contents list, compatibility, a clear third-party warning, and — if the pack has CSS — a separate unchecked "Allow this pack's custom CSS" choice explaining that CSS can change how the browser's controls look.
- Packs can never set prefs outside the stage 5 allow-list, never ship JavaScript (any `.js`, `.mjs`, `.html`, `.xhtml` entry rejects the pack), never touch certificates, network, proxy, Tor, extensions or permissions.
- Discover page lists installed and built-in themes with previews.

### Stage 14: per-site appearance (Sonnet, privacy review by Opus)
- Reuse what exists: Veilryn dark mode's per-site switch (darkmode add-on) and Firefox's per-site zoom (`browser.zoom.siteSpecific`, stored in content prefs).
- Per-site font size: Firefox's per-site zoom with "zoom text only" covers it.
- **Per-site colour scheme is not offered while fingerprinting protection hides dark mode**: telling one site "dark" makes the user stand out. With RFP on, Firefox also disables site-specific zoom; the Studio says so instead of offering a control that does nothing.
- Keep these in a separate "Websites" section of the Studio, clearly apart from interface customization.

### Stage 15: advanced customization (Sonnet)
- Theme schedules: switch style profile/palette by time of day or follow the OS light/dark appearance (`matchMedia("(prefers-color-scheme: dark)")` in the parent; this never reaches websites).
- Accent from wallpaper: average/dominant colour of the uploaded wallpaper computed in the parent (`OffscreenCanvas`), offered as an accent suggestion.
- Compact and distraction-free modes (hide tab strip/toolbars until hover, `@media -moz-pref`), custom scrollbars, context-menu, download, bookmark and notification styling via tokens, notification position where Firefox allows, privacy dashboard appearance (tokens in `privacy/panel/panel.css`), update-bar styling, startup appearance (first-paint colour = `--veil-bg-main` via the `browser.startup.blankWindow` paint and `widget.non-native-theme` colours: verify what Firefox allows).

### Final verification (Opus)
- Build; `node --test privacy/tests/`; Marionette checks of each stage's acceptance list; persistence across restart; import/export round trips; malformed CSS and invalid packs rejected with clear errors; custom CSS and tokens absent from web pages (`getComputedStyle(document.documentElement).getPropertyValue("--veil-accent")` is empty on a website); keyboard sounds silent in web and password fields; uBlock Origin, NoScript, tracking protection, RFP, letterboxing and Tor mode unchanged (run the existing checks from earlier releases).

---

## 4. Not implemented, and why

| Requested | Decision | Reason / safest alternative |
|---|---|---|
| Video backgrounds | Not built | A video decoder running behind the browser UI costs power and memory on every new tab; animated CSS gradients give motion at almost no cost. |
| Eyedropper on Windows/Linux | OS picker only | A screen-wide eyedropper needs screen capture; macOS's colour picker has one built in. |
| Unrestricted CSS from theme packs | Off by default, per-pack opt-in | Third-party CSS can restyle security indicators; the guard sheet protects the key ones, the opt-in covers the rest. |
| CSS on websites | Never | Out of scope by design; the Studio only styles Veilryn's interface. Veilryn dark mode handles site appearance. |
| Per-site colour scheme under fingerprinting protection | Not offered | Makes the user unique to that site; see stage 14. |
| Six complete built-in icon sets | One alternative set first | Each set is ~40 icons of design work; the pack format makes adding sets cheap later. |
| Online theme marketplace | Format only | Needs signing, hosting and moderation; local packs and the reserved `source` field come first. |
