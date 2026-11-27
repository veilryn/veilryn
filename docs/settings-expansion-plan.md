# Expanded Settings — audit and implementation plan

Status: **draft for review**. Nothing has been changed for this yet.
Decisions needed are in section 9.

Sources (all local): Veilryn repo (`branding/firefox/pref/*.js`,
`distribution/policies.json`, `content/veilryn-settings.mjs`, privacy panel);
Firefox 160.0.1 source (`dom/canvas/CanvasUtils.cpp`,
`toolkit/components/resistfingerprinting/`, `browser/components/preferences/config/`,
libpref); CanvasBlocker cloned to `C:\Projects\canvasblocker-src` (commit
`c813333`, 2026-02-20, MPL-2.0).

---

## 1. What exists today

### 1.1 Settings > Veilryn (all kept, values untouched)

| Control | Real preference | Note |
|---|---|---|
| Accent colour | `veilryn.accent` | |
| Compact mode | `veilryn.density.compact` | |
| Square tabs | `veilryn.tabs.square` | |
| Use the Veilryn font | `veilryn.font.chakra` | Browser UI and Veilryn pages only; sites keep their fonts |
| **Resist fingerprinting** | **`privacy.fingerprintingProtection`** (+ `.pbmode`) | **Not** `privacy.resistFingerprinting`, which Veilryn keeps **off**. This is Firefox's fingerprinting protection with `+AllTargets` minus the canvas prompt / before-input block / `CSSPrefersColorScheme` (so uploads aren't scrambled and sites can follow dark mode). See 9-1. |
| Hide dark mode from websites | `-CSSPrefersColorScheme` in `privacy.fingerprintingProtection.overrides` | |
| Letterboxing | `privacy.resistFingerprinting.letterboxing` | Works without RFP |
| Forget This Site defaults | `veilryn.cleanup.defaults`, `veilryn.cleanup.scope` | Added last session (uncommitted) |
| Cookie and Consent Management | `veilryn.consent.*` | Added last session (uncommitted) |
| Allow the Browser Toolbox | `devtools.chrome.enabled` (off) | Stays off by default |
| Links | about:config, profile folder | |

### 1.2 The "managed by your organization" banner

Caused by `distribution/policies.json`, which Veilryn ships:
`ExtensionSettings` (installs uBlock Origin), `SearchEngines` (DuckDuckGo
default) and `UserMessaging`. uBO presets add `3rdparty` when used. Firefox
shows the banner whenever any enterprise policy is active, so in the current
build it is accurate: these are Veilryn's own policies, not an organization's.
See 9-4 for the consumer build.

### 1.3 Veilryn is not built on LibreWolf's configuration

