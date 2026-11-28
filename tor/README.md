# Veilryn Tor mode

Optional Tor mode: a separate Veilryn instance with its own profile that
routes everything through the Tor network. Plan, decisions and status:
[docs/tor-mode-plan.md](../docs/tor-mode-plan.md). **Work in progress
(Phase 1); not equivalent to Tor Browser** (plan, section 0).

## Layout

| Path | What it is |
|---|---|
| `tree/` | Files from **Tor Browser 16.0**, at their original paths in the Firefox tree. Copied unmodified from `tpo/applications/tor-browser`, branch `tor-browser-153.8.0esr-16.0-1`, commit `a78fdb0765d143721ca0a9587ae738c0f9694df2`. MPL 2.0 (the tor-browser repository's licence; files without their own header are covered by it). Exceptions: `toolkit/components/tor-launcher/moz.build` is Veilryn's (it doesn't register `TorStartupService`); `TorControlPort.sys.mjs` and `TorProvider.sys.mjs` are modified by Veilryn: relay nickname and flags (for the circuit panel) and SAFECOOKIE authentication of the control port (proves the tor we talk to is the one we started). |
| `veilryn/` | Veilryn's Tor-mode component (`VeilrynTorMode.sys.mjs`), copied into the tree as `browser/components/veilryn-tor`. |
| `build.ps1` | Copies both into the Firefox tree before a build; `-AfterBuild` copies the verified Tor Expert Bundle into the build output as `tor\`. |

The tor client itself is the official **Tor Expert Bundle**, fetched and
verified by `build/tor-bundle.ps1` (pinned version and hash in
`build/tor-bundle.json`, Tor Browser Developers key in `build/keys/`). It is
not in this repository.

## Files from Tor Browser

| In `tree/` | Purpose |
|---|---|
| `toolkit/components/tor-launcher/*.sys.mjs` | tor process, control port, bootstrap, circuit isolation (TorDomainIsolator) |
| `toolkit/modules/TorSettings.sys.mjs`, `TorConnect.sys.mjs` | connection settings and the bootstrap state machine |
| `toolkit/modules/Moat.sys.mjs`, `BridgeDB.sys.mjs`, `DomainFrontedRequests.sys.mjs` | requesting bridges (Phase 4) |
| `toolkit/content/moat_countries_dev_build.json` | region list for Connection Assist (Phase 4) |
| `toolkit/torbutton/` | the strings these modules use |

`toolkit/content/pt_config.json` is replaced at build time by the verified
bundle's own copy.

## Firefox tree changes (registration)

These build files gain entries (exported as a patch in `patches/`):
`toolkit/components/moz.build` (`tor-launcher`), `toolkit/moz.build`
(`torbutton`), `toolkit/modules/moz.build` (the five modules above),
`toolkit/content/jar.mn` (`pt_config.json`, `moat_countries.json`),
`browser/components/moz.build` (`veilryn-tor`).

## Ports

Tor mode's tor uses SOCKS **9160** and control **9161** (not Tor Browser's
9150/9151), so both can run at once. The control port is authenticated with a
random password generated for each launch (Tor Browser's mechanism).
