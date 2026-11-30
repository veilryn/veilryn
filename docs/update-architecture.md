# Veilryn update architecture: one trust root, three operating systems

Design and investigation for the signed updater across Windows, macOS and Linux. The operating procedure (keys,
signing, publishing) is in `docs/update-signing.md`. Facts marked *(checked)* were read from the Veilryn source or this
build; facts marked *(source: ...)* come from a web search made for this document; anything else is my understanding
and is marked *unverified*.

**Status.** Built and tested on Windows: the shared verifier, delegated per-OS keys, wrong-package refusal and the
Windows installer adapter. **Designed but not built:** the macOS and Linux adapters, MAR, key provisioning on three
build machines. **No production key has been generated.** Section 10 lists the keys I propose and asks for your approval.

---

## 1. Principles

1. **Trust is cryptographic and operating-system independent.** What may be installed is decided by Ed25519 signatures
   checked by one JavaScript module, `VeilrynUpdateVerify.sys.mjs`, which is byte-identical on every platform.
2. **Authorisation is separate from installation.** The verifier never opens a package. Each OS has an *adapter*
   (`VeilrynUpdatePlatform.sys.mjs`) that installs a package only after it passed the signed size and SHA-256 check.
3. **Operating-system signing is not replaced.** Windows Authenticode, Apple Developer ID and notarization, and Linux
   package-repository signing answer a different question ("will this OS let it run?"). Ed25519 answers "did the Veilryn
   release authority approve this exact package?". Both are needed where the OS requires its own.
4. **One shared root, narrow delegated keys.** A compromise of one platform's key must not allow another platform's
   package to be installed.

## 2. Layers and files

```text
 root keys (2, offline, compiled into the browser, same on all OSes)
      | sign
      v
 delegations.json  --- which public keys may authorise releases for "win", "mac", "linux"
      | a delegated key signs
      v
 latest-<os>-<arch>.json  --- type, version, os, arch, channel, format, issued, expires, files[name,url,sha256,size]
      | names
      v
 package (setup.exe | .dmg/.zip | AppImage | ...)  --- checked by size and SHA-256, then handed to the OS adapter
```

| Part | File | Platform dependent? |
|---|---|---|
| Verification (signatures, dates, os/arch/channel, rollback, hash) | `privacy/modules/VeilrynUpdateVerify.sys.mjs` | **No** |
| Fetching, caching the delegation version, notification | `privacy/modules/VeilrynUpdates.sys.mjs` | No (asks the adapter what it can install) |
| What am I (os, arch, channel), how to install, recovery | `privacy/modules/VeilrynUpdatePlatform.sys.mjs` | **Yes**: one adapter per OS |
| Signing tool, manifest and delegation generation | `build/release-sign.mjs` | No |

## 3. TUF: what I investigated and what I adopted

*(source: the TUF specification and implementation documentation found by search; I did not read the whole specification.)*
In TUF a **root** role names the keys and signature thresholds of the top-level roles. A **targets** role lists the files
(with hashes and sizes) that may be installed, and may **delegate** parts of that namespace to other roles. A delegation
has a name, keys, a threshold, and either path patterns or path-hash prefixes (not both); delegations are tried in order
and a "terminating" delegation stops the search. Delegated roles use the same metadata format as targets. That is exactly
the shape needed here: *Windows packages are authorised by the Windows role, macOS by the macOS role, Linux by the Linux
role, all under one root.*

**What Veilryn adopted** (a deliberately small subset, so a few hundred lines of reviewed code can enforce it):

| TUF idea | In Veilryn |
|---|---|
| Root keys with a compiled-in trust anchor | Two root keys compiled into `UPDATE_ROOT_KEYS` (either one is enough: threshold 1 of 2) |
| Delegated targets roles, one per namespace | `delegations.json`: roles `win`, `mac`, `linux`, each with 1 to 3 keys. The manifest's `os` selects which role's keys must have signed it |
| Metadata expiry | Delegations: up to 400 days (default 180). Manifests: up to 60 days (default 30). Expired metadata is refused |
| Version numbers and rollback protection | Delegations version is remembered (a lower one is refused) and a floor is compiled in (`MIN_DELEGATIONS_VERSION`); a manifest must be newer than the running version |
| Key revocation by publishing new metadata | A new `delegations.json` without the old key revokes it for every client at its next check, **with no new browser build** |
| Hash and size of every target | In every manifest file entry; checked before an installer is touched |

