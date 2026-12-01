# Veilryn update signing: production keys, signing, GitHub Releases

The trust design (why two kinds of key, how Windows, macOS and Linux share one root) is in
`docs/update-architecture.md`; read its sections 1 to 4 and 10 first. This file is the operating procedure.

> **Approved by you:** root active, root backup and the Windows release key (macOS and Linux release keys later; the
> MAR RSA key is still undecided). **You generate them yourself, with section 1.** No production key exists yet. I never generate production keys, never see private keys or passphrases, and nothing here has
> been published. Until the root keys are built in (`UPDATE_ROOT_KEYS = []`) the browser installs no signed update.

Windows Authenticode is not used and does not replace this: nothing here depends on a code-signing certificate.

---

## 1. The keys, and how to generate them (after you approve)

| Key file | `--role` | Used | Stored |
|---|---|---|---|
| `veilryn-root-active.vkey` | `root` | rarely (signs delegations) | offline drive, 2 copies together |
| `veilryn-root-backup.vkey` | `root` | almost never | offline drive, 2 copies **elsewhere** |
| `veilryn-win.vkey` | `win` | every Windows release | encrypted file on your signing machine and a backup copy |
| later: `veilryn-mac.vkey`, `veilryn-linux.vkey` | `mac`, `linux` | when those platforms exist | same as win |

You need: Node 20 or newer; USB drives; a password manager or paper for passphrases. Use **PowerShell or Windows
Terminal**, not Git Bash (Git Bash cannot hide what you type). Do the **root keys on a machine that is offline**.

1. **Read the tool**, `build/release-sign.mjs` (about 230 lines, no dependencies). Copy only that file to a USB drive.
2. **Root keys** (on a drive not synced by OneDrive or similar):
   ```powershell
   node E:\release-sign.mjs keygen --role root --out E:\veilryn-root-active.vkey
   node F:\release-sign.mjs keygen --role root --out F:\veilryn-root-backup.vkey
   ```
   Each asks for a passphrase twice (hidden): six or more random words, **a different one for each key, never reused
   elsewhere**. Each prints a public key and a 16-character fingerprint. **Write both fingerprints on paper.**
3. **Windows release key** (on the machine you will sign releases on):
   ```powershell
   node build\release-sign.mjs keygen --role win --out D:\keys\veilryn-win.vkey
   ```
   (`D:\keys` must be outside the repository: the tool refuses a path inside it.)
4. **Copy and test every key file**: second copies as in the table; then on each copy run
   `node build\release-sign.mjs pubkey --key <copy>` and check the fingerprint against your paper.
5. **Send me only the public keys** (the `public key :` lines) and which is which. **Never** paste a `.vkey` file, a
   passphrase, or anything from inside a key file in chat.
6. I run `embed-keys --pub <root active> --pub <root backup>` (refuses to overwrite keys already there). Then
   `check-keys` must show the two fingerprints from your paper. Rebuild on every platform from this same source.
7. Create the first delegations (section 4). **The first release containing the root keys can only be installed by
   hand**: installed browsers do not have the keys yet.

**No USB drives?** A USB stick is only a convenient *separate place*; the protection comes from three things: the key
file is encrypted with a strong passphrase, copies exist in **two physically separate places**, and the root keys are
touched rarely. Without USB drives:

| Need | Substitute | Notes |
|---|---|---|
| Somewhere to run `keygen` | A folder outside the repository and outside OneDrive, for example `C:\VeilrynKeys` | Run it with the network disconnected if you can. The files are encrypted, so a copy of the file alone is not enough for a thief |
| Offline copy of each root key | A cheap USB stick (about 10 USD) is still the best buy; otherwise an external hard drive or SD card, **or** a CD/DVD-R (write-once: malware cannot change it) | One physical item per copy |
| Different place for the backup root | A relative's house, a safe-deposit box, a locked drawer at work | Distance is the point: one fire or theft must not take both |
| No second device at all | **Print** the key file (about 1.2 KB of text, or a QR code made offline) and keep the paper with the passphrase kept **elsewhere** | The passphrase protects the paper; use six or more random words |
| Passphrases | Password manager and paper | Never the same place as the key file |