Veilryn uses the Firefox source with its own pref files; it doesn't ship
LibreWolf's `librewolf.cfg`. "LibreWolf's existing canvas protections" don't
exist in this build: the canvas protection in effect is Gecko's native one
(1.4). (A side-by-side with LibreWolf's settings is easy to add if wanted.)

### 1.4 Canvas protection already active in Veilryn (native Gecko)

Veilryn's `+AllTargets` enables Gecko's **CanvasRandomization**,
**EfficientCanvasRandomization** and **WebGLRandomization** targets (Firefox's
own default protection already enables the first two). In C++:

| Readout | Where Gecko adds noise |
|---|---|
| 2D `getImageData` | `CanvasRenderingContext2D.cpp:6901` |
| `toDataURL` / `toBlob` / `mozGetAsFile` | image-buffer path, `CanvasRenderingContext2D.cpp:2321`, `ImageExtractionResult` |
| `ImageBitmapRenderingContext` | `ImageBitmapRenderingContext.cpp:203` |
| `OffscreenCanvas.convertToBlob` — **including in workers** | `OffscreenCanvasDisplayHelper.cpp:645` |
| WebGL `readPixels` | `ClientWebGLContext.cpp:3726, 5502` |

Noise: `nsRFPService::RandomizeElements` derives a key from the page's
cookie-jar settings (random per top-level site, per session, separate for
private browsing) hashed with the image data, and flips low-order bits of a
key-chosen set of pixels. Result: **the same canvas reads back the same within
a session on one site** (no breakage from inconsistent repeats), differs
**across sites and sessions** (no cross-site linking), and never exposes a
fixed shared value. Drawing and display are untouched; only readouts change.

Per-site decision (`CanvasUtils.cpp`, `ImageExtractionResult`), all native:

| Site's `canvas` permission | Prompt/blocking target on? | Result |
|---|---|---|
| ALLOW | either | **Unmodified** readouts (the explicit exception) |
| DENY | yes | **Placeholder** (blocked readout) |
| unset | `CanvasImageExtractionPrompt` | Firefox's **canvas doorhanger** (Allow / Never allow), placeholder until answered |
| unset | none | **Randomized** (spoofed) |

Per-site target overrides exist natively:
`privacy.fingerprintingProtection.granularOverrides` (JSON
`[{firstPartyDomain, overrides: "+X,-Y"}]`), plus `permissions.default.canvas`
for a browser-wide default answer.

Gecko also flags **known canvas fingerprinting scripts** heuristically
(`MaybeReportCanvasFingerprinter`) into the page's content-blocking log
(`STATE_ALLOWED_CANVAS_FINGERPRINTING`, bit 25), which the privacy panel
already reads.

---

## 2. CanvasBlocker audit and the recommendation

CanvasBlocker (MPL-2.0, same licence as Firefox) is a WebExtension that wraps
page APIs from content scripts: `getContext`, `toDataURL`, `toBlob`,
`mozGetAsFile`, `getImageData`, `isPointInPath`, `isPointInStroke`, `fillText`,
`strokeText`, `readPixels`, WebGL `getParameter`/`getExtension`, OffscreenCanvas
`convertToBlob`/`toBlob`. Modes: fake / ask (optionally "ask only once") /
block / allow (+ "everything" variants), per-domain white/black lists, and a
per-domain random value (`persistentRndStorage.js`, optionally kept across
sessions). Its own notice says behaviour changes with `resistFingerprinting`,
and it warns against several tools modifying the same APIs.

Limits that matter here: **no web-worker coverage** (the word "worker" doesn't
appear in its code), so OffscreenCanvas in a worker is unprotected; it runs as
page-visible JavaScript wrappers (detectable, and slower); and on top of
Gecko's randomization it would **add noise to already-noised data** — exactly
the double layer it warns about.

**Recommendation: Gecko's native protection is the single source of truth.**
Port CanvasBlocker's *model* (four modes, ask-once, per-site lists,
diagnostics), not its interception code. Every mode maps onto native
mechanisms (table below), covers workers and frames, adds no page-visible
wrappers, and costs nothing per call beyond what Gecko already does. No
CanvasBlocker code would be copied; if any is adapted later (e.g. wording),
it stays MPL-2.0 with its notices.

