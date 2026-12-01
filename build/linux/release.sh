#!/usr/bin/env bash
# Builds the portable Linux release: release/<version>/Veilryn-<version>-linux-x86_64.tar.xz (what veilryn-bin
# repackages) and Veilryn-<version>-x86_64.AppImage (build/linux/appimage.sh).
# Built against Mozilla's bootstrapped Linux sysroot (the default when bootstrap is on), like Mozilla's own tarballs,
# so it runs on older distributions too, not only on the one it was built on.
#
#   build/linux/release.sh <firefox-tree> <tor-bundle-dir>
#
# <firefox-tree>: the Firefox source at the version Veilryn is on, with patches/ applied (as the veilryn PKGBUILD's
# prepare() does). <tor-bundle-dir>: the extracted, signature-checked Tor Expert Bundle for Linux.
# Portable on purpose: bundled NSS/NSPR (no system libraries), installed by unpacking anywhere.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
TREE=$(cd "$1" && pwd); BUNDLE=$(cd "$2" && pwd)

ff=$(cat "$TREE/browser/config/version_display.txt")
rel=$(grep -oP 'pref\("veilryn\.release",\s*\K\d+' "$REPO/branding/firefox/pref/firefox-branding.js")
version="$ff-$rel"
# The browser verifies updates with the root keys in the source: refuse to build a release without them.
node "$REPO/build/release-sign.mjs" check-keys | grep -q '^root-' || { echo "No update root keys in the source."; exit 1; }

bash "$REPO/build/linux/prepare-tree.sh" "$TREE" "$BUNDLE"
cat "$REPO/build/mozconfig-linux" - > "$TREE/.mozconfig" <<END
mk_add_options MOZ_OBJDIR=@TOPSRCDIR@/obj-linux
END
cd "$TREE"
ulimit -n 4096
./mach build
bash "$REPO/build/linux/prepare-tree.sh" --after-build "$TREE" obj-linux "$BUNDLE"
./mach package

out="$REPO/release/$version"
mkdir -p "$out"
pkg=$(ls obj-linux/dist/veilryn-*.linux-x86_64.tar.xz | head -1)
cp "$pkg" "$out/Veilryn-$version-linux-x86_64.tar.xz"
bash "$REPO/build/linux/appimage.sh" "$out/Veilryn-$version-linux-x86_64.tar.xz"
(cd "$out" && sha256sum "Veilryn-$version-linux-x86_64.tar.xz" "Veilryn-$version-x86_64.AppImage" > SHA256SUMS-linux.txt && cat SHA256SUMS-linux.txt)
echo "Built $out/Veilryn-$version-linux-x86_64.tar.xz and the AppImage"