Two rules stay: **never keep the only copy of a root key on the one PC you use every day**, and **do not publish the
first release until the backup root key has a copy somewhere else**. Weaker but acceptable for the *Windows release
key* (used every release, and replaceable by a new delegations file): the encrypted file on your signing PC plus one
off-site copy. Storing an encrypted key file in a password manager's attachments or a cloud drive is a **last
resort**: the scrypt-encrypted file is only as safe as the passphrase against an offline guess, and it puts a copy
on someone else's server. If you do, use the **Windows release key only**, never a root key.

**Never:** put a `.vkey` file in the repository or a synced folder; email or chat it; type the passphrase on a
command line or in a script; sign on an untrusted machine. The repository refuses key files (`.gitignore`,
`build/hooks/pre-commit`; enable the hook once: `git config core.hooksPath build/hooks`).

## 2. What the keys do

- **Root keys** (two, compiled into the browser): the *only* things the browser trusts by itself. They sign
  `delegations.json`, a short list of which public keys may authorise releases for each operating system. Either root
  key alone is enough; the second is the offline backup for recovery. They never sign a package or manifest.
- **Platform keys** (`win`, later `mac` and `linux`): each signs release manifests **for its own operating system only**.
  A key listed only under `linux` cannot make the browser accept a Windows package. A platform key can be replaced or
  revoked by a new delegations file, without releasing a new browser.

## 3. Formats the application expects (from the code)

| Thing | Format |
|---|---|
| Public key | base64 of the **raw 32-byte** Ed25519 key (44 characters ending in `=`). Not PEM, not SPKI, not hex. |
| Signature (`*.sig`) | base64 of the **raw 64-byte** Ed25519 signature (surrounding whitespace ignored) |
| What is signed | the **exact bytes** of the JSON file as published, pure Ed25519, no pre-hash. One changed byte invalidates it |
| `delegations.json` | `type: "veilryn-delegations"`, `version` (whole number that only goes up), `issued`, `expires` (seconds), `roles: { win|mac|linux: { keys: [1 to 3 public keys] } }` |
| `latest-<os>-<arch>.json` | `type: "veilryn-release"`, `version` (`<Firefox>-<release>`), `os` (`win`/`mac`/`linux`), `arch` (`x64`/`arm64`), `channel` (`release`/`beta`/`nightly`), `format`, `issued`, `expires`, optional `page`, `files[]` of `{name, url, sha256, size}` (https; one to eight; `files[0]` is installed) |
| Private key file (`.vkey`) | JSON: scrypt (N=131072, r=8, p=1) from your passphrase, AES-256-GCM over the PKCS#8 key; public key and role stored in the clear and bound into the authentication data. Earlier `v1` files are read as root keys |

## 4. Delegations (root signing; a few times a year)

On the machine with the root key, with the platform public keys in hand:
```powershell
node build\release-sign.mjs delegations --out release-metadata\delegations.json --version 1 --win <win public key>
node build\release-sign.mjs sign --file release-metadata\delegations.json --key E:\veilryn-root-active.vkey
node build\release-sign.mjs verify --file release-metadata\delegations.json --sig release-metadata\delegations.json.sig
```
The two files are public and are committed (`release-metadata/`) and uploaded with every release. **The version must go
up every time** (clients refuse a lower one). Default lifetime 180 days: **put a calendar reminder to re-sign before it
expires**, otherwise installed browsers stop accepting updates. `sign` refuses a delegations file unless a root key built
into the browser signs it; and refuses a release manifest unless the key is delegated for that OS in a root-signed file.

## 5. Release workflow (Windows x64 today)