| Veilryn canvas setting | Native implementation |
|---|---|
| Master switch on (default) | `CanvasRandomization`, `EfficientCanvasRandomization`, `WebGLRandomization` in `privacy.fingerprintingProtection.overrides` |
| Master switch off | Remove those three targets from Veilryn's overrides. Firefox's own default protection may still randomize canvas (it's in its default target set), and the Settings text says so. |
| Policy: Spoof (recommended) | as on; no prompt target |
| Policy: Ask | `+CanvasImageExtractionPrompt` globally; decisions saved as the `canvas` permission. **Needs one browser patch:** Firefox's doorhanger offers Allow (unmodified) / Never; Veilryn adds "Allow with spoofing" (stores a per-site override instead) and "remember" (already native) |
| Policy: Block | `+CanvasImageExtractionPrompt` and `permissions.default.canvas = DENY` → placeholder readouts, no prompts; rendering unaffected |
| Site: Allow with spoofing | no `canvas` permission; `-CanvasImageExtractionPrompt` granular override for the site when the global policy is Ask/Block |
| Site: Allow unmodified | `canvas` permission ALLOW (explicit privacy exception, warned) |
| Site: Block | `canvas` permission DENY + `+CanvasImageExtractionPrompt` granular override |
| Site: Ask | remove permission; `+CanvasImageExtractionPrompt` granular override |
| Site: Reset | remove both |
| Diagnostics | mode and exception from the prefs/permission; "canvas fingerprinting script detected" from the content-blocking log; native protection state from the FPP prefs. "Canvas was read at all" isn't recorded by Gecko today; a one-line notification in `RandomizeElements` (patch) would add it — optional |

Settings and the privacy panel both read and write these same prefs and
permissions through one Veilryn module, so global and per-site settings can't
disagree. Limits, stated in the UI: spoofing makes canvas fingerprints
unreliable for cross-site tracking, not impossible (other surfaces exist;
a site can still fingerprint within one session); "unmodified" exceptions
undo it for that site; the master switch doesn't touch real RFP.

---

## 3. Requested settings mapped to Firefox (do not rebuild what exists)

| Request | Native? | Veilryn work | Default change |
|---|---|---|---|
| Global Privacy Control | Yes: `privacy.globalprivacycontrol.enabled` + UI in Privacy & Security | None besides the default; profile & checkup show it | **on** (Firefox: off) |
| HTTPS-Only | Yes: `dom.security.https_only_mode` + exceptions UI | None | already on |
| DNS over HTTPS | Yes: `network.trr.mode` + Default/Increased/Max/Off + custom provider + status UI | None; checkup shows the resolver. No provider forced | Firefox default (off/automatic) kept; see 9-5 |
| Bounce tracking protection | Pref only: `privacy.bounceTrackingProtection.mode` | Small group: state + explanation + mode | already on (1) |
| Total Cookie Protection / storage partitioning | Yes: `network.cookie.cookieBehavior = 5` (Veilryn sets it) | Explanation in Cookies and Website Data | none |
| Referrer protection | Prefs only: `network.http.referer.XOriginTrimmingPolicy`, `.XOriginPolicy`, `.disallowCrossSiteRelaxingDefault` | Small advanced group, 3 levels (Default / Trim cross-site to origin / Strict) | none (Firefox default already trims cross-site to origin via `strict-origin-when-cross-origin`) |
| WebRTC privacy | Prefs only: `media.peerconnection.ice.default_address_only` (Veilryn: true), `.no_host`, `.proxy_only_if_behind_proxy`, `.proxy_only` | Group: Default / Enhanced (no host candidates; proxy-only when a proxy is set) / Advanced | none; WebRTC stays enabled |
| Search suggestions | Yes: `browser.search.suggest.enabled`, `browser.urlbar.suggest.*` + UI | None besides the default | remote suggestions **off** for new installs |
| Clear data on close + exceptions | Yes: `privacy.sanitize.sanitizeOnShutdown`, `privacy.clearOnShutdown_v2.*`, cookie exceptions | Link from Cookies and Website Data; cleanup defaults already exist | none |
| Local network access | Yes: `network.lna.blocking` + `local-network` permission prompt | Show in Permissions/checkup | already on |
| Crash reports | Compiled in; reports went to Mozilla | **Done:** crash reporter off (`application.ini` `Enabled=0`, no server, set by `build/brand-exe.ps1`), and every crash-report pref off | |
| Updates | UI exists, but this dev build has no Veilryn update server or signing keys | Show version and "updates not available in development builds"; real updates need release infrastructure (signed MARs) — release blocker, not a Settings task | |
| Containers | Yes (`privacy.userContext.*`) | Temporary sessions build on them | |

---

## 4. New Veilryn modules

All in privileged browser code (Settings page module + one shared
`VeilrynSettings.sys.mjs` used by Settings and the panel), with decisions in
the existing Rust core where they validate input or derive config.

1. **Privacy profiles** (Privacy & Security): Balanced / Strict / Custom as a
   real list of pref values (table in `privacy-core`, unit-tested). Shows the
   diff before applying, warns on risky changes, keeps site exceptions,
   never touches JS blocking or uBO advanced/hard mode. Any watched pref
   changed by hand switches the profile to Custom (Firefox already does this
   for its own tracking-protection category; Veilryn drives that category
   instead of fighting it). Balanced ≈ current Veilryn defaults + GPC; Strict
   adds third-party canvas readout blocking (`CanvasExtractionFromThirdPartiesIsBlocked`),
   Enhanced WebRTC, stricter referrers, uBO Balanced preset (not Strict).
2. **Canvas Fingerprint Protection** (Fingerprinting group + per-site list + panel row): section 2.
3. **Extension Privacy Manager** (Extensions and Themes): per add-on name,
   icon, source (AMO, sideload, built-in), signed state, API permissions,
   host access (all sites flagged), private-window access, pending update
   permissions. Controls through Firefox's own APIs (`ExtensionPermissions`
   add/remove origins for optional/MV3 host permissions, private access,
   disable). Signature checks untouched.
