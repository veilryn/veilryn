#!/usr/bin/env bash
# macOS equivalent of build/linux/prepare-tree.sh.
#
#   prepare-tree.sh <firefox-tree> <tor-bundle-dir>                          before `mach build`
#   prepare-tree.sh --after-build <firefox-tree> <objdir> <tor-bundle-dir>   after `mach build`, before `mach package`
#
# <tor-bundle-dir> is an extracted, signature-checked Tor Expert Bundle for macOS (folders tor/, data/, docs/).
# Needs: cargo with the wasm32-unknown-unknown target, Binaryen (wasm-opt, wasm2js) and GNU grep
# (brew install rustup binaryen grep; rustup target add wasm32-unknown-unknown).
#
# Before the build it runs the Linux script unchanged (branding, wasm builds, add-ons, Tor-mode sources).
# After the build it puts the Tor Expert Bundle into the app bundle, split the way code signing needs:
#   Veilryn.app/Contents/MacOS/tor/       tor, libevent, pluggable_transports/{lyrebird,conjure-client}  (Mach-O only)
#   Veilryn.app/Contents/Resources/tor/   data/ (geoip, geoip6, torrc-defaults), docs/, pluggable_transports/*.json|md
# Tor mode (tor/veilryn/VeilrynTorMode.sys.mjs, _applyPaths) looks there on macOS; tor runs with
# Contents/MacOS/tor as its working directory, so torrc-defaults names the transports relative to it.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)

if [ "${1:-}" = "--after-build" ]; then
  TREE=$2; OBJ=$3; BUNDLE=$4
  app=$(ls -d "$TREE/$OBJ"/dist/*.app | head -1)
  [ -d "$app/Contents/MacOS" ] || { echo "No app bundle in $TREE/$OBJ/dist"; exit 1; }
  bin="$app/Contents/MacOS/tor"; res="$app/Contents/Resources/tor"
  rm -rf "$bin" "$res"; mkdir -p "$bin/pluggable_transports" "$res/pluggable_transports"
  # Mach-O files to MacOS/, everything else to Resources/.
  (cd "$BUNDLE/tor" && find . -type f) | while read -r f; do
    if file -b "$BUNDLE/tor/$f" | grep -q '^Mach-O'; then dest="$bin/$f"; else dest="$res/$f"; fi
    mkdir -p "$(dirname "$dest")"; cp -p "$BUNDLE/tor/$f" "$dest"
  done
  cp -Rp "$BUNDLE/data" "$BUNDLE/docs" "$res/"
  # The bundle's tarball is owner-only (rwx------): make it readable and the programs runnable for every user.
  chmod -R u+rwX,go+rX "$bin" "$res"
  # Downloaded files carry quarantine attributes; the app's own signature (or none) decides, not those.
  xattr -cr "$bin" "$res" 2>/dev/null || true
  python3 - "$res" <<'PY'
import json, sys
res = sys.argv[1]
pt = json.load(open(f"{res}/pluggable_transports/pt_config.json"))
lines = ["# Written by Veilryn build/mac/prepare-tree.sh from the Tor Expert Bundle's pt_config.json."]
lines += [v.replace("${pt_path}", "pluggable_transports/") for v in pt["pluggableTransports"].values()]
open(f"{res}/data/torrc-defaults", "w").write("\n".join(lines) + "\n")
PY
  echo "Copied the Tor Expert Bundle into $app (MacOS/tor and Resources/tor)"
  exit 0
fi

GREP=${GREP:-$(command -v ggrep || true)}
[ -n "$GREP" ] || { echo "GNU grep is needed (brew install grep)"; exit 1; }
GREP=$GREP bash "$REPO/build/linux/prepare-tree.sh" "$@"
