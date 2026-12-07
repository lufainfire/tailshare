#!/usr/bin/env bash
set -euo pipefail

# Electron ships a generic prebuilt Linux binary that expects the system's
# shared libraries on standard FHS paths (/usr/lib etc). NixOS doesn't
# provide those by default, so plain `npm start` fails with errors like
# "error while loading shared libraries: libglib-2.0.so.0: cannot open
# shared object file". This script fetches the libraries Electron needs via
# nix and runs it with an LD_LIBRARY_PATH built from their store paths.
#
# Not needed on macOS, Windows, or non-NixOS Linux distros — only here
# because NixOS doesn't follow the FHS.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PKGS="glib nss nspr dbus at-spi2-atk at-spi2-core cups mesa libgbm gtk3 \
pango cairo libx11 libxcomposite libxdamage libxext libxfixes libxrandr \
expat libxkbcommon systemd alsa-lib atk libdrm libglvnd libxshmfence \
libxcursor libxtst libnotify libxcb libayatana-appindicator"

echo "Resolving Electron's runtime libraries via nix (first run may take a minute)..." >&2

lib_paths=()
for pkg in $PKGS; do
  while IFS= read -r out; do
    [[ -n "$out" && -d "$out/lib" ]] && lib_paths+=("$out/lib")
  done < <(nix build "nixpkgs#$pkg^*" --no-link --print-out-paths 2>/dev/null)
done

# Electron looks for the original libappindicator3.so.1 by name; NixOS only
# ships the Ayatana fork (libayatana-appindicator3.so.1), which is ABI
# compatible. Shim it under the expected name.
#
# This directory is deliberately a fixed, reused path rather than a fresh
# mktemp one: we exec() into the real electron binary at the end of this
# script (see below), so there's no "script exits, trap cleans up" moment —
# exec replaces this process rather than ending it, and the shim can't be
# deleted *before* exec either, since Chromium dlopen()s it lazily at
# runtime, well after this script is gone. A fresh mktemp dir each run would
# just accumulate forever; reusing the same path means there's only ever one.
SHIM_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/tailshare-tray/libappindicator-shim"
mkdir -p "$SHIM_DIR"
ayatana_lib="$(nix build "nixpkgs#libayatana-appindicator" --no-link --print-out-paths 2>/dev/null)"
if [[ -n "$ayatana_lib" && -f "$ayatana_lib/lib/libayatana-appindicator3.so.1" ]]; then
  ln -sf "$ayatana_lib/lib/libayatana-appindicator3.so.1" "$SHIM_DIR/libappindicator3.so.1"
fi

export LD_LIBRARY_PATH="$SHIM_DIR:$(IFS=:; echo "${lib_paths[*]}")${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

cd "$SCRIPT_DIR"
# Resolve and exec the real electron binary directly, not the node_modules/.bin
# wrapper — that wrapper spawns the real binary as a *child* rather than
# exec-replacing itself, which would make any pid captured from this script
# (e.g. by `tailshare tray`) point at the wrapper instead of the real app.
ELECTRON_BIN="$(node -e "console.log(require('electron'))")"
exec "$ELECTRON_BIN" . "$@"