4. **Temporary sessions** (Sessions and Containers): a temporary container
   per session (`ContextualIdentityService`), marked tabs, "End session"
   removes its data (`Services.clearData.deleteDataFromOriginAttributesPattern({userContextId})`)
   and the container. Differs from private windows: several can run side by
   side, live in normal windows, and you end each when you choose.

   **Extensions in temporary sessions, per extension** (requested): by
   default no extension runs in a temporary session; Settings and the
   session's own menu list every extension with a switch ("Allowed in
   temporary sessions"), so e.g. only a password manager comes along, or
   none. Firefox has no per-container extension access, but it already
   enforces exactly this boundary for private windows, in a few central
   checks: `WebExtensionPolicy::CanAccessContext` / `CanAccessWindow`
   (`WebExtensionPolicy.cpp:730`), content-script matching
   (`ExtensionPolicyService.cpp:779`), webRequest (`ChannelWrapper.cpp:657`)
   and the tabs/windows/cookies APIs. Veilryn extends those same checks with
   "is this a temporary-session tab (Veilryn's reserved container range), and
   does the extension hold `internal:veilrynTemporarySessions`" (stored with
   Firefox's own `ExtensionPermissions`, like private-window access). Firefox
   patch, medium-high complexity, security-sensitive: each check gets a test
   that a disallowed extension sees nothing (no content scripts, requests,
   tabs or cookies) in a temporary session. Note shown in the UI: an allowed
   extension keeps its own storage (a password manager can fill and save as
   usual) and can see what you do in that session.
5. **Smart cookie expiration** (Cookies and Website Data): user-made rules
   "clear site X after N days / when the session ends / never", run by the
   clear-data service on a timer and at startup; no cookie dates rewritten,
   no automatic categorising.
6. **Website compatibility troubleshooting**: per-site report from real data
   (tracking-protection log, uBO count, canvas mode and detection, consent
   status, cleaner, HTTPS-Only exception, extensions with access) with
   one-click *temporary* exceptions (expiry shown, list to remove them).
7. **Privacy Checkup** (Diagnostics and Maintenance): reads each actual pref
   / API and links to it; nothing uploaded.
8. **Local backup and restore**: JSON of `veilryn.*` + a fixed list of
   privacy prefs, `browser.uiCustomization.state`, site permissions
   (incl. canvas), granular overrides, containers; optional encryption
   (PBKDF2 + AES-GCM via WebCrypto). Never passwords, history, cookies,
   tokens, private-window data. Contents listed before export.
9. **Network disclosures page**: every request Veilryn can make (Remote
   Settings lists, Safe Browsing, uBO filter lists, captive-portal and
   connectivity checks, push service, DoH provider, OCSP, update checks),
   with the pref that controls each, verified against the code.

Settings organisation follows your section 11, reusing Firefox's existing
panes (Privacy & Security, Search, Containers, Permissions) and adding
Veilryn groups to them rather than new copies.

---

## 4b. Nothing phones home (done, verified)

Requested: no crash reports, no telemetry, nothing contacting Mozilla or
anyone unless it protects the user. Implemented in
`branding/firefox/pref/00-veilryn-privacy.js` (every pref checked to exist in
Firefox 160), `distribution/policies.json` (`DisableTelemetry`,
`DisableFirefoxStudies`, `DisableDefaultBrowserAgent`, `DisableAppUpdate`,
which lock them) and `build/brand-exe.ps1` (crash reporter off).

