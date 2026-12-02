#!/usr/bin/env bash
# Builds the macOS release (Apple Silicon): release/<version>/Veilryn-<version>-macos-arm64.dmg.
# The macOS counterpart of build/linux/release.sh. Unsigned: Apple code signing and notarization are the owner's
# decision (docs/macos-plan.md, step 5) and, when set up, happen on the owner's machine after this script.
#
#   build/mac/release.sh <firefox-tree> <tor-expert-bundle-macos-aarch64-<v>.tar.gz>
#
# <firefox-tree>: the Firefox source at the version Veilryn is on, with patches/ applied.
# The Tor bundle tarball needs its .asc next to it; both are checked against build/tor-bundle-macos.json (SHA-256) and
# the Tor Browser key (build/keys/tor-browser-developers.asc) before anything is extracted.
# Needs: Xcode command-line tools, `./mach bootstrap` done once, Python 3.10+ (as python3.13 or python3), rustup's
# cargo with wasm32-unknown-unknown, Binaryen, GNU grep, GnuPG, node (bootstrap puts one in ~/.mozbuild/node).
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
TREE=$(cd "$1" && pwd); TARBALL=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.mozbuild/node/bin:$PATH"
PY=$(command -v python3.13 || command -v python3)

ff=$(cat "$TREE/browser/config/version_display.txt")
rel=$(ggrep -oP 'pref\("veilryn\.release",\s*\K\d+' "$REPO/branding/firefox/pref/firefox-branding.js")
version="$ff-$rel"
# The browser verifies updates with the root keys in the source: refuse to build a release without them.
node "$REPO/build/release-sign.mjs" check-keys | grep -q '^root-' || { echo "No update root keys in the source."; exit 1; }

# Tor Expert Bundle: pinned hash, then the signature, in a throwaway keyring.
pin=$("$PY" -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8-sig"))["sha256"])' "$REPO/build/tor-bundle-macos.json")
fpr=$("$PY" -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8-sig"))["signingKeyFingerprint"])' "$REPO/build/tor-bundle-macos.json")
[ "$(shasum -a 256 "$TARBALL" | cut -d' ' -f1)" = "$pin" ] || { echo "Tor bundle hash differs from build/tor-bundle-macos.json"; exit 1; }
gnupg=$(mktemp -d /tmp/vgpg.XXXXXX); trap 'rm -rf "$gnupg"' EXIT
gpg --homedir "$gnupg" --quiet --import "$REPO/build/keys/tor-browser-developers.asc" 2>/dev/null
gpg --homedir "$gnupg" --status-fd 1 --verify "$TARBALL.asc" "$TARBALL" 2>/dev/null | grep -q "VALIDSIG .* $fpr\$" \
  || { echo "Tor bundle signature is not from $fpr"; exit 1; }
BUNDLE="$TREE/../tor-bundle-macos-aarch64"
rm -rf "$BUNDLE"; mkdir -p "$BUNDLE"; tar -xzf "$TARBALL" -C "$BUNDLE"; BUNDLE=$(cd "$BUNDLE" && pwd)

bash "$REPO/build/mac/prepare-tree.sh" "$TREE" "$BUNDLE"
cat "$REPO/build/mozconfig-mac" - > "$TREE/.mozconfig" <<END
mk_add_options MOZ_OBJDIR=@TOPSRCDIR@/obj-mac
# Mozilla's own clang (and the macOS SDK if needed), downloaded once into ~/.mozbuild.
ac_add_options --enable-bootstrap
END
cd "$TREE"
ulimit -n 4096 || true
"$PY" ./mach build
bash "$REPO/build/mac/prepare-tree.sh" --after-build "$TREE" obj-mac "$BUNDLE"
# The first package run downloads Mozilla's dmg tool; it has failed once mid-way there and then worked: one retry.
"$PY" ./mach package || "$PY" ./mach package

out="$REPO/release/$version"
mkdir -p "$out"
pkg=$(ls obj-mac/dist/veilryn-*.mac.dmg | head -1)
cp "$pkg" "$out/Veilryn-$version-macos-arm64.dmg"
(cd "$out" && shasum -a 256 "Veilryn-$version-macos-arm64.dmg" > SHA256SUMS-macos.txt && cat SHA256SUMS-macos.txt)
echo "Built $out/Veilryn-$version-macos-arm64.dmg (unsigned)"
