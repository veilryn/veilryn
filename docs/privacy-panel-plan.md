# Veilryn Privacy Panel — Stage 1 architecture audit and integration plan

Status: plan approved with decisions recorded in section 3.

| Stage | Status |
|---|---|
| 1 Audit and plan | Done (this document) |
| 2 Panel shell | Done: panel button (now at the end of the address bar, after a divider, like Brave's shield), Design 3 layout, two-column permissions view. Reads real state (site, uBO install state, every site permission and its current value). Code: `privacy/`, Firefox patch 0004 |
| 3a Privacy Dashboard / uBO | Done: Rust `privacy-core` (stats, presets, shortcuts; `privacy/core`, run as JS via wasm2js), real uBO badge count and Firefox content-blocking counts kept separate, Basic/Balanced/Strict/Custom presets written to `policies.json` (Strict asks first; uBO applies them after two restarts), Picker/Zapper/Logger/Advanced through uBO's own commands, shortcut editor with conflict checks. Tested in real windows: picker launches, Strict confirm writes the right lists, shortcut conflicts are named |
| 3b Dark mode | Done: Rust `darkmode.rs` (Dark Reader's `enabledFor`/`disabledFor` model; manual choices win over Automatic Dark Mode, which follows the Windows scheme via `-moz-system-dark-theme`). The add-on asks through a read-only experiment API (`darkmode/extension/experiments`, privileged built-in add-ons only) and every open tab updates live. Gear opens brightness/contrast/sepia/grayscale sliders (clamped in Rust) |
| 3c Site permissions | Done: three-state choices written with `SitePermissions.setForPrincipal` (choosing the default removes the override); Custom Permissions off saves the site's choices (Rust `permissions.rs`, pref `veilryn.permissions.saved`) and removes them, on puts them back; policy-set permissions are read-only; Reset per site |
| 3d Clear Tracking Parameters | Done: Rust port of ClearURLs' query cleaning (`urlclean.rs`, LGPL-3.0, catalog pinned in `privacy/core/data`, every pattern compiles with `regex-lite`). Top-level GET page loads only, via `http-on-modify-request` + `redirectTo`. Not ported, by the safe-cleaning rule: `rawRules` (path), fragments, `redirections`, `completeProvider`. Safety layer: local hosts, auth/payment/signature/download parameters and auth/payment paths leave the URL whole. The panel names what was removed with a one-time Restore. Firefox's own query stripping stays on; Restore only covers what Veilryn removed |
| Footer Reset site | Done: asks first, then removes the site's permission choices and its dark mode choice |
| UI | Menu keeps its scroll position on every redraw; scrollbars hidden (wheel/keys scroll) |

Sources audited (all local):

| Area | Source | Version |
|---|---|---|
| Browser | `C:\mozilla-source\firefox-160.0.1` + Veilryn patches 0001-0003 | Firefox 160.0.1 |
| uBlock Origin | installed XPI (from AMO via `policies.json`), unpacked | 1.77.0 |
| Dark mode | `darkmode/` (Rust/WASM, ported from Dark Reader) + Dark Reader source | DR commit 1467e99 |

---

## 1. Findings

### 1.1 uBlock Origin (unmodified, as currently installed)

| Need | What uBO actually supports | Verdict |
|---|---|---|
| Element Picker / Zapper / Request Logger / Dashboard | Manifest `commands`: `launch-element-picker`, `launch-element-zapper`, `launch-logger`, `open-dashboard` (also `relax-blocking-mode`, `toggle-cosmetic-filtering`, `toggle-javascript`). Handled in `js/commands.js` with uBO's real picker/zapper/logger code. | **Supported.** Firefox delivers a command through `extension.shortcuts.onCommand(name)` (ExtensionShortcuts.sys.mjs, the same path a key press takes; it also grants activeTab). Privileged code reaches it via `WebExtensionPolicy.getByID(id).extension`. |
| Blocked-request count for the current tab | uBO writes its per-tab count into its toolbar badge (default setting "show number of blocked requests"). | **Supported, read-only.** `browserActionFor(extension).action.getProperty(tab, "badgeText")` (ext-browserAction.js). Shown as "uBO reports N"; shown as unavailable when the badge is off. Never estimated. |
| Keyboard shortcuts for uBO actions | `ExtensionShortcuts.updateCommand/resetCommand` (persisted in ExtensionSettingsStore, same as about:addons); validation via `ShortcutUtils.validate` and `ShortcutUtils.isSystem`; other add-ons' shortcuts via `ExtensionShortcutKeyMap`. | **Supported.** |
| Presets (filter-list selection) | Only via admin settings (`storage.managed`): `toOverwrite.filterLists`, `userSettings`, `trustedSiteDirectives` (`js/storage.js` `restoreAdminSettings`). Firefox serves managed storage from enterprise policy `3rdparty` or a native-manifest file, read once per extension start; uBO additionally **caches** it ("changes to admin settings will require an extra extension restart"). `toOverwrite` is reapplied at every uBO start (locks the selection). | **Startup-only.** A preset change would take effect after uBO restarts twice. Custom = no `toOverwrite`. |
| Toggle uBO for the current site | Only through uBO's own privileged pages (popup/dashboard messaging in `js/messaging.js`; no `onMessageExternal`, no command). | **Not available externally.** |
| uBO's own statistics beyond the badge | Same: only uBO's pages can ask. | **Not available externally.** |

Stock filter lists (from `assets/assets.json`), default-on marked ●:
`ublock-filters●, ublock-badware●, ublock-privacy●, ublock-unbreak●, ublock-quick-fixes●, easylist●, easyprivacy●, urlhaus-1●, plowe-0●`;
privacy extras: `adguard-spyware-url` (URL Tracking Protection), `block-lan`;
annoyances: `ublock-cookies-easylist`, `ublock-annoyances`, `easylist-*`, `fanboy-*`, `adguard-*`; malware: `curben-phishing`.

### 1.2 Firefox site permissions

Correct interface: `SitePermissions.sys.mjs` (browser/modules), backed by
`Services.perms` (the real website permission manager), **not**
`browser.permissions` (WebExtensions). API: `listPermissions`,
`getAvailableStates(id)`, `getDefault(id)`, `getForPrincipal`,
`setForPrincipal`, `removeFromPrincipal`, `getAllByPrincipal`,
`isSupportedPrincipal`. Scopes: persistent / session / temporary / policy.

Permission types in Firefox 160 and their exposed states:

| id | states | notes |
|---|---|---|
| autoplay-media | Allow / Block audio / Block audio+video | 3 states, default from `media.autoplay.default` |
| cookie | Allow / Allow for session / Block | |
| desktop-notification, camera, microphone, geo, xr, persistent-storage, install | Allow / Block / Ask (default) | |
| popup (pop-ups + third-party redirects) | Allow / Block | |
| shortcuts (override keyboard shortcuts) | Allow / Block | |
| screen | Ask / Block | |
| open-protocol-handler, focus-tab-by-prompt | Ask / Allow | |
| register-protocol-handler | Ask / Block | |
| local-network, loopback-network | Allow / Block / Ask | only when local network access is enabled |
| midi, midi-sysex, serial, speaker, canvas, persist-data-on-shutdown | | only when their feature/pref is enabled |
| storage-access, 3rdPartyStorage | | internal, not user-facing |

**Clipboard access is not a site permission in Firefox 160** — it will not be
shown. Policy-set permissions (`SCOPE_POLICY`) are read-only.

### 1.3 Tracking-parameter removal

Firefox has native query stripping (`privacy.query_stripping.*`, already on
via Veilryn's Strict defaults): applied in `nsDocShellLoadState` and
`nsHttpChannel` redirects, **top-level, cross-site navigations only**, never
same-site links, subframes, add-on-initiated loads, or POST; parameter list
from Mozilla's maintained Remote Settings collection `query-stripping`
(available to privileged code via `URLQueryStrippingListService`) plus
`privacy.query_stripping.strip_list`. It keeps `mUnstrippedURI` internally but
offers no undo UI, has no signed-URL safety check, and the default list
excludes `utm_*`.

### 1.4 Dark mode

The engine (filter mode, dark-site detection, shadow DOM) runs in the
built-in add-on `dark-mode@veilryn`. It has **no settings yet**: it's always
on. Dark Reader's settings model (`defaults.ts`, `isURLEnabled` in
`utils/url.ts`): `enabled`, `automation {enabled, mode: system|time|location}`,
`enabledByDefault`, `enabledFor[]`, `disabledFor[]`, `detectDarkTheme`.

### 1.5 Platform

* **Correction (found in Stage 3a):** WebAssembly is *not* usable in the
  browser (parent) process. `javascript.options.wasm_trustedprincipals` is
  only half the rule: `nsContentSecurityUtils::IsEvalAllowed` blocks eval and
  WebAssembly compilation everywhere in the parent process except a
  compiled-in allowlist. The only ways around it are prefs that weaken that
  protection (`security.allow_eval_in_parent_process` etc.), which Veilryn
  won't use. Decision: the Rust core is compiled to WebAssembly and then to
  plain JavaScript with Binaryen's `wasm2js`, so the hub runs it like any
  other module, synchronously, with the security rule intact. Dark mode
  keeps real WebAssembly: it runs in content processes, where it's allowed.
* Built-in add-ons can use experiment APIs (privileged parent-side
  implementations); content scripts and websites cannot.
* Address-bar button (end of `#page-action-buttons`) + panel: `PanelUI.showSubView` with a
  `<panelview>`; the panel can widen to two columns for the permissions view
  so the main menu stays visible.

---

## 2. Architecture

```
            ┌──────────────────── browser (parent) process ────────────────────┐
 toolbar ─▶ │ Panel UI (chrome XHTML/CSS/JS)   ◀──▶   VeilrynPrivacy.sys.mjs    │
 button     │  draws state, sends user intents          (hub, privileged)        │
            │                                     │  calls Firefox APIs:          │
            │                                     │  SitePermissions, prefs,      │
            │                                     │  ExtensionShortcuts, badge,   │
            │                                     │  content-blocking log,        │
            │                                     │  http-on-modify-request       │
            │                                     ▼                               │
            │                       privacy-core.wasm  (Rust: all decisions)      │
            └───────────────▲───────────────────────────────────────────────────┘
                            │ experiment API (privileged, add-on only)
            ┌───────────────┴─────────────┐        ┌──────────────────────────┐
            │ dark-mode@veilryn background│ ─────▶ │ content script +         │
            │ (relays per-tab state)      │        │ darkmode.wasm (existing) │
            └─────────────────────────────┘        └──────────────────────────┘
```

### 2.1 Rust: what moves into Rust

New crate `privacy-core/` (WebAssembly, loaded by the hub), sharing the URL
matcher with `darkmode/` (path dependency). JavaScript keeps only UI drawing
and the Firefox API calls Rust cannot make.

| Rust module | Responsibility | Ported from / data |
|---|---|---|
| `darkmode_rules` | Decide dark mode per URL: automatic (OS scheme), default, per-site `enabledFor`/`disabledFor` overrides, dark-site detection result | Dark Reader `isURLEnabled`, settings model |
| `url_clean` | ClearURLs engine in Rust: providers (`urlPattern`, `exceptions`, `rules`, `rawRules`, `referralMarketing`, `redirections`), applied to top-level GET document loads only; Veilryn safety layer on top (signed/auth/payment URLs untouched, fragments/path/unknown params preserved); returns removed params for undo. `completeProvider` domain *blocking* is not ported (uBO's job) | ClearURLs add-on `clearurls.js` (LGPL-3.0, commit 5fdc21e) and its pinned rule catalog `tests/fixtures/rules.json` (LGPL-3.0-or-later, 206 providers, 1097 patterns, no lookaround/backrefs, so the Rust `regex` crate runs them unchanged); ClearURLs' own tests ported as Rust tests |
| `ublock_presets` | Preset definitions (Basic/Balanced/Strict/Custom → filter-list tokens), descriptions, Strict warning, diff against current selection, payload generation | uBO `assets.json` ids |
| `shortcuts` | Parse/normalise Firefox shortcut strings, detect duplicates among Veilryn actions and other add-ons | Firefox `ShortcutUtils` rules stay authoritative for validity/system conflicts |
| `site_permissions` | Model of permission types/states received from Firefox; Custom Permissions master switch bookkeeping (saved overrides vs. inherited); reset plan | Firefox `SitePermissions` table (read at runtime, never hard-coded states) |
| `protection_stats` | Parse the tab's content-blocking log (trackers, fingerprinters, cryptominers, social, cookies) and uBO's badge into a display model, keeping the two sources separate | Firefox content-blocking log format |

JavaScript (privileged): panel UI; `VeilrynPrivacy.sys.mjs` hub that feeds
Rust and executes its decisions through Firefox APIs; a small experiment API
for the dark mode add-on.

### 2.2 Section by section

1. **Privacy Dashboard / uBO** — status from Rust `protection_stats` (Firefox
   protections + uBO badge, labelled separately). Presets always visible.
   Picker / Zapper / Logger / Dashboard buttons → `extension.shortcuts.onCommand`.
   Shortcut editor → `ExtensionShortcuts.updateCommand` + Rust conflict check
   + `ShortcutUtils.isSystem`. Veilryn's own actions (open panel) get
   browser-level keys. "Toggle uBO for this site": see Decision A.
2. **Dark Mode** — site "tab" button and Automatic Dark Mode switch write
   settings (prefs `veilryn.darkmode.*`); Rust `darkmode_rules` decides; the
   add-on's background asks the hub through the experiment API and pushes the
   result to its content scripts. Advanced: brightness/contrast/sepia (already
   supported by the engine).
3. **Site Permissions** — side column. Reads `SitePermissions` for the tab's
   principal; shows every enabled type with its *own* state set (3-state where
   Firefox has 3); writes with `setForPrincipal` (persistent scope); "Custom
   Permissions" off removes Veilryn-set overrides (kept by Rust for
   re-enabling) — never grants anything; reset = `removeFromPrincipal` per
   type. Policy-locked permissions shown read-only. Unsupported principals
   (about:, file:, extension pages) show a notice.
4. **Clear Tracking Parameters** — Rust port of ClearURLs replaces Firefox's
   native stripping (so there is one system with undo): hub observes
   `http-on-modify-request` for top-level document GET loads only, asks Rust,
   and `redirectTo`s the cleaned URL before the request leaves. Rust refuses
   when uncertain. Undo: panel shows "N parameters removed — Restore", which
   reloads the original once with a bypass. Rules are a bundled snapshot of
   the ClearURLs catalog (no rule server contacted, nothing sent anywhere);
   updating it is a documented repo step. The ported code and catalog stay
   LGPL-3.0 with ClearURLs' notices (separate `LICENSE-clearurls`).

### 2.3 Security

* Panel and hub are chrome code; no page or content script can reach them.
* The experiment API is declared only in `dark-mode@veilryn`'s manifest;
  experiment APIs are refused for non-privileged add-ons; its schema
  validates every argument, and the hub re-validates in Rust.
* No new network traffic. Mozilla's list arrives through Firefox's existing
  Remote Settings download; URLs are never sent out.
* Sensitive permissions are only ever set by an explicit click in the panel;
  "Custom Permissions" off removes overrides rather than granting.
* Sandbox untouched; no prefs weaken it.

### 2.4 New preferences (all local)

`veilryn.panel.*` (UI), `veilryn.darkmode.enabled`, `.automatic`,
`.enabledFor`, `.disabledFor`, `.brightness/contrast/sepia/grayscale`,
`veilryn.urlclean.enabled`, `veilryn.urlclean.extraParams`,
`veilryn.ublock.preset`, `veilryn.permissions.saved` (JSON).

---

## 3. Decisions

Recorded 2026-11-24:

* **A → A1: uBlock Origin stays unmodified** (installed from AMO, auto-updates).
  Picker, zapper, logger, dashboard, shortcuts and the blocked count are wired
  through Firefox's command and badge APIs. Presets are applied through
  managed storage and take effect once uBO has restarted (Veilryn explains
  this in the panel; it does not edit uBO's storage). "Toggle uBO for this
  site" opens uBO's own popup, since uBO exposes no external interface for it.
* **B → manual per-site choices win** over Automatic Dark Mode.
* **Clear Tracking Parameters is a Rust port of ClearURLs** (see 2.2 #4).

Options as presented:

**A. How to integrate uBlock Origin**

* **A1 — keep uBO unmodified (from AMO, auto-updates).** Picker, zapper,
  logger, dashboard, shortcuts and blocked count work. Presets apply after
  uBO restarts twice (Veilryn can do that automatically). "Toggle uBO for this
  site" and richer uBO statistics are not possible without opening uBO's own
  popup.
* **A2 — ship uBO inside Veilryn with a small maintained patch (~60 lines)**
  adding a message handler that accepts requests only from Veilryn's built-in
  add-on ID: apply filter lists now, toggle the site switch, read uBO's
  per-tab statistics. Everything works instantly, but uBO no longer
  auto-updates from AMO: each release is updated in Veilryn's repo and the
  patch re-applied. uBO is GPLv3 — the patch and source must be published
  with Veilryn (already the case on GitHub).

**B. Dark mode with Automatic Dark Mode on and the OS in light mode**: Dark
Reader switches everything off; the plan instead keeps per-site overrides
active ("dark mode ON for this site" stays on). Confirm.

---

## 4. Stages

| Stage | Deliverable |
|---|---|
| 2 | Panel shell: toolbar button, Design 3 layout, two-column permissions view, monochrome icons/switches; controls disabled until wired |
| 3a | `privacy-core` crate + hub + Privacy Dashboard/uBO |
| 3b | Dark mode settings (Rust rules, experiment API, panel controls) |
| 3c | Site permissions |
| 3d | Tracking-parameter cleaner + undo |
| 4 | Tests: Rust unit tests per module; real-window tests per section |
| 5 | Docs: architecture, prefs, rules, test procedure, limitations |

Each stage is committed separately once its tests pass.
