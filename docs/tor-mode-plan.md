# Optional Tor mode: source audit and architecture plan

Status: **plan only.** Nothing described here is implemented yet. Veilryn is
not equivalent to Tor Browser, and this plan explains why it cannot fully
become so (section 0).

## Sources

Read for this plan (November 2026):

| Source | What was used |
|---|---|
| Tor Browser source, branch `tor-browser-153.8.0esr-16.0-1` (Tor Browser 16.0 stable, Firefox ESR 153), `gitlab.torproject.org/tpo/applications/tor-browser`, read over git | `browser/app/profile/000-tor-browser.js`, `001-base-profile.js`; `toolkit/components/tor-launcher/*` (TorProvider, TorProcess, TorControlPort, TorDomainIsolator, TorLauncherUtil, TorStartupService); `toolkit/modules/{TorConnect,TorSettings,Moat,BridgeDB}.sys.mjs`; `toolkit/components/securitylevel/SecurityLevel.sys.mjs`; `browser/components/{newidentity,torcircuit,torconnect,securitylevel,onionservices}`; `toolkit/components/lox/Lox.sys.mjs`; `toolkit/content/pt_config.json`; `browser/components/preferences/config/letterboxing.mjs` |
| Tor Browser design document (2018 draft, Tor Browser 7 / ESR 52) | requirements, adversary model, implementation sections 4.1-4.6 (partly from a summary; see the gaps below) |
| Tor control protocol, `spec.torproject.org/control-spec/` (commands, replies) | authentication (PROTOCOLINFO, AUTHCHALLENGE/SAFECOOKIE, hashed password, cookie), TAKEOWNERSHIP, GETINFO keys, CIRC/STREAM events, SIGNAL NEWNYM, SETCONF, STATUS_CLIENT BOOTSTRAP |
| Tor manual (2019 snapshot) | SocksPort isolation flags, ControlPort, CookieAuthentication, ClientTransportPlugin, Bridge, DisableNetwork |
| `support.torproject.org` (circumvention, bridges, first launch, signature verification, onion services, plugins FAQ) | Connection Assist, request methods, transports, onion indicators and error codes, add-on policy, signing key |
| `download.torproject.org/tor/`, `dist.torproject.org/torbrowser/16.0.3/` | Tor Expert Bundle 16.0.3 (tor 0.4.9.17), signatures and checksum files |
| `torproject.org/about/trademark/` (updated 1 Feb 2025) | rules for using the Tor name and logo |
| Tor Browser 16.0 history (701 commits) and `tor-browser-build` tag `tbb-16.0.3-build1` (Phase 0) | the classified patch list (section 4.1); pinned versions; NoScript and fonts |
| Licence files of tor 0.4.9.17, lyrebird 0.10.0, conjure, lox-rs, NoScript (Phase 0) | section 5 |
| Veilryn's Firefox 160 source (`C:\mozilla-source\firefox-160.0.1`) and this repository | every Gecko pref this plan relies on was checked to exist in Firefox 160 |

Not yet read, and needed before the relevant phase (each is marked **[verify]** where it matters):

- Design document sections 4.7 (New Identity) and 4.8; the current code was read instead, which is authoritative.
- Licences of lyrebird's Go dependencies (`go-licenses`) and of each bundled font file; checked at build time.

---

## 0. Headline findings

1. **Veilryn's Tor mode cannot blend in with Tor Browser users.** Tor Browser's
   anonymity comes from every user looking the same. Veilryn is built on
   Firefox 160; Tor Browser 16 on ESR 153. resistFingerprinting reports the
   engine's real major version (`nsRFPService::GetSpoofedUserAgent` uses
   `MOZILLA_UAVERSION`), and the engines support different web features, which
   sites can detect regardless of what the user agent says. Veilryn Tor users
   would form their own, much smaller crowd. The best Veilryn can do is make all
   *Veilryn* Tor-mode users look alike, and say so plainly. Users at high risk
   should be told to use Tor Browser.
2. **Tor Browser runs the whole browser through Tor.** Network routing, DNS,
   JIT switches (security levels), first-party isolation and letterboxing are
   all process-wide or profile-wide in Gecko. Running Tor and non-Tor tabs in
   the same browser process would need deep, new engine patches and still leave
   gaps (section 3.2). The proposed design is a **separate Veilryn instance with
   its own profile** for Tor mode, started and stopped from the normal browser.
3. **Several Veilryn features conflict with Tor Browser's model** and must be
   off in Tor mode: uBlock Origin and Firefox tracking protection (Tor Browser
   deliberately ships no blocklists: they change the request fingerprint),
   bounce-tracking protection, Veilryn Dark Mode and the consent add-on (both
   change pages detectably), Veilryn's resistFingerprinting overrides (dark mode
   visible to sites, pixel noise instead of blocking) and per-site canvas modes.
4. **Most of Tor Browser's Tor layer is reusable**: it is JavaScript under
   MPL 2.0 (launcher, control port, circuit isolation, circuit panel, New
   Identity, Connection Assist, bridges, security levels, onion services). The
   tor client and pluggable transports come signed in the official Tor Expert
   Bundle.
5. **The Tor name and onion logo are trademarks.** The policy forbids Tor marks
   in product names without written permission, allows truthful descriptive use
   ("uses the Tor network"), and requires a notice. Contacting the Tor Project
   before release is recommended (section 10).

---

## 1. Tor Browser feature inventory

