# Website Cleanup and Cookie & Consent Management — audit and plan

Status: **draft for review** (stages 1–2). Nothing in Veilryn has been changed
for these features yet. Decisions needed are in section 6.

Sources audited (all local):

* Veilryn: `privacy/` (panel, hub, Rust core), `darkmode/` (built-in add-on
  with an experiment API), `branding/firefox/content/veilryn-settings.mjs`,
  `docs/privacy-panel-plan.md`.
* Firefox 160.0.1: `toolkit/components/cleardata/` (`nsIClearDataService.idl`,
  `ClearDataService.sys.mjs`), `toolkit/components/passwordmgr/nsILoginManager.idl`,
  libpref, `browser/components/tests/unit/test_profileDataUpgrade_cookieBannerData.js`.
* Consent-O-Matic, cloned to `C:\Projects\consent-o-matic-src` (outside the
  repo), commit `8ca8500` (2025-11-07). MIT licence, copyright 2019–2022 Janus
  Bager Kristensen and Rolf Bagge, CAVI, Aarhus University.

---

## 1. What exists today (stage 1)

The privacy panel is one `<panelview>` opened from the address-bar button.
Main column, in order: Privacy Dashboard / uBO, Dark Mode, Site Permissions,
Clear Tracking Parameters, footer. A side column holds one of: Site
Permissions, Keyboard Shortcuts, Dark Mode Settings. Pieces the new features
reuse unchanged:

| Piece | Reused for |
|---|---|
| `VeilrynPanel.sys.mjs` view: `vp-card`, `vp-switch`, `vp-confirm`, side column | Both new sections; same tokens, chamfers, switches (ON white / OFF black + graphite border) |
| `VeilrynPrivacy.sys.mjs` hub: `data-action` dispatch, `_showView(view, keepScroll)`, `_isPrivate`, memory-only private state | Cleanup actions, consent settings, per-site overrides |
| Rust `privacy-core` via `core(op)` + the build-time op-name check | Decisions and validation (see 3.3) |
| Dark mode add-on + read-only experiment API pattern | The consent engine (section 4) |
| Settings > Veilryn page | Cleanup defaults and consent preferences ("regular Settings") |

Nothing in the four existing sections changes; the two new cards go between
Clear Tracking Parameters and the footer.

---

## 2. Website Cleanup — "Forget This Site" (Gecko audit)

Firefox's clear-data service does real per-site deletion and **reports which
categories failed** (`nsIClearDataCallback.onDataDeleted(aFailedFlags)`), so
the result screen can be exact per category.

### 2.1 Scope

| Panel option | Gecko call | What it covers |
|---|---|---|
| **This origin only** (e.g. `https://mail.example.com`) | `deleteDataFromPrincipal(principal, true, flags, cb)` | Storage and network cache: exactly that origin. **Caveats shown in the panel:** cookies and history are host-based in Gecko (cookies ignore scheme and port), so they're removed for the host `mail.example.com`, not only `https://…:443`. Third-party data partitioned under the site is *not* included. |
| **Whole website** (e.g. `example.com` and every subdomain) | `deleteDataFromSite(principal.baseDomain, pattern, true, flags, cb)` | The registrable domain (eTLD+1) and all its subdomains, the site's data in third-party contexts, and other sites' data partitioned under it ("third-party cookies associated with the site"). |

The panel explains: an *origin* is scheme + host + port; a *website* is the
registrable domain the browser treats as one party. Unrelated sites on shared
hosting are never included, because the Public Suffix List makes e.g.
`alice.github.io` and `bob.github.io` separate websites.

Gecko has no "this host plus its subdomains, but not its parent" scope, so the
two options above are the honest choices; "Website and its subdomains" is
implemented as **Whole website**.

### 2.2 Categories → flags (all verified to have per-principal and per-site cleaners)

| Category (default) | Flags / API |
|---|---|
| Cookies (**on**) | `CLEAR_COOKIES` (+ `CLEAR_STORAGE_ACCESS`, so cross-site cookie grants for the site go too) |
| Website storage (**on**) | `CLEAR_DOM_STORAGES`: localStorage, sessionStorage, IndexedDB, Cache Storage, service-worker registrations (via `ServiceWorkerCleanUp`), push subscriptions, reports; plus `CLEAR_EME` (media licence storage) |
| Browsing history (off) | `CLEAR_HISTORY` (places history and session history). Bookmarks are untouched. |
| Cached website data (**on**) | `CLEAR_ALL_CACHES`: network cache (`cache2.clearOriginsByPrincipal` / by site), image, CSS, JS, preflight, back-forward cache. Site-specific in Gecko, so offered on by default. |
| Site permissions (off) | `CLEAR_SITE_PERMISSIONS`, plus Veilryn's own Custom Permissions saved copy for the site |
| Saved logins (off, "Advanced") | `Services.logins.searchLoginsAsync({ origin })` → `removeLogin` each; for Whole website, logins whose origin host is the site or a subdomain. Warning: "You'll have to sign in again, and the saved passwords are gone." If Firefox Sync is ever enabled, removals sync. |

