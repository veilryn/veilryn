# Building Veilryn (Windows, artifact mode)

Artifact mode downloads Mozilla's prebuilt engine and builds only the
front-end (UI, branding) locally. A rebuild takes about 2 minutes.

## One-time setup

1. Install [MozillaBuild](https://ftp.mozilla.org/pub/mozilla/libraries/win32/MozillaBuildSetup-Latest.exe).
2. Download the Firefox release source, e.g.
   `https://archive.mozilla.org/pub/firefox/releases/160.0.1/source/firefox-160.0.1.source.tar.xz`,
   check it against that release's `SHA512SUMS`, and unpack it to
   `C:\mozilla-source\firefox-160.0.1`.
3. Make it a git repo (artifact mode requires one) and commit it untouched:

   ```powershell
   cd C:\mozilla-source\firefox-160.0.1
   git init -b main; git config core.autocrlf false
   git add -A; git commit -m "Firefox 160.0.1 (pristine)"
   ```

4. Apply Veilryn's Firefox patches on a `veilryn` branch:

   ```powershell
   git switch -c veilryn
   git am C:\Projects\Veilryn\patches\*.patch
   ```

5. Link the Veilryn branding into the tree and copy the mozconfig:

   ```powershell
   cmd /c mklink /J C:\mozilla-source\firefox-160.0.1\browser\branding\veilryn C:\Projects\Veilryn\branding\firefox
   Copy-Item C:\Projects\Veilryn\build\mozconfig-artifact C:\mozilla-source\firefox-160.0.1\mozconfig
   ```

6. Bootstrap from the MozillaBuild shell (`C:\mozilla-build\start-shell.bat`):

   ```sh
   cd /c/mozilla-source/firefox-160.0.1
   ./mach bootstrap --application-choice=browser_artifact_mode --no-agentic-tools
   ```

`C:\mozilla-source\mach.cmd` runs mach from any terminal (`mach.cmd build`,
`mach.cmd run`).

## Updating to a new Firefox release

Done this way for 160.0.1 to 161.0, 161.0 to 161.0.1 and 161.0.1 to 162.0 (the GitHub "Firefox release watch" issue tells you when one is out). `X` is the
new version, `OLD` the current tree.

1. Download `firefox-X.source.tar.xz` from `https://archive.mozilla.org/pub/firefox/releases/X/source/` and check it
   against that release's `SHA256SUMS`.
2. Add it to the existing history as a new untouched commit, in its own folder (the old tree keeps working):
   `git -C OLD worktree add --no-checkout -b pristine-X C:\mozilla-source\firefox-X <pristine commit of OLD>`, extract the tarball
   into it with `--strip-components=1`, then `git add -A` and commit "Firefox X (pristine ...)".
3. On a new branch `veilryn-X`, replay the Veilryn commits with `git cherry-pick -x <old pristine>..veilryn`, then apply
   the diff-only patches (`patches/0010`, `0012` onward) in order with `git apply --3way` and commit each. Three-way
   merges work because the old Firefox is in the same history. Compare the result with the old tree:
   `git diff --numstat` from each pristine commit must list the same files and line counts.
4. Link the branding (`mklink /J ...\browser\branding\veilryn ...\branding\firefox`), copy `mozconfig-full` (and
   `mozconfig-artifact` as `mozconfig`), and put the new tree path in `build\firefox-tree.txt`. Every Veilryn script and
   `C:\mozilla-source\mach*.cmd` read the tree from that one file. Also give the new folder the MSVC Rust toolchain (your
   default is the GNU one, which configure rejects): `rustup override set stable-x86_64-pc-windows-msvc` run inside it.
5. `C:\mozilla-source\mach-full.cmd build` (a fresh tree compiles everything: hours), then re-test, set `veilryn.release`
   back to 1 and release as usual (`build\release.ps1`, `build\release-publish.ps1`).

For artifact builds also change `MOZ_ARTIFACT_REVISION` in `mozconfig-artifact` to the last path segment of the new
release's `sourcestamp.txt`, otherwise the build fetches binaries for the wrong version.

## Changing Firefox itself

Commit the change on the `veilryn` branch of the Firefox repo, then refresh
the patch folder:

```powershell
git -C C:\mozilla-source\firefox-160.0.1 format-patch main..veilryn -o C:\Projects\Veilryn\patches
```

| Patch | What it does |
|---|---|
| `0001-Load-the-Veilryn-look…` | Loads `veilryn-chrome.css` / `veilryn-content.css` from the branding folder as user stylesheets at startup |
| `0002-Add-Settings-Veilryn-pane…` | Adds Settings > Veilryn. The page itself is `branding/firefox/content/veilryn-settings.mjs`, its strings `locales/en-US/veilryn-settings.ftl` |
| `0003-Build-Veilryn-Dark-Mode…` | Adds `veilryn-dark-mode` to `browser/extensions/moz.build` |
| `0004-Add-the-Veilryn-privacy-panel…` | Adds `browser/components/veilryn` (copied in from `privacy/` by `privacy\build.ps1`) and starts it at startup. See `docs/privacy-panel-plan.md` |
| `0005-Add-Veilryn-Website-Cleanup-and-Consent…` | Adds `veilryn-consent` to `browser/extensions/moz.build` (copied in by `consent\build.ps1`) and the Forget This Site / Cookie and Consent Management groups to Settings > Veilryn. See `consent/README.md` and `docs/cleanup-consent-plan.md` |
| `0006-Resist-fingerprinting-canvas-image-blocking…` | **Engine (C++), needs the full build.** With `privacy.resistFingerprinting` on, RFP's canvas extraction blocking (the random placeholder data that scrambles uploaded images) becomes its own switch, `privacy.resistFingerprinting.veilryn.blockCanvasExtraction` (Veilryn default: on), and `CSSPrefersColorScheme` / `EfficientCanvasRandomization` follow `privacy.fingerprintingProtection.overrides` so sites can see dark mode and readouts get pixel noise. `nsRFPService::HandleExceptionalRFPTargets` + `StaticPrefList.yaml` |
| `0007-Add-the-Network-privacy-group…` | Lists the Network privacy group (bounce tracking, WebRTC, referrer levels) in Settings > Veilryn |
| `0009-Per-site-canvas-modes-under-resistFingerprinting…` | **Engine (C++) + front end, needs the full build.** Under `privacy.resistFingerprinting`, a site's entry in `privacy.fingerprintingProtection.granularOverrides` decides the three canvas-blocking rules (Veilryn writes these from the privacy panel's canvas card). The canvas prompt's main answer becomes *Allow with noise*; *Allow real data* and *Block* stay as secondary answers; private windows keep Firefox's two answers. `nsRFPService::IsRFPEnabledFor` + `CanvasPermissionPromptHelper.sys.mjs`. |
| `0010-Updates-group-and-release-packaging` | Lists the Updates group in Settings > Veilryn, and adds `00-veilryn-privacy.js` and `distribution/policies.json` to the package manifest so release packages include them (Mozilla only packages `distribution/` in its own builds). Saved from the working tree (`git diff`); apply with `git apply`. |
| `0011-Register-Veilryn-s-Tor-mode-in-the-build` | Registers Tor mode in the build: Tor Browser's tor launcher, its strings, TorSettings/TorConnect/Moat/BridgeDB/DomainFrontedRequests, `pt_config.json`, `moat_countries.json`, and Veilryn's `browser/components/veilryn-tor`. The files are copied in by `tor\build.ps1` (see `tor/README.md`). Also run `build\tor-bundle.ps1` once to fetch and verify the tor client. |
| `0024-Settings-Vector-look-and-Permissions-in-Veilryn-pass` | Settings loads the Vector look (`veilryn-vector.mjs` in the branding folder), gets the feedback button, and shows Permissions & data, accessibility and languages in Settings > Veilryn. Passwords are never saved: the login manager refuses new logins, import skips passwords, payment cards and form data, password file import is off, and backups skip saved logins and autofill. Needs the branding files from the same commit of this repository. |
| `0025-Register-about-studio-the-Customization-Studio` | Registers `about:studio`, the Customization Studio, with the same flags as `about:preferences`. The page lives in `studio/` of this repository and is packaged by the Veilryn component. **C++: needs a full `mach build`.** |
| `0026-No-about-addons-extensions-are-managed-in-Settings` | Removes `about:addons` (not registered, not packaged). Everything that opened it (extensions button, Manage extensions, Ctrl+Shift+A, menus, Manage Extension, install and migration links) opens Settings > Extensions; plugins open Settings > Plugins, themes `about:studio`. Embedded options pages open in a tab. The Extensions pane (`veilryn-settings.mjs`) has the addons.mozilla.org search and the private-windows switch. **C++: needs a full `mach build`.** |

