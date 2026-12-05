#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="$HOME/.local/bin"

echo "Installing server dependencies..."
(cd "$REPO_DIR" && npm install --no-fund --no-audit)

mkdir -p "$BIN_DIR"
ln -sf "$REPO_DIR/bin/tailshare" "$BIN_DIR/tailshare"
echo "Linked: $BIN_DIR/tailshare -> $REPO_DIR/bin/tailshare"

# Make sure ~/.local/bin is on PATH for future shells (if it already is,
# leave whatever rc file manages that alone).
path_has_local_bin() {
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) return 0 ;;
    *) return 1 ;;
  esac
}

add_path_to_rc() {
  local rc="$1"
  if [[ -f "$rc" ]] && grep -q '\.local/bin' "$rc"; then
    return
  fi
  {
    echo ''
    echo 'case ":$PATH:" in'
    echo '  *":$HOME/.local/bin:"*) ;;'
    echo '  *) export PATH="$HOME/.local/bin:$PATH" ;;'
    echo 'esac'
  } >> "$rc"
  echo "Added ~/.local/bin to PATH in $rc"
}

if path_has_local_bin; then
  echo "~/.local/bin is already on PATH."
else
  case "${SHELL:-}" in
    */zsh) add_path_to_rc "$HOME/.zshrc" ;;
    *) add_path_to_rc "$HOME/.bashrc" ;;
  esac
fi

# Best-effort link to this clone's GitHub Releases page, for the Android APK.
REMOTE_URL="$(git -C "$REPO_DIR" remote get-url origin 2>/dev/null || true)"
RELEASES_URL=""
if [[ "$REMOTE_URL" =~ github\.com[:/]+([^/]+)/([^/.]+)(\.git)?$ ]]; then
  RELEASES_URL="https://github.com/${BASH_REMATCH[1]}/${BASH_REMATCH[2]}/releases/latest"
fi

cat <<EOF

Done.

Open a new terminal (or run: source ~/.bashrc) so the 'tailshare' command
is on your PATH, then:

  tailshare up       start the server in the background
  tailshare status   show whether it's running, and its addresses
  tailshare down     stop it

Open the Tailscale address 'tailshare status' prints on your other device
(same tailnet), or click "Pair a device" in the web UI for a QR code.
EOF

if [[ -n "$RELEASES_URL" ]]; then
  echo "Android app: download the APK from $RELEASES_URL — no build tools needed."
fi
