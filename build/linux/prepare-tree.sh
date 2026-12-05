#!/usr/bin/env bash
# Linux equivalent of the Windows component scripts (darkmode, privacy, consent and tor build.ps1, plus the branding
# junction). Used by the Arch `veilryn` package; works for any Linux build from source.
#
#   prepare-tree.sh <firefox-tree> <tor-bundle-dir>                  before `mach build`
#   prepare-tree.sh --after-build <firefox-tree> <objdir> <tor-bundle-dir>   after `mach build`, before `mach install`
#
# <tor-bundle-dir> is an extracted Tor Expert Bundle for Linux (folders tor/, data/, docs/), already verified
# (makepkg checks its signature against the Tor Browser key before this runs).
# Needs: cargo with the wasm32-unknown-unknown target, and Binaryen's wasm-opt and wasm2js
# (Arch: rust, rust-wasm, binaryen).
#
# build/mac/prepare-tree.sh runs the before-build part of this script on macOS, with GREP=ggrep (Homebrew's GNU grep:
# BSD grep has no -P). Keep it portable: no GNU-only install/cp/sed options.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
GREP=${GREP:-grep}

copy_dir() { rm -rf "$2"; mkdir -p "$2"; cp -a "$1/." "$2/"; }

if [ "${1:-}" = "--after-build" ]; then
  TREE=$2; OBJ=$3; BUNDLE=$4
  out="$TREE/$OBJ/dist/bin/tor"
  rm -rf "$out"; mkdir -p "$out"
  cp -a "$BUNDLE/tor/." "$out/"
  cp -a "$BUNDLE/data" "$BUNDLE/docs" "$out/"
  # The bundle's tarball is owner-only (rwx------); installed as root, users couldn't run tor (exit 127).
  chmod -R u+rwX,go+rX "$out"
  # torrc-defaults: one ClientTransportPlugin line per transport, from the bundle's own pt_config.json,
  # with paths relative to tor's working directory (the tor/ folder).
  python3 - "$out" <<'PY'
import json, sys
out = sys.argv[1]
pt = json.load(open(f"{out}/pluggable_transports/pt_config.json"))
lines = ["# Written by Veilryn build/linux/prepare-tree.sh from the Tor Expert Bundle's pt_config.json."]
lines += [v.replace("${pt_path}", "pluggable_transports/") for v in pt["pluggableTransports"].values()]
open(f"{out}/data/torrc-defaults", "w").write("\n".join(lines) + "\n")
PY
  echo "Copied the Tor Expert Bundle to $out"
  exit 0
fi

TREE=$1; BUNDLE=$2

# Branding (a copy: build directories may not follow links outside the tree).
copy_dir "$REPO/branding/firefox" "$TREE/browser/branding/veilryn"

# Dark mode: engine to WebAssembly, then the add-on.
(cd "$REPO/darkmode" && cargo build --release --target wasm32-unknown-unknown --target-dir "$REPO/darkmode/target")
cp "$REPO/darkmode/target/wasm32-unknown-unknown/release/veilryn_dark_mode.wasm" "$REPO/darkmode/extension/engine.wasm"
mkdir -p "$TREE/browser/extensions/veilryn-dark-mode"
cp "$REPO/darkmode/moz.build" "$REPO/darkmode/jar.mn" "$TREE/browser/extensions/veilryn-dark-mode/"
copy_dir "$REPO/darkmode/extension" "$TREE/browser/extensions/veilryn-dark-mode/extension"

# Privacy core: every operation name the JavaScript calls must be one the Rust dispatch() handles.
rust_ops=$($GREP -oP '^\s+"\K\w+(?=" =>)' "$REPO/privacy/core/src/lib.rs" | sort -u)
js_ops=$($GREP -ohP 'core\("\K\w+' "$REPO"/privacy/modules/*.mjs "$REPO/branding/firefox/content/veilryn-settings.mjs" | sort -u)
unknown=$(comm -13 <(echo "$rust_ops") <(echo "$js_ops"))
[ -z "$unknown" ] || { echo "privacy core: dispatch() doesn't handle: $unknown"; exit 1; }
(cd "$REPO/privacy/core" && cargo build --release --target wasm32-unknown-unknown --target-dir "$REPO/privacy/core/target")
# Current Rust emits saturating float-to-int instructions, which older wasm2js (Binaryen 130, Arch's) turns into
# invalid JavaScript. Lowering them first gives the same results (checked: 465 requests, identical answers).
core_wasm="$REPO/privacy/core/target/wasm32-unknown-unknown/release/privacy_core.wasm"
wasm-opt "$core_wasm" --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals \
  --llvm-nontrapping-fptoint-lowering -o "${core_wasm%.wasm}.lowered.wasm"
{
  printf '/* GENERATED FILE - do not edit. Built by build/linux/prepare-tree.sh from privacy/core\n * (Rust, MPL-2.0) via wasm32 and Binaryen'"'"'s wasm2js. */\n'
  wasm2js "${core_wasm%.wasm}.lowered.wasm" --enable-bulk-memory --enable-sign-ext --enable-mutable-globals -O2
} > "$REPO/privacy/modules/VeilrynPrivacyCore.sys.mjs"
mkdir -p "$TREE/browser/components/veilryn"
cp "$REPO/privacy/moz.build" "$REPO/privacy/jar.mn" "$TREE/browser/components/veilryn/"
for d in modules panel; do copy_dir "$REPO/privacy/$d" "$TREE/browser/components/veilryn/$d"; done
copy_dir "$REPO/studio" "$TREE/browser/components/veilryn/studio"

# Consent add-on.
mkdir -p "$TREE/browser/extensions/veilryn-consent"
cp "$REPO/consent/moz.build" "$REPO/consent/jar.mn" "$TREE/browser/extensions/veilryn-consent/"
copy_dir "$REPO/consent/extension" "$TREE/browser/extensions/veilryn-consent/extension"

# Tor mode: Tor Browser's launcher files at their tree paths (only Veilryn's files, never mirrored into shared
# folders), Veilryn's Tor-mode component, and the bundle's built-in bridges.
(cd "$REPO/tor/tree" && find . -type f) | while read -r f; do
  mkdir -p "$(dirname "$TREE/$f")" && cp "$REPO/tor/tree/$f" "$TREE/$f" && chmod 644 "$TREE/$f"
done
copy_dir "$REPO/tor/veilryn" "$TREE/browser/components/veilryn-tor"
cp "$BUNDLE/tor/pluggable_transports/pt_config.json" "$TREE/toolkit/content/pt_config.json"

echo "Prepared $TREE for the Veilryn build"
