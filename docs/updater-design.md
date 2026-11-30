# Veilryn updater: design and threat model

**Status: design only. No code, no keys, no server.** Written after the Mullvad audit
([mullvad-audit.md](mullvad-audit.md), section 5.5 item U1) found that the missing updater is the largest
real-world risk: a browser that is never updated keeps every Firefox security bug it shipped with.
Firefox releases a security fix roughly every four weeks.

## 1. What exists today (read from the repository and build)

| Item | State |
|---|---|
| In-app updating | **Off.** `DisableAppUpdate` in `distribution/policies.json`; the updater itself is compiled in (`MOZ_UPDATER=1`, `MOZ_UPDATE_AGENT=1` in the build config) |
| Notice of a new version | Opt-in. `veilryn.update.check` (default off) asks `api.github.com/repos/veilryn/veilryn/releases/latest` about once a day and shows a download link; "Check now" asks immediately |
| Release artifacts | `Veilryn-<version>-setup.exe`, `Veilryn-<version>-portable.zip` and `SHA256SUMS.txt`, made by `build/release.ps1` and published by hand on GitHub Releases |
| Integrity today | A checksum file **next to** the files it covers, on the same host. That protects against a corrupted download, **not** against someone who can replace the release (they replace the checksums too). I found no code-signing certificate or detached signature in the repository |
| Version scheme | `<Firefox version>-<veilryn.release>`, e.g. `160.0.1-1` |
| Cadence | Veilryn follows Firefox **release** (160.x), not ESR, so it needs a new build about every four weeks |

## 2. What an attacker could do (threat model)

| # | Threat | Who | Impact today | Must the design stop it? |
|---|---|---|---|---|
| T1 | Replace a release's files and checksums (stolen GitHub token, malicious maintainer, compromised CI) | Remote attacker | Users download and run attacker code | **Yes: signature checked by the browser against a key the attacker does not have** |
| T2 | Network attacker alters a download or the "is there an update" answer | On-path | Fake or downgraded update | **Yes** (HTTPS plus signature) |
| T3 | Serve an **old, vulnerable** but genuinely signed build ("rollback") | Update-server or account compromise | Users pushed back to a known-exploitable version | **Yes: signed, monotonic version and expiry** |
| T4 | Signing key stolen | Developer machine compromise | Attacker can sign anything | **Yes: offline or hardware key, second key for rotation, revocation path** |
| T5 | Users never update | Nobody | Known Firefox exploits stay open | **Yes: the whole point; nag, then offer one-click** |
| T6 | Update checks reveal who you are | The update host | Your IP and version are visible to GitHub | Limit to version, platform and channel; no ID, no cookies; opt-out |
| T7 | Malware already on the machine replaces files | Local attacker | Out of scope | No: a browser cannot defend its own install directory from the same user |

## 3. Options

**A. Use Firefox's own updater (MAR packages).** Firefox already has a signed incremental update system:
signed `.mar` files, an update-manifest XML, signature verification inside the updater, staged install,
restart. *For:* proven code, small downloads, verifies the signature before applying, no new crypto of our
own. *Against:* needs (1) a hosting place for the manifest and `.mar` files, (2) a signing key built into the
browser (the updater trusts a compiled-in public key) and the tools to sign, (3) a build change for the update
channel and key, so it needs a full rebuild, (4) care with the Windows maintenance service and per-user vs
all-users installs. This is what Mullvad Browser uses (its updater, with its own key and update server).

**B. Notify and verify, then run the installer.** Keep today's check, but sign a small release manifest (an
ed25519 or minisign signature, public key compiled into the browser), download the installer, verify
hash and signature, then start it. *For:* no update server, easy to understand, works with the existing
`setup.exe` and portable zip. *Against:* new security-critical code that we write and must get right;
full-size downloads; the installer still has to be run with the user's consent.

**C. Tell the user to use a package manager (winget) or reinstall.** *For:* no code. *Against:* the user must act;
nothing improves T5.

## 4. Recommendation (to be confirmed by you)

**A in the long run, B as the first step.** B ships soonest, closes T1 to T4 with one signed manifest,
and its signature and key-rotation machinery is the same trust root A needs. A then replaces the download
step with MAR packages. Whatever is chosen:

- **Nothing is applied without a verified signature**, and a failed verification says so and does nothing.
- **A signed manifest** names version, platform, file hashes, a timestamp and an expiry; the browser refuses a
  manifest older than the version it runs (T3) or past its expiry.
- **Two signing keys** (one in use, one offline backup); the browser accepts either, so a key can be rotated
  with one release. Keys live offline (hardware token), never in CI.
- **Update requests send only** version, platform and channel; no identifier, no cookie, no telemetry.
- **Consent model (decision needed):** today Veilryn "never updates itself". Options: (1) notify and
  one-click update (recommended), (2) automatic install at next restart, (3) as today. Pick before building.
- **Windows code signing** of `setup.exe` (an Authenticode certificate) is separate from this trust root; it
  removes SmartScreen warnings but is not what protects the update channel.

## 5. Decisions (answered: notify and one-click; GitHub hosting; hardware-token keys; four-week cadence; code-signing certificate still undecided)

1. Consent model: notify and one-click (recommended), automatic at restart, or manual?
2. Hosting: GitHub Releases for files plus a small signed manifest on GitHub Pages, or somewhere you control?
3. Who holds the signing keys, and is a hardware token available?
4. Do you want to buy a Windows code-signing certificate?
5. Is the four-week Firefox cadence something you can commit to, or should Veilryn move to the slower ESR line?

## 6. Verification plan (before any release uses it)

Use a local update server and **throwaway test keys** first. A change is accepted only if all of these hold:

1. A correctly signed newer manifest is accepted and its installer verified.
2. A manifest or installer **modified by one byte** is rejected, with a visible message.
3. A **validly signed older** manifest (rollback) is rejected.
4. An **expired** manifest is rejected.
5. A manifest signed by an **unknown key** is rejected; one signed by the backup key is accepted.
6. With the network blocked or the server down, the browser keeps working and says the check failed.
7. The request carries no cookie or identifier (checked by a traffic capture, as in the audit's section 12).

## 7. Not decided here

Binary-diff updates (MAR deltas), staged rollouts, silent background updates, a Linux/macOS story (Veilryn is
Windows-only today), and reproducible builds (which would let others verify that a published build matches
the source).