```text
build\release.ps1                          # build, package: setup.exe and the portable zip
build\release-publish.ps1 -KeyFile C:\VeilrynKeys\veilryn-win.vkey
      # makes latest-win-x64.json, asks for the passphrase, signs, verifies against delegations, asks YES,
      # uploads a DRAFT release with only the installer and the zip
(look at the draft; test the installer from it)
build\release-publish.ps1 -Version <v> -Publish
      # asks YES, makes it public; for a full release asks YES again, puts the four signed update files on
      # GitHub Pages, waits until Pages serves exactly those bytes, and verifies the whole chain there
```
Needs the GitHub CLI (`winget install GitHub.cli`, `gh auth login`: an upload login, not a signing secret) and git.
`-PreRelease` publishes a trial release whose update files are **not** put on Pages, so nobody is offered it. **Order:**
embed keys, rebuild, run `release.ps1`, then publish: the installer must contain the keys so it can verify the next
update. The release itself shows only the installer, the portable zip and GitHub's automatic source-code archives.

## 6. The update address (GitHub Pages)

Installed browsers read `https://veilryn.github.io/veilryn/update/<file>`: `delegations.json`, `latest-win-x64.json`
(later `latest-mac-arm64.json` and so on) and each `.sig`. The files live on the `gh-pages` branch, which the publish
script updates (byte for byte; that branch never converts line endings). The signed manifest names the installer by
its GitHub release address, and the script makes the release public **before** it puts the files on Pages, so a
browser is never pointed at a download that does not exist yet. **One-time setup:** after the first full release has
created the `gh-pages` branch, turn Pages on in the repository: Settings > Pages > Source "Deploy from a branch",
branch `gh-pages`, folder `/ (root)`. The script waits up to 10 minutes for Pages to serve the new files and stops
with that hint if it does not. If a platform has no manifest yet the client sees a 404 and treats it as "no update
yet". Trade-off: four files are fetched separately, so a check at the moment of a publish can fail once harmlessly.
To use an address you control instead, change `BASE_URL` in `VeilrynUpdates.sys.mjs` and `$pages` in the script.

## 7. Hardware token: what I could and could not find out

**I could not test your token.** None was detected on this computer and none of the usual tools (`ykman`, `gpg`,
`pkcs11-tool`, `opensc-tool`) are installed, so compatibility is **unknown**. The browser needs a **pure Ed25519
signature over the whole file, returned as raw 64 bytes**. Many tokens do Ed25519 in another shape, which would not verify:

| Token feature | Gives what the browser needs? |
|---|---|
| OpenPGP card/applet with Ed25519 (YubiKey 5, Nitrokey, GnuPG) | **Probably not**: OpenPGP's EdDSA signs a hash of the data plus packet framing (my understanding of the standard; unverified on your device) |
| FIDO2 `ed25519-sk` (OpenSSH security-key signatures) | **No**: a different signed structure (SSHSIG, counter, flags) |
| PIV applet with Ed25519 (YubiKey firmware 5.7 or newer) | **Possible** if the tool signs raw data; unverified |
| PKCS#11 `CKM_EDDSA` | **Possible** if the driver exposes it; unverified |
| RSA or ECDSA-only token | **No** |

**Test (5 minutes, no risk):** sign a small text file with the token, put the 64-byte signature in a file as base64, run
```powershell
node build\release-sign.mjs verify --raw --file test.txt --sig test.sig --root <the token's public key, base64 raw>
```
`signature OK` means that path gives what the browser needs. I would not change the verifier to accept another format
unless you decide to. **If the token does not qualify, the encrypted-key procedure above is the supported path.** A
token that does qualify is best used for the **root** keys (rare, high value); platform keys are used every release.

## 8. Rotation, revocation and recovery

Because the platform keys are delegated, most incidents are fixed by a new delegations file, with **no browser rebuild**.

**A. A platform key (for example `win`) is lost or may be stolen.**
1. Generate a new platform key (section 1 step 3, new passphrase).
2. On the root machine: `delegations ... --version <old + 1> --win <new key>` (leave the old key out), sign with a root
   key, verify, commit `release-metadata/`, and publish a release so the new files reach GitHub Pages.