Verified by recording every request a fresh profile makes in its first
55 seconds, repeated until stable. Now gone: telemetry and Glean, crash
reports, Normandy/Nimbus studies, the Windows default-browser agent, region
lookup, connectivity and captive-portal pings, Mozilla accounts/Sync, AI model
downloads and chatbots, trending and remote search suggestions, add-on
metadata fetches, Safe Browsing download checks sent to Google, the push
service connection, new-tab wallpapers/stories/weather/sponsored tiles,
system add-on updates, app update checks, and the media plugin manager
(Widevine from Google, OpenH264 from Cisco and the version check on
aus5.mozilla.org; this needed four prefs, because the installer asks Google
about Widevine before checking whether DRM is on, and downloads OpenH264
unless it's hidden).

Costs, shown in Settings and the disclosures page: sites can't send push
notifications while closed; DRM and OpenH264 are asked for when needed
(below);
**no app updates** until Veilryn has its own signed update server (Mozilla's
would offer Firefox, not Veilryn).

**DRM and OpenH264 on request (done, verified).**
`privacy/modules/VeilrynMediaPlugins.sys.mjs` asks per site with an
**Enable** / **Don't enable** bar (Firefox's own DRM bar is off, so there's one):

* DRM: when a page requests Widevine (the content-process signal
  `mediakeys-request`, forwarded by a small window actor). Enable restores
  Widevine's download prefs, downloads it from Google, and reloads the page.
  Turning on "Play DRM-controlled content" in Settings counts as consent too.
* OpenH264: when a page negotiates a call (Firefox's peer-connection request
  at createOffer/createAnswer) **and** has camera or microphone permission in
  that tab, so IP-probing scripts never trigger it. Enable downloads it from
  Cisco and says to rejoin the call.
* Don't enable is remembered per site (`veilryn-drm` / `veilryn-openh264`
  permission, session-only in private windows; cleared by Forget This Site's
  permissions category). Enabling a plugin is browser-wide and turns on that
  plugin's update checks (Mozilla's plugin server; Google for Widevine).

Tested: DRM prompt → Don't enable (remembered, no second prompt); DRM prompt →
Enable (Widevine 4.10.3112.0 installed, page reloaded, DRM request succeeds);
call → OpenH264 prompt → Don't enable (remembered); IP-probing page → no prompt.

**Still connecting — kept (decision 9-7: keep, decided):**

| Connection | Server | What it carries | If removed |
|---|---|---|---|
| Remote Settings | firefox.settings.services.mozilla.com (+ CDN, signatures) | Downloads public lists: certificate revocation, intermediates, OneCRL, add-on blocklist, **tracking-protection lists**, search configuration, plus some non-essential collections. Sends no browsing data. | Revoked certificates and malicious add-ons stop being blocked; tracking protection loses list updates |
| Safe Browsing | Google (periodic list updates) | Hash-prefix lists of malware/phishing sites; local lookups | No malware/phishing warnings |
| Extension updates | addons.mozilla.org (versioncheck) | Asks for updates to installed extensions (incl. uBlock Origin) | Extensions, including security fixes, stop updating |
| uBlock Origin lists | github.io, jsdelivr, gitlab etc. | uBO's filter lists | uBO's blocking goes stale |
| uBO first install | addons.mozilla.org | One download | Bundle uBO with Veilryn instead (also fixes 9-4) |

## 5. Compatibility, security and fingerprinting risks

* Canvas Ask/Block break canvas-heavy sites (editors, games, some CAPTCHAs);
  Spoof is the default and per-site exceptions are one click.
* Turning real `privacy.resistFingerprinting` on would bring back scrambled
  uploads; not part of any profile.
* Enhanced WebRTC can break video calls behind some networks (explained).
* Referrer Strict breaks some logins/payments (advanced, off by default).
* Temporary sessions need containers on (`privacy.userContext.enabled`).
* Any change Veilryn makes to a Firefox pref default on update must not
  overwrite user-set values: defaults go in pref files (never `user_pref`),
  and migrations only touch prefs the user hasn't changed.

---

## 6. Release staging

| First public release | Early updates | Future |
|---|---|---|
| Privacy profiles · GPC default on · HTTPS-Only/DoH/bounce/storage explanations · search suggestion default · Canvas protection (modes, per-site, diagnostics; Ask needs the doorhanger patch) · Extension Privacy Manager · troubleshooting · Privacy Checkup · local-network defaults · backup/restore · network disclosures · crash/update decisions (9-6) | Temporary sessions · smart cookie expiration · container rules · advanced WebRTC · advanced referrer | E2E-encrypted sync · self-hosted sync · community config packs · customisation integrations |

