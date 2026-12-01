#!/usr/bin/env bash
# Wraps the portable Linux tarball (build/linux/release.sh) into an AppImage next to it:
#   build/linux/appimage.sh <dir>/Veilryn-<version>-linux-x86_64.tar.xz   ->   <dir>/Veilryn-<version>-x86_64.AppImage
#
# An AppImage is the AppImage project's small runtime followed by a squashfs image of the app folder. Needs mksquashfs
# (Arch: squashfs-tools) and curl. The runtime is downloaded from a fixed release and must match the SHA-256 below.
set -euo pipefail

# AppImage/type2-runtime release 20251108 (static; mounts with FUSE 2 or 3). To update: pick a fixed release tag
# (never "continuous"), and take the hash from the release page or `gh api repos/AppImage/type2-runtime/releases`.
RUNTIME_URL=https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
RUNTIME_SHA256=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d

TAR=$(realpath "$1")
name=$(basename "$TAR")
[[ $name =~ ^Veilryn-(.+)-linux-x86_64\.tar\.xz$ ]] || { echo "Expected Veilryn-<version>-linux-x86_64.tar.xz, got $name"; exit 1; }
version=${BASH_REMATCH[1]}
out="$(dirname "$TAR")/Veilryn-$version-x86_64.AppImage"
command -v mksquashfs >/dev/null || { echo "mksquashfs is needed (Arch: sudo pacman -S squashfs-tools)"; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL --proto '=https' --tlsv1.2 -o "$work/runtime" "$RUNTIME_URL"
echo "$RUNTIME_SHA256  $work/runtime" | sha256sum -c --quiet - || { echo "The AppImage runtime does not match its pinned SHA-256."; exit 1; }

app="$work/AppDir"
mkdir -p "$app"
tar -xJf "$TAR" -C "$app"
[ -x "$app/veilryn/veilryn" ] || { echo "$name has no veilryn/veilryn"; exit 1; }

cat > "$app/AppRun" <<'END'
#!/bin/sh
# Veilryn AppImage. The image is mounted at a new temporary folder each start.
HERE=$(dirname "$(readlink -f "$0")")
# Firefox ties its default profile to the install folder; that folder changes each start, so without this every start
# would get a new, empty profile. With it, the default profile in ~/.config/mozilla/veilryn is used.
export MOZ_LEGACY_PROFILES=1
# Restarts start this AppImage again rather than the temporary mount (the runtime sets APPIMAGE; Tor mode uses it
# too, so the Tor-mode instance gets its own mount and outlives this window).
export MOZ_APP_LAUNCHER="${APPIMAGE:-$HERE/AppRun}"
exec "$HERE/veilryn/veilryn" "$@"
END
chmod 755 "$app/AppRun"

cat > "$app/veilryn.desktop" <<'END'
[Desktop Entry]
Type=Application
Name=Veilryn
GenericName=Web Browser
Comment=Private web browser
Exec=veilryn %u
Icon=veilryn
Terminal=false
StartupNotify=true
StartupWMClass=veilryn
Categories=Network;WebBrowser;
MimeType=text/html;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;
END
cp "$app/veilryn/browser/chrome/icons/default/default128.png" "$app/veilryn.png"
ln -s veilryn.png "$app/.DirIcon"

mksquashfs "$app" "$work/image.squashfs" -root-owned -noappend -comp zstd -quiet -no-progress
cat "$work/runtime" "$work/image.squashfs" > "$out"
chmod 755 "$out"
echo "Built $out"
