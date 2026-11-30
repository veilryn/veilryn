# Veilryn vs Mullvad Browser: privacy and security audit

**Stage 1 (research only).** No Veilryn source was changed. Nothing here claims parity:
every verdict says how it was established (**source** = read in code, **doc** = read in
Mullvad's documentation, **inferred** = reasoned from the above, **untested** = still needs the
Stage 5 comparison run).

## 0. What this document is, and is not

Done: Mullvad Browser's source (Base Browser patches, default prefs, security levels) read from
the Tor Project's branch; Veilryn's real prefs, policies, build flags and Firefox 160 tree read;
a pref-by-pref diff of the two; Mullvad's hard-facts page read.

**Not done, so no claim below depends on them:**

- Behavioural comparison is **partly done** (section 5.10): you installed Mullvad Browser 153.8.0, and a
  fingerprint probe ran in both browsers. It ran **headless**, so window size, letterboxing, WebGL in
  Mullvad, media devices, storage persistence and network capture are still untested.
- Veilryn's actual network traffic was not captured. Section 6's inventory is built from prefs,
  policies, build flags and the existing `docs/settings-expansion-plan.md`; a packet-level check
  is Stage 5.
- Mullvad's **build configuration** (mozconfig), **bundled extension versions** and **uBlock
  Origin default configuration** live in Mullvad's separate build repository, which I did not
  fetch. I only know them from Mullvad's hard-facts page.
- Mullvad's latest *stable release tag* was not identified (see 1).

## 1. Sources and versions recorded