## Full compiled build

Veilryn's engine patches (0006) are C++, which the artifact build can't
compile, so the real browser is now the **full build**. The artifact build
still works for interface-only work, but it runs Mozilla's unpatched engine:
there, resist-fingerprinting scrambles uploaded images again.

One-time setup (already done on this machine):

```powershell
Copy-Item build\mozconfig-full C:\mozilla-source\firefox-160.0.1\mozconfig-full
cmd /c "set MOZCONFIG=C:/mozilla-source/firefox-160.0.1/mozconfig-full&& C:\mozilla-source\mach.cmd --no-interactive bootstrap --application-choice browser --no-agentic-tools"
rustup toolchain install stable-x86_64-pc-windows-msvc --profile minimal
cd C:\mozilla-source\firefox-160.0.1; rustup override set stable-x86_64-pc-windows-msvc
```

Firefox on Windows needs Rust's MSVC toolchain; the override applies to the
Firefox folder only, so Veilryn's own Rust code (GNU toolchain) is unaffected.

Daily use: `C:\mozilla-source\mach-full.cmd build` and
`C:\mozilla-source\mach-full.cmd run` (output in `obj-full`; it sets
`MOZCONFIG` and `VEILRYN_OBJDIR=obj-full` for `mach.cmd`). First build here:
53 minutes; a one-file C++ change rebuilds in a few minutes; JS/CSS changes
need only a restart. The crash reporter is compiled out (`--disable-crashreporter`).
No internet is needed to build once the toolchain is installed.

