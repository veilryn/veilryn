# Veilryn Customization Studio: plan and hand-off

The Customization Studio makes almost every part of Veilryn's own interface customizable (colours, CSS, sounds, wallpapers, motion,
tabs, toolbars, fonts, icons), with profiles and shareable theme packs. Websites are never affected.
This document is the plan, the architecture every stage must follow, and a self-contained brief for each stage so it can be
handed to another model.

Status: **stages 1–7 are done** (theme engine, palettes, the Studio page, custom colours, custom CSS, style profiles, wallpapers, interface sounds). Stages 8–15 are below, in order.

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
11. **Commits**: only when the owner asks, as `Veilryn <veilryn@users.noreply.github.com>` with UTC dates. Gecko changes go into the Windows tree `C:\mozilla-source\firefox-161.0.1` (branch `veilryn-161.0.1`) as a commit, exported with `git format-patch -1 --start-number <n> -o C:\Projects\Veilryn\patches`; afterwards check that the patch series reproduces the tree (apply all patches to `e467a71838` in a temporary index and compare `git write-tree` with `HEAD^{tree}`).

### Building and testing (Windows)
- Build: `C:\mozilla-source\mach-full.cmd build` from `C:\mozilla-source\firefox-161.0.1` (it runs `privacy/build.ps1` and the other component scripts). CSS-only changes: `mach-full.cmd build faster`.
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
- Corrected in stage 13: until then the guard kept the security indicators visible but not displayed, so `display: none !important` could take the site identity out of the address bar. The guard now displays them exactly when Firefox does; compared with and without a stylesheet in normal, editing, search-mode, persisted-search, extension, file, permission-prompt, private and popup windows.

### Stage 5: Style profiles — DONE (built on Haiku, which the plan does not assign to this stage)
Built: `privacy/modules/VeilrynStudioProfiles.sys.mjs` (allow-list, checks, list, switch, default), the Profiles category in about:studio (`studio/profiles.mjs`), 8 built-in profiles. Tests: `privacy/tests/studio-profiles.test.mjs`.
- A profile is `{format, schema: 1, id, name, created, prefs}`, where `prefs` holds exactly the six appearance settings: palette, custom colours, accent, compact, square tabs and font. The plan's other fields are left out (see below).
- Any other key is an error, not something skipped: privacy, security, network, extension and custom-CSS settings are all refused, tested in unit tests and in the browser (`network.proxy.type` in a saved profile was refused and changed nothing).
- Saved profiles live in `<profile>/veilryn-studio/profiles/<id>.json`; the list is `veilryn.studio.profile.list`, the one in use `…active`, the one applied at startup `…default` (applied before the sheet is built; skipped in Troubleshoot Mode).
- Operations: save current, use, duplicate, rename, delete (asks first), use at startup. Built-in profiles are read-only; they can be used and duplicated. Switching only writes preferences; nothing restarts; custom CSS is never switched on or off by a profile.
- Built-in profiles change colours and layout only. "Privacy Focused" does not touch privacy settings.
- Left out, with reasons: toolbar and sidebar layout (the plan asks to verify `CustomizableUI` in code first, and I have not); export and import (stage 12); profiles carrying custom CSS or user palettes (a profile must not turn on CSS, and user palettes are kept separate).
- Checked in a build: saving, using, duplicating, renaming and deleting from the page; a saved default applied after a restart; a hostile profile refused with nothing changed. Not checked: Linux and macOS. A hand-made profile that fails its checks stays in the list with no warning; only Use refuses it.
### Stage 6: wallpapers and backgrounds — DONE (Sonnet)
Built: `privacy/modules/VeilrynStudioBackgrounds.sys.mjs`, the Backgrounds category in about:studio (`studio/backgrounds.mjs`). Tests: `privacy/tests/studio-backgrounds.test.mjs`.
- Solid colours and gradients are the stage 3 slots; this stage adds images on a separate layer above them, and its own registered sheet, rebuilt only when `veilryn.studio.backgrounds` changes.
- Surfaces: new tab, Settings and about:studio, sidebar; one image everywhere or one per surface. Fit, position, overlay colour and strength everywhere; opacity, blur, brightness, contrast, saturation and movement (drift, zoom; off under reduced motion) on pages only.
- Eight built-in wallpapers are gradient constants in the module (no files). Uploads: PNG, JPEG, GIF or WebP by their bytes (SVG refused), at most 20 MB; the width and height are read from the header and anything over 80 megapixels (or unreadable) is refused before decoding; then scaled to at most 2560 px and re-encoded to WebP (drops metadata) up to 1.5 MB, at most 12, in `<profile>/veilryn-studio/wallpapers/`. Every load checks the bytes again; the sheet gets only `data:image/webp` the module built.
- Two sheets: the image data and the rules, so changing a filter doesn't resend the image.
- Checked in a build, through the page: choosing a built-in, uploading (hidden PNG text did not survive; SVG, disguised and oversized files refused), blur, movement and reduced motion, an uploaded image and a built-in each surviving a restart, and section reset. By calling the module: delete (it cleared the surfaces) and a planted bad file (never painted). Painted: new tab, home, Settings, about:studio, sidebar; a website stayed untouched. A near-cap 1.46 MB image painted; with a 567 KB image a web content process went from 37 to 38 MB.
- Not built: menu and popup backgrounds (see section 4). Wallpapers are not part of style profiles.
- Not checked: the file and delete dialogs, memory with an image at the cap, "paused when the tab isn't visible" (relies on Firefox not painting hidden tabs), whether Firefox's own new-tab wallpaper still shows when no Studio image is set, Linux and macOS.
- A wallpaper on the new tab or sidebar replaces a stage 3 gradient on the same element; with opacity below 100 the gradient does not show through.
- Limits: an upload is decoded in about:studio, which runs in the parent process. The sheet, like the colour sheet, is a global user sheet, so the image data is handed to content processes too; websites can't read it (it is scoped to Veilryn's own documents), but a compromised content process could. A planted file that fails its checks still appears in the image list; it never paints.