**What Veilryn did not adopt, and the cost:** the timestamp and snapshot roles (which give TUF its freshness and
mix-and-match guarantees across many files; Veilryn has one small file per platform and short expiries instead), signature
thresholds above 1, terminating delegations and path patterns (the `os` field replaces them), and a full TUF repository
layout. *Why not the real thing:* the JavaScript clients I could find do not fit. *(source: npm package descriptions)*
`tuf-js` is described as a pure JavaScript client but its documentation I found says nothing about running inside a
browser engine; `@sigstore/tuf` requires Node.js; `@freedomofpress/tuf-browser` uses Web Crypto Ed25519 but **leaves out
delegation support**, which is the part needed. Vendoring a Node-oriented library into the browser's privileged code is
a larger and riskier change than the small verifier above.

**Migration path.** The metadata is TUF-shaped on purpose. If Veilryn later wants full TUF (thresholds, snapshot and
timestamp), the keys, roles and package hashes carry over; the verifier would be replaced by a TUF client, and publishing
would move to a TUF repository tool. Nothing in the current key plan blocks that.

## 4. Preventing the wrong package

Every manifest states `os`, `arch`, `channel`, `version`, and for each file `name`, `url`, `sha256` and `size`. The
verifier checks, in this order: the signature against the keys delegated for the manifest's `os` (so a key delegated only
for `linux` cannot authorise a `win` manifest); the shape; the dates; that `os`, `arch` and `channel` **equal this
installation's**; that the version is newer; later, the size and SHA-256 of the download. Tested in the real browser with
throwaway keys:

| Case | Result |
|---|---|
| macOS manifest, validly signed by the macOS key, offered to a Windows install | refused ("another operating system, architecture or channel") |
| Windows manifest signed by the macOS key | refused (not signed by a key delegated for its OS) |
| arm64 manifest to an x64 install; beta manifest to a release install | refused |
| Delegations signed by an unknown key / expired delegations / expired manifest | refused |
| Old, validly signed delegations replayed after a newer one was seen | refused ("older than one already seen") |
| Manifest signed by a key that a newer delegations file no longer lists (revocation) | refused |
| Manifest changed after signing; installer changed by one byte | refused; installer not started |
| Platform has no manifest published yet | "no update" (not an error) |
| Linux manifest to a Linux install (no installer adapter yet) | accepted as an update, but **not installed automatically**: the notice offers the release page |
| Signed by the backup root key | accepted |
| Files made by the real signing tool (encrypted keys) | accepted by the browser |

The client also names its platform in the file it asks for (`latest-win-x64.json`), so a Windows install never even
downloads another platform's manifest.

## 5. Key provisioning: one root of trust, three build machines

The root public keys are a constant in `VeilrynUpdateVerify.sys.mjs`: **the same source file** for every platform, so
installations on all three share the same roots. The file is copied into the browser's `omni.ja`, and is not a preference,
a policy or a platform resource. Procedure for every platform build:

1. Keys are embedded **once**, in the repository, by `node build/release-sign.mjs embed-keys --pub <active> --pub
   <backup>` (it refuses to run if keys are already present; rotation uses `--replace`).
2. Each platform's build script must run `node build/release-sign.mjs check-keys` first and compare the two
   fingerprints with the ones you wrote down on paper; the build stops if they differ. (Windows: add this to
   `build/release.ps1`. macOS and Linux scripts do not exist yet; they must start with the same check.)
3. After building, a platform's package can be checked by reading `UPDATE_ROOT_KEYS` out of the built module: the three
   builds must show the same two fingerprints. *Not yet automated.*
4. **No key is ever different per platform.** Platform differences live in `delegations.json` (signed by the root),
   never in the browser build.