## Veilryn Dark Mode

`darkmode/` is a built-in add-on whose engine is Rust compiled to
WebAssembly (code ported from Dark Reader, MIT; see
`darkmode/LICENSE-darkreader`). It works like Dark Reader's Dynamic mode:
the content script reads every stylesheet, inline colour and shadow root,
and the engine replaces each colour by role (background, text, border),
including gradients, shadows, CSS variables and the colour patterns of
Bootstrap, Tailwind and shadcn/ui; photos are never touched. Dark Reader's
per-site fixes (`extension/dynamic-theme-fixes.config`) are parsed once by
the background page. Where tracking protection refuses the add-on a
stylesheet the page itself may load (x.com's own CDN), it asks as the page
does, so the protection still applies. It needs Rust's wasm target once:

```powershell
rustup target add wasm32-unknown-unknown
```

`C:\mozilla-source\mach.cmd build` then handles everything:
`darkmode\build.ps1` compiles the engine and copies the add-on into the
Firefox tree before the build, and `build.ps1 -AfterBuild` turns the build
output's links to its files into real copies afterwards (Firefox refuses
extension files that are links on Windows). Rust tests:
`powershell -File darkmode\build.ps1 -Test`.

**Launch dev builds with `C:\mozilla-source\mach.cmd run`.** It tells the
sandbox where the build's source files are. Started directly (e.g. from a
shortcut to `firefox.exe`), web pages can't load Firefox's own linked
extension files, so content scripts of every extension fail, including
dark mode and uBlock Origin. Packaged builds don't have this problem.

## Privacy panel

`privacy/` holds the privacy panel (its button is at the end of the address bar). Its logic is the Rust crate
`privacy/core`, compiled to wasm32 and then to plain JavaScript with
Binaryen's `wasm2js`, because Firefox blocks WebAssembly in the browser's
own (parent) process. One-time setup: download a Windows build of
[Binaryen](https://github.com/WebAssembly/binaryen/releases) (version_133
tested) and unpack it to `C:\Projects\tools\binaryen-version_133`, or pass
`-Wasm2Js <path to wasm2js.exe>` to `privacy\build.ps1`.

`mach.cmd build` runs `privacy\build.ps1`, which builds the core into
`privacy/modules/VeilrynPrivacyCore.sys.mjs` (generated, not committed) and
copies the panel into the Firefox tree. Rust tests:
`powershell -File privacy\build.ps1 -Test`.

uBlock Origin presets are written to the build's
`distribution/policies.json`, so they only work where that folder is
writable (dev builds, per-user installs). uBO reads them after two restarts.