### Stage 7: interface sounds — DONE
Built: `privacy/modules/VeilrynStudioSounds.sys.mjs`, the Sounds category in about:studio (`studio/sounds.mjs`). Tests: `privacy/tests/studio-sounds.test.mjs`.
- Off by default (`veilryn.studio.sounds.enabled`); while off there are no listeners and no audio. Settings are one pref, `veilryn.studio.sounds`, parsed as untrusted.
- 15 events and 8 packs (including Silent), **synthesized in the module**: no sound files, no generator script. Switching tabs, page loading and button clicks are off even when sounds are on.
- Audio: Windows has no hidden window in Firefox 161, so each browser window gets its own `AudioContext` on its first sound, closed with the window and suspended 2 seconds after a sound ends.
- Listeners learn only that something happened: no address, title or file name is read. Tabs are watched only after session restore; the existing download list and imported bookmarks are silent. Rate limit: one sound at most every 80 ms, 8 a second.
- Own sounds: WAV, OGG, FLAC or MP3 by their bytes, at most 2 MB; decoded once in about:studio, refused over 4 s, stored as mono 16-bit WAV (metadata dropped, loud sounds scaled down), at most 20. Later loads use a strict WAV reader only. Files no event uses any more (after a reset) are deleted at the next upload or start.
- Loudness: the first version peaked near 0.2 and was reported as not working. Each pack now peaks at 0.55–0.7 before the volume slider (a test holds 0.5–0.8), most tones are longer, and a notice shows while the master switch is off. Overlapping sounds can add up past full scale, so each window mixes them through a soft limiter that leaves a single sound unchanged. At volume 60, Minimal and Retro measured 0.36–0.42 on the Windows audio session; the Windows asterisk sound measured 0.35 on its own.
- Checked, before the loudness change, by counting plays: every event except startup; silence while off (tabs, downloads, bookmarks), for the old download list, imported bookmarks, a background tab's loading, volume 0 and the silent pack; opening or closing the selected tab is not also a switch; 40 tabs at once played three times; audio suspends when idle and resumes; no window-close sound while quitting with three windows; leftover files are cleared. Checked on the build before the last three fixes: preview, upload, too long and non-audio refused, restore deletes the file; settings and an own sound survive a restart; section reset.
- Left out: the shutdown sound, hover sounds and "silent while muted" (section 4). Sound sets other than the packs, and pack export, come with stage 12. Sounds are not part of style profiles.
- Not checked: how the sounds sound (nobody has listened), the other five packs on a device, the startup sound as a real event, silence during a real session restore, the file dialog, Linux and macOS.
- Limits: an upload is decoded in about:studio (parent process), and a very low-bitrate 2 MB file can use a few hundred MB while decoding before the length check refuses it.