Columns: **Veilryn** = present today (yes / partial / no). **Layer** = Gecko
(upstream Firefox), TB-patch (Tor Browser change to Firefox), TB-JS (Tor
Browser's own front-end modules), tor (the tor client), ext (extension).
**Reuse** = Veilryn can reuse it directly. **Off?** = can it be safely made
optional in Tor mode. **Compat / FP** = site-compatibility and fingerprint
impact. **Restart** = needs a restart to change. **Phase** = proposed phase.

### 1.1 Network routing and proxy obedience

| Feature | Protects against | How Tor Browser does it | Veilryn | Layer | Reuse | Off? | Compat | FP | Restart | Phase |
|---|---|---|---|---|---|---|---|---|---|---|
| Whole-profile SOCKS proxy to tor | real IP disclosure | `network.proxy.type=1`, `socks=127.0.0.1`, `socks_port=9150` | no | Gecko | yes | **no** | none | none | no | 1 |
| DNS through tor only | DNS leaks | `network.proxy.socks_remote_dns=true` and `network.dns.disabled=true` (blocks every local lookup) | no | Gecko | yes | **no** | none | none | no | 1 |
| DoH off | linkability via fixed resolver; interaction with dns.disabled | `network.trr.mode=5` | no | Gecko | yes | no | none | none | no | 1 |
| No proxy exceptions, localhost through proxy | local-service probing, bypass | `network.proxy.no_proxies_on=""`, `allow_hijacking_localhost=true`, `fast_path_system_direct=false`, `security.ports.banned=""` (locked) | no | Gecko | yes | no | localhost dev pages unreachable | low | no | 1 |
| No direct fallback / no bypass | fail-open on proxy failure | `network.proxy.failover_direct=false`, `allow_bypass=false` (both locked) | no | Gecko | yes | **no** | none | none | no | 1 |
| HTTP/3 (QUIC) off | UDP cannot go through tor | `network.http.http3.enable=false` | no | Gecko | yes | no | none | low | no | 1 |
| Local Network Access blocked | LAN probing from pages | `network.lna.enabled/blocking/block_trackers=true` | no | Gecko | yes | no | intranet pages | low | no | 1 |
| Speculative connections and prefetch off | DNS/connection leaks, timing | `speculative-parallel-limit=0`, urlbar/places speculativeConnect off, `prefetch-next=false`, DNS prefetch off | partial | Gecko | yes | no | slightly slower | none | no | 1 |
| Captive portal and connectivity checks off | background direct connections | `captive-portal-service.enabled=false`, `connectivity-service.enabled=false`, `captivedetect.canonicalURL=""`, `manage-offline-status=false` | yes | Gecko | yes | no | none | none | no | 1 |
| Safe Browsing off | lookups to Google outside the circuit model | all `browser.safebrowsing.*` off, URLs empty | partial | Gecko | yes | no | loses malware lists | none | no | 1 |
| Telemetry, studies, crash reports, sync, region, remote messaging off | background identifying connections | ~60 prefs in `001-base-profile.js` | mostly | Gecko | yes | no | none | none | no | 1 |
| CRLite and remote intermediates off | remote-settings downloads | `security.pki.crlite_mode=0`, `security.remote_settings.*=false` | no | Gecko | yes | no | weaker revocation | none | no | 1 |
| External protocol handlers blocked | apps opened outside tor | `network.protocol-handler.external-default=false`, warnings for mailto/news/ms-windows-store | partial | Gecko | yes | no | mailto links ask | none | no | 1 |
| UNC / SMB paths off | Windows SMB leak | `network.file.disable_unc_paths=true` | no | Gecko | yes | no | none | none | no | 1 |
| WebRTC off | IP leak via ICE/UDP | `media.peerconnection.enabled=false`; ICE prefs relay-only/proxy-only/no_host as defence in depth | partial (enhanced) | Gecko | yes | **opt-in only** (section 1.8) | video calls | medium | no | 2 |
| Media device enumeration off | device IDs, local info | `media.navigator.enabled=false` | no | Gecko | yes | opt-in | calls | medium | no | 2 |
| Socket process off (Windows) | Tor Browser disables it only because it breaks its MinGW builds (tor-browser#41683) | `network.process.enabled=false` | no | Gecko | not needed (Veilryn builds with Mozilla's standard Windows toolchain) | yes | none | none | yes | — |
| `0.0.0.0` blocked | local access | `network.socket.ip_addr_any.disabled=true` | no | Gecko | yes | no | none | none | no | 1 |

### 1.2 The tor client and its control

| Feature | Protects against | How Tor Browser does it | Veilryn | Layer | Reuse | Off? | Compat | FP | Restart | Phase |
|---|---|---|---|---|---|---|---|---|---|---|
| Launch and own tor | needing a separate install; orphaned tor | `TorProcess.sys.mjs`: `tor -f torrc DataDirectory … ClientOnionAuthDir … --defaults-torrc … GeoIPFile … +__ControlPort … +__SocksPort … __OwningControllerProcess <pid> DisableNetwork 1`; after connecting, `TAKEOWNERSHIP` then `RESETCONF __OwningControllerProcess` | no | TB-JS + tor | yes (port) | n/a | none | none | n/a | 1 |
| Control-port authentication | other local processes controlling tor | random 32-byte password per launch, passed as `HashedControlPassword`; cookie auth also supported. (SAFECOOKIE exists in the spec; Tor Browser does not use it.) | no | TB-JS | yes | no | none | none | no | 1 |
| SOCKS port flags | circuit sharing, IPv6 | `ExtendedErrors IPv6Traffic PreferIPv6 KeepAliveIsolateSOCKSAuth` | no | tor | yes | no | none | none | yes | 1 |
| Bootstrap and connection state | false "connected" claims | `STATUS_CLIENT BOOTSTRAP PROGRESS=…`; `TorConnect.sys.mjs` stages: Disabled, Loading, Start, Bootstrapping, Offline, ChooseRegion, RegionNotFound, ConfirmRegion, … | no | TB-JS | yes | no | none | none | no | 1 |
| Fail-closed | silent direct fallback | fixed proxy + `dns.disabled` + no failover: if tor dies, requests fail | no | Gecko prefs | yes | **no** | none | none | no | 1 |

### 1.3 Circuits and identity

| Feature | Protects against | How Tor Browser does it | Veilryn | Layer | Reuse | Off? | Compat | FP | Restart | Phase |
|---|---|---|---|---|---|---|---|---|---|---|
| Per-site circuit isolation | cross-site correlation by exit relays | `TorDomainIsolator.sys.mjs` registers a proxy **channel filter** and gives each request SOCKS credentials: username `<first-party site>:<userContextId>`, password = per-site nonce + per-container nonce; tor's `IsolateSOCKSAuth` (default) keeps them apart. Requests with no first party use a `--unknown--` catch-all, renewed every 10 min | no | TB-JS + tor | yes | `extensions.torbutton.use_nontor_proxy` disables it; never by default | none | none | no | 1 |
| New Circuit for This Site | a bad/slow exit for one site | new nonce for that site, then reload that tab only | no | TB-JS | yes | n/a | none | none | no | 1 |
| Circuit display | not knowing the path | `CIRC` and `STREAM` events matched by `SOCKS_USERNAME`/`SOCKS_PASSWORD`; relay data from `GETINFO ns/id/<fp>` and `ip-to-country/<ip>`; shows region, IPs, bridge type (meek, obfs4…), onion aliases; panel in `torCircuitPanel.js` | no | TB-JS | yes (restyle) | n/a | none | none | no | 1 |
| New Identity | long-term linkability | `newidentity.js`: stop JS and loads in all tabs, reset `window.name`; close tabs; clear search bar, session history, HTTP auth, crypto tokens, OCSP cache, security state, image caches, storage, site prefs/permissions; `Services.clearData.deleteData(CLEAR_ALL ^ CLEAR_PASSWORDS)`; prune connections; `last-pb-context-exited`; reload add-ons; isolator drops all nonces and sends `SIGNAL NEWNYM`; open a fresh window, close the old one. Confirmation dialog (`browser.new_identity.confirm_newnym`) | no | TB-JS | yes | n/a | closes everything | none | no | 1 |

### 1.4 Security levels

Tor Browser: `browser.security_level.security_slider` (1 = Safest, 2 = Safer,
4 = Standard), table in `SecurityLevel.sys.mjs`, plus **NoScript** policies
pushed by extension message.

| Setting | Standard | Safer | Safest |
|---|---|---|---|
| `javascript.options.ion`, `baselinejit`, `native_regexp` | on | off | off |
| `mathml.disabled` | false | true | true |
| `gfx.font_rendering.graphite.enabled`, `opentype_svg.enabled` | on | off | off |
| `svg.disabled` | false | false | true |
| `javascript.options.asmjs` | off | off | off |
| NoScript, HTTPS sites | everything | fetch, font, frame, object, other, **script** (no media, WebGL, Wasm) | frame, other only (no script) |
| NoScript, HTTP sites | everything | frame, font, object, other (**no script**) | frame, other only |

Veilryn: **no.** Layer: TB-JS + ext (NoScript). Reuse: yes (needs NoScript
bundled, or an equivalent built into Veilryn). Off: the level itself is the
setting. Compat: Safer breaks many sites, Safest most. FP: the level is
detectable; users at one level look alike. Restart: no (some JIT changes apply
to new pages only). Phase 2.

### 1.5 Fingerprinting

Tables 1.5 to 1.9 are condensed. Unless a row says otherwise: the protection
is a Gecko pref or Gecko code Veilryn already compiles and can reuse as-is; it
changes without a restart; it should **not** be user-disablable while Tor mode
is connected, because doing so makes the user stand out from other Tor-mode
users (fingerprint impact: high when changed); and its compatibility cost is
noted in the row where there is one.

Tor Browser locks `privacy.resistFingerprinting=true` and
`exemptedDomains=""`. Most protections below come from RFP in Gecko, which
Veilryn already compiles.

| Feature | How Tor Browser does it | Veilryn today | Layer | Notes for Tor mode | Phase |
|---|---|---|---|---|---|
| User agent / platform | RFP: one UA per OS family, real major version; en-US `Accept-Language` with `privacy.spoof_english` | RFP on | Gecko | consistent across headers and JS by RFP; **version differs from Tor Browser** (section 0) | 3 |
| Timezone | RFP: `Atlantic/Reykjavik` (UTC) | yes | Gecko | same as Tor Browser | 3 |
| Locale | RFP en-US JS locale; `intl.locale.requested=""`; spoof_english prompt | partial | Gecko | | 3 |
| Screen and window size | RFP + **letterboxing** (`letterboxing=true`, `vcenter`, `gradient`, `rememberSize=false`, `resizeWarnings=3`); new windows rounded | RFP yes, letterboxing **off** | Gecko + TB-patch (vcenter/gradient/settings group) | enable in Tor mode | 3 |
| Canvas | RFP: extraction blocked until permitted (prompt) | Veilryn patch 0006/0009: blocking switch, per-site noise | Gecko (+ Veilryn patch) | Tor mode must use stock behaviour: block + prompt, no noise, no per-site modes | 3 |
| WebGL | RFP strings; `webgl.enable-webgl2=false`; NoScript blocks WebGL at Safer | partial | Gecko | | 3 |
| WebGPU | `dom.webgpu.enabled=false` | default | Gecko | | 3 |
| Fonts | bundled font set (Arimo, Tinos, Cousine, Noto, STIX Two Math) with `gfx.bundled-fonts.activate=1` and `font.name-list.*` for every script; RFP font visibility | Chakra Petch in UI only | Gecko + build (fonts shipped by tor-browser-build) | needs the same font files bundled **[verify licences: Apache/OFL]** | 3 |
| Audio | RFP targets | yes | Gecko | | 3 |
| Hardware (cores, memory, touch, pointer) | RFP | yes | Gecko | | 3 |
| Battery, gamepad, VR/XR, WebMIDI, NetInfo | `dom.vr.*`, `dom.webmidi.enabled=false`, `dom.netinfo.enabled=false`; RFP for the rest | partial | Gecko | | 3 |
| WebAuthn | `security.webauth.webauthn=false` | no | Gecko | breaks passkeys | 3 |
| Keyboard layout, timing | RFP | yes | Gecko | | 3 |
| Media codecs | `media.hevc.enabled=false`, HLS off, EME/Widevine off | partial | Gecko | | 3 |
| Window move/resize, popups | `dom.disable_window_move_resize`, `browser.link.open_newwindow.restriction=0` | no | Gecko | | 3 |
| System colours / theme | RFP; `widget.non-native-theme.use-theme-accent=false`; `document_color_use=1` | partial (Veilryn exposes dark mode) | Gecko | Veilryn's `-CSSPrefersColorScheme` override must be off | 3 |
| Service workers, push, XSLT | `dom.serviceWorkers.enabled=false`, `dom.push.enabled=false`, `dom.xslt.enabled=false` | no | Gecko | breaks offline apps | 2 |

### 1.6 State separation, storage and disk avoidance

| Feature | How Tor Browser does it | Veilryn | Layer | Off? | Phase |
|---|---|---|---|---|---|
| Separate profile | Tor Browser is its own install and profile | no | — | no | 1 |
| Always private browsing | `browser.privatebrowsing.autostart=true` (no history, cookies end with the session) | no | Gecko | could allow "keep history" with warning | 2 |
| No disk cache | `browser.cache.disk.enable=false`, media memory cache, `security.nocertdb=true`, `permissions.memory_only=true` | no | Gecko | no | 2 |
| First-party isolation | `privacy.firstparty.isolate=true`, `cookieBehavior=1` | Veilryn uses Total Cookie Protection (`cookieBehavior=5`) | Gecko | no | 2 |
| TLS session identifiers off | `security.ssl.disable_session_identifiers=true` | no | Gecko | no | 2 |
| Referrers | `XOriginTrimmingPolicy=2`, `defaultPolicy=2`, `hideOnionSource=true` | partial | Gecko | | 2 |
| Forms, passwords, autofill off | `signon.rememberSignons=false`, `browser.formfill.enable=false`, all formautofill off | no | Gecko | user choice | 2 |
| Session restore off | `sessionstore.privacy_level=2`, `resume_from_crash=false` | no | Gecko | | 2 |
| Downloads | always ask, temp dir, not added to recent docs, delete temp on exit; Tor download warning (`browser.download.showTorWarning`) | partial | Gecko + TB-JS | | 2 |
| Storage quota | `dom.quotaManager.temporaryStorage.fixedLimit=50 MB` | no | Gecko | | 2 |
| Clipboard | private data not kept in OS clipboard history | no | Gecko | | 2 |
| Backups, thumbnails, Windows jump lists | off | no | Gecko | | 2 |

### 1.7 HTTPS and onion services

| Feature | How Tor Browser does it | Veilryn | Layer | Phase |
|---|---|---|---|---|
| HTTPS-Only | `dom.security.https_only_mode=true` (and pbm), `https_first_add_exception_on_failure=false`, onions exempt (`upgrade_onion=false`) | HTTPS-Only on | Gecko | 2 |
| TLS hardening | `require_safe_negotiation`, deprecated TLS locked off, `cert_pinning.enforcement_level=2`, enterprise roots off, OS client certs off | partial | Gecko | 2 |
| Onions are secure contexts | `dom.securecontext.allowlist_onions=true` | no | Gecko | 4 |
| `.onion` blocked outside Tor | `network.dns.blockDotOnion` (Gecko default) | yes (default) | Gecko | — |
| Onion-Location | `OnionLocationChild/Parent.sys.mjs`: header or meta tag on an HTTPS non-onion page shows an ".onion available" button; never automatic | no | TB-JS | 4 |
| Onion client authentication | key prompt in the URL bar, saved-keys dialog, `ClientOnionAuthDir` | no | TB-JS + tor | 4 |
| Onion aliases (SecureDrop) | `OnionAliasStore.sys.mjs` | no | TB-JS | 4 (optional) |
| Onion error pages (0xF0-0xF7) | SOCKS `ExtendedErrors` mapped to error codes and pages | no | TB-patch: TB 30237 (adds the codes in `ErrorList.py`, `nsSOCKSIOLayer.cpp`, `nsDocShell.cpp`; Firefox 160 has none) | 4 |
| Onion indicators | onion icon variants for HTTP, HTTPS, mixed content, bad certificates | no | TB-patch/JS | 4 |

### 1.8 Connection assistance and censorship circumvention

| Feature | How Tor Browser does it | Veilryn | Phase |
|---|---|---|---|
| Built-in bridges | `pt_config.json`: lyrebird for obfs4/meek_lite/webtunnel (and obfs2/obfs3/scramblesuit, which are obsolete and should not be offered), lyrebird for snowflake, `conjure-client` for conjure; 7 obfs4, 1 meek, 2 snowflake bridge lines | no | 4 |
| Request bridges (Moat) | `Moat.sys.mjs` talks to `https://bridges.torproject.org/moat` through a meek connection fronted by a CDN (`bridgedb_targets`), with a CAPTCHA | no | 4 |
| Lox | `Lox.sys.mjs` + WebAssembly module: invitation-based bridge distribution | no | 4 (later) |
| Connection Assist | region-based automatic choice (for example Snowflake, then WebTunnel, then obfs4), "Try a bridge" | no | 4 |
| Proxy / firewall settings | `torbrowser.settings.proxy.*`, `firewall.allowed_ports` → tor `Socks5Proxy`/`HTTPSProxy`/`ReachableAddresses` | no | 4 |
| Tor log viewer | `torLogDialog` | no | 4 |

### 1.9 Extensions

Tor Browser bundles NoScript only, hides its button (`extensions.hideNoScript`),
restricts install scopes (`extensions.enabledScopes=5`,
`autoDisableScopes=0`), turns off recommendations, and **discourages** but does
not block other add-ons ("strongly discouraged… can harm your privacy").
Tor Browser 16.0.3 bundles NoScript only; the uBlock Origin entry in
`tor-browser-build` is for Mullvad Browser. Veilryn today bundles uBlock Origin, Veilryn Dark
Mode and the consent add-on. Phase 2.

### 1.10 Updates

Tor Browser updates itself over Tor with certificate pinning (design document
5.4) and ships a new release roughly monthly. Veilryn has no self-updater (it
publishes releases on GitHub); in Tor mode its opt-in update notice must go
through Tor like every other request (it does automatically once the profile
is proxied), and the tor version bundled in each Veilryn release must be kept
current (section 7). Phase 1 (routing), Phase 5 (release process).

---

## 2. Veilryn versus Tor Browser

| Area | Tor Browser 16.0 | Veilryn today | After this plan |
|---|---|---|---|
| Engine | Firefox ESR 153 + TB patches | Firefox 160 + Veilryn patches | unchanged (separate anonymity set) |
| Network | everything through tor, DNS disabled, fail-closed | direct | Tor mode: same as Tor Browser |
| Circuit isolation | per first party + container | n/a | same (ported) |
| Fingerprinting | RFP locked, letterboxing, bundled fonts, uniform | RFP with Veilryn overrides, no letterboxing, own fonts | Tor mode: stock RFP, letterboxing, bundled fonts |
| Blocklists | none (uniformity) | uBlock Origin + strict tracking protection | Tor mode: off by default |
| Storage | always private, memory only | normal | Tor mode: same as Tor Browser |
| Security levels | 3 levels + NoScript | none | ported |
| Extensions | NoScript only | uBO, dark mode, consent | Tor mode: NoScript only by default |
| Onion services, bridges | full | none | ported |

---

## 3. Proposed architecture

### 3.1 Tor mode as a separate Veilryn instance (recommended)

- **One install, two profiles.** Tor mode runs the same `firefox.exe` with its
  own profile (`<profiles>/veilryn-tor`) in its own process, like a second
  browser. Normal Veilryn is untouched.
- **Tor configuration is applied before any network activity**: a
  `profile-after-change` component in the Tor profile sets Tor Browser's pref
  set on the default branch and **locks** the security-critical ones (proxy,
  DNS, failover, bypass, RFP, FPI, WebRTC off). It then checks them; if any is
  wrong it sets the browser offline and shows an error (fail-closed).
- **Defence in depth in Gecko** (new Veilryn patch): when the Tor-mode pref is
  set, `nsProtocolProxyService` refuses to return a direct connection for any
  channel, and the DNS service refuses local resolution even if prefs are
  changed at runtime.
- **The tor client** is bundled (section 5) and launched by a port of
  `TorProcess`/`TorProvider`/`TorControlPort`; the control port listens on
  127.0.0.1 on a **random free port** (avoids clashing with a running Tor
  Browser on 9150/9151), authenticated with a fresh random password; on Linux
  and macOS a Unix socket in the profile directory.
- **Address-bar Tor button**:
  - in a normal window: "Tor off". Clicking opens (or focuses) the Tor-mode
    instance.
  - in a Tor-mode window: *Connecting* (progress from bootstrap events) →
    *Connected* only after bootstrap reaches 100% **and** a test circuit is
    built; *Disconnected / failed* when tor exits or loses the network, with
    Retry and "Close Tor mode". Clicking while connected offers to close Tor
    mode (all Tor windows).
  - the **circuit button** next to it appears only when connected.
- **Clear marking**: every Tor-mode window carries a permanent "TOR" marker in
  the title bar and address bar, and a different taskbar icon variant, so a
  Tor window can't be mistaken for a normal one.
- **Reused Tor Browser modules** (ported as Veilryn patches, restyled to the
  monochrome design): TorProvider, TorControlPort, TorProcess, TorParsers,
  TorLauncherUtil, TorDomainIsolator, TorConnect, TorSettings, Moat, BridgeDB,
  Lox, SecurityLevel, newidentity, torCircuitPanel, onionservices.

### 3.2 Alternative considered: Tor tabs inside the normal browser

Routing only some tabs through tor (a dedicated private or container context,
like some other browsers do) was rejected because:

- `network.dns.disabled`, HTTP/3, speculative connections, Safe Browsing,
  OCSP and certificate fetches, favicons, PDF.js, extension background requests
  and service workers are configured browser-wide; each would need per-context
  engine patches, and any missed path leaks.
- Security levels change JavaScript engine settings for the whole process.
- First-party isolation, letterboxing and resistFingerprinting state are
  global or per-profile.
- Extensions installed for normal browsing would also see Tor tabs.

### 3.3 Data and lifecycle

- Tor profile: always private browsing; nothing kept after the Tor-mode
  instance closes unless the user opts in (section 1.6).
- tor `DataDirectory` (guard state, consensus cache) is kept between runs, as
  in Tor Browser; deleting it is offered in Advanced settings.
- Closing Tor mode: `SIGNAL SHUTDOWN` to tor, close all Tor windows.
- If the normal browser quits, Tor mode keeps running (separate process);
  tor exits with its owning browser process.

---

## 4. Firefox patches required

| Patch | Purpose | Effort |
|---|---|---|
| Tor-mode startup component (prefs, locks, verification, offline on failure) | fail-closed configuration | medium |
| Proxy-service and DNS guards when Tor mode is on | defence in depth against direct connections | medium (C++) |
| Port of the tor-launcher modules + `components.conf`, `moz.build`, `jar.mn` | tor process and control | large (mostly reuse) |
| TorDomainIsolator port | circuit isolation | small (reuse) |
| Circuit panel, address-bar buttons, New Circuit, New Identity | UI | medium (reuse + restyle) |
| Security levels + NoScript bundling and messaging (`torSendExtensionMessage` equivalent) | security levels | medium |
| Letterboxing: vertical centring, gradient, remembered size, settings group | Firefox 160's `RFPHelper` has none of these | medium (6 BB patches, section 4.1) |
| Onion error pages from SOCKS extended errors | onion UX | medium (part of TB 30237) |
| Onion-Location, onion auth prompt, onion indicators | onion services | medium (reuse) |
| Download warning, external-app warnings | proxy obedience | small |
| Bundled fonts and font lists | font fingerprint | small code, build work |
| Make Veilryn's own patches neutral in Tor mode (canvas switch, FPP overrides, panel features) | uniformity | small |
| Tor Browser's privacy patches classified in section 4.1 | everything else Tor Browser changes | see 4.1 |

### 4.1 Tor Browser 16.0's patch list, classified (Phase 0)

Read from the history of `tor-browser-153.8.0esr-16.0-1`: **141 "BB" patches**
(Base Browser, the privacy layer shared with Mullvad Browser) and **92 "TB"
patches** (Tor), on top of ESR 153 plus Mozilla security backports. Android-,
CI-, branding-, localisation- and build-system-only patches are left out
below (about half of the total). Desktop Tor Browser uses the JavaScript
`TorProvider`; the newer Rust "tor integration" is not one of the desktop
provider types in 16.0, so Veilryn ports the JavaScript path.

**Needed for Phase 1 (connecting safely)**

| Patch (BB/TB) | Why Veilryn needs it |
|---|---|
| BB "Prevent potential proxy bypass cases" | engine-level bypass fixes; must be ported and re-checked against Firefox 160 |
| BB "Prevent non-Necko network connections" | blocks connections that don't go through Firefox's network stack |
| TB "Prevent DNS proxy bypasses caused by Drag&Drop" | DNS leak on drag and drop |
| BB "Create an actor to filter file data transfers" | companion to the above |
| BB "Prevent speculative connect that violated FPI" | connection made before isolation applies |
| BB "Make WebRequest … First-Party aware" | extensions see and route requests per first party |
| BB "Prevent probing installed applications", "Limit remote access to content accessible resources", "Block requests to chrome://*/locale" | local fingerprinting and leaks |
| BB "Disable NTLM and Negotiate HTTP Auth" | Windows authentication can leak identity |
| TB "Disable remoting by default" | the Tor instance must never take commands from, or hand URLs to, the normal Veilryn instance |
| TB tor-launcher, TorSettings, DomainIsolator, circuit display, New Identity, about:torconnect, "external tor provider notification", "prompt when we fail to apply Tor settings" | the Tor layer itself (MPL, reused, restyled) |

**Phase 2 (privacy model)**

| Patch | Purpose |
|---|---|
| BB "Implemented the Security Level component", "Hide NoScript's toolbar button", "Prevent NoScript from being removed/disabled", "Add helpers for message passing with extensions" | security levels with NoScript |
| TB "Add security warning when downloading a file" | downloads opened outside the browser can reveal the IP |
| BB clipboard patches ("Empty browser's clipboard on shutdown", "Omit the source URL when copying", "copy only the image contents") | traces outside the browser |
| BB "Do not offer to save signatures by default in Private Browsing Mode" | disk avoidance |
| TB "Implement Basic Crypto Safety" | warns when a copied cryptocurrency address may have been swapped on an HTTP page |

**Phase 3 (fingerprinting)**

| Patch | Purpose |
|---|---|
| BB letterboxing series (6 patches: direct browser sizing, settings UI, remember size, shrink on click, size indicator, maximisation warning) | letterboxing as in Tor Browser |
| BB "Customize the font visibility lists", "Tighten up fonts on Linux", "Activate app-bundled fonts in the GPU process on macOS" | font fingerprint (with the bundled fonts) |
| BB "Don't leak system scrollbar size on Windows" | Windows-specific fingerprint |
| BB "Disable WebGL readPixel() for web content" | WebGL readback |
| BB "Always return an empty string as network ID" | network ID |
| BB "Ensure English spoofing works…", "Avoid using regional OS locales", "Remove the UI to customize accept_languages" | locale uniformity |
| BB "Use Firefox in the UA in RFP-exempt request", "Modify the Contrast Control settings for RFP" | consistency |

**Phase 4 (onions and censorship circumvention)**

| Patch | Purpose |
|---|---|
| TB "Implement Onion-Location", "Add v3 onion services client authentication prompt", "Communicating security expectations for .onion", "Implement .tor.onion aliases" | onion services |
| BB "Redact onion origins from Location.ancestorOrigins" | onion address leak to embedded frames |
| TB "Implementation of bridge, proxy, and firewall settings", "Added QRCode.js" | connection settings |
| TB "Pin bridges.torproject.org domains to Let's Encrypt's root cert public key" | protects bridge requests (Moat) |

**Already covered by Veilryn, or by prefs**: Normandy, ML, IP Protection,
Firefox Labs, Relay, sync, about:firefoxview, crash-report pings (Veilryn's
no-phone-home work or Tor-profile prefs). Remote Settings: Tor Browser patches it to
use local dumps only; Veilryn's Tor profile must do the same or disable the
features that depend on it **[decide in Phase 1]**.

**Not needed**: Tor Browser branding, about:tor home page, manual, updater
and MAR keys, CI, linters, mozharness, Android, Gitlab templates.

Rebasing cost: Tor Browser's patches target ESR 153, Veilryn is on 160 and
moves with Firefox releases. Every Firefox update can break the ported code;
expect ongoing work on each release.

## 5. Reusable Tor components

Versions are those Tor Browser 16.0.3 pins in `tor-browser-build` (tag
`tbb-16.0.3-build1`); licences were read from each project's repository
(Phase 0, 2026-11-27).

| Component | Version (16.0.3) | Source | Licence |
|---|---|---|---|
| tor | 0.4.9.17 | Tor Expert Bundle 16.0.3 (`dist.torproject.org/torbrowser/16.0.3/tor-expert-bundle-windows-x86_64-16.0.3.tar.gz`) | **BSD-3-Clause** (tor `LICENSE`; it also lists small bundled parts under BSD/ISC-style terms and the OpenSSL notice) |
| tor's dependencies | OpenSSL 3.5.9, libevent 2.1.13, zlib 1.4 | built into tor | Apache-2.0 (OpenSSL 3.x), BSD-3 (libevent), zlib |
| GeoIP / GeoIPv6 data | with tor | same bundle | **CC BY-SA 4.0**, IPFire Location Database (attribution required) |
| lyrebird (obfs4, meek, webtunnel, snowflake) | 0.10.0 | same bundle | **BSD** (Yawning Angel, Tor Project). Its Go dependencies, as shipped in the bundle's `docs/lyrebird.txt`, are MIT, Apache-2.0 and BSD-3-Clause only (no GPL; checked 2026-11-28). The repository's `LICENSE-GPL3.txt` covers nothing in the shipped binary's licence list. Veilryn ships the bundle's `docs/*.txt` unchanged |
| conjure-client | commit `14e660f0` | same bundle | **BSD-3-Clause** (Tor Project) |
| `pt_config.json` bridge lines | tor-browser | tor-browser | MPL 2.0 (data) |
| Tor Browser JS modules (section 3.1) | branch `tor-browser-153.8.0esr-16.0-1` | tor-browser | MPL 2.0 |
| Lox WebAssembly module | lox-rs `003d9c88` | lox-rs | **MIT** |
| NoScript | 13.6.39.1984 (`dist.torproject.org/torbrowser/noscript/`, SHA-256 `6613164…f692`) | Tor Project mirror | **GPL-3.0-or-later** (some assets CC-BY-SA-3.0 / CC0 / MIT). Unmodified, shipped alongside Veilryn: aggregation; Veilryn must point to its source |
| Fonts | fonts bundle v4 | Noto, Noto CJK 2.004, Noto Color Emoji 2.051, Arimo, Tinos, Cousine, STIX Two Math 2.13, Pyidaungsu 2.5.3 (pinned commits in `projects/fonts/config`) | SIL OFL 1.1 for Noto and STIX; Arimo/Tinos/Cousine Apache-2.0 or OFL depending on version **[verify each file's licence at build]**; Pyidaungsu **[verify]** |

Tor Browser bundles **NoScript only**. uBlock Origin and the Mullvad extension
in the same build recipes are enabled for Mullvad Browser only
(`enable: var/mullvad-browser`), which resolves the earlier question.

**Verification**: download over HTTPS at build time only (never at run time),
check the `.asc` signature with the Tor Browser Developers key
`EF6E 286D DA85 EA2A 4BA7 DE68 4E2C 6E87 9329 8290` and the SHA-256 against
`sha256sums-signed-build.txt` (itself signed), then record the version and hashes in
this repository so every Veilryn build uses exactly those files.

## 6. Custom development

Tor-mode instance management and the normal-window Tor button; the Tor-mode
startup component and Gecko guards; monochrome restyle of every reused panel;
richer circuit panel (nickname, fingerprint, flags from `ns/id`, which Tor
Browser doesn't show); Tor section in Settings > Veilryn; extension policy UI
and warnings; turning off Veilryn's own features in Tor mode; the
build-time download-and-verify script for the expert bundle; tests.

## 7. Threat model

**In scope**: websites and trackers (correlation, fingerprinting); exit relays
(content of unencrypted traffic, correlation across sites); the local network
and ISP (learning which sites are visited); local programs talking to the
control port; extensions; another person with later access to the computer
(disk traces of Tor-mode browsing).

**Out of scope** (stated to users): a global network observer correlating
traffic; a compromised operating system; users identifying themselves (logins);
browser exploits beyond what security levels reduce; blending in with Tor
Browser users.

**Main risks and mitigations**

| Risk | Mitigation |
|---|---|
| Direct connection or DNS leak | whole-profile proxy, `dns.disabled`, locked failover/bypass, Gecko guards, packet-capture tests |
| tor crash → fallback | no direct fallback is possible by configuration; error state and Retry |
| Control port abuse by local programs | random port, random per-launch password (or Unix socket), never exposed to content or extensions |
| Mixing normal and Tor state | separate profile and process; separate extensions; marked windows |
| Fingerprint uniqueness | stock RFP, letterboxing, bundled fonts, Veilryn features off, extensions off by default; honest statement that Veilryn Tor users are a separate, smaller set |
| Outdated tor | tor version pinned per Veilryn release; Veilryn must ship promptly after tor security releases; show the tor version and an "out of date" warning |
| Port clash with Tor Browser | random ports |
| Supply chain | signature and checksum verification at build time, pinned hashes |

## 8. Phased plan

**Phase 0, before writing code** (**done 2026-11-27**): Tor Browser's patch
list read and classified (section 4.1); versions pinned from
`tor-browser-build` (section 5); licences of tor, lyrebird, conjure, Lox and
NoScript read (section 5); architecture, NoScript, WebRTC and naming decided
(section 11). Left for later: a licence check of each bundled font file
(Phase 3, when fonts are bundled). Lyrebird's dependency licences were
checked in Phase 1 (section 5).
Still open: the feature's Veilryn name, and (recommended) asking the Tor
Project about trademark use before a public release.

*Phase 1 progress (2026-11-28)*: **done**: verified Tor Expert Bundle fetch
(`build/tor-bundle.ps1`); Tor Browser's launcher modules ported unmodified
(`tor/tree/`); Veilryn's Tor-mode component (`tor/veilryn/`) that applies,
locks and verifies the network prefs and refuses to start (offline) if any is
wrong; tor launched and owned with a random control password; automatic
connect; address-bar button (not connected / connecting with % / connected /
failed) and a marked window. **Tested in a real window**: check.torproject.org
confirms Tor; over 100 s only `tor.exe` reached the internet and the browser
connected only to tor's local ports (0 other connections); tor exits with the
browser. Also done and verified in real windows: SAFECOOKIE control-port
authentication (Veilryn addition; tor is proven to be ours), automatic SOCKS
port, a request gate that cancels any request not going through tor's verified
SOCKS port or made before bootstrap, circuit panel (opened by clicking the Tor button while connected; a rail from You through guard, middle and exit to the site; real relays, nickname, flags,
country; conflux noted; New circuit, New identity and Close Tor mode inside it), New Circuit for This Site (panel, site-information
panel, main menu; all three relays changed), and New Identity (Tor Browser's
steps and order, with a confirmation: 2 windows/5 cookies before, 1 window/0
cookies after, new relays, still connected). Opening Tor mode from a normal
window is tested: it starts a separate instance (`--new-instance`, found
necessary so a running Veilryn doesn't take the request over and open the
window in the normal profile) with tor, and the normal window stays alone. If
`tor.exe` is killed while connected, the page fails ("Problem loading page"),
the browser makes 0 non-loopback connections for 40 s, and tor is not restarted
silently (the Tor button's Retry restarts it). The leak tests start at launch,
so they also cover the time before bootstrap, but there's no dedicated
before-bootstrap test. **Not done yet**: Tor Browser's engine-level bypass
patches, DNS packet capture (needs admin), a test of the Retry/restart path.

**Phase 1, connect safely**: build-time verified tor bundle; Tor-mode
instance and profile; startup component with locks and verification; Gecko
guards; tor launch/ownership/auth; bootstrap and three-state Tor button;
circuit isolation; circuit panel; New Circuit for This Site (panel, site
information panel, main menu); New Identity with confirmation; marked windows.
*Exit*: leak tests in section 9.1 pass.

**Phase 2, Tor Browser's privacy model**: security levels (with NoScript);
always-private storage, FPI, disk avoidance, downloads; HTTPS-Only and TLS
prefs; WebRTC off by default (opt-in "allow WebRTC through Tor (TURN over TCP
only; most calls won't work)" with warnings); extension policy (NoScript only;
optional enabling of others with a warning and Tor-only network access);
session cleanup setting.

**Phase 3, fingerprinting**: stock RFP in Tor mode (Veilryn overrides off);
letterboxing; bundled fonts; WebGL/WebGPU/WebAuthn/media prefs; neutralise
Veilryn patches; compare fingerprints against Tor Browser and between Veilryn
installs.

**Phase 4, connection assistance and onions**: bridges (built-in, provided,
Moat), obfs4/snowflake/webtunnel/meek (conjure later), Connection Assist,
proxy/firewall settings, logs and diagnostics; onion navigation, Onion-Location
(button, never automatic), onion auth, indicators, error pages.

**Phase 5, audit and release**: full test plan, compatibility list, user
documentation, known limitations, trademark notices.

## 9. Testing plan

### 9.1 Leak tests (every phase)
- **Packet capture** (Windows `pktmon` or Wireshark) while browsing in Tor
  mode: the browser process may only talk to the local SOCKS port; only
  `tor.exe` may reach the internet. Repeat with DNS-heavy pages, WebSockets,
  downloads, service-worker sites, extension updates, PDF viewer, external
  protocol links.
- **DNS**: capture UDP/TCP 53 and DoH endpoints; expect none from the browser.
- **IPv6**: same captures on an IPv6 network.
- **WebRTC**: STUN/ICE test pages, with WebRTC off and with the opt-in.
- **Disconnect**: kill `tor.exe` mid-load; expect errors, no direct traffic,
  the failed state, and Retry working.
- **Several IP-check services** (check.torproject.org plus at least two
  independent ones) agree the address is a Tor exit.
- **Restart**: the Tor profile restarts into the connecting state, never
  direct.

### 9.2 Isolation tests
- `STREAM` events show different `SOCKS_USERNAME` per first-party site;
  embedded third parties share the embedding site's circuit.
- New Circuit changes only the current site's circuit.
- New Identity: cookies, storage, cache, permissions, history gone; new
  circuits for all sites; normal profile untouched.
- Storage: a cookie set in Tor mode is absent in normal Veilryn and vice versa.

### 9.3 Fingerprinting tests
- Compare Tor-mode results against Tor Browser 16 on fingerprinting test pages
  (document every difference, starting with the version); compare two Veilryn
  installs on different hardware (should match).

### 9.4 Functional tests
- Security levels: each setting and NoScript policy applied per level.
- HTTPS-Only behaviour, onion navigation, Onion-Location button, onion auth,
  bridges of each transport on a network blocking direct Tor.

## 10. Licensing and distribution review

- **Tor Browser code** is MPL 2.0, the same licence as Veilryn: it can be
  reused with notices kept.
- **tor and transports**: BSD-3 (tor, conjure), BSD (lyrebird), MIT (Lox),
  plus OpenSSL (Apache-2.0), libevent (BSD-3), zlib inside tor; GeoIP data is
  CC BY-SA 4.0 and needs attribution. All licence files ship with Veilryn and
  are listed in `NOTICE.md`. The Tor Expert Bundle carries its own licence
  texts (`docs/tor.txt`, `lyrebird.txt`, `conjure.txt`, `openssl.txt`,
  `libevent.txt`, `zlib.txt`), which Veilryn ships unchanged; lyrebird's Go
  dependencies in it are MIT, Apache-2.0 and BSD-3-Clause.
- **NoScript**: GPL-3.0-or-later. Shipping the official, unmodified XPI next to
  Veilryn is aggregation, which the GPL allows; Veilryn's notice must name it,
  its licence and where its source is.
- **Trademarks** (`torproject.org/about/trademark/`): no Tor marks in a
  product or software name without written permission; truthful descriptive use
  is allowed ("connect through the Tor network"); the onion logo needs
  permission; include "Tor is a trademark of The Tor Project" and a statement
  that Veilryn is not endorsed by or affiliated with the Tor Project; modified
  tor must not be shipped under the Tor name (Veilryn ships unmodified official
  binaries). The feature name ("Tor mode") is a judgement call; asking the Tor
  Project is the safe route.
- **Updates**: Veilryn takes on the duty of shipping tor security updates
  quickly; the Tor Browser release cadence is roughly monthly.
- **Windows**: the bundled `tor.exe` and transports should be code-signed or
  shipped as the official signed files; some antivirus tools flag tor.

## 11. Decisions needed

1. ~~Architecture~~ **Decided (2026-11-27): a separate Tor-mode Veilryn
   instance with its own profile** (section 3.1).
2. **Decided: bundle NoScript** (official, unmodified, Tor profile only), as
   Tor Browser does.
3. **Decided: WebRTC off in Tor mode, with an opt-in** limited to TURN over TCP
   through Tor, with warnings.
4. **Decided: a neutral Veilryn name** for the feature, mentioning Tor only in
   descriptions ("connects through the Tor network") with the trademark notice.
   The exact name is still to be chosen; "Tor mode" in this document is a
   working title.
5. **Decided: Phase 0 started** (2026-11-27).
