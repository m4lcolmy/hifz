#!/bin/bash
# One-time setup on Ubuntu 23.10 and newer, so Hifz can keep Electron's sandbox.
#
#   sudo packaging/allow-sandbox.sh
#
# Ubuntu stops programs from creating user namespaces unless an AppArmor profile
# allows it, and Electron's sandbox needs one. Without this the app aborts with
# "The SUID sandbox helper binary was found, but is not configured correctly".
# VS Code and Chrome install the same kind of profile: it confines nothing, it
# only gives this one binary permission to create the namespace.
#
# The profile names this checkout's Electron binary by path, so it survives
# `npm install`; run this again only if the project moves.
set -e

cd "$(dirname "$(readlink -f "$0")")/.."
BIN="$(pwd)/node_modules/electron/dist/electron"
[ -x "$BIN" ] || { echo "No Electron at $BIN — run npm install first."; exit 1; }

if [ "$(id -u)" -ne 0 ]; then
  exec sudo "$0" "$@"
fi

PROFILE=/etc/apparmor.d/hifz-electron
cat > "$PROFILE" <<EOF
# Written by Hifz's packaging/allow-sandbox.sh. Lets Electron create the user
# namespace its sandbox needs; confines nothing else.

abi <abi/4.0>,
include <tunables/global>

profile hifz-electron "$BIN" flags=(unconfined) {
  userns,

  include if exists <local/hifz-electron>
}
EOF
apparmor_parser -r "$PROFILE"
echo "✓ AppArmor profile installed: $PROFILE"
echo "  Hifz can now be opened from the applications menu or with ./run.sh"