3. Clients refuse manifests signed by the old key at their next check. **Limit:** a client that does not check before an
   attacker's manifest is served (an attacker also needs control of the download address) is not protected; short
   manifest lifetimes (default 30 days) limit replay. To stop an old delegations file being replayed to a **fresh**
   install, raise `MIN_DELEGATIONS_VERSION` in `VeilrynUpdateVerify.sys.mjs` in your next release.
4. Also: rotate your GitHub credentials, check the repository's releases and settings for anything you did not do, and
   keep two-factor on.

**B. A root key is lost, not stolen (the other is intact).** Generate a new root key. Run
`embed-keys --pub <intact root> --pub <new root> --replace`, rebuild, release (a Windows release signed by the platform
key, containing the new list). Installed browsers install it and then trust the new list.

**C. A root key is, or may be, stolen. Emergency.** A thief with a root key plus the download address could delegate a
key they control. Do B at once, change GitHub credentials, and publish. Browsers that already installed an attacker's
update are compromised and cannot be fixed by an update. (A 2-of-3 root threshold would make theft of one key
insufficient: see `update-architecture.md` section 11.)

**D. Both root keys lost (or both stolen).** Installed browsers cannot take any update, because they only trust those
roots. Generate two new root keys, build a release with them and distribute it as a **new download** with the new
fingerprints published on paper, in the README and in your announcement. This is what the second key, kept apart, is for.

**E. Forgotten passphrase.** The key file cannot be opened, by design: treat that key as lost (A, B or D).

**F. Delegations about to expire.** Re-sign with a root key (section 4), higher version. If it already expired, clients
refuse all updates until new delegations are published.

**Recovery drill:** once a year copy each backup key to the signing machine, run `pubkey`, and sign a dummy file.

## 9. Keeping secrets out of GitHub, Git history, Claude Code and logs

- Private keys exist only as encrypted `.vkey` files on offline drives or your signing machine, never in the repository.
  The passphrase is typed into the terminal (hidden). The tool never prints either, and refuses key files in the repo.
- No CI signs anything. Do **not** create GitHub Actions secrets for keys or passphrases.
- `.gitignore` excludes `*.vkey` and `signing/`; `build/hooks/pre-commit` blocks key files and their contents.
- Do not paste key files, passphrases, or signing-session output into Claude Code. Public keys and fingerprints are safe.
- If a key file or passphrase ever reaches Git, a chat, a log or a synced folder, treat the key as stolen (A, B or C).

## 10. Testing, and what is not yet proven

Development uses **throwaway keys** only (made with the same tool, in a temporary folder outside the repository, then deleted; never use such keys for a release).
Tested with throwaway keys in the real browser: 18 cases covering a valid chain (root active, root backup, and files
made by the production tool), delegations signed by an unknown signer, expired delegations, a platform key signing for
another OS, OS, architecture and channel mismatches, a revoked platform key, a replayed old delegations file, expired
manifests, tampering, a changed installer, a missing platform manifest, an unsupported package format, and a Linux
manifest on a Linux target. The production tool's refusals (key in the repository, wrong role, key not delegated,
delegations without a root key, overwriting built-in keys) were tested too.

**Not yet done:** real keys; the publish script against GitHub (parses; needs `gh` and your approval); the redirect
from GitHub Pages; a real installer run on a machine with an older Veilryn; the "Update now" bar on screen; your
token; any macOS or Linux build, adapter or signing.

**Go-live checklist:** approve the key set; generate keys (section 1) and record fingerprints; I embed the roots;
`check-keys` matches your paper; sign delegations; rebuild; `release.ps1`; publish a **pre-release** first (check
installed browsers do not see it); publish the first real release (installed by hand); publish a second and confirm an
installed first release offers, verifies and installs it end to end.