| Item | Value | Basis |
|---|---|---|
| Mullvad Browser source | Tor Project branch `mullvad-browser-153.8.0esr-16.0-1` (read via the GitHub mirror's copy of that branch) | source |
| Commit | `d049dd26e9836b8ae025b2addc44ad52672c84ac`, 2026-11-23 | source |
| Engine | Firefox **ESR 153.8.0**; Tor/Base Browser release line 16.0 | branch name |
| **Installed Mullvad build** | `application.ini`: Version 153.8.0, BuildID 20261123093000, **SourceStamp `d049dd26e9836b8ae025b2addc44ad52672c84ac`, the same commit I read**, so the source analysis describes the build you installed | source + binary |
| Bundled extensions (installed build) | uBlock Origin **1.77.0**, NoScript **13.6.39.1984**, Mullvad Browser Extension **0.9.11** (`distribution/extensions`); update URL `cdn.mullvad.net/browser/update_responses/...` | binary |
| Tags | The mirror lists release tags only up to `128.13.0esr-14.5-1`; the 153 line is branch-only there. Which build Mullvad currently ships as "stable" is **not verified** | source |
| Patch inventory | 900 most recent commits read: **125 Base Browser (BB)** patches, **27 Mullvad (MB)** patches, the rest upstream Mozilla | source |
| Mullvad docs | hard-facts page, "Last updated: January 13, 2026" (older than the source) | doc |
| Veilryn engine | **Firefox 160.0.1 release**, channel `default` (not ESR) | source |
| Veilryn patches | `patches/0001-0011` (UI, privacy panel, canvas switch, Tor mode); **none** of Base Browser's engine patches | source |
| Tor Browser basis | Same Base Browser patches as Mullvad, already inventoried in `docs/tor-mode-plan.md` (tor-browser `a78fdb07`) | source |

**Headline finding 1: Veilryn cannot join Mullvad's anonymity set.** Mullvad's goal is that its
users look alike. Veilryn runs a different Firefox version (160 vs ESR 153), different UI and
different bundled content, so even a perfect pref match gives a *Veilryn-wide* anonymity set at
best. The achievable goal is: every Veilryn user looks like every other Veilryn user on the same
OS, and nothing a user customises is visible to websites.

**Headline finding 2: the biggest gap is not prefs, it is the engine.** Mullvad's strongest
protections are 125 patches to Gecko (NTLM off, WebGL readPixels off, proxy-bypass hardening,
non-Necko connections, speculative-connect fixes, file-transfer filtering, probing-application
blocking, bundled fonts, Remote Settings frozen to local dumps, ...). Veilryn has none of them.
Many prefs cannot reproduce these.

## 2. Threat model

| Attacker | Veilryn can protect against | Cannot (outside the browser) |
|---|---|---|
| Ordinary trackers, ad networks, third-party cookies | TCP (cookie partitioning), tracking protection, query stripping, GPC, bounce-tracking protection, uBlock Origin | Sites you log in to still know you |
| Fingerprinting scripts | RFP (timezone, UA, hardware, canvas, timing), letterboxing, fonts, WebGL (see gaps) | A unique setup (odd extensions, window size, fonts) is its own fingerprint; one browser cannot hide hardware-level timing differences |
| Network observer (ISP, Wi-Fi) | HTTPS-Only, DoH (not yet user-facing), Tor mode | Server IP and traffic volume; a VPN/Tor is needed to hide the IP |
| Malicious sites and ads | Sandbox, site isolation, HTTPS-Only, Safe Browsing (local lists), uBlock Origin, security levels (planned) | Browser 0-days; only updates fix those |
| Malicious or compromised extension | Signature enforcement (on), permission review (planned) | An extension with broad host access can read pages and fingerprint you |
| Local data persistence | Forget This Site, cleanup, private windows | Disk forensics, OS swap, OS-level surveillance, keyloggers |
| Compromised update infrastructure | Signed packages (release process); **no in-app updater** (gap U1) | A user who never updates |
| Unauthorised background connections | Runtime-disabled telemetry/studies/pings (done); compile-time removal (gap) | Anything the OS or other software does |
| Other software on the machine | Not defended (Mullvad blocks third-party DLL injection and OS CA roots; see S3, S4) | Malware with the user's rights |

A browser cannot guarantee anonymity or defeat OS-level surveillance. Nothing in Veilryn's UI
should say otherwise.

## 3. Mullvad's protection set, as read from source

**Prefs.** `001-base-profile.js` (1,175 lines) plus `000-mullvad-browser.js`: 458 distinct prefs.
Veilryn's `00-veilryn-privacy.js` + `firefox-branding.js` set 125. **63 match, 17 differ, 378 are
unset in Veilryn** (the rest of this document sorts those 378 into: needed, deliberately not
copied, or Firefox already defaults the same way, which I have only partly verified).

**Mullvad-specific (MB) patches** are mostly branding, UI trimming and updater: they disable the
password manager (MB 21), lock uBlock Origin on (MB 163), customise the search list (MB 213),
add "cross-tab identity leak protection in quiet mode" (MB 214), re-point DoH (MB 538, 549, 594),
Selective Saving Mode (MB 446) and temporarily disable WebRTC on Windows (MB 320).

**Base Browser (BB) patches that matter for privacy and security** (full list kept in the
commit log; those with no Veilryn equivalent are marked ✗):

| BB patch | What it does | Veilryn |
|---|---|---|
| 30541 | WebGL `readPixels()` disabled for web content | ✗ |
| 12974 | NTLM and Negotiate HTTP auth disabled | ✗ |
| 28125 / 13028 | Prevent non-Necko connections / proxy-bypass cases | ✗ (needed for Tor mode) |
| 26353 | Speculative connect that violated first-party isolation | ✗ |
| 40171 | WebRequest and GeckoWebExecutor first-party aware | ✗ |
| 40432 / 29745 / 44865 | Block probing installed apps; limit content-accessible resources; block `chrome://*/locale` | ✗ |
| 42835 | Actor that filters file data transfers (drag and drop DNS/proxy bypass) | ✗ |
| 41149 | DLL-injection protection in all builds, not just nightly | untested |
| 41599 / 41791 / 33955 / 42019 | Empty network ID; no source URL on copy; image-only copy; empty clipboard on exit | ✗ |
| 42528 / 43322 / 43140 | Don't leak scrollbar size; font visibility lists; tighter Linux fonts | ✗ (Windows only matters here) |
| 41916 / 41919 / 42443 / 41695 / 41918 / 32308 / 41631 | Letterboxing UI, resize indicator, shrink-to-fit, maximise warning, remember size | ✗ (only Firefox's base letterboxing exists) |
| 42730 / 41092 / 31740 / 43525 | Remote Settings restricted to local dumps; query-stripping list bundled | ✗ |
| 28369 / 41635 / 44045 / 44528 | No pingsender; Normandy off; ML off; IP Protection off | prefs only |
| 40925 | Security Level component (Standard/Safer/Safest) + NoScript | ✗ |
| 41457 / 21431 / 33852 | Mozilla permissions removed (special site privileges); system extensions removed | ✗ |

**Security levels (source).** `SecurityLevel.sys.mjs` sets these prefs per level
(index: 1 = Safest, 2 = Safer, 4 = Standard): `javascript.options.ion/baselinejit/native_regexp`
off at Safest/Safer, `mathml.disabled` on at Safest/Safer, Graphite and OpenType-SVG off at
Safest/Safer, `svg.disabled` on at Safest only, asm.js off at all levels, WebAssembly left to
NoScript. NoScript capabilities per level: Standard = everything allowed; Safer = https sites get
fetch/font/frame/object/other/script, **http sites** get no script/media/webgl/wasm/fetch;
Safest = only frame/other/noscript everywhere. NoScript "TabGuard" runs in incognito mode.

**Build flags (doc, from the hard-facts page; the mozconfig itself was not read):**
`--disable-crashreporter --disable-parental-controls --disable-eme --disable-system-policies
--disable-backgroundtasks --disable-update-agent --disable-default-browser-agent --enable-proxy-bypass-protection
--enable-bundled-fonts`; telemetry and crash reporting removed at compile time; pingsender removed.

**Discrepancies inside Mullvad's own material (I could not settle which is current):**

- hard-facts says "WebRTC enabled"; MB 320 says "temporarily disable WebRTC ... on Windows";
  the pref file sets `media.peerconnection.ice.relay_only=true`.
- hard-facts says DNS goes to Mullvad's DoH; the source points `network.trr.uri` at
  `doh-mullvad.quad9.net`, with notices that Mullvad DoH was discontinued (MB 538, MB 594).
- hard-facts lists "OCSP" as an automatic connection; the pref file also disables CRLite
  and intermediate preloading, so certificate checking is genuinely different (see N6).

## 4. Veilryn's actual state (source)

- Engine Firefox 160.0.1, channel `default`; `MOZ_REQUIRE_SIGNING=1` and
  `xpinstall.signatures.required=true`, so **extension signing is enforced** (equivalent).
- Build flags **on** that Mullvad turns off: data reporting, Normandy, health report, default
  browser agent, update agent, background tasks, system policies. Crash reporter is off.
  Everything on that list is disabled at runtime by prefs/policies (`DisableTelemetry`,
  `DisableFirefoxStudies`, `DisableDefaultBrowserAgent`, `DisableAppUpdate`); runtime-disabled
  is weaker than compiled out (a future bad pref or policy change re-enables it).
- RFP on in all windows (`privacy.resistFingerprinting=true`, pbmode true), canvas extraction
  blocking as its own switch (patch 0006), FPP on with overrides, remote overrides off.
- **Letterboxing: off** in Balanced; on only in Strict.
- Storage: cookieBehavior 5 (Total Cookie Protection), tracking protection set to Firefox
  "Strict", query stripping, bounce tracking protection (mode 1), GPC, HTTPS-Only on.
- Persistence: normal windows keep history, cookies, cache, form data and passwords (Firefox
  defaults); private windows are not forced.
- Policies (`distribution/policies.json`): telemetry/studies off, app update **disabled**, uBO
  force-installed from AMO, DuckDuckGo default search. `MOZ_SYSTEM_POLICIES=1`, so
  administrator policies still apply and the "managed by your organisation" banner is expected.
- **No in-app updater**; "Tell me when a new version is out" is opt-in (queries GitHub).
- Veilryn's own additions that matter here: dark mode content script (adds `<style>` and
  `data-vr-*` attributes to pages), Consent-O-Matic engine, URL cleaner, uBlock Origin, Tor mode.

## 5. Gap analysis

Verdict key: **Equivalent**, **Stronger**, **Weaker**, **Different** (comparable protection,
different mechanism), **Missing**, **N/A**, **Research** (needs more work). Every "Equivalent"
below is source-level only until Stage 5 confirms behaviour.

### 5.1 Fingerprinting

| # | Feature | Mullvad (source) | Veilryn (source) | Verdict | Risk | Fingerprint / compat impact | Proposed fix | Test |
|---|---|---|---|---|---|---|---|---|
| F1 | RFP master | `resistFingerprinting=true`, `exemptedDomains=""` | true in all windows; `exemptedDomains` unset | Equivalent (pref) | Info | none | Set `exemptedDomains=""` explicitly so a stray user value can't weaken it | read back pref; JS probe |
| F2 | Letterboxing | on; `gradient`, `vcenter`, `rememberSize=false`, `resizeWarnings=3`; BB UI patches; 200x100 rounding (doc) | **on by default since Stage 3**; Firefox's base feature only (the BB extras are patches, not prefs, in Firefox 160) | **Partly fixed (measured)** | Medium | Window sizes now round to buckets (800x600, 1000x700, 1200x700, 600x500, 2400x1200) instead of the exact size. Mullvad still reported one fixed 1400x800 in every state, so a large window or screen is still distinguishable | Port the BB letterboxing patches (initial window size, remember-size off, resize indicator) | repeat with real user resizes, two monitors, fullscreen |
| F3 | Language protection | `privacy.spoof_english=2`; language-picker UI removed (BB 41930) | `spoof_english` unset (default 0); Settings still lets users add languages | **Different; the pref gap is not shown to matter** | Medium | Tested (5.10): with `intl.accept_languages=fr-FR, fr` **both** Mullvad and Veilryn expose `fr-FR` in `navigator.languages` and `Accept-Language`, so `spoof_english=2` did not hide it in Mullvad either (headless; mechanism unverified). Mullvad's real protection is removing the UI. Default values are identical (`en-US, en`) | Warn in Veilryn's language settings that added languages are visible to every site; do not rely on `spoof_english`; re-test in a visible window | add a language in the UI; read headers and `navigator.languages` |
| F4 | Timezone | RFP `JSDateTimeUTC` | same target in Firefox 160 `RFPTargets.inc` | Equivalent | Info | none | none | `Intl`/`Date` probe |
| F5 | Fonts | bundled fonts (`--enable-bundled-fonts`), `font.system.whitelist`, BB 43322 font-visibility lists, per-script `font.name-list.*` | RFP font-visibility targets exist, bundled fonts compiled in, whitelist/name lists not set | **Weaker (measured)** | Medium | Probe of 60 candidate fonts: **Mullvad exposes 17, Veilryn 42** (25 extra: Calibri, Cambria, Candara, Constantia, Corbel, Impact, Trebuchet MS, Segoe UI Emoji/Script, Wingdings, Webdings, Marlett and others). Same result in two clean profiles each. Veilryn's own fonts (Chakra Petch, Aquire) were **not** detectable | Adopt Mullvad's `font.system.whitelist` and per-script `font.name-list.*` (the preprocessed values are in the shipped build) and verify bundled fonts activate | re-run the font probe on a second Windows version |
| F6 | Canvas | RFP canvas randomisation, auto-decline prompts | RFP + patch 0006 switch (default block) + per-site modes | **Equivalent (measured)** | Low | Both return different `toDataURL`/`getImageData` hashes on each profile run, and two identical canvases differ within one run; per-site "Allow" is an explicit user weakening | Keep; label "Allow" as fingerprint-sensitive | done (headless) |
| F7 | WebGL | `readPixels` disabled for web content (BB 30541); `webgl.enable-webgl2=false` | WebGL on; **vendor/renderer masked to "Mozilla"**, max texture 2048, `readPixels` varies per run (noise) | Different; Mullvad side **unresolved** | Medium | Veilryn already hides the GPU. In Mullvad, `getContext('webgl')` failed with `NotSupportedError` in headless **and in a visible window** on this machine; I did not find out why, so Mullvad's WebGL behaviour was not measured. Do not copy `webgl2=false` (breaks sites) | Investigate Mullvad's failure (a driver or setting on this machine) before deciding anything | `WEBGL_debug_renderer_info`, repeated `readPixels` hash |
| F8 | Hardware/APIs | RFP targets; `dom.netinfo.enabled=false`; `dom.vr/webxr/webgpu/webmidi=false`; `geo.enabled=false`; service workers and push off; WebAuthn off | same RFP targets; the other APIs left at defaults | **Missing (measured)** | Medium | Probe: present on Veilryn, absent in Mullvad: **geolocation, Web MIDI, push, service workers, WebAuthn, WebGPU**. Both report `hardwareConcurrency=4`, the same media-capability answers and identical audio output | Disable WebGPU and Web MIDI in Strict (and Balanced if no breakage); keep geolocation behind its prompt (N8); keep WebAuthn (security keys) | repeat the API probe |
| F9 | Audio | RFP `AudioSampleRate` | same target | **Equivalent (measured)** | Info | Both: sample rate 44100 and identical OfflineAudioContext output (`75.8300227299`) in all four runs | none | done |
| F10 | Media | `media.hevc.enabled=false`; RFP playback-quality targets | targets present; HEVC default | Different | Low | codec support is a mild signal | Leave | `MediaCapabilities` probe |
| F11 | UA / Client Hints / platform | RFP UA; BB 43386 | RFP UA; Firefox has no Client Hints | Equivalent (pref) | Info | UA reports Veilryn's Firefox version, not Mullvad's | none | headers + `navigator.*` |
| F12 | Timing | RFP + `reduceTimerPrecision` | `ReduceTimerPrecision` target | Equivalent | Info | none | none | `performance.now()` granularity |
| F13 | Scrollbar/OS leaks | BB 42528 (no system scrollbar size) | Not patched | Missing | Low-Med | scrollbar width reveals OS settings | Evaluate the patch | measure `offsetWidth-clientWidth` |
| F14 | Clipboard/copy | BB 41791, 33955, 42019 | Firefox defaults | Missing | Low | privacy not fingerprint | Evaluate (clearing clipboard on exit surprises users) | manual |
| F15 | Probing apps | BB 40432 | Not patched | Missing | Medium | sites can detect installed handlers | Port patch | protocol-probe script |
| F16 | Dark-mode visibility | RFP forces `prefers-color-scheme: light` | **hidden by default since Stage 3** (the "Hide dark mode from websites" switch stays) | **Equivalent (measured)** | Info | After: `prefers-color-scheme: dark` reports false | done; users can show it again in Settings | `matchMedia` probe |

### 5.2 Storage and sessions

| # | Feature | Mullvad | Veilryn | Verdict | Risk | Impact | Fix | Test |
|---|---|---|---|---|---|---|---|---|
| S1 | Private browsing by default | `browser.privatebrowsing.autostart=true` | off | **Different by design** | Medium | History, form entries, cookies, cache persist | Offer a **"privacy-first session"** mode as the recommended default for new installs (decision in section 9); keep persistent mode one switch away | check each store after restart |
| S2 | Cookie/storage isolation | FPI (`privacy.firstparty.isolate=true`) + `cookieBehavior=1` | Total Cookie Protection (5) with state partitioning | Different (comparable) | Low | Gecko cannot run FPI and state partitioning together; partitioning also covers cache, IndexedDB, service workers | Keep Veilryn's design; do not add FPI | cross-site cookie/localStorage/IDB/cache probes |
| S3 | Disk residue | `browser.cache.disk.enable=false`, `pagethumbnails.capturing_disabled`, `sessionstore.privacy_level=2`, `resume_from_crash=false`, `permissions.memory_only`, `formfill.enable=false`, `forceMediaMemoryCache` | Firefox defaults | **Missing** (in a persistent-mode sense) | Medium | Cache/thumbnails/session files stay on disk | Apply as part of the privacy-first session mode, not globally | inspect profile dir |
| S4 | Saved logins | no password manager (MB 21) | Firefox password manager available | Veilryn keeps a feature | N/A | You asked to keep password managers | Keep; do not copy `signon.rememberSignons=false` | n/a |
| S5 | Service workers / push | `dom.serviceWorkers.enabled=false`, `dom.push.*` off | SW on (partitioned), push off | Different | Low | Disabling SW breaks PWAs and some sites | Offer in Strict only | SW registration test |
| S6 | Quota | `dom.quotaManager.temporaryStorage.fixedLimit=52428800` | default | Missing | Low | Storage size can fingerprint | Evaluate with S3 | quota probe |
| S7 | New Identity | documented as closing all tabs/windows and clearing cookies/history; implementation not located in the 900-commit window | Forget This Site (done); Tor-mode New Identity (done, ported from Tor Browser) | Different | Low | Normal-mode New Identity does not exist | Design below (5.8) | cookies/storage cleared; not cosmetic |
| S8 | Downloads | `start_downloads_in_tmp_dir`, `always_ask_before_handling_new_types`, `addToRecentDocs=false` | defaults | Missing | Low | Prompting changes habits | Evaluate | manual |

### 5.3 Network

| # | Feature | Mullvad | Veilryn | Verdict | Risk | Fix | Test |
|---|---|---|---|---|---|---|---|
| N1 | DoH | TRR mode 3 (no fallback), Quad9 endpoint | Firefox default (user-facing modes planned in settings plan 9-5) | **Missing** | Medium | Implement Default/Increased/Max/Strict-no-fallback/Custom/Off, no forced provider, visible failure on resolver outage | resolver outage test, DNS capture |
| N2 | Speculative connections | `network.http.speculative-parallel-limit=0`, `dom.prefetch_dns_for_anchor_*=false`, `network.dns.disablePrefetchFromHTTPS`, BB 26353 | **Fixed in Stage 2** (section 10): limit 0, anchor DNS prefetch off, https-prefetch block on | **Equivalent (measured)** | Info | Before: a `<link rel=preconnect>` made Veilryn open a connection (Firefox default limit is **20**, not 6); after: none, same as Mullvad | done; users can restore it in about:config | local TCP listener test (section 10) |
| N3 | Proxy bypass | `allow_bypass=false`, `failover_direct=false` (locked), BB 13028/28125/42835, `socket.ip_addr_any.disabled` | Tor mode: prefs locked + request gate (done); engine patches **not done** | Weaker (Tor mode only) | High for Tor | Phase 1 remainder in tor-mode-plan | DNS/WebRTC/WebSocket/IPv6/extension probes |
| N4 | Safe Browsing | all off, no malware/phishing protection | local lists on, remote download lookup off | **Veilryn stronger (security)** | Info | Keep; disclose that list updates contact Google; add a toggle | observe update traffic |
| N5 | Remote Settings | local dumps only (BB 42730) | live (blocklists, CRLite, intermediates, tracking lists) | Weaker (privacy), kept for security | Low-Med | Keep; document; consider "local dumps only" as an advanced build option | capture |
| N6 | Certificates | `crlite_mode=0`, CRLite and intermediates off, `security.nocertdb=true`, `cert_pinning=2`, `ssl.disable_session_identifiers`, `require_safe_negotiation` | Firefox defaults | Different / **Research** | Medium | Do not disable CRLite or intermediates (they protect users); evaluate `disable_session_identifiers` and `require_safe_negotiation` | TLS test suite |
| N7 | Search | suggestions off, `maxCharsForSearchSuggestions=0`, recent searches off | suggestions off; local history/bookmarks on; provider choice | Equivalent/Stronger | Info | Add recent-searches off to Strict | typing capture |
| N8 | Geolocation | `geo.enabled=false` | enabled behind prompt; default provider Google | Weaker | Medium | Keep behind prompt; warn that location queries a third party; offer a switch | prompt flow, traffic |
| N9 | Referrers | `XOriginTrimmingPolicy=2`, `defaultPolicy=2` | Balanced 0 (Firefox), Strict 2 | Different | Low | Consider 2 in Balanced if compat allows | breakage survey |
| N10 | External protocols | `external-default=false`, mailto/news/nntp off, warn on | defaults | Missing | Low-Med | Evaluate with Windows protocol handlers | handler launch test |
| N11 | UNC / SSO / NTLM | `network.file.disable_unc_paths=true`, `windows-sso/entra=false`, BB 12974 | SSO prefs already `false` in Firefox 160; **`network.file.disable_unc_paths` does not exist in Firefox 160** (it is a Base Browser patch pref); NTLM/Negotiate blocking added as an optional pref (Stage 2) | Partly equivalent; UNC **missing** | Medium | SSO: no gap (corrected from the first draft). NTLM/Negotiate: blocked in Tor mode, off elsewhere so managed networks keep working. UNC paths need an engine patch | UNC patch: assess in Stage 3 | UNC: file:// share probe on a test share |
| N12 | Connection inventory | documented in hard-facts (7 items) | runtime-disabled list; partial doc | Weaker (transparency) | Low | Section 6 | capture |

### 5.4 Telemetry and services

| # | Feature | Mullvad | Veilryn | Verdict | Risk | Fix |
|---|---|---|---|---|---|---|
| T1 | Compile-time removal | telemetry, crash reporter, pingsender, update agent, default-browser agent, background tasks, Normandy off | crash reporter off; the rest compiled in, disabled at runtime | **Weaker** | Medium | Add the corresponding `--disable-*` flags to `mozconfig-full` where they exist in Firefox 160 (verify each); this needs the full build |
| T2 | Runtime prefs | many | most already set (63 match) | Equivalent | Info | add `toolkit.telemetry.cachedClientID` style constants only if needed |
| T3 | Parental controls, EME | compiled out | EME compiled in, off by default | Different | Low | Consider `--disable-parental-controls` |
| T4 | System policies | `--disable-system-policies` | enabled | **Veilryn keeps admin policies (your requirement)** | N/A | Keep; never copy |

### 5.5 Security

| # | Feature | Mullvad | Veilryn | Verdict | Risk | Fix |
|---|---|---|---|---|---|---|
| U1 | **Updates** | in-app updater with NSS signature check, hard-coded keys | updater **disabled**; opt-in GitHub notification | **Weaker** | **High** (operational) | Decide on an update channel; out of scope for the privacy pass but it is the largest real-world risk |
| U2 | Extension signing | enforced | `MOZ_REQUIRE_SIGNING=1`, pref true | Equivalent | Info | none |
| U3 | OS CA roots | disabled, imported roots removed | Firefox default; `security.enterprise_roots.enabled` unset | **Not copied** | N/A | Do not weaken TLS or admin trust; offer a read-only "Trusted roots" view |
| U4 | Third-party DLL injection | blocked in all builds (BB 41149) | untested | Research | Medium | Check whether Firefox's blocklist is active in a `default`-channel build |
| U5 | Sandbox / site isolation | on | `MOZ_SANDBOX=1`; site isolation Firefox default | Equivalent (unverified) | Info | confirm with `about:support` |
| U6 | Special Mozilla site privileges | removed (BB 41457) | present | Weaker | Low-Med | Evaluate patch; `privacy.resistFingerprinting.block_mozAddonManager=true` is a one-line partial |
| U7 | Updater privilege elevation | disabled | updater off | N/A | n/a | n/a |

### 5.6 Appearance versus fingerprinting

| Customisation | Visible to websites? | Basis |
|---|---|---|
| Accent colour, tab shape, density, sidebar, themes, menus | Pref-driven chrome CSS only; invisible to content **except** that compact mode changes the viewport size (so letterboxing matters) | inferred; test |
| Chakra Petch / Aquire in browser UI | Loaded from `chrome://branding`, not exposed to web fonts | inferred; test with a font-detect script |
| Dark mode, URL cleaner, consent engine, uBlock Origin | **Yes**: content scripts and injected style/attributes (`data-vr-dark`, `data-vr-inline`) are detectable by page scripts and make a user distinguishable | source (my own code) |
| User-Agent, timezone, locale, fonts, screen, WebGL, hardware APIs | Website-visible; must stay standardised | n/a |

Proposed three-tier settings (section 16 of your request): **Recommended** (appearance, search,
cleanup, DoH choice), **Advanced** (security levels, speculative, storage), **Fingerprint-
sensitive** (letterboxing off, spoof_english off, canvas Allow, WebGL on, dark mode/extensions),
each fingerprint-sensitive control showing its consequence inline.

### 5.7 Extensions

Mullvad ships only uBlock Origin and NoScript (plus its own helper) and removes UI to install more
(MB 97). Veilryn's goal is broad extension support, which **by design** gives a larger attack
surface and a larger, more distinctive fingerprint. Required controls (all missing today): a
permission review at install, a warning for broad host access, re-prompt on permission changes
after updates, per-site access, and a documented "may add fingerprint" label for extensions that
inject into pages (uBlock Origin lists are shared, so it blends; Dark Reader, Tampermonkey and
user scripts do not). Tor mode already has an extension policy in its plan.

### 5.8 Identity actions

| Action | Scope | Must clear | Must not claim |
|---|---|---|---|
| Forget This Site (done) | one site | its cookies, storage, cache, permissions | that your IP changed |
| New Circuit (Tor mode, done) | one site's circuit | nothing stored | that cookies/logins cleared |
| New Identity, Tor mode (done) | whole Tor session | everything in the session, new circuits | that logged-in accounts are anonymous |
| New Identity, normal mode (**proposed**) | whole browser session | cookies, site data, cache, history of the session, permissions granted this session; never bookmarks, passwords, settings | that it hides your IP or defeats a site you sign in to |

### 5.9 uBlock Origin lists

Mullvad adds **AdGuard URL Tracking Protection** and **EasyList Cookie**. Veilryn already strips
tracking parameters (own cleaner + Firefox `query_stripping`) and automates consent (Consent-O-
Matic). Adding AdGuard's URL list would **duplicate** query stripping; EasyList Cookie would
overlap Consent-O-Matic (hiding banners versus answering them). Recommendation: do not add
either until the overlap is measured; at most add EasyList Cookie in Strict.

### 5.10 Measured comparison (headless; 4 clean profiles + a language test)

**Method.** A local-only probe page (no external service; results posted to `127.0.0.1`) ran in
Mullvad Browser 153.8.0 (your installation, using fresh profiles in a separate folder; your open
Mullvad was not touched) and in Veilryn (Firefox 160.0.1 build), twice each, headless, on Windows
64-bit with a Mullvad VPN daemon running (irrelevant to these local probes). Raw reports are kept in
the scratch folder; the probe source is `probe.html`.

**Identical in both (RFP-style uniform values):** timezone (`Atlantic/Reykjavik`, offset 0), locale
`en-US`, languages `en-US, en`, platform `Win32`, `oscpu`, `appVersion`, `buildID=20181001000000`,
`hardwareConcurrency=4`, `maxTouchPoints=10`, screen 1366x768 at DPR 2 (inner = outer), CSS system
fonts (all `sans-serif 12px`), Math results, audio sample rate and output, media-capability answers,
`Sec-GPC: 1`, empty `vendor`, DNT unspecified.

**Different, stable within each browser (the measured gaps):**

| Property | Mullvad | Veilryn | Meaning |
|---|---|---|---|
| User-Agent | `rv:153.0 ... Firefox/153.0` | `rv:160.0 ... Firefox/160.0` | cannot share an anonymity set (section 1) |
| Fonts visible | 17 | 42 | Veilryn weaker (F5) |
| `prefers-color-scheme: dark` | false | **true** | Veilryn deliberately exposes dark mode (patch 0006): a fingerprint bit (F16) |
| geolocation, MIDI, push, service workers, WebAuthn, WebGPU | absent | present | F8 |
| `navigator.serial` | present | absent | engine version difference, not a policy |
| WebGL | context creation fails (headless) | works, GPU masked | untested for Mullvad |
| WebRTC host candidates | none gathered | two mDNS-obfuscated candidates (no raw IP) | Veilryn does not leak a LAN address; Mullvad gathered nothing |
| Timer deltas | 16.667 ms | 16.667 ms (one sample) | equal |

**Noise inside one browser (expected):** canvas hashes change on every profile run in both;
Veilryn's WebGL `readPixels` also changes.

**Headless limits (superseded by 5.11 where noted):** `mediaDevices` timed out in both; window size and
letterboxing cannot be judged headless (both reported 1366x768, no margins).

**Language test.** With `intl.accept_languages=fr-FR, fr` set in a fresh profile, **both** browsers
reported `fr-FR` to scripts and in `Accept-Language`. The defaults are identical. So Mullvad's
language protection is the removed settings UI, not a pref (see F3).

**Probe limits (so nothing here is over-read):** headless is not a normal window; Mullvad's WebGL did
not start; one OS, one machine; 60 fonts tested, not every font; it does not test uniqueness across
users (that needs many machines); it measures no network or storage behaviour. **Stage 5 still
needs** visible-window letterboxing tests, storage/persistence tests, traffic captures and
DNS/WebRTC/proxy-bypass tests.

### 5.11 Visible windows (with your go-ahead)

Both browsers ran in real windows started without activation, in separate fresh profiles, on a
2560x1328 work area. The probe resized each window with the operating system (five sizes), then ran
the full probe in the same window. Mullvad needed an extra wait before its page scripts ran (its
NoScript is not ready for the first page load in a brand-new profile; this is a testing detail, not
a finding about everyday use). Only processes of the test profiles were stopped; your own Mullvad
processes were never touched (the count before and after matched).

| Observation | Mullvad 153.8.0 | Veilryn (160.0.1) |
|---|---|---|
| Viewport at window 1000x700 | no change reported (stayed at the first value) | 984x605 |
| Viewport at 1200x850 | no change reported | 1184x755 |
| Viewport at 1337x799 | no change reported | 1321x704 |
| Viewport at 800x600 | no change reported | 784x505 |
| Viewport at the full work area (2560x1328) | **1400x800** | **2544x1233** |
| First value after launch | **1400x800** | 1400x900 |
| `screen` reported | same as the viewport (1400x800) | same as the viewport (exact) |
| Media devices | 2 unlabelled devices | 2 unlabelled devices (equal) |
| WebRTC host candidates | **none** (consistent with `relay_only=true`) | 2 mDNS-obfuscated candidates, no raw IP |
| WebGL | context creation fails (`NotSupportedError`), cause unknown | works, GPU masked to "Mozilla" |
| Dark mode visible to sites | no | **yes** |

**What this proves.** Veilryn leaks the exact window size of each user, which is a strong
identifier; Mullvad reported one fixed size across everything I could observe. That confirms F2 as a
**High** gap.

**What I cannot conclude.** I do not know Mullvad's exact rounding rule from this test: the resize
events after the first report never reached the page, and the value stayed 1400x800 even at
2560x1328, so a cap or a "remembered default" may be involved. Real user resizing (dragging the
window edge) may behave differently from my OS-level resize, so the Mullvad column for those rows
means "no change observed", not "proven constant". Mullvad's WebRTC result (no candidates) is
stronger privacy, but it also means WebRTC calls need a TURN relay.

## 6. Network inventory (first draft from prefs; **superseded by the measured table in section 12**) (built from prefs, policies and docs; **not yet measured**)

| Destination | Purpose | Trigger | Data sent | Needed? | Can disable? | Security effect of disabling |
|---|---|---|---|---|---|---|
| `addons.mozilla.org` | uBlock Origin install and extension updates | install, daily check | extension IDs/versions | Yes (security) | Yes (`extensions.update.enabled`) | stale extensions |
| `firefox.settings.services.mozilla.com` | Remote Settings (blocklists, CRLite, intermediates, tracking lists) | background | collection versions, locale, version | Yes (security) | per collection | loses revocation/blocklist data |
| Certificate authorities (OCSP) | revocation | HTTPS connections | certificate serial | Yes | partly | weaker revocation |
| Google Safe Browsing | list updates, prefix lookups | background, navigation | hash prefixes (no URLs) | Optional | yes | no phishing/malware warnings |
| DoH resolver (to be chosen) | DNS | every lookup | hostnames | Yes if DoH on | yes | DNS visible to ISP |
| uBO filter lists (e.g. `easylist`, `ublockorigin` GitHub raw) | filter updates | periodic | request for list | Optional | yes | stale filters |
| GitHub API (`api.github.com`) | new-version notice | **opt-in only** | none beyond a standard request | No | off by default | n/a |
| Search provider | suggestions | typing | **off by default** | No | n/a | n/a |
| Geolocation provider | location lookup | **only when you grant a site** | nearby Wi-Fi/IP | No | yes | no location |

Items **absent by design** (already runtime-disabled): telemetry, studies, crash reports,
captive portal, connectivity checks, region lookup, Mozilla accounts, add-on recommendations,
AI/ML, push, DRM downloads (Widevine/OpenH264 until asked).

To make this inventory *accurate*, Stage 5 captures traffic from a clean profile idle for 30
minutes and during normal browsing, and records every destination that is not in this table.

## 7. Prioritised remediation plan

Ordered per your list. Each item says whether it should be a default and whether users can turn
it off. Nothing here is applied yet.

1. **Critical network and security gaps**
   - Tor mode proxy-bypass engine patches (BB 13028, 28125, 26353, 40171, 42835) (finish Phase 1). Default on (Tor profile only), not user-disableable.
   - `network.http.speculative-parallel-limit=0`, anchor DNS prefetch off, `network.dns.disablePrefetchFromHTTPS`. Default on, user can revert.
   - **Corrected:** the Windows SSO prefs are already off by default in Firefox 160 and `network.file.disable_unc_paths` is not a Firefox pref at all (it is a Base Browser patch), so neither is a pref change. UNC blocking needs an engine patch (still open).
   - Update strategy (U1): decide separately; largest real-world risk.
2. **Fingerprinting**
   - Letterboxing on by default for new profiles (with the BB UI patches). User can turn it off with a warning.
   - Language protection: the language pref did not help in Mullvad either (5.10), so warn in the language settings instead; add the `prefers-color-scheme` default (F16) and the Mullvad font whitelist (F5), which are measured gaps.
   - WebGL `readPixels` patch (opt-in per site); WebGPU/WebXR/WebMIDI off in Strict.
   - Fonts: verify bundled-font activation; adopt whitelist and name lists if confirmed.
   - Set `privacy.resistFingerprinting.exemptedDomains=""` and `block_mozAddonManager=true`.
3. **Storage**: privacy-first session mode (S1/S3) as an opt-in recommended default, built on `browser.privatebrowsing.autostart`-style behaviour but keeping bookmarks, passwords and chosen settings; normal-mode New Identity.
4. **Telemetry/background**: compile-time `--disable-*` flags in `mozconfig-full` (verify each exists in 160); rebuild.
5. **Extension security**: permission review, broad-host warnings, update-time permission prompts, per-site access, fingerprint labels.
6. **HTTPS**: add `dom.security.https_only_mode_pbm=true`, `https_first_add_exception_on_failure=false`; surface mixed-content and insecure-form warnings in the Privacy Dashboard.
7. **Config consistency**: settings tiers (5.6), real privacy-state text in the Dashboard (no "Maximum Anonymity").
8. **Convenience/UI**: security levels (Balanced, Strict, Maximum) built on NoScript and the prefs table in section 3, with per-setting overrides that show their cost.

**Deliberately not copied:** `privacy.resistFingerprinting.block_mozAddonManager=true` (it would stop addons.mozilla.org's install buttons, which Veilryn's extension goal needs), disabling the password manager, form autofill, OS CA roots,
administrator policies, Safe Browsing, CRLite/intermediates, service workers (only in Strict),
`webgl.enable-webgl2=false`, `security.webauth.webauthn=false` (breaks security keys and
passkeys), a single forced DoH provider, and Mullvad's branding/updater/MAR keys.

## 8. Licensing

Mullvad Browser and Tor Browser patches are under the Mozilla Public License 2.0
(same as Firefox; per-file headers apply). Adapting a patch means keeping its notices and
publishing modified MPL files, which Veilryn's repository does. Mullvad's and Tor's names and
logos are separate trademarks and must not be reused. This is not legal advice; the Tor
trademark question already noted in `docs/tor-mode-plan.md` stands.

## 9. Open questions for you (Stage 1 ends here)

1. ~~Download Mullvad Browser~~ and ~~visible test windows~~ Answered and done (5.10, 5.11). Remaining testing is storage/persistence and network capture.
2. **Privacy-first session mode:** should it be the *default* for new installs (history and cookies cleared on exit) or an opt-in recommended switch? It is the biggest change to everyday behaviour.
3. **Letterboxing default on:** accept the visual cost (margins around pages) for new profiles?
4. **Updater:** shall I treat the missing in-app updater as part of this work, or as a separate project?
5. **Stage 2 scope:** may I start with section 7 item 1 (the network/security prefs and Tor-mode patches), and commit nothing until you say so?

## 10. Stage 2 progress (critical fixes)

Nothing here is committed. Each change has the evidence that made it a fix, not a guess.

**Applied**

| Change | Where | Evidence |
|---|---|---|
| `network.http.speculative-parallel-limit` = 0 (Firefox default is **20**) | `branding/firefox/pref/00-veilryn-privacy.js` | Local listener test: a page with `<link rel=preconnect>` made the old build open 1 connection (twice, two profiles); Mullvad 0; the new build 0 (twice); a user override back to 20 restores 1. So it is effective and reversible |
| `dom.prefetch_dns_for_anchor_http_document` = false (default **true**), `network.dns.disablePrefetchFromHTTPS` = true | same | Defaults read from Firefox 160's `StaticPrefList.yaml`; DNS lookups are not observable by the local test, so this is source-verified only |
| `network.proxy.allow_bypass` = false (default true in builds without Tor's build flag) | same; already locked in Tor mode | Default read from source; Veilryn's build lacks `MOZ_PROXY_BYPASS_PROTECTION` |
| Block NTLM and Negotiate (Kerberos) challenges when `network.auth.veilryn.block_ntlm_negotiate` is true; **locked on in Tor mode**, off elsewhere | `patches/0012`, `tor/veilryn/VeilrynTorMode.sys.mjs` | Port of Base Browser patch 12974, made optional so managed networks keep integrated sign-in. Built and **tested**: a local server demanding NTLM got NTLM `Authorization` headers from the default build (2 requests) and none with the block on (0), with the same trusted-URI setting in both |
| External-protocol existence check honours the launch prefs (no probing for installed apps); `network.protocol-handler.external-default` = false in Tor mode | `patches/0012`, Tor module | Port of Base Browser patch 40432 (hand-merged: the second hunk moved in Firefox 160). Default behaviour unchanged; **no behavioural test** (I know no page that probes it) |
| Block web access to `chrome://*/locale/...` and to `chrome://branding/` assets from non-about pages | `patches/0012` | Base Browser patches 44865 and 29745 applied unchanged. **No before/after test possible by me**: I do not know a page that could read these in the old build |

**Corrections to my own earlier work**

- Two "predictor" prefs I added to Tor mode (`network.predictor.*`) do not exist in Firefox 160 (the predictor was removed upstream), so they did nothing. Removed; the real protection there is the speculative-connection limit above.
- Section 7's first draft listed UNC and SSO prefs as fixes; both were wrong (see N11).

**Deliberately not done in Stage 2 (and why)**

- **`--enable-proxy-bypass-protection` build flag and Base Browser patch 13028** (NSS OCSP/PKIX direct sockets): Firefox registers its own HTTP client for OCSP, so those direct sockets are not normally used; the flag changes a global define and would force a rebuild of the whole browser for little gain. Revisit if a leak shows up in the Tor-mode DNS/OCSP capture.
- **Base Browser patch 26353** (no speculative connect on navigation): covered by the limit of 0.
- **Patch 42835** (file-transfer filter actor, 89 lines) and **WebGL `readPixels` (30541)**: left for Stage 3 / the Tor-mode capture, because neither is a verified leak yet.
- **Updater (U1), telemetry compile-time removal (T1), UNC paths:** need separate decisions or rebuilds.

**Stage 2 verification of the build (done):** the rebuilt engine starts, loads pages, and still shows
0 speculative connections; Tor mode started, launched tor and reached Bootstrapped 100% with the new
locked prefs. The first Tor-mode run **failed closed** (offline, no network) because
`network.protocol-handler.external-default` appeared twice in the Tor pref list, once locked by me and
once unlocked further down, so the lock check failed. I removed the duplicate (one locked entry
remains); the fail-closed behaviour worked as designed. The engine changes are exported as
`patches/0012-...` (a plain diff of four files; the Firefox tree itself is not committed for these). Nothing in the Veilryn repository is committed.

## 11. Stage 3 progress (fingerprinting)

Nothing here is committed. Measured on the rebuilt browser in a visible window with the same probe as 5.11.

| Change | Result (before to after) |
|---|---|
| Letterboxing on by default (`privacy.resistFingerprinting.letterboxing`, Balanced profile too; Strict no longer differs by it) | Exact window sizes (984x605, 1184x755, 1321x704, 784x505, 2544x1233) became buckets (800x600, 1000x700, 1200x700, 600x500, 2400x1200) |
| Dark mode hidden from sites by default (`-CSSPrefersColorScheme` removed from the fingerprinting overrides, here and in the Balanced profile) | `prefers-color-scheme: dark`: true to false |
| `dom.webgpu.enabled` and `dom.webmidi.enabled` off | WebGPU present to absent; Web MIDI present to absent |

Privacy-core tests: 41 pass (one test that assumed Strict differs from Balanced by letterboxing was
updated). Existing profiles keep any value a user already set; only the defaults changed.

**Reassessed, not changed: fonts (F5).** Firefox's "base" font list is Windows' own standard fonts,
the same for everyone on one Windows version, so Veilryn's 42 exposed fonts mainly reveal the Windows
version, not the person. Mullvad's narrower list (Base Browser patch 43322, a font list in the engine,
not a pref) also merges Windows versions, but it relies on bundled fonts for emoji and symbols; porting
it without those risks missing glyphs. Left for later, with a rendering test, if you want it.

**Still open from the measured gaps:** Mullvad's fixed 1400x800 (needs the BB letterboxing patches),
geolocation/service-worker/push/WebAuthn exposure (deliberate trade-offs), WebGL comparison (Mullvad's
WebGL did not start here), storage/session mode and DoH modes (larger features needing your decisions).

## 12. Measured network inventory (replaces the guesses in section 6 where they differ)

**Method.** A fresh profile of each browser ran headless on `about:blank` for 150 seconds with Firefox's
own HTTP log on (`MOZ_LOG=nsHttp:3`); every URL the browser requested by itself was extracted. Veilryn
is the build from this repository; Mullvad is your installed 153.8.0. **Limits:** one run each, one
fresh profile, 150 s only (later periodic checks are not seen), HTTP(S) requests only (DNS, WebRTC and
non-HTTP sockets are not covered), headless, and a fresh profile's first-run activity is heavier than
a settled one's.

| Host (Veilryn, before this change) | Requests | What it is |
|---|---|---|
| `firefox-settings-attachments.cdn.mozilla.net` | 107 | Remote Settings files: 86 certificate-revocation (CRLite) files, 16 tracking-protection lists, add-on blocklist bloom filters, one language pack |
| `firefox.settings.services.mozilla.com` | 36 | Remote Settings records for **35 collections** |
| `ublockorigin.pages.dev`, `ublockorigin.github.io`, `cdn.jsdelivr.net`, `malware-filter.gitlab.io`, `pgl.yoyo.org` | 11 | uBlock Origin downloading its default filter lists (first run) |
| `addons.mozilla.org`, `versioncheck-bg.addons.mozilla.org` | 3 | installing and checking uBlock Origin |
| `content-signature-2.cdn.mozilla.net` | 2 | signing chains that verify Remote Settings data |
| `publicsuffix.org` | 1 | public-suffix list refresh (uBlock Origin) |

| Host (Mullvad, same method) | Requests | Note |
|---|---|---|
| `ublockorigin.*`, `cdn.jsdelivr.net`, `secure.fanboy.co.nz`, `curbengh.github.io`, `pgl.yoyo.org` | 15 | the same uBlock Origin list downloads, plus the EasyList-style cookie list |
| `addons.mozilla.org`, `versioncheck-bg.addons.mozilla.org` | 2 | extension checks |
| `doh-mullvad.quad9.net`, `am.i.mullvad.net`, `cdn.mullvad.net`, `publicsuffix.org` | 4 | DoH test, Mullvad connection check, Mullvad's update endpoint, public-suffix list |
| `dist.torproject.org` | 1 | **observed, purpose not established** (the Tor Project's distribution site); not in Mullvad's hard-facts list as such |
| Mozilla Remote Settings | **0** | Mullvad ships data and does not sync (Base Browser patch 42730) |

**Finding.** Veilryn sent about **143 requests to Mozilla's Remote Settings** in 150 seconds against
Mullvad's none, and **22 of the 35 collections were for features Veilryn does not use** (AI prompts,
translations, new-tab sponsors, top sites, search telemetry, device lists, password recipes, language
dictionaries, ...). Turning those features off with their own prefs did **not** stop the syncing (tested
with 13 prefs: no collection disappeared), so prefs are not the way.

**Fix (patches/0013, JavaScript only):** `services.settings.veilryn.allowed_collections`. Remote
Settings now syncs only the collections it names (`bucket/*` allows a whole bucket). Veilryn's default keeps
everything that protects you: **every** `security-state/*` and `blocklists/*` collection (so a new certificate
or blocklist collection is never missed), the tracking-protection data (lists, anti-tracking and query
stripping, URL-classifier skip and exception lists, cookie-partitioning exceptions, bounce-tracking
exceptions, search-hijack blocklist) and add-on manager settings. A security review pointed out that my first
list named collections one by one and missed several that exist in Firefox 160; the list is now by bucket and
includes them. Deliberately left out: fingerprinting-protection-overrides (Veilryn turns remote overrides
off), webcompat-interventions (Mozilla-pushed page fixes) and doh-config/doh-providers (the user picks the
resolver). **Trade-off to remember:** a collection not on the list stops receiving updates until the next
Veilryn release, so the list must be revisited at each Firefox update. **Measured: 35 collections
requested before, 13 after** (22 gone, none new; the certificate and tracking-list downloads are unchanged).
The other collections keep the data shipped in the browser; clearing the pref (empty) restores Mozilla's
behaviour. **Not verified:** long-term effects (for example, search-engine definitions will not update
between releases, which is acceptable for a browser that ships DuckDuckGo).

**Not changed, and why:** the 86 certificate-revocation files and the tracking-protection lists are the
protection itself. The uBlock Origin list downloads use third-party CDNs (jsDelivr, GitHub Pages, GitLab
Pages, Cloudflare Pages): they are required for the ad blocker to work, but they do reveal your IP to those
hosts on each list update; a "download lists through one host" option is a possible later change.

## 13. Stage 4 progress (settings and dashboard)

Verified by opening Settings > Veilryn in the built browser (screenshot, not just a code check).

| Where | What |
|---|---|
| Fingerprinting group (the "fingerprint-sensitive" tier) | New group text: everything here changes what websites can see and turning a protection off makes you easier to recognise. New switches **Allow WebGPU** and **Allow Web MIDI** (off by default), each saying it makes you easier to recognise. Letterboxing and dark-mode text updated |
| Network privacy group ("advanced" tier, below the recommended levels) | **Connect to a site only when I open it** (speculative connections), **Update only the lists that protect me** (Remote Settings allowlist, with the measured 13-of-35 figure) and **Block Windows sign-in (NTLM and Kerberos)**; group text says none of this hides your IP |
| Privacy Dashboard ring tooltip | The "Resist fingerprinting" line now says what is still visible when it is on, read from the real prefs (exact window size, dark mode, WebGPU, Web MIDI). **Code only: not yet seen in a running panel** |

**A bug found on the way (not mine to Mullvad, but it mattered):** the whole Settings > Veilryn pane
rendered **blank**. `veilryn.update.check` was used by the Updates setting but never registered, so
the page threw "PreferenceNotAddedError" and drew nothing. Registered it; the pane now shows every
group. This had gone unnoticed because the pane had not been opened in a real window since the
Updates group was added. A check that compared every pref the file uses with the registered list now
passes.

**Switches verified (clicked in a real window, prefs read after a normal close):** Allow WebGPU on gave
`dom.webgpu.enabled=true`; Connect-only-when-I-open off gave `speculative-parallel-limit=20`; Update-only-
needed-lists off gave an empty allowlist; Block NTLM on gave `block_ntlm_negotiate=true`; Letterboxing off gave
`letterboxing=false`. Turning the lists and connection switches off and on again left no user value, so
they return to the defaults. **Not yet verified:** the dashboard tooltip text (code-checked only). **Still open:** DNS-over-HTTPS modes,
privacy-first session mode, the recommended-extension configuration and extension permission review.

## 14. Decisions you made, and what was done

| Your decision | Result |
|---|---|
| Privacy-first session mode: **default on for new installs** | **Done and tested.** New profiles clear history, cookies and cache when Veilryn closes (`privacy.sanitize.sanitizeOnShutdown`); existing profiles are never changed; a one-time infobar says so and offers "Keep my history" and "Settings"; a switch in Settings > Veilryn controls it. Tests in real windows: a new profile's cookie did **not** survive a normal close and reopen; an existing profile's cookie **did**. Bookmarks, saved passwords and settings are not part of what is cleared |
| DNS over HTTPS: **build it** | **Reassessed: Firefox 160 already has the modes** (Default, Increased, Maximum, Off, provider list, custom resolver) under Privacy and security, so Veilryn does not copy them. Added a Settings > Veilryn row that shows the **real** mode and opens Firefox's page. Tests: Maximum with Quad9 loaded example.com; Maximum with a dead resolver never loaded the page (**no fallback to normal DNS**); Increased with a dead resolver loaded it (falls back silently, as designed). **Finding:** Firefox labels "Default protection" as "Use secure DNS in regions where it's available", but in Veilryn that rollout is not used (the idle capture showed no DoH requests), so Default means the system's DNS; the new row says so |
| Updater: **start a design** | Done: [updater-design.md](updater-design.md) (threat model, options, recommendation, verification plan). **No code written.** It needs five decisions from you (consent model, hosting, key custody, code-signing certificate, release cadence) |

## 15. Tor-mode leak test with hostile page behaviour (Stage 5, proxy bypass)

**Method.** The built browser ran in a Tor-mode profile. A local HTML file (not a network page) waited 100
seconds for Tor to bootstrap and then tried, from page script: plain no-CORS fetches to
`check.torproject.org` and `example.com`, a CORS fetch, a WebSocket, WebRTC with a Google STUN server, a
fetch to an IPv6 literal, `sendBeacon`, `EventSource`, and `dns-prefetch`/`preconnect`/`prefetch` hints in the
page head. For 175 s the operating system's TCP connection table and UDP endpoint table were sampled every
400 ms for the browser's processes (and their children). The page wrote its results into the window title.

| Result | Value |
|---|---|
| Browser processes' non-loopback TCP connections | **0** |
| Browser processes' non-loopback UDP endpoints | **0** |
| `tor.exe`'s outside connections | 5 (the Tor network) |
| No-CORS fetches to `check.torproject.org` and `example.com` | both completed (`opaque`), so the Tor path worked while the test ran |
| WebRTC | **`RTCPeerConnection` does not exist** (off by design in Tor mode) |
| WebSocket, IPv6 literal, EventSource | errors (not connections; whether the Tor network or a server refused them was not determined) |
| CORS fetch to `check.torproject.org/api/ip` | `TypeError` (a cross-origin rule for a file: page; not a network leak) |

**Limits.** This is one run. The sampling can miss a connection that lives under 400 ms; it sees TCP
connections and UDP *endpoints* but not UDP packets, so it **cannot prove DNS goes through Tor** (that needs a
packet capture with administrator rights, still not done). A first attempt that used a `data:` page
never ran (Firefox blocks top-level `data:` URLs from the command line), so its zero was meaningless and is not
counted. Still open: service-worker, extension and background-request cases, and Base Browser's drag-and-drop
(patch 42835) protection.

## 16. Security levels (spec section 10), with NoScript and uBlock Origin

**What was built.** Settings > Veilryn > **Security level**: Balanced, Strict, Maximum (and "Custom" when a related
pref was changed by hand). It is Mullvad's Standard / Safer / Safest, taken from the shipped source
(`SecurityLevel.sys.mjs`), not from memory:

| Level | JavaScript engine and fonts | NoScript policy |
|---|---|---|
| Balanced (Mullvad Standard) | Firefox defaults | everything allowed |
| Strict (Safer) | JIT off, MathML off, Graphite and OpenType-SVG off | sites on **plain http** may not run script, media, WebGL, WebAssembly or fetch; https sites may run script, fonts, frames |
| Maximum (Safest) | the same plus SVG off | only frames and the basics, on every site |

Pieces: `privacy/modules/VeilrynSecurityLevel.sys.mjs` (new); `patches/0014` (Base Browser patch 40069, extension
message helpers, hand-merged); `patches/0015` (lists the new group in Settings); NoScript added to
`policies.json` as a **force-installed** add-on from addons.mozilla.org, the same way uBlock Origin is
installed. Force-installed so that Strict and Maximum cannot be silently switched off by disabling NoScript.

**Tested in real browser profiles (fresh profile per level, NoScript and uBlock Origin installed at first start):**

| Test page (served over plain http) | Balanced | Strict | Maximum |
|---|---|---|---|
| page's own inline script ran | **yes** | **no** | **no** |
| script file from the same server ran | **yes** | no (never requested) | no (never requested) |
| image from the same server loaded | yes | yes | yes |

**uBlock Origin works with NoScript.** With a uBlock Origin rule blocking a stand-in tracker host
(`127.0.0.2`, added through a temporary managed setting that was removed again), at **every** level the tracker was
requested **zero** times, including at Balanced, where NoScript allowed scripts and the page's own scripts ran.
At Strict and Maximum, where NoScript blocked scripts, the control image still loaded and the tracker image was
still blocked. So the two act independently: uBlock Origin filters requests, NoScript limits what a site may run.

**Two things found while building it**

- NoScript opened its **"Welcome to NoScript" questionnaire tab** at first start. Mullvad's message to NoScript
  includes `isTorBrowser: true` (NoScript's "the browser manages the policy" mode); my first port left it out. With it,
  the questionnaire closes itself; checked in a fresh profile (only the Settings tab remained).
- That mode makes NoScript **forget per-site choices at exit** (NoScript has an option to remember them). Security
  levels are therefore best treated as a level, not a per-site allow list. Strict and Maximum users who want a site
  to work should tell NoScript to remember it, or go back to Balanced.

**Honest limits.** The JavaScript-engine switches (JIT and so on) apply after a restart, and the setting says so.
I tested **plain-http pages** (the only kind my local server can serve) for the Strict rule that http sites run no
script; I did **not** test that an **https** page does run scripts at Strict, nor media click-to-play, nor font
and MathML rendering at the higher levels. NoScript is a new first-run download from `addons.mozilla.org` (added to
the network inventory). NoScript's licence (GPL) means Veilryn installs it from the add-on site rather than
redistributing it. The Tor-mode profile uses the same module and the same default (Balanced); a stricter default for
Tor mode is a decision for you.

**Security review of the first version, and what changed.** (1) The NoScript listener fired once, so a NoScript that
restarted mid-session (reload or update) would have run on its stock policy. It now re-arms after every "started"
message, also sends once at startup in case NoScript is already running, and keeps a `noscriptApplied` flag.
(2) The reviewer asked for `javascript.options.asmjs`; **that pref does not exist in Firefox 160** (searched the pref
lists and the JavaScript engine's pref glue), so there is nothing to set for asm.js. Its second point is right and
done: `wasm_baselinejit` and `wasm_optimizingjit` are now off at Strict and Maximum, so "JIT off" holds even if a
site may run WebAssembly. Re-tested after the change: scripts run on the http test page at Balanced and not at
Strict, and the Strict prefs written include both WebAssembly switches. Not done: showing "unverified" in the
Settings text when NoScript has not acknowledged the policy (the flag exists; the display does not).

## 17. Extension permission review (spec section 12)

**Method.** Permissions read from the add-on database (`extensions.json`) of a real Veilryn profile after first
start (the two AMO add-ons), and from the manifests in this repo (the two Veilryn add-ons). Not guessed.

| Extension | Permissions it holds | Needed? |
|---|---|---|
| uBlock Origin 1.77.4 | `<all_urls>`, `webRequest`, `webRequestBlocking`, `webNavigation`, `tabs`, `storage`, `unlimitedStorage`, `alarms`, `dns`, `menus`, `privacy`, `publicSuffix`; plus fetch access to easylist.to, fanboy.co.nz, filterlists.com, github.com, reddit r/uBlockOrigin | Yes, it filters every request. Declares `data_collection: none`. |
| NoScript 13.6.39 | `<all_urls>`, `webRequest`, `webRequestBlocking`, `webRequestFilterResponse` (+ service-worker script), `scripting`, `webNavigation`, `tabs`, `contextMenus`, `storage`, `unlimitedStorage`, `dns`; optional `privacy` | Yes, it limits what every site may run. |
| Veilryn Dark Mode 0.4.0 | `<all_urls>` content script, `tabs` | Content script yes. `tabs` is used only to read the page address in the background; **not tested whether it can be dropped**, so left. |
| Veilryn Consent 1.0.0 | `<all_urls>` content script, `tabs`, web-accessible `engine/*.js` | Same. The web-accessible files are reachable only by a page that knows this profile's random extension ID. |

**Findings**

1. **Both Veilryn add-ons see every page.** Unavoidable for a dark mode and a banner clicker; the cost is that they can
   be detected by page scripts (already in section 5) and, if compromised, read every page. Both are built from this
   repo, signed with the browser's own build, and carry no network permission, so they cannot send data out themselves.
2. **`<all_urls>` on four add-ons is the normal price of this feature set.** Mullvad ships two of these (uBlock Origin,
   NoScript) and removes the ability to install others; Veilryn keeps the extension ecosystem, so users can add more.
3. **uBlock Origin and NoScript hold `dns`.** That API lets an add-on resolve host names through the browser. In Tor
   mode the browser's resolver goes through Tor's SOCKS proxy, so it is not a leak path by itself; **I did not test
   `dns.resolve` from these add-ons in Tor mode.**
4. **New network contact:** uBlock Origin downloads filter lists from the hosts above. They were already in the network
   inventory (section 5.9); NoScript's first-run download is in section 16.

**Not built (named, not hidden):** a broad-host warning on install, an update-time permission prompt, a per-site access
control and a curated extension list. Firefox's own install prompt already lists permissions and re-prompts when an
update adds one; a Veilryn-specific layer on top was not designed or tested.

**Update: Veilryn's own add-ons are now opt-in.** Dark mode and Cookie and Consent Management still ship inside the
app but are **no longer installed by default** (`patches/0016` leaves them out of the built-in auto-install list).
In the Veilryn menu their chips read "Add-on not installed"; clicking one installs it
(`VeilrynPrivacy.setOptionalAddon`, via `AddonManager.installBuiltinAddon`). Tested in a fresh profile: neither
installed at first start; after installing both, both were active after a restart; uninstalling dark mode removed
only dark mode. **Not tested:** the chip's appearance on screen, and that the installed add-ons still change pages
(the same add-on code, but I did not rerun the dark-mode and consent page tests after this change). The side buttons
"Consent choices" and "Dark mode settings" are greyed out until the add-on is installed, with an Install button beside
each (Uninstall once installed; settings are kept). Checked by rendering the panel's real code against a fresh profile:
chips read "Add-on not installed", buttons greyed and labelled Install; after installing dark mode its button
turned live and Uninstall appeared; after removing it, back again. Not checked: how it looks on screen, or a real click.

## 18. Leftover items from sections 5, 11 and 15 (this round)

**Tor mode: extension `dns.resolve`.** uBlock Origin and NoScript hold the `dns` permission, and Firefox's
`dns.resolve` API calls the browser's resolver directly (`ext-dns.js`). Tested in a Tor-mode profile: the same call
(`Services.dns.asyncResolve`) for two made-up host names was **refused with `NS_ERROR_UNKNOWN_PROXY_HOST`** and
the resolver log (`nsHostResolver`) shows no lookup for either name. So with SOCKS remote DNS on, an add-on cannot
force a local name lookup. Not tested: service workers and background requests as separate cases (they use the same
proxy settings; the connection-table test in section 15 covers everything the browser did in its window). Packet
capture of DNS (needs administrator rights) is still not done.

**Fingerprinting: decided not to port, with reasons.**
- *Mullvad's fixed 1400x800 start window.* Needs Base Browser's letterboxing patches (many files). Veilryn's
  letterboxing already rounds the page area to buckets (section 11, measured); the start size is a smaller gain.
- *Font allow-list (BB 43322).* Unchanged from section 11: no rendering test, risk of missing glyphs.
- *WebGL comparison.* Mullvad's WebGL did not start on this machine, so no side-by-side is possible here.

**Telemetry at compile time.** `MOZ_TELEMETRY_REPORTING` defaults to "on only for official Mozilla builds"
(`toolkit/moz.configure`), and Veilryn's build is not official, so that define is **not set in this build**
(checked in the build configuration). `MOZ_DATA_REPORTING` (the Settings screens and prefs for data reporting) is
still on; removing it needs a full rebuild and only changes the UI. Not done.

**UNC paths.** No pref exists in Firefox 160 (section 7, corrected). Blocking needs an engine patch to the file
protocol; not done. Exposure: a `file://server/share` address typed or opened by the user; web pages cannot load
`file:` URLs.

**NoScript status in Settings.** At Strict or Maximum the Security level setting now says "NoScript has not
confirmed this level yet..." when NoScript has not acknowledged the policy in this session. Built; not looked at on
screen.

## 19. Signed updater (docs/updater-design.md, option B), built and tested with throwaway keys

**Decisions you made:** notify and one click; files on GitHub (Releases for the installer, GitHub Pages for the
signed `latest.json` and `latest.json.sig`); signing keys on a hardware token; follow Firefox's four-week cadence.

**Built.** `VeilrynUpdateVerify.sys.mjs` (Ed25519 signature check with two accepted keys, manifest shape and
dates, version check, SHA-256 and size check), `VeilrynUpdates.sys.mjs` (fetch, verify, "Update now" button,
download, verify, start the installer), `build/update-sign.mjs` (makes the manifest, signs it; key generation for
**test keys only**). The public key list in the browser is **empty**: the real keys do not exist yet. While it is
empty the browser keeps today's behaviour (a notice with a link to the release; it installs nothing) and never
uses the signed path.

**Tested** (local server on 127.0.0.1, throwaway keys, the real browser code):

| Case | Result |
|---|---|
| validly signed newer manifest | accepted; installer downloaded, checksum verified, launched (stubbed) |
| signed by the backup key | accepted |
| same version / validly signed **older** version | "up to date", nothing offered |
| **expired** manifest | refused ("expired") |
| signed by an **unknown key** | refused ("signature") |
| manifest changed after signing (one field) | refused ("signature") |
| manifest for another platform | refused |
| installer changed by **one byte** | refused ("checksum"), installer **not launched** |
| server unreachable | "Couldn't reach the update server"; browser unaffected |
| request contents | 21 requests: **no Cookie, no Referer**; it sends the normal user agent (which names Veilryn and its Firefox version), `Sec-GPC` and `Accept-Language` |

**Not done or not verified:** real keys and a real release (nothing is signed for production); the installer was
**stubbed** in the test (never actually run), so how `setup.exe` behaves when started from a running Veilryn is
untested; the "Update now" notification was not looked at on screen; only Windows x64 has an installer entry; the
Windows code-signing certificate (SmartScreen) is a separate purchase you have not decided; no
incremental (MAR) updates (option A, later).
**To go live:** generate the two keys on the token, put the two public keys in `UPDATE_PUBLIC_KEYS`, rebuild,
publish a signed manifest at the Pages address, and test once with a real installer.

**Superseded in part (cross-platform update trust).** Section 19 describes the first updater, in which two keys signed
every release and the installer was Windows-only. It now has a shared root and per-operating-system delegated keys,
`os`/`arch`/`channel` in every manifest, and a separate adapter per OS: see `docs/update-architecture.md` and
`docs/update-signing.md`. `build/update-sign.mjs` was removed; `build/release-sign.mjs` replaces it. The tests in
section 19 were re-run in the new form (18 cases, all as expected).
