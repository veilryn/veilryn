# Veilryn for macOS: plan and handoff

Written for the Claude Code session that will do this work on a Mac. The earlier work (Windows, Linux, the Arch
packages, the AppImage) was done on a Windows PC, and that conversation does not carry over, so this file holds
what that session needs to know.

## Rules for this project (from the owner; they still apply)

- **Publishing identity.** Commits are made as `Veilryn <veilryn@users.noreply.github.com>`, with UTC dates. Set
  `GIT_AUTHOR_*` and `GIT_COMMITTER_*` for each commit, or `git config user.name/user.email` in this clone. Never use
  the owner's personal name, email or account in commits, files, metadata or signing certificates.
- Commit only when asked. Never push: the owner pushes and publishes.
- **Update-signing keys** (see `docs/update-signing.md`):
  - Never generate production keys, and never ask the owner to paste a private key.
  - Never overwrite the verification keys in `build/keys` or `privacy/modules`.
  - Don't change the tested updater architecture without a reason.
  - Before generating any additional key (for example the `mac` role key), explain what it is for and get approval.
  - Production signing secrets never go into GitHub, Git history, Claude Code or CI logs. Signing happens on the
    owner's machine.
- Apple code signing is separate from Ed25519 update signing and never replaces it, the same as Authenticode on
  Windows.

## How the project is laid out

- **One repository for every platform.** `patches/*.patch` are applied to Mozilla's Firefox source. The other parts
  live in their own folders and are copied in at build time:
  - branding: `branding/firefox`
  - dark mode: `darkmode/`, Rust compiled to wasm
  - privacy core: `privacy/core`, Rust compiled to wasm; JS modules in `privacy/modules`
  - cleanup and consent: `consent/`
  - Tor mode: `tor/veilryn` plus Tor Browser's launcher in `tor/tree`
- **Current release: 161.0-3** (Firefox 161.0, Tor Expert Bundle 16.0.3). The release number is the
  `veilryn.release` pref in `branding/firefox/pref/firefox-branding.js`.
- **Windows:** `build/release.ps1` builds the installer and the portable zip; `build/mozconfig-full` is the
  mozconfig.
- **Linux:**
  - `build/linux/prepare-tree.sh` does the steps Windows does with PowerShell scripts (branding, wasm builds, add-ons,
    Tor files). Read it first: the Mac needs the same steps.
  - `build/linux/release.sh` makes the portable tarball and the AppImage. It uses Mozilla's bootstrapped toolchain
    (`--enable-bootstrap`).
  - `build/mozconfig-linux` is the Linux mozconfig.
- **Publishing:**
  - `build/release-sign.mjs` signs update manifests: `--os win|mac|linux`, `--arch x64|arm64`.
  - `build/release-publish.ps1` uploads the release assets to GitHub.
  - `docs/update-signing.md` describes the key model and the release workflow.

## Plan

1. **Get Apple Silicon (arm64) building on the Mac.** Intel can come later as a second build, if at all.
   - Install Xcode's command-line tools; `./mach bootstrap` says if it needs full Xcode.
   - The Firefox build needs about 40 GB free.
   - Write `build/mozconfig-mac`, starting from `mozconfig-linux`. Keep `--with-branding`, `--enable-release` and the
     hardening options, and `--disable-updater` (Veilryn has its own updater). On macOS the app bundle name comes from
     `MOZ_MACBUNDLE_NAME=Veilryn.app`; `--with-app-name` matters less there. Mozilla's bootstrap supplies clang and the
     macOS SDK.
   - Write `build/mac/prepare-tree.sh`, either by generalising the Linux script or with a thin wrapper around it. Watch
     for these:
     - It uses `grep -P`, which macOS's BSD grep doesn't have. Use GNU grep from Homebrew, or rewrite those lines.
     - It needs `cargo` with the `wasm32-unknown-unknown` target, and Binaryen's `wasm-opt` and `wasm2js`
       (`brew install binaryen`).
2. **Tor on macOS.**
   - Pin the macOS Expert Bundle: `tor-expert-bundle-macos-aarch64-16.0.3.tar.gz` from
     `https://dist.torproject.org/torbrowser/16.0.3/`. Check its `.asc` against the Tor Browser key
     `EF6E286DDA85EA2A4BA7DE684E2C6E8793298290`, which is in `build/keys/tor-browser-developers.asc`. Record the
     SHA-256, the same way `build/tor-bundle.json` does for Windows.
   - **Where the Tor files go.** Tor mode finds tor next to the main executable: `XREExeF.parent/tor`
     (`tor/veilryn/VeilrynTorMode.sys.mjs`, around line 236). In a `.app` that is `Contents/MacOS/tor/`.
     Code-signing rejects data files (geoip, torrc-defaults, docs) inside `Contents/MacOS`. Tor Browser keeps the
     binaries under `Contents/MacOS` and the data under `Contents/Resources`. Expect to change the path lookup for
     macOS so that signing works.
   - The control connection already uses a Unix socket off Windows (`control_port_use_ipc`).
   - Opening a Tor window starts a second copy of the browser (`openTorInstance`). Check that this behaves sensibly on
     macOS: one app or two in the Dock, and the menu bar.