Complexity: low — GPC, defaults, explanations, checkup; medium — profiles,
canvas UI/per-site, backup, troubleshooting, extension manager; high — canvas
"Ask" doorhanger patch, temporary sessions, smart expiration, sync, updates.

---

## 7. Test plan (canvas)

Real windows, real sites: a canvas fingerprint test page (repeat reads equal
within a session and site, different across sites/sessions/restart);
drawing/display unchanged; photo editor export; a WebGL demo; a canvas game;
a CAPTCHA; OffscreenCanvas in a worker; each mode and each per-site state;
diagnostics against the content-blocking log; no network requests from the
feature.

---

## 8. Not going to do

Install CanvasBlocker; add JavaScript wrappers over Gecko's native canvas
protection; force a DNS provider; disable WebRTC; hide the policy banner
without changing its cause.

---

## 8b. Real resistFingerprinting without scrambled images (investigated)

Requested: "Resist fingerprinting" should be the real
`privacy.resistFingerprinting`, with its own toggle for the part that
scrambles images.

What scrambles images: under RFP every target is on
(`nsRFPService::IsRFPEnabledFor` returns true for RFP mode, ignoring the
overrides pref), including `CanvasImageExtractionPrompt`,
`CanvasExtractionBeforeUserInputIsBlocked` and
`CanvasExtractionFromThirdPartiesIsBlocked`. Unless a site has the `canvas`
permission, `CanvasUtils::IsImageExtractionAllowed` returns false, the readout
becomes `ImageExtraction::Placeholder`, and `GeneratePlaceholderCanvasData`
fills it with random bytes. Sites that resize uploads through a canvas (most
chat/social sites) upload that noise. RFP's subtle per-session canvas noise
(`CanvasRandomization`) is separate and doesn't scramble uploads.

The toggle: in `nsRFPService::HandleExceptionalRFPTargets` (which already
holds one user-controlled exception, language spoofing), return "off" for
those three targets when RFP is on and a new static pref
`privacy.resistFingerprinting.veilryn.blockCanvasExtraction` is false
(default). RFP keeps everything else, including canvas noise.

**Done (full build, patches/0006), verified in a real window** with RFP on
(timezone reported as UTC, sites see dark mode). Default changed to blocking
**on** at the user's request (full RFP canvas protection; uploads resized
through a canvas are scrambled until a site is allowed). Blocking off:
canvas readouts come back with faint pixel noise (3928/4096 pixels exact,
identical on repeat) and no prompt; blocking on, readouts are random noise and
Firefox's canvas prompt appears, as in stock RFP. Found while testing: RFP
prefers `EfficientCanvasRandomization`, which only adds PNG metadata and would
have left pixels unmodified once blocking is off; the patch makes it follow
Veilryn's overrides, which turn it off, so `CanvasRandomization` pixel noise
applies (also fixed for the non-RFP mode).

