# Arch Linux packages (AUR)

Two packages, as LibreWolf does:

| Package | What it does | Who it suits |
|---|---|---|
| `veilryn` | Builds from source: Mozilla's Firefox source (checked against Mozilla's signing key), the Veilryn repository at the release tag, and the Tor Expert Bundle (checked against the Tor Browser key). Hours to build. | People who want to build it themselves |
| `veilryn-bin` | Repackages the prebuilt Linux release from GitHub Releases (`build/linux/release.sh`). Minutes to install. | Everyone else |

Both install to `/usr/lib/veilryn` with a `/usr/bin/veilryn` launcher, a desktop entry and icons, and turn
Veilryn's own update check off: on Arch, pacman updates the browser. They conflict with each other.

`keys/pgp/` holds the two public signing keys `makepkg` checks sources against (Mozilla Software Releases
`14F26682D0916CDD81E37B6D61B7B526D98F0353`, Tor Browser Developers `EF6E286DDA85EA2A4BA7DE684E2C6E8793298290`).
Import them once (`gpg --import keys/pgp/*.asc`) or let your AUR helper do it.

## Releasing a new version

1. Tag the release in the Veilryn repository (`v<Firefox>-<n>`, e.g. `v161.0-1`) and, for `veilryn-bin`, upload the
   Linux tarball made by `build/linux/release.sh` to that GitHub release.
2. In each package folder set `pkgver` (`161.0_1`: pacman versions cannot contain `-`), reset `pkgrel=1`, run
   `updpkgsums` (the placeholders `NEW-VERSION-run-updpkgsums` make makepkg refuse to build until then) and
   `makepkg --printsrcinfo > .SRCINFO`.
3. Build once locally (`makepkg -si`), then push each folder to its AUR git repository.

## Not yet tested

Nothing here has been built yet: it needs a Linux machine or WSL2. Untested points: the Tor Expert Bundle's Linux
layout and whether its `tor` finds its own libraries, the Rust `wasm32` target from Arch's `rust-wasm`, and the
whole build and install.