Never included: `CLEAR_DOWNLOADS` (Firefox's own Forget About Site clears
download history; Veilryn doesn't), downloaded files, bookmarks, HSTS and
certificate exceptions (removing them weakens security), content preferences
(zoom), other sites' data, sync data.

### 2.3 Flow

Card in the main column: site name prominently, the six switches, scope
choice, "N selected", **Forget This Site** button → confirm strip (lists what
goes, "may sign you out", "can't be undone") → runs → result strip listing
each category as *Removed* or *Failed* from `aFailedFlags` (logins from their
own promise). No automatic reload: the result offers "Reload page" with the
explanation that the open page still holds data in memory until reloaded.

Defaults live in prefs and are editable in Settings > Veilryn. In a private
window the deletion is limited to that window's private data
(`originAttributesPattern { privateBrowsingId: 1 }`) — see decision 3.

---

## 3. Consent-O-Matic audit (stage 2)

### 3.1 Architecture

| File | Lines | Role | Reuse |
|---|---|---|---|
| `ConsentEngine.js` | 475 | Scans for CMPs (interval + MutationObserver, stops after 5 s with nothing), runs methods in order `UTILITY` → `HIDE_CMP` → `OPEN_OPTIONS` → `DO_CONSENT` → `SAVE_CONSENT`, progress overlay, scroll fix-ups | Unchanged except the status callback and overlay (3.4) |
| `CMP.js` | 202 | One rule entry: `detectors`, named `methods`, `isShowing()`, `runMethod()` | Unchanged |
| `Detector.js` | 48 | `presentMatcher` (in the DOM) and `showingMatcher` (visible) | Unchanged |
| `Matcher.js` | 234 | `css`, `checkbox`, `url`, `onoff` | Unchanged |
| `Action.js` | 851 | `click`, `multiclick`, `list`, `consent`, `ifcss`, `waitcss`, `foreach`, `hide`, `slide`, `close`, `wait`, `ifallowall`, `ifallownone`, `runrooted`, `runmethod` | Unchanged |
| `Consent.js` | 92 | One consent toggle with its category type | Unchanged |
| `Tools.js` | 237 | DOM selection (`parent`, `target`, `textFilter`, `styleFilter`, `displayFilter`, `iframeFilter`, `childFilter`, shadow roots) | Unchanged |
| `GDPRConfig.js` | 336 | Preferences and rule lists in `chrome.storage` | **Replaced** by a Veilryn adapter |
| `background.js` | 249 | Fetches rule lists, tab status, badge | **Replaced** |
| `contentScript.js` | 125 | Starts the engine per frame | **Adapted** |
| `popup.*`, `options.*`, `editor/`, `Language.js` UI strings | — | Their UI | Not used (Veilryn's panel replaces it) |

Rules: 204 files in `rules/` (one or more CMPs each), merged into
`Rules.json` (11 472 lines); `rules-list.json` is a list of `references` to
those files; `rules.schema.json` (398 lines) is the format. Method names used:
`HIDE_CMP`, `OPEN_OPTIONS`, `DO_CONSENT`, `SAVE_CONSENT`, `UTILITY`,
`HANDLE_TAB`. Frames: content script runs in all frames; frames use the top
page's address; `runrooted` / `iframeFilter` reach into frames and shadow DOM.

Consent categories (all **rejected** by default in Consent-O-Matic):
A Preferences and Functionality · B Performance and Analytics · D Information
Storage and Access · E Content selection, delivery, reporting · F Ad selection,
delivery, reporting · X Other purposes. There is no "necessary" type: rules
never touch strictly necessary toggles.

Code safety: no `eval`, `new Function` or `innerHTML` in the engine; build
dependencies (webpack, sass) are build-only, nothing third-party ships.

### 3.2 Network and privacy behaviour (and what Veilryn changes)

| Consent-O-Matic | Veilryn |
|---|---|
| Re-downloads `rules-list.json` and **every referenced rule file (~205 requests)** from `raw.githubusercontent.com` every 22–48 h; no schema validation, no signature | Rules **bundled** at a pinned commit; consent detection and processing make **no network requests** |
| "Let us know!" sends the page URL to `gdprconsent.projects.cavi.au.dk` | **Removed** |
| Preferences in `storage.sync` (synced by the browser) | Local prefs only (memory-only for private windows) |
| `window` `message` listener accepts `enforceScrollBehaviours` from any page script | Kept only for messages whose source is a frame of the same tab and whose payload validates; otherwise ignored |
| Optional rule-list update | Settings > Veilryn "Update consent rules" button only (never automatic): fetches the same GitHub files over HTTPS, discloses that in the UI, validates every rule (3.3) and keeps the last good set; nothing about the user or sites is sent |

### 3.3 Where Rust helps (and where it doesn't)

Kept in JavaScript: the engine itself (it *is* DOM code), Gecko deletion
calls, panel. Rust `privacy-core` only where it validates untrusted input or
makes a decision, matching the existing core:

* `consent_rules.rs` — validates rule data (bundled at build time, downloaded
  updates at runtime): structure per `rules.schema.json`, only known matcher
  and action types, `runmethod` targets exist, size and depth limits; rejects
  the whole update on any error.
* `consent_prefs.rs` — global preferences + per-site override → the engine's
  `{A,B,D,E,F,X}` values; per-site "off" list.
* `cleanup.rs` — selected categories + scope → flags and call shape; maps
  `aFailedFlags` back to per-category Removed/Failed.

### 3.4 Status, honestly

Consent-O-Matic reports "handled" when its methods ran **without throwing**;
it doesn't check the outcome. Veilryn adds a check: after `SAVE_CONSENT` the
CMP's `showingMatcher` is evaluated again after a short delay.

| Panel status | Meaning |
|---|---|
| No supported banner | No rule matched within the engine's window. Veilryn can't tell "no banner" from "a banner no rule knows", so the text says: "If you see a banner, it needs your choice." No heuristic clicking or guessing. |
| Choices applied (CMP name) | Methods ran and the banner is no longer showing. Wording: "Veilryn applied your choices to this banner", never "the site saved your consent" (the site's own record lives in its cookies/storage). |
| Needs your choice (CMP name) | Rule matched but the banner is still showing afterwards, or the rule has no consent method for it. |
| Error (CMP name) | A method threw (selector gone, timeout). |
| Off for this site / Off | Automatic Consent Management disabled. |

Consent-O-Matic's on-page progress overlay is turned off (its existing
`hideInsteadOfPIP` setting); status lives in the panel.

---

## 4. Proposed architecture

```
Panel (VeilrynPanel)  ── data-action ──▶  Hub (VeilrynPrivacy)  ── core(op) ──▶  Rust privacy-core
  5 Website Cleanup card                     cleanup service:                     cleanup.rs, consent_prefs.rs,
  6 Cookie & Consent card → side column      Services.clearData, Services.logins  consent_rules.rs
                                             consent service: prefs, per-site,
                                             tab status (memory), rule store
                                                    ▲ read-only experiment API (validated)
                                                    │
                                      consent@veilryn (built-in add-on, hidden)
                                       content script per frame → Consent-O-Matic engine
                                       (CMP/Detector/Matcher/Action/Consent/Tools, unchanged)
```

Why a built-in add-on: Consent-O-Matic *is* a WebExtension engine, so its
files run as they are, in the content-script sandbox (no chrome privileges
touching page DOM), and Veilryn already ships and tests this pattern for dark
mode. The add-on has no popup, options page or network permission; its
experiment API is read/report only (get settings for this frame's top page,
report status), validated by schema and again in the hub. Pages can't reach
it. Engine modules load with `import()` from the add-on's own files, so no
webpack step is needed.

Prefs: `veilryn.cleanup.defaults` (JSON), `veilryn.consent.enabled`,
`veilryn.consent.showStatus`, `veilryn.consent.categories` (JSON),
`veilryn.consent.sites` (JSON: per-site off / overrides; private windows in
memory). Detected CMP names and statuses are per tab, in memory, never saved.

---

## 5. Stages after approval

| Stage | Deliverable |
|---|---|
| 3 | Forget This Site: Rust `cleanup.rs` + hub cleanup service + card, confirm, per-category result; Settings defaults |
| 4 | `consent@veilryn` add-on with the engine; bundled, validated rules (`consent_rules.rs`); experiment API |
| 5 | Cookie & Consent side column: master switch, status switch, six categories, per-site controls, detected CMP |
| 6 | Wire every control; private windows memory-only |
| 7 | Tests: Rust unit tests; real-window deletion checks (set cookies/storage/history/cache on test sites, verify exactly the selected ones vanish and other sites keep theirs); consent on real CMP pages (OneTrust, Cookiebot, Didomi, Sourcepoint…) incl. iframes, a removed-selector failure and a hidden-but-present banner; network log proving zero requests during consent processing |
| 8 | Docs: architecture, prefs, licences (`LICENSE-consent-o-matic`, file headers "adapted from Consent-O-Matic, MIT, not an official CAVI project"), limitations |

---

## 6. Decisions needed

1. **Engine host:** built-in hidden add-on reusing Consent-O-Matic's files
   *(recommended)*, or a native JSWindowActor (more rewriting; engine would
   run with chrome privileges against page DOM).
2. **Category mapping** of your six to Consent-O-Matic's six:
   Strictly necessary → always on (not a Consent-O-Matic type) · Functional → A ·
   Analytics → B · Advertising and marketing → F **and D** (device storage
   for ads) · Personalization → E · Social media and third-party → X.
   Rule authors assign site toggles to these types, so "social media" is only
   as accurate as each rule. Alternative: show D as its own seventh switch.
3. **Cleanup in containers / private windows:** clear the site in the tab's
   own context only *(recommended: what you see is what gets forgotten)*, or
   in every container like Firefox's Forget About This Site.
4. **Rule updates:** bundled only, updated with Veilryn releases
   *(recommended)*, plus an optional Settings button that downloads and
   validates the latest rules on request.
