# Veilryn privacy and security: release-readiness report (Stage 6)

Written from the audit in `docs/mullvad-audit.md` (sections 1 to 19). It is a status report, not a claim of
parity with Mullvad Browser: **Veilryn is not at parity**, and the lists below say where.

Compared against: Mullvad Browser 153.8.0 (source commit d049dd26, the same version I ran for measurements) and
Veilryn on Firefox 160.0.1. Measurements are from this one Windows machine unless noted.

## 1. What changed, and how well it is verified

| Area | Change | Verified how |
|---|---|---|
| Fingerprinting | Letterboxing on; dark mode hidden from sites; WebGPU and Web MIDI off | Measured in a visible window: sizes became buckets; `prefers-color-scheme` true to false; both APIs absent |
| Network | Speculative connections 1 to 0; anchor and HTTPS DNS prefetch off; proxy bypass off; NTLM and Negotiate sign-in refused | Measured: 2 auth requests to 0; connection counts |
| Background traffic | Remote Settings limited to the collections Veilryn uses (35 to 13) | Measured from the request log |
| Sessions | History and cookies cleared on exit for new profiles (existing profiles untouched) | Tested, new vs existing profile |
| DNS | Encrypted-DNS choice in Settings, no forced provider | Behaviour matrix tested |
| Tor mode | Proxy-bypass hardening ported from Base Browser; leak test; extension DNS refused | Connection-table test: 0 non-loopback TCP/UDP from the browser; DNS API refused |
| Security levels | Balanced, Strict, Maximum with NoScript; works alongside uBlock Origin | Fresh profile per level: scripts run at Balanced, not at Strict or Maximum; uBlock blocked a tracker at every level |
| Extensions | Veilryn's dark mode and consent add-ons are opt-in, with Install and Uninstall in the menu | Fresh-profile install, restart, uninstall; panel rendering checked in code, plus a visual check by you |
| Updates | Signed update path (Ed25519, two keys, expiry, rollback and checksum checks) | Seven verification cases against a local server with throwaway keys |

## 2. Where Veilryn is still behind Mullvad Browser, or unproven

1. **No production update keys and no real update ever installed.** The signed updater is built and tested with
   test keys only. Until the real keys are generated, published and an installer is run end to end, Veilryn users
   have **no verified update channel**. This is the largest real-world risk (a browser that cannot be patched).
2. **No incremental (MAR) updates, no Windows code-signing certificate.** SmartScreen will warn on the installer.
3. **Fixed start window size, font allow-list and WebGL parity** not done (section 18). Veilryn exposes more of
   the system than Mullvad's tuned configuration; I did not measure the remaining gap.
4. **Tor mode is a separate, optional mode, not the whole browser.** It passed the leak tests I ran; DNS through
   Tor was inferred (resolver refusal, no TCP/UDP leak) but **not confirmed with a packet capture**. Service-worker
   and background-request cases were not tested separately.
5. **Security levels:** https pages at Strict, click-to-play for media, and font/MathML behaviour at the higher
   levels were not tested. NoScript forgets per-site choices at exit in this mode. The first start downloads
   NoScript from addons.mozilla.org; without it the Strict and Maximum script limits do not apply (Settings now says
   so, not yet looked at on screen).
6. **Extensions:** four add-ons can read every page. The two Veilryn add-ons are detectable by page scripts when
   installed. No broad-host warning, update-time permission prompt or per-site access control beyond Firefox's own.
7. **Not ported on purpose:** BB proxy-bypass flag 13028 for NSS, the font-visibility patch, UNC path blocking
   (needs an engine patch), compile-time removal of the data-reporting UI.
8. **Not re-tested after the opt-in change:** that dark mode and consent still change pages once installed.

## 3. Things that are your call

- A default security level for Tor mode (today Balanced, same as the main profile).
- The code-signing certificate purchase.
- Whether Veilryn follows Firefox's four-week releases (you said yes: this needs a standing process to rebuild and
  re-run the audit's tests each time, which does not exist yet).

## 4. Suggested order before a public release

1. Generate the update keys on the token; publish a signed manifest; run one real update end to end.
2. Re-run the page tests for dark mode and consent with the add-ons installed.
3. Run the https-at-Strict and click-to-play checks; look at the new Settings and menu text on screen.
4. Packet-capture DNS in Tor mode (needs administrator rights).
5. Decide the Tor-mode security level and the code-signing certificate.