### Stage 8: keyboard sounds (Opus) — DONE
Built: a section of `privacy/modules/VeilrynStudioSounds.sys.mjs` (it shares the audio, the store for own sounds and the overlap limiter), the Keyboard category in about:studio (`studio/sounds.mjs`). Tests: `privacy/tests/studio-sounds.test.mjs`.
- Off by default (`veilryn.studio.keyboard.enabled`), separate from interface sounds; while off no document has a key listener. Settings are one pref, `veilryn.studio.keyboard`, parsed as untrusted: pack, volume, pitch (80–120), variation, which keys sound (every key; Space, Enter and Backspace; Enter only), and an own sound per kind of key.
- Listened to: each browser window's document and about:studio's (the page registers itself). `keyClass()` is the gate, an allowlist checked before the key is read: trusted event; target's `ownerDocument` is exactly the document listened to; an HTML `textarea`, or an `input` whose type at that moment is text, search or url (not email, which can be a user name); not read-only, disabled or in a dialog; no autocomplete, name or id like password, one-time-code, otp, cc- or card; not composing (IME) and no Ctrl, Alt or Meta. Only then is the key reduced to other, space, enter or backspace; anything else (arrows, Tab, function and dead keys) is silent.
- Measured in the build: typing in a page that runs in the parent process (about:studio, and so Settings) also reaches the browser window's listener, with the page's input as target. The same-document check is what keeps such pages silent and stops about:studio playing twice.
- The key is not kept, logged or counted. Variation is random, not from the key. Tests are told only "key", the same for every key.
- Five packs (Mechanical, Membrane, Retro, Typewriter, Digital), synthesized like stage 7; each pack's loudest key peaks near 0.65 (a test holds 0.5–0.8). Rate limit of its own: a sound at most every 25 ms, a held key every 60 ms.
- Own sounds share stage 7's folder and limit of 20; the clean-up keeps any file either setting uses (tested, and checked in the build).
- Checked in the final build, counted through the played notification: the URL bar plays for letters, space, Backspace and Enter, and in a new window; about:studio's Try it here plays; a web page's text field with keys sent through the parent, as a real keyboard's are (the page got the text, the window saw only the `<browser>`), a web page's email and password fields, Settings' search box, a revealed password field, the Studio's password field, a field switched to email, and everything with the switch off stay silent; interface sounds on or off change nothing; switching off removes every listener. Stage 7's event test passes unchanged on the same build, as does an event with an own sound. Typing peaked at 0.27 on the Windows audio session at the defaults (interface sounds: 0.36).
- AltGr is Ctrl+Alt on Windows, so characters typed with it are silent. Other built-in pages (Settings) and the sidebar are silent: they are other documents.
- Not checked: how the packs sound, a real keyboard (all typing was Marionette's, which is trusted), IME composition and held keys in the browser (unit tests only), the file dialog, Linux and macOS.

### Stage 9: animations and effects — DONE (Sonnet)
Built: veilryn-chrome.css section 8b and veilryn-content.css section 12 (presets), `motionRules()` in VeilrynStudio.sys.mjs (custom values and effects), the Animations category in about:studio (`studio/motion.mjs`). Tests: `privacy/tests/studio-motion.test.mjs`.
- `veilryn.studio.motion`: default, none, minimal, smooth, fast, fluid, futuristic, custom. Default declares nothing. None is the off switch; there is no second pref.
- A preset sets one length factor (`--veil-motion-scale`), sometimes an easing and a menu travel, and retimes Firefox 161's own tokens for menus and panels, app-menu sub-views, the sidebar and tab open/close; also `--veil-transition`, the Settings entrance and hover motion, and the Studio's category rail. None also stops the Settings background drift. No new layout animation: tabs keep Firefox's width transition, retimed.
- Nothing in Firefox's chrome goes below 1ms, because tab close and the sub-views wait for a transition to end.
- Custom: length 0–300%, easing (standard, smooth, spring), menu travel 0–16px, in `veilryn.studio.motion.custom`; effects (active tab glow, menu shadow, hover brightness, 0 = off) in `veilryn.studio.effects`. Both parsed as untrusted and written out only as clamped numbers or constant text.
- `prefers-reduced-motion` wins over every preset and custom: none of it applies then. Effects are paint and stay. The menu shadow applies only where Firefox draws shadows in CSS (not macOS, not Linux without compositing), and its control is hidden elsewhere.
- Checked in the build: for every preset and both custom lengths, a real tab's transition, the app menu's, and the time to close a tab, open the menu, slide a sub-view and back; the sidebar's view transition (230/190ms default, 1ms None, 690/570ms at 300%); Settings under default, None, Fast and custom; reduced motion over custom 300% (test profile); effect values on the real tab, panel and button; a web page sees no motion variables. One popup-hide timed out once under None in the first run, cause not recorded; clicking a sub-view's back and closing the menu in the same step then succeeded 20/20 under None, 10/10 under custom length 0 and 10/10 under default, and plain open and close under None another 32 times. The reduced-motion notice shows when it should.
- Left out: blur and panel opacity (Windows needs the Mica popup material, which Veilryn's opaque panels don't use), notification bar motion, motion in style profiles.
- Not checked: how any of it looks by eye, vertical tabs, Linux and macOS.

### Stage 9b: a style for each moment — DONE (Sonnet)
Intent: the user decides how lively the whole browser is, moment by moment. Non-goals: building animations from scratch. Anti-goals: anything on a website, or anything a page could detect.
Approaches: (1) a list of styles per event with length and strength, plus themed sets — **chosen**; (2) that plus an editor for start and end position, size, rotation, blur and easing — more expressive, much more to build, easy to make broken results; can be added later on top of 1.
- Events: tab opens, tab closes, switching tabs, toolbar menus and panels open, right-click and menu-bar menus open, address bar list opens, sidebar opens, notification bar appears, button hover, button press, page loading, new tab page appears.
- Styles: Default, Fade, Pop, Slide, Drop, Flip, Spin, Bounce, Warp, Glitch. Page loading (repeating): Default, Pulse, Blink, Glow, Rainbow. Each event: length and strength.
- Themed sets fill every event at once: Calm, Playful, Cyber, Warp; "Default" clears them.
- Preview: a sample tile beside each row plays that row's style.
Built: `privacy/modules/VeilrynStudioAnimations.sys.mjs`, "A style for each moment" in about:studio's Animations category. Tests: `privacy/tests/studio-animations.test.mjs`.
- How: one pref, `veilryn.studio.animations`, parsed as untrusted (known moments and styles, clamped length 50–2000 ms and strength). The keyframes are built from constant text and those numbers, and the engine puts them in its sheet (changed from the design's static keyframes: one table now drives both the browser and the sample tiles, instead of some 120 hand-written rules). Only transform, opacity and filter. Browser windows only, plus the new tab page's body for that moment.
- Stage 9's preset still scales lengths; None switches the moments off; all of it sits under `prefers-reduced-motion: no-preference`.
- Right-click and menu-bar menus: while that moment has a style, each browser window marks an open menu `veil-open`, so the animation replays each time. A website's `<select>` list (a menu in the window, holding the page's options) is never marked: checked with 2000 options.
- A closing tab is kept visible while its width shrinks over the style's length, at most 1.5 s (Firefox gives up after 3 s).
- Not possible: closing menus and panels (gone 1–7 ms after being closed).
- Checked in the build: every moment showed its animation on the real element (the new tab and home pages with a 6 s one); the app menu's opacity and size rise steadily through Firefox's own open transition; menus and the address bar list again on reopening; a tab closed at 2000 ms and 300% was removed after 1.5 s; nothing under None, reduced motion or all-Default, and the menu mark goes away; a web page imitating a tab got no animation, and naming the keyframes there did nothing; sets, choices, sample tiles and control names in about:studio.
- Limits: releasing a button replays its hover style; changing a setting replays the styles of things already on screen; a tab not yet faded in matches the closing rule for a frame at no width.
- Not checked: how any style looks by eye, real mouse hover and press (forced pseudo-classes), menu-bar menus and submenus, dragging tabs with a style set, vertical tabs, Linux and macOS.

### Stage 10: tabs, toolbar, sidebar and panels — DONE (Sonnet)

#### 10a: websites in the sidebar and button placement — DONE
Built: `privacy/modules/VeilrynStudioSidebar.sys.mjs`, `studio/webpanel.{html,css,mjs}`, the Sidebar category in about:studio (`studio/sidebar.mjs`). Tests: `privacy/tests/studio-sidebar.test.mjs`. No Gecko patch.
- Up to 20 websites (`veilryn.studio.webpanels`, https only, no user name or password; parsed as untrusted), added from the sidebar's "Add website" button or about:studio. Icon: the name's first letter; no favicon is fetched.
- A panel is Veilryn's page holding a remote content `<browser>`; the website never loads in the sidebar's chrome browser. All panels share userContextId 0x7ffffff1, never registered with the container service (user's choice: sign-ins kept apart from tabs). History is not recorded.
- Camera, microphone and screen requests from the panels' container are refused (`refuseCapture` wraps `WebRTCParent`; if it can't, no panel is registered): Firefox saves permissions without the container, and before the guard a camera allowed for a site in a tab started in its panel with no indicator. `alert`, `confirm` and `prompt` are switched off in panels; they had nowhere to appear and froze the page.
- Buttons: drag in the launcher, or Up, Down and top/bottom group in about:studio; sidebar left or right (`sidebar.position_start`). Order is `veilryn.studio.sidebar`. With vertical tabs the bottom group is only last in the list.
- Checked in the build: remote and process-switching browser in the panel container; cookies apart from a tab on the same site both ways; same user agent as tabs; private window panels are private and see nothing; without a saved permission geolocation is refused and a notification request shows no prompt; camera and microphone are refused even with a saved allow; select and date popups open next to their fields on both sides; the panel fills the space under its toolbar; a sign-in style `window.open` opens a popup window in the panel's container and its `postMessage` reaches the panel; typing in a panel makes no typing sound; after a restart the panel's cookie and localStorage are gone; uBlock Origin blocks panel requests (with tracking protection off, blocked with uBlock on and loaded with it off); forged prefs refused; order, pins and websites survive a restart and appear in new windows; "Open in tab" opens a normal tab.
- Known: a location (or other non-capture) permission saved for a site in tabs also applies to its panel, unless `permissions.isolateBy.userContext` is turned on (not done: it also separates the user's own containers); a tab or window a panel opens keeps the panel's container and looks like any other; no page tooltips; a panel shows its site the exact sidebar size; "Add website" in the sidebar is hard-coded English; panels have no right-click menu and no permission prompts; an open panel is not reopened after a restart; a panel is unloaded when another one or nothing is shown.
- Not checked: `beforeunload`, screen sharing, downloads from a panel, a real mouse drag (events were synthesized), Tor mode (panels use the profile's proxy like any content, not measured), vertical tabs, Linux and macOS.

#### 10b: size and shape — DONE
Built: `privacy/modules/VeilrynStudioLayout.sys.mjs`, "Size and shape" and a Vertical tabs switch under Tabs and density, the Toolbar and menus category (`studio/layout.mjs`). Tests: `privacy/tests/studio-layout.test.mjs`.
- `veilryn.studio.tabs` and `veilryn.studio.chrome`, parsed as untrusted; every setting is unset by default and then writes nothing. Mostly the existing --veil-* tokens; browser windows only.
- Tabs: height, smallest and largest width, spacing, text and icon size, corner cut; layout horizontal, minimal or icons only; close button as usual, always, on hover or never; marker line below, side, glow or none; separators; vertical tabs. These (but not text and icon size) are for horizontal tabs.
- Toolbar and menus: corner roundness, toolbar icon size, space and gap, plain, outlined or filled buttons, address bar height, roundness and focus look (a focus ring always stays), sidebar button size, menu roundness and padding; buttons that open Firefox's Customize toolbar and sidebar tool chooser.
- Checked in the build: each setting changed the computed size or style of the real element (hover close with a forced hover; "always" with 22 narrow tabs); icons only gives a page without an icon a default one and its tab still closes (128 ms); pinned tabs keep their width; vertical tabs switch on and off; the Studio rows, unset and Default; Customize toolbar opens.
- All tab features keep working: with a layout set, a collapsed group stays collapsed (its tabs are excluded from the width, spacing and separator rules), tabs selected with the active one take a dimmed form of the chosen marker, a container tab keeps its colour line under icons only and every marker, pinned tabs keep their width, and a drag session starts (synthesized; dropping and reordering by mouse not checked).
- With vertical tabs the sidebar buttons follow the tab height; the sidebar button size row is hidden then. The app menu button, which sits in the tab strip, is left out of the toolbar icon size.
- Looked at in the window: 22 px icon tabs with a 44 px address bar and 24 px icons, and 48 px tabs with the glow marker; window buttons unaffected. Popups are not in these screenshots, so menu padding was only measured.
- Found: the sidebar button size token in veilryn-chrome.css never reached the launcher (Firefox sets it inside its shadow tree), so compact mode doesn't shrink those buttons either; the new setting uses the variable that does.
- Left out: menu background opacity (needs the Windows material stage 9 left out), menu border width (unreachable from this sheet), separate pinned tab styling, sidebar width (already draggable), a toolbar height setting (it follows icon size and spacing), these settings in style profiles.
- Not checked: how it looks by eye beyond those two, a real mouse drag, Linux and macOS.

#### 10c: centred sidebar and widgets — DONE
Built: the rail styling and `WIDGETS` in VeilrynStudioSidebar.sys.mjs, `studio/widget.{html,mjs}`.
- With horizontal tabs the launcher's buttons sit in the middle of the rail, with a line between Firefox's tools, the user's websites (and "+") and widgets; Customize stays at the bottom. Dragging still moves any button anywhere; lines follow wherever the kind changes. With vertical tabs nothing is centred. When the buttons don't fit, the list scrolls with no scrollbar (before that, 10 of 19 were cut off with no way to reach them).
- A Customization Studio button (paintbrush) is added by default beside the sidebar settings gear and opens the Studio in a tab (switching to it if open); Firefox's Customize sidebar panel has a button for it too. It can be unticked or dragged like the others.
- Six widgets, none added by default (`veilryn.studio.widgets`), ticked on the "+" page or in about:studio, each with its own button and panel: Shield (the privacy panel's protection list for the current tab), Security level, Quick style (palette, style profile, animation set), Sounds, Cleanup (opens Firefox's clear-data dialog or the privacy panel; both ask first), Updates (version; checks only when pressed).
- Widget pages are privileged chrome pages calling the same functions Veilryn's own panel and pages use; they load nothing from the web.
- Checked in the build: equal space above and below the buttons, a new website lands before "+"; ticking widgets on the "+" page keeps it open (it closed before that fix); Shield's eight rows match the privacy panel's for the same tab, with the consent add-on off and on (`VeilrynPrivacy.siteProtections`; before it, Canvas protection read Off wrongly), and it follows the tab and works in a private window; widget names are Fluent strings; a short window reaches all 20 buttons by scrolling; security level switches and back; style choices write their settings; sounds switches and volume; the clear-data dialog and privacy panel open; the update check answers; Remove widget; no console errors from these pages.
- Not checked: how it looks by eye beyond the screenshots, widgets in Tor mode, expanded and expand-on-hover launcher, mouse-wheel scrolling by hand, Linux and macOS.

### Stage 11: typography and icons — DONE (Sonnet; icon validation reviewed by the Opus advisor)
Built: `privacy/modules/VeilrynStudioFonts.sys.mjs`, `VeilrynStudioIcons.sys.mjs`, `studio/type.mjs` under Typography. Tests: `privacy/tests/studio-type.test.mjs`.
- Fonts (`veilryn.studio.fonts`, unset by default): whole interface, tabs, address bar, menus and panels, Settings and the Studio, fixed width; family, weight and spacing, size for address bar, menus and Settings, line height for Settings. A family is safe by its characters (quoted into the sheet), not by being installed; the installed list only fills the picker (changed from the plan: the engine builds its sheet at startup, before a font list could be read). Browser windows, dialogs and Veilryn's pages; not error pages (websites can frame them), developer tools or websites. A chosen font works with the Veilryn font switch off.
- Icons (`veilryn.studio.icons`): styles Veilryn and Line; an own SVG per button for back, forward, reload, stop, home, new tab, sidebar, bookmarks menu, downloads, extensions and the app menu. The review found a transform pattern that backtracked without end on a crafted value (it froze Node); it is now unambiguous and capped, with a timing test. A file is rebuilt from allowed elements, attributes and values, at import and at every load; style="" paint becomes attributes. Anything with a DOCTYPE, entity or stylesheet instruction, over 64 KB, or with nothing drawable is refused. Stored in `<profile>/veilryn-studio/icons/`, applied as data: images in a sheet of its own, in browser windows only, and not in Windows high contrast, where Firefox's icons follow the system colours.
- Gecko gives context paint only to Firefox's own images, so context-fill and currentColor are written in as the palette's icon colour. Disabled buttons still dim; a separate hover colour is not applied to these icons.
- Checked in the build: 22 hostile and ordinary files through the real parser (scripts, handlers, foreignObject, images, javascript: links, animate/set, stylesheet imports, outside url(), entity and use bombs, oversize, non-SVG): refused or stripped, with no network request; an Inkscape export keeps its colour; every listed button takes the Line icons (the downloads button through its indicator; while a download runs Firefox shows its progress glyph instead) and drops them on reset; colours follow the palette; the faces actually used in tabs, address bar, Settings, the Studio, add-ons and private browsing pages; menu fonts by computed style; caption buttons and websites unchanged.
- Limits: font names containing other than letters, digits, spaces and - _ . are not offered.
- Left out: icon pack archives and sharing (stages 12 and 13), the other named icon styles (section 4), fonts and icons in style profiles.
- Not checked: the face used on the new tab page (it showed no text in the test profile), right-to-left, a real reload with the Line stop icon by eye, Linux and macOS.

### Stage 12: import and export — DONE (Sonnet; reader reviewed by the Opus advisor)
Built: `privacy/modules/VeilrynStudioArchive.sys.mjs`, the Import and export category in about:studio (`studio/transfer.mjs`); `toWallpaper` and `toSound` are now the one path for uploads and imports. Tests: `privacy/tests/studio-archive.test.mjs`.
- A `.veilryn` file is a zip: `manifest.json` {format, schema, kind, name, veilrynMin, created} and fixed entries per part: `palette.json`, `profile.json`, `look.json`, `css.json` + `css/<n>.css`, `sounds.json` + `sounds/<slot>.wav`, `wallpapers.json` + `wallpapers/<n>.webp`, `icons.json` + `icons/<button>.svg`. Kinds: style-profile, palette, css, sounds, wallpapers, icons, and theme (the look, CSS, sounds, wallpapers and icons, each part a checkbox). The theme kind here is only the bundle: stage 13 adds its metadata, preview, third-party warning and CSS opt-in.
- The review found that opening the archive inflated every entry in full to check CRCs before any limit was looked at (a small file of zeros could stall the browser); that check is gone and limits come first. Also fixed there: wallpapers exported only if in use; entries all carry one fixed time (1980-01-02 00:00 on the exporter's own clock) and the manifest date has no time, so a shared file doesn't tell the exporter's time zone (checked on this machine's zone and one set by the TZ variable; other zones set that way gave odd times because only part of Firefox honours that variable, so a real second zone is not checked). Never extracted: entries are read into memory, each under its own limit (the zip's stated size is only a claim), and names only pick a slot. Refused outright: `..`, absolute or drive paths, backslashes, control characters, duplicates differing in case, `.js .mjs .html .xhtml` and other program types, more than 500 entries or 50 MB. Unknown entries are refused for schema 1 and skipped and listed for a newer schema; a newer schema's extra profile settings are left out and listed.
- Two steps: inspect() checks and decodes every part into memory and lists what would change (add or replace, by name); the page shows it and nothing is written until Import is pressed. Pictures and sounds are decoded and re-made exactly as uploads are; icons are rebuilt; CSS must pass the validator; profile and look settings go through their own parsers. Files are written before the settings that point at them. A sound or icon the user has but the file doesn't carry is listed as removed (importing sounds or icons replaces the whole set). A stylesheet already present with the same name and text is skipped. Names from a file are shown as text only (a name written as HTML renders as plain text).
- Imported CSS arrives switched off; the sound switches (interface and typing) are never changed; sidebar websites, widgets, button order and privacy settings are never exported.
- Checked in the build: all seven kinds exported and imported into a fresh profile, the settings and file lists match (wallpapers by count; re-encoding changes their bytes); importing a theme into the profile it came from names every replaced item (CSS is added, a second copy, not replaced: repeating the import skips it); 30 hostile files, including ten 1 GB entries of zeros in a 9 MB file (refused in milliseconds) (path tricks, case duplicates, 501 entries, a 60 MB zero-filled entry, `.js` and `.html` entries, missing, wrong and unknown manifests, a newer schema, SVG and HTML in `.webp`, a WebP claiming 30000 × 30000, a forged WAV, a script in an icon, bad CSS, a setting outside the profile allow-list, an injected palette, truncated and non-zip files): each refused or reduced to its safe parts, with no setting or file changed and no network request.
- Left out: a catalogue or "Discover" page and signing (stage 13), merging rather than replacing a look.
- Not checked: the file dialogs by hand, very large real wallpaper sets, Linux and macOS.

### Stage 13: theme packs — DONE (Opus)
Built on stage 12: a theme pack is a `.veilryn` file of the theme kind (format schema 2), and installing it is importing it. `VeilrynStudioArchive.sys.mjs` (packInfo, PACK_PREFS, install, the installed list), the Themes category in about:studio (`studio/transfer.mjs`), `toPreview` in `studio/backgrounds.mjs`. Tests: `privacy/tests/studio-archive.test.mjs`.
- What a pack says about itself: author, version, description, licence, a Veilryn version range and an optional https `source` (kept for a future catalogue; never fetched or shown as a link). Cleaned of control and direction characters, capped, and shown only as text, each in its own element; never through Fluent. A `preview.webp` (theme kind only) is decoded and re-made at most 800 px like a wallpaper, or the pack is refused.
- Install screen: the warning that the pack is made by someone else, whatever it calls itself; its details and preview; a newer or older Veilryn notice (outside its range it is still allowed: appearance only); every change it makes; and, if it has CSS, an unticked "Allow this pack's custom CSS" (reset for every file). Ticking it asks the same question as switching Custom CSS on (when it is off); then the stylesheets and Custom CSS are switched on, with any of the user's own stylesheets that are on. Unticked, they arrive off.
- PACK_PREFS is the allow-list: every setting an import may write (the look, palettes, sounds, wallpapers, icons, the CSS and profile lists, the themes list, and Custom CSS on only when the user ticks it). One guarded function does every write and refuses anything else; a test holds that there is no other. A pack never ships code: program and page entries refuse it (stage 12).
- Installed packs: a copy in `<profile>/veilryn-studio/themes/` and its re-made preview; the list (`veilryn.studio.themes`) is cleaned on every read. Applying again checks the copy in full and replaces the pack's own stylesheets and pictures instead of adding more, and the review says so (an edited stylesheet's changes are lost). Remove deletes the copy, preview, stylesheets and the pack's pictures no wallpaper setting shows; the look stays. At most 20 packs and 200 MB. Discover lists Veilryn's eight profiles as colour swatches (no files, no network) apart from the installed packs.
- Found and fixed: a pack's CSS with `#identity-box { display: none !important }` hid the site identity, because the guard sheet (stage 4) kept these indicators visible but not displayed. The guard now displays the security indicators exactly when Firefox 161 does (identity-block.css under Veilryn's settings); measured with a harmless and a hostile stylesheet against none in nine address bar states (stage 4's section lists them): the harmless one changed nothing, the hostile one hid nothing Firefox shows. Search mode was set through its attribute, not the real search UI. Pictures in another realm's bytes were written as JSON (preview), fixed.
- Checked in the build: export with author, version, licence, description and a preview made from a PNG carrying a location text (gone after re-making); install into a fresh profile: no setting outside PACK_PREFS changed, add-ons, permissions and certificates (171) unchanged; the CSS box resets between files; with CSS allowed the pack's CSS applies while the identity box and address bar stay; applying again keeps one stylesheet and one picture; disguised previews (SVG, HTML, a claimed 40000 × 40000) and a preview in a palette file refused; a pack with a `.js` entry refused, and refused again when planted in place of an installed copy; a spoofing pack's markup shown as text, no request made; a pack trying to set proxy, fingerprinting and home page settings changed none of them; remove; a built-in applied; stage 12's hostile set unchanged (a file of schema 2 with an unknown entry is now refused, as schema 2 is current).
- Left out: a style profile inside a pack (the look carries the same settings), an online catalogue and signed manifests (design note), merging a pack with the current look.
- Limits: the guard keeps the indicators displayed and visible, but CSS can still cover, move or shrink them (stage 4's note). The copy of an installed pack is taken after its check; whatever it holds, it is checked again before it is ever applied.
- Not checked: the file dialogs by hand, very large packs, a second real time zone for exports, Linux and macOS.

### Stage 14: per-site appearance — DONE (Sonnet; privacy review by the Opus advisor, which found three problems, fixed below)
- A separate **Websites** page (category 15), opened with a notice that it is about how sites are shown, not Veilryn's own look. `studio/websites.mjs` only lists and clears choices; it styles nothing and sends nothing.
- **Zoom:** switches for "remember zoom for each site" (`browser.zoom.siteSpecific`) and "zoom text only" (the opposite of `browser.zoom.full`), and a list of sites with a saved zoom from Firefox's content preferences (`browser.content.full-zoom`), each with Forget, plus Forget all (asks first; the default zoom of Settings lives under the same name, so it is read first and put back). Private windows never write to that store, so they are never listed.
- **Dark mode:** lists the hosts in `veilryn.darkmode.enabledFor` / `disabledFor` (the add-on's own per-site choice, also set from the privacy panel) with Forget. Switching a site on or off stays in the panel; the add-on already reacts to the pref change.
- Lists are untrusted: every host must match a short host pattern, zoom must be a number between 0 and 10, at most 500 entries; anything else is dropped and shown nowhere. Forgetting a dark mode site removes only that host from the stored list, so entries the page does not show (past 500, odd ones) are kept, and a list that does not parse is left alone. Names are set with `textContent`, buttons are named for the site (`aria-label`).
- Plan change: the plan said fingerprinting protection disables site-specific zoom and hides per-site dark mode. Tested in Firefox 161 with fingerprinting protection on (the default): `FullZoom.enlarge()` saved a zoom for the site and a second tab opened at that zoom. RFP only switches off site-specific zoom for image pages (`RFPTarget::SiteSpecificZoom`). The page therefore never claims zoom is disabled; it says a site can notice its own zoom.
- Not built: per-site custom CSS (would let CSS touch websites), a colour-scheme override per site (would make the user stand out).

### Stage 15: advanced customization — PARTLY DONE (Sonnet)
Built (Automation page, category 16):
- **Theme schedule** (`VeilrynStudioSchedule.sys.mjs`, pref `veilryn.studio.schedule`, not in the pack allow-list, so a pack cannot set it): never / with the system's light or dark setting (the `-moz-system-dark-theme` media feature, read in the parent: `chromeColorSchemeIsDark` is no use, Veilryn's dark toolbar theme makes it always true; with the OS forced light the feature turned false while the toolbar theme stayed dark) / at set times (night may cross midnight). It calls the Profiles page's own switch, checked once a minute and when the system look changes; a profile is switched only when the wanted one changes, so a profile picked by hand is not undone. Nothing here reaches a website. It starts after the default profile, so a scheduled profile wins at startup (tested across a restart). Every switch replaces colour overrides not saved in a profile, including an accent taken from a wallpaper; the page says so. Tested: night, day, system mode, a hostile saved value, no flip-flop after a switch. Not tested: the bookmarks bar's hover and focus reveal, or opening a bookmark folder from the hidden bar.
- **Accent from a wallpaper**: a 48 px sample of an uploaded wallpaper, the most colourful hue moved lighter or darker until it reads (4.5:1) on the background, shown as a swatch; only "Use this accent" writes it (accent, accent-strong, focus colour overrides).
- **Hide the bookmarks bar until needed** (`veilryn.studio.focus.bookmarks`). Only that bar: the address bar and its security indicators are never collapsed (checked: the site identity stays displayed).
Not built, and why:
- Hiding the tab strip or address bar until hover: the tab strip holds the window buttons and drag area, and hiding the address bar would hide the site identity (stage 4's rule).
- Custom scrollbar width, extra styling of context menus, downloads, bookmarks, notifications, the privacy dashboard and update bar (colours for menus, notifications and scrollbars are already in Colours), notification position, start-up first-paint colour (Firefox's rules for it were not checked).

### Final verification (Opus) — DONE
Results in `docs/customization-studio-verification.md`: nothing reaches websites (identical page styles and fingerprint with every feature on), protections unchanged, typing sounds silent on sites. Three fixes were made during it: CSS brace balance, schedule edits keeping colours, newest wallpaper accent only.
- Build; `node --test privacy/tests/`; Marionette checks of each stage's acceptance list; persistence across restart; import/export round trips; malformed CSS and invalid packs rejected with clear errors; custom CSS and tokens absent from web pages (`getComputedStyle(document.documentElement).getPropertyValue("--veil-accent")` is empty on a website); keyboard sounds silent in web and password fields; uBlock Origin, NoScript, tracking protection, RFP, letterboxing and Tor mode unchanged (run the existing checks from earlier releases).

---

## 4. Not implemented, and why

| Requested | Decision | Reason / safest alternative |
|---|---|---|
| Shutdown sound | Not built | Windows are torn down while Veilryn quits, so it would be cut off; delaying quit for a sound is not worth it. |
| Hover sounds | Not built | Constant noise for little value. Toolbar button clicks are offered. |
| Silence while muted | Not built | There is no browser-wide mute signal for the interface's own audio; the system volume applies. |
| Menu and popup backgrounds | Not built | A user stylesheet cannot reach a panel's inner part (tried in a build), and the one panel variable is also used as a plain colour, so an image there would break text colours. Menus follow the colour slots. |
| Video backgrounds | Not built | A video decoder running behind the browser UI costs power and memory on every new tab; animated CSS gradients give motion at almost no cost. |
| Eyedropper on Windows/Linux | OS picker only | A screen-wide eyedropper needs screen capture; macOS's colour picker has one built in. |
| Unrestricted CSS from theme packs | Off by default, per-pack opt-in | Third-party CSS can restyle security indicators; the guard sheet protects the key ones, the opt-in covers the rest. |
| CSS on websites | Never | Out of scope by design; the Studio only styles Veilryn's interface. Veilryn dark mode handles site appearance. |
| Per-site colour scheme under fingerprinting protection | Not offered | Makes the user unique to that site; see stage 14. |
| Six complete built-in icon sets | One alternative set first | Each set is ~40 icons of design work; the pack format makes adding sets cheap later. |
| Online theme marketplace | Format only | Needs signing, hosting and moderation; local packs and the reserved `source` field come first. |