## 6. Platform adapters

An adapter lists the package `formats` it can install and implements `install(path)` for a **verified** file. A format
not listed is never installed: the notice then offers the release page.

**Windows (built).** Format `nsis-setup`: starts the verified installer after the user clicks "Update now".
*Recovery:* if the installer cannot be started the verified file stays on disk and the message names its path;
a hash or signature failure starts nothing. Not yet: removing old downloads from the temp folder; running the installer
elevated for an all-users install is the installer's job. Windows Authenticode is **not** used and not replaced
(SmartScreen only).

**macOS (design only).** Format `app-zip` or `dmg`. After the Ed25519 and SHA-256 checks the adapter must also check
the Apple code signature of the downloaded app (`codesign --verify --strict`, and that the signing **Team ID equals
Veilryn's** pinned in the adapter) before replacing the bundle in `/Applications` or the user's Applications folder,
keeping the old bundle until the new one has started once (rollback). Two architectures: a universal build or one
package per `arch`. *Not built; needs a Mac, an Apple Developer account and a notarized build to develop and test.*

**Linux (design only).** See section 8.

## 7. Apple Developer ID and notarization (investigated separately)

*(source: Apple's Developer ID and notarization pages, found by search.)* To distribute a Mac app outside the Mac App
Store without a Gatekeeper block, you need to be a member of the Apple Developer Program, obtain a **Developer ID
certificate**, sign the app with it, and **submit it to Apple for notarization**. Gatekeeper checks the Developer ID
signature; notarization is a separate Apple malware scan, and under default settings apps outside the App Store must have
both. Developer ID certificates are valid for five years; apps signed while the certificate was valid keep working
after it expires. **The Developer Program fee was not stated in what I found: check developer.apple.com/programs.**
Further points from my own knowledge (*unverified here*): the build needs the hardened runtime and entitlements suitable
for a Gecko browser, notarization is done with Apple's `notarytool` and the result is stapled to the app, and a
Firefox-based app has many nested binaries that must all be signed.

**Consequences for Veilryn:** (a) Ed25519 does **not** replace any of this; a macOS release needs both. (b) The Apple
certificate and its private key are *another* production secret with its own storage rules (an Apple-issued key, usually
kept in a keychain or a hardware token); it is outside the Ed25519 key set and I would not generate or handle it.
(c) Sparkle, the common macOS updater framework, also uses Ed25519 signatures *(from my knowledge, unverified here)*: if
you ever want a native Mac updater, the same Veilryn keys and metadata could drive it, but Veilryn's own adapter is the
plan so all platforms behave the same.

## 8. Linux

*(source: AppImage documentation and the AppImageUpdate project, found by search.)* An AppImage can embed update
information for one transport; the common one is **zsync** over an HTTP server that supports range requests, and the
specification allows an optional signature in an ELF section, checked by upstream's `validate` tool. A Rust port of the
update tool lists GPG signature verification as not implemented, so signature checking depends on which tool you use.
For Veilryn the simple, uniform choice is: **the Ed25519 manifest names the AppImage, the browser verifies size and
SHA-256, and replaces the running AppImage file** (its path is in the `APPIMAGE` environment variable; write the new file
next to it, then rename). *Recovery:* keep the previous AppImage as `.old` until the new one has started once.

| Distribution | How updates work | Veilryn's role |
|---|---|---|
| **AppImage** | Self-update as above (or zsync later) | Adapter `appimage` (to build) |
| **deb / rpm** (own APT/DNF repository) | The package manager updates it; repository metadata is signed with a **separate GPG key** | **No self-install** (needs root). The Ed25519 manifest may still announce a version; the notice says "update with your package manager" |
| **Flatpak / Snap** | The store updates it | Notify only, or do nothing |
| **Tarball** | Manual | Notify and open the page |

A repository GPG key is a *further* production secret (not an Ed25519 root key). It can be an Ed25519 GPG key, but
apt/dnf check it, not Veilryn.

## 9. Firefox MAR updates (preserved where applicable)

*Checked in this build:* `MOZ_VERIFY_MAR_SIGNATURE` is on; the updater verifies MAR files with **RSA PKCS#1 with SHA-384**
through NSS (`modules/libmar/verify/cryptox.c`), and the certificates it trusts are Mozilla's own
(`toolkit/mozapps/update/updater/release_primary.der` and siblings). Veilryn's policy turns the built-in updater off.
*(source: Mozilla's MAR signing documentation)* MAR signing uses the `signmar` tool with an NSS key and certificate; the
format can carry several signatures. **Ed25519 cannot sign a MAR**: the format and the verifier use RSA.

So today Veilryn **cannot** produce a MAR that its own updater accepts (it would have to be signed by Mozilla's key).
If Veilryn adopted MAR it would need a **Veilryn MAR certificate that replaces Mozilla's in the build** (and the
update-channel IDs must match). **Correction to an earlier draft of this section:** I first wrote that the Ed25519
manifest and the MAR signature would be two independent layers. That is only true if Veilryn's own code drives the
update (fetches the Ed25519 manifest, downloads the MAR, checks its hash, hands it to the updater). Firefox's stock
updater instead asks an update server by itself and trusts the RSA key alone, so with stock plumbing the RSA key is a
**second, independent root of trust, as powerful as the Ed25519 roots**: stealing either one lets an attacker who
controls the download address push code. Making both required needs a patch to how the update service is fed, which is
not designed or built. See section 10 for the decision on this key.
*(The Mozilla wiki says MAR verification on Linux was once disabled by default because of NSS linkage; it is undated and
may be out of date: test before relying on it.)*

## 10. Keys: what I propose, and what needs your approval

I have not generated any production key. Purposes and when each is needed:

| Key | Role | Needed when | Storage |
|---|---|---|---|
| **Root, active** | Signs `delegations.json` (rarely: a few times a year) | Before the first signed release | Offline, encrypted; hardware token only if it can sign raw Ed25519 (`docs/update-signing.md` section 7) |
| **Root, backup** | Same authority as the active root (either is accepted); recovery | Before the first signed release | Offline, **different physical place** |
| **Windows release key** (`win`) | Signs Windows manifests only | Before the first signed Windows release | Encrypted file, used on your signing machine each release |
| **macOS release key** (`mac`) | Signs macOS manifests only | When a macOS adapter and build exist | Same |
| **Linux release key** (`linux`) | Signs Linux manifests only | When a Linux build exists | Same |
| *(later, separate decision)* MAR RSA key | Signs MAR files for Firefox's own updater | If you adopt MAR | Not Ed25519; NSS key |
| *(outside this design)* Apple Developer ID, Windows Authenticode, Linux repository GPG key | OS-level signing | Per platform | Each vendor's own rules |

**What I need from you:** approval to proceed with **three keys now**: root active, root backup and the Windows release
key. The macOS and Linux keys should wait until those platforms exist (an unused key is only a liability); the
delegations file can list them later, signed by the root, without a browser rebuild. Why the earlier plan changed: in
the first version the two keys signed every release. Now the two root keys are used only a few times a year (to sign the
delegations), and a separate key signs routine releases for each OS, so a stolen release key is contained to one OS and
can be revoked by a new delegations file instead of an emergency browser rebuild.

## 11. What is not proven

- No production keys, no real release, no real installer run, and no publish to GitHub.
- macOS and Linux adapters, a Mac and Linux build, Apple signing and notarization, repository signing, MAR: not built or
  tested; the sections above are designs and research, with the sources noted.
- The delegations-file freshness depends on short expiry and the compiled-in floor, not on TUF's timestamp role: an
  attacker who can serve files (not sign them) can withhold updates (a "freeze") until the delegations expire.
- A stolen platform key plus control of the download address can still push a malicious package for **that** OS until
  a new `delegations.json` revokes the key, and clients that have not checked yet will not know.
- Root keys are threshold 1 of 2: a stolen root key (plus control of the download address) can delegate a key it controls.
  A 2-of-3 root threshold would be stronger; it needs a verifier change and a third offline key.