(Previously:) that is C++ in libxul, and Veilryn used an **artifact build**
(Mozilla's prebuilt `xul.dll`), which can't compile C++. No pref-only route
exists: the only per-site switch that lifts the placeholder (`canvas`
permission ALLOW) also disables RFP's canvas noise. So this needs a **full
compiled build** (toolchain install of several GB, ~1.5–3 h first build on
this machine, a rebuild for each Firefox update). Until then the setting
stays on fingerprinting protection, which doesn't scramble uploads.

## 8c. Done since the plan

* Global Privacy Control on by default (verified: `Sec-GPC: 1` sent).
* Settings > Veilryn > Network privacy: Bounce tracking protection switch,
  WebRTC level (Standard / Enhanced / Strict), Referrer level (Standard / Trim /
  Strict), each mapping to Firefox's own prefs (verified in a real window).
  These move to Privacy & Security when Settings is reorganised.

## 8d. Privacy profiles (done, verified)

Settings > Veilryn > Privacy profile: **Balanced** (Veilryn's defaults),
**Strict** (adds letterboxing, Strict WebRTC, origin-only cross-site referrers)
and **the user's own named presets** ("Save current settings as a preset…",
"Delete this preset"), as requested in place of a single Custom option.

* The active profile is detected from the real prefs (`privacy/core/src/profiles.rs`),
  never stored; any hand change shows "Custom (not saved)".
* Switching lists every change (from → to) in a dialog, with a warning for
  Strict or anything that turns protections off; nothing changes without
  Apply. Site exceptions aren't touched. Values equal to Veilryn's defaults
  are reset rather than pinned, so later default changes still apply.
* Presets live in `veilryn.profiles.custom` (JSON, up to 30); the Rust core
  validates every entry (known prefs, right types, 1–40 character names, no
  built-in names), so a damaged or edited preset can't set other prefs.
* Not in profiles yet: uBlock Origin presets (they need policies and two
  restarts) and clear-on-close.

Verified in a real window: detection, Strict apply, cancel (nothing changes,
selector stays correct), manual change → Custom, reserved-name error, save,
switch between Balanced and a preset, delete. Found and fixed while testing:
letterboxing had no default (fresh profiles showed Custom); dialogs parented
to the Settings page returned nothing (now window-modal); a cancelled switch
left the selector showing the unapplied choice.

## 8e. Canvas settings (done, verified)

Privacy panel > Site Permissions > **Canvas fingerprinting**, per site:
**Default** (the global setting), **Noise** (canvas works; readouts get faint
per-site noise), **Real** (unmodified; weakens protection), **Block**, **Ask**.

* Engine: patch 0009 lets a site's `granularOverrides` entry decide the three
  canvas-blocking rules under resistFingerprinting. Real/Block use the site's
  `canvas` permission. Entries are `veilryn-canvas:<domain>`, written by
  `privacy/core/src/canvas.rs`; other entries are left alone.
* The canvas prompt's main answer is now **Allow with noise**.
* Private windows: Noise and Ask aren't offered (they'd be saved in a pref);
  Real/Block are session-only permissions.
* Gecko matches per-site entries by base domain, so Noise/Ask are refused
  for IP addresses and localhost (with a message).
* The card warns when Firefox's fingerprinting list flagged a script on the
  page (`STATE_ALLOWED_CANVAS_FINGERPRINTING`).

Verified in a real full-build window on a test page: Default (blocked +
prompt), Noise (3947/4096 exact pixels, stable on repeat, no prompt), Real
(4096/4096), Block (blocked, no prompt), Ask (prompt), prompt's Allow with
noise (saves Noise, reloads, works), private window (Firefox's answers, Noise
refused, Real works, pref untouched), panel card text. Not verified: the
detection warning (needs a script on Firefox's fingerprinting list).
Not done: a Settings list of canvas exceptions (`canvasSites` op exists).

## 9. Decisions needed

1. **"Resist fingerprinting" label.** It controls fingerprinting protection
   (FPP), not real `resistFingerprinting`. Keep the label and say so in its
   description *(recommended)*, or rename to "Fingerprinting protection".
2. **Canvas "Ask" policy** needs a small patch to Firefox's canvas doorhanger
   to add "Allow with spoofing". Do it for the first release *(recommended)*,
   or ship Spoof/Block/Allow first.
3. **Strict profile canvas:** block third-party canvas readouts
   *(recommended: few prompts, native)*, or Ask everywhere.
4. **Policy banner in the consumer build:** install uBO as a bundled
   extension and move the search default to prefs, so only uBO presets need
   policies, and patch the banner to say "Veilryn manages uBlock Origin's
   filter lists" when only Veilryn's own policies are present *(recommended)*;
   or keep Firefox's generic banner.
5. **DNS over HTTPS default:** keep Firefox's default *(recommended; no forced
   provider)*, or turn on Increased protection with a provider you choose.
6. ~~Crash reports~~ — decided: off entirely (done).
7. ~~Protective connections~~ — decided: keep them (later, a Veilryn Remote
   Settings mirror can replace Mozilla's server).
8. **Temporary sessions' extensions:** build the per-extension gate as a
   Firefox patch on the private-window checks *(recommended; ships with
   temporary sessions in an early update)*.