Clear Tracking Parameters is a Rust port of ClearURLs' query cleaning
(`privacy/core/src/urlclean.rs`), LGPL-3.0-or-later like ClearURLs; licence
text in `privacy/LICENSE-clearurls`. Its rule catalog is a pinned snapshot,
`privacy/core/data/clearurls-rules.json` (nothing is downloaded at runtime).
To update it, replace that file with a newer ClearURLs catalog and run the
Rust tests: they check that every pattern still compiles.

Dark mode settings reach the dark mode add-on through a small read-only
experiment API (`darkmode/extension/experiments`). Firefox only allows those
in privileged add-ons, which built-in add-ons are.

## Privacy defaults

| File | Installed to | What it does |
|---|---|---|
| `branding/firefox/pref/00-veilryn-privacy.js` | `browser/defaults/preferences/` | Fingerprinting protection, Strict tracking protection, telemetry/studies off, no sponsored content, HTTPS-Only. Plain defaults: users can change them. |
| `branding/firefox/distribution/policies.json` | `distribution/` | Installs uBlock Origin (also in private windows) and sets DuckDuckGo as the default search engine. |

Fingerprinting uses Firefox's fingerprintingProtection engine with every
resist-fingerprinting protection (`+AllTargets`) except the two canvas rules
that hand sites random noise instead of an image, which garbles uploads, and
`CSSPrefersColorScheme`, so websites can follow dark mode (Settings > Veilryn
can hide it again).
The real `privacy.resistFingerprinting` switch can't do this: it ignores the
overrides list. The comments in the pref file have the details.

Any policies.json makes Settings show "Your browser is being managed by your
organization". That is expected.

## Releases

Veilryn doesn't update itself (Firefox's updater is off in `policies.json`,
like LibreWolf). Each release is published on GitHub Releases
(`github.com/veilryn/veilryn`, owned by the `veilryn` organization):

```powershell
powershell -File build\release.ps1
```

builds the full build, packages it, and writes to `release\<version>\`
(not committed):

* `Veilryn-<version>-setup.exe`: Windows installer (Mozilla's NSIS installer,
  via `mach repackage installer`).
* `Veilryn-<version>-portable.zip`: the browser in `Veilryn\` plus
  `Veilryn Portable.cmd`, which keeps the profile in `Profile\` next to it.
* `SHA256SUMS.txt`.

It then prints the `gh release create` command; publishing is a separate step.
`-SkipBuild` repackages the current build.

**Version:** `<Firefox version>-<veilryn.release>`, e.g. `160.0.1-1`. Bump
`veilryn.release` in `branding/firefox/pref/firefox-branding.js` for every
release of the same Firefox, set it back to 1 after updating Firefox. The
release tag is `v<version>`.

**Update notice:** Settings > Veilryn > Updates, "Tell me when a new version
of Veilryn is out" (off by default) asks
`api.github.com/repos/veilryn/veilryn/releases/latest` about once a day
and shows a bar with a Download link (`privacy/modules/VeilrynUpdates.sys.mjs`;
the reply is checked by `privacy/core/src/updates.rs`, which only accepts
links to this repository's releases page). "Check now" asks immediately.
Both need the repository to be public.

## Troubleshooting

If `mach run` suddenly ignores changes or logs hundreds of
`uncaught exception: undefined`, its test profile is damaged (usually after the
browser was force-closed). Delete or rename
`obj-artifact\tmp\profile-default`; the next `mach run` makes a fresh one.

## App icon and name

Artifact mode reuses Mozilla's prebuilt `firefox.exe` and
`private_browsing.exe`. Their embedded icons and version info are what
Windows, docks and Task Manager show (title-bar and taskbar icon, hover
name, process name). Brand them after the first build, quitting Veilryn first:

```powershell
powershell -ExecutionPolicy Bypass -File C:\Projects\Veilryn\build\brand-exe.ps1
```

Re-run it whenever `mach build` reinstalls Mozilla's binaries: after a
clobber, a new Firefox version or a mozconfig change. Docks that keep their
own icon copy (e.g. MacDock) need a restart. It invalidates Mozilla's code
signature, which local builds don't need. The files keep the names
`firefox.exe` / `private_browsing.exe`; renaming them needs a full build.

The internal name (`application.ini` Name, about:support, default profile
folder `%APPDATA%\Mozilla\Veilryn`) comes from `--with-app-basename=Veilryn`
in the mozconfig. Websites still see "Firefox" in the user agent on purpose:
sites rely on it, and a unique name would make users easier to fingerprint.