3. **Package it** as `Veilryn-<version>-macos-arm64.dmg` (`./mach package` makes a dmg). Add it to
   `release-publish.ps1` the way the Linux files were added, or write a shell equivalent.
4. **Updates: off for the first release.**
   - `installers.mac` in `privacy/modules/VeilrynUpdatePlatform.sys.mjs` is a stub with no formats. Hide the Updates
     group on macOS, as `veilryn-settings.mjs` already does for Linux (`hidden: Services.appinfo.OS === "Linux"`), or
     add a real dmg installer later.
   - Signed manifests for macOS need a `mac` delegation key. That is a new production key: it needs the owner's
     approval first (see the rules above).
5. **Apple signing and notarization (the owner decides).**
   - Without a Developer ID certificate and notarization, Gatekeeper blocks the app. Users must use System Settings ›
     Privacy & Security › Open Anyway for every version.
   - A Developer ID costs $99 a year.
   - An individual account puts the owner's legal name in the certificate, which goes against the identity rule. An
     organization account needs a legal entity and a D-U-N-S number.
   - Until the owner decides, ship unsigned builds for testers only.
   - When it is set up, do the signing on the owner's machine (`codesign` and `notarytool`, or `rcodesign`). Never in
     CI.
6. **Test on the Mac.**
   - Start-up and page loads.
   - Settings › Veilryn: every group works, and Updates is hidden.
   - uBlock Origin installs, and NoScript works.
   - Dark mode and the privacy panel work.
   - Tor mode connects; check.torproject.org reports Tor.
   - The circuit panel opens.
   - The security levels work.
   - Uploads and downloads work. Resist-fingerprinting must not break file uploads.
7. Possibly later: build on GitHub's macOS runners. Build only there: signing stays local.

## Testing tips learned on the other platforms

- **Marionette.** Start the browser with `--marionette` to drive it from scripts.
  - Firefox 161 only gives chrome-context access when the environment variable `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` is
    set; the command-line flag did not work.
  - Port 2828 by default (or 2829, if `marionette.port` is set). Raw protocol: a length prefix, a colon, then JSON.
- **Popups.** On Wayland, popups had to open on mousedown, not click (the circuit panel, `VeilrynTorMode.sys.mjs`).
  macOS shouldn't need this, but test the panel by hand with a real click.
- **Tor bundle permissions.** The Tor bundle's tarball is owner-only (`rwx------`). `prepare-tree.sh` runs
  `chmod -R u+rwX,go+rX` on the copied files; the Mac needs the same.
- **Local builds.** A Firefox "artifact" build doesn't include the engine patches. Test a full build.

## Status (2026-12-01, first Mac build)

- `build/mac/release.sh <firefox-tree> <tor-expert-bundle-macos-aarch64-16.0.3.tar.gz>` builds
  `release/161.0-3/Veilryn-161.0-3-macos-arm64.dmg` (unsigned). It checks the Tor bundle against
  `build/tor-bundle-macos.json` and the Tor Browser key, runs `build/mac/prepare-tree.sh` (which reuses the Linux
  script, now portable: `GREP=ggrep`, no `install -D`), builds with `build/mozconfig-mac`, and packages.
- Mac needs: Xcode command-line tools, Homebrew `python@3.13` (mach needs 3.10+; macOS has 3.9), `rustup` (its
  proxies are in `/opt/homebrew/opt/rustup/bin`), `binaryen`, `grep`, `gnupg`; `./mach bootstrap` once.
- Bundle ID `io.github.veilryn.veilryn` (`--with-distribution-id`), executable `Contents/MacOS/veilryn`.
- Tor layout: Mach-O files in `Contents/MacOS/tor`, data in `Contents/Resources/tor` (patch 0018 packages both).
  The control socket goes in `$TMPDIR/veilryn-tor/` (0700): macOS has no `XDG_RUNTIME_DIR`, and the launcher's
  fallback folder didn't exist, so tor refused to start.
- Tested by Marionette: start-up, page loads, uBlock Origin and NoScript active, Veilryn modules load, Updates group
  hidden, Tor mode bootstraps and check.torproject.org reports Tor, tor exits with the browser.
- Still to test by hand: circuit panel (real click), Tor window from normal mode (Dock/menu bar with two
  instances), dark mode and the privacy panel, security levels, uploads/downloads, Gatekeeper "Open Anyway".
