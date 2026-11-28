#!/bin/bash
# Hifz launcher: installs what is missing on the first run, then opens the app.
#
# The desktop entry runs this with no terminal and the session's bare PATH, in
# which `node` may be the system's old one. So it finds a new enough Node
# itself, writes everything to a log, and says so on screen if it fails.

cd "$(dirname "$(readlink -f "$0")")" || exit 1

LOG="${XDG_CACHE_HOME:-$HOME/.cache}/hifz/launch.log"
mkdir -p "$(dirname "$LOG")"
# Started from the applications menu: no terminal to print to.
if [ ! -t 1 ]; then
  exec >"$LOG" 2>&1
fi

fail() {
  echo "Hifz could not start: $1"
  if [ ! -t 1 ] && command -v notify-send >/dev/null; then
    notify-send -i hifz "Hifz could not start" "$1 — details in $LOG"
  fi
  exit 1
}

node_ok() {
  command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]
}

# Vite and Tilawa need Node 20 or newer; Ubuntu's own is 18.
if ! node_ok && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi
node_ok || fail "Node.js 20 or newer is needed (found $(node -v 2>/dev/null || echo none))"
echo "$(date '+%F %T') node $(node -v)"

[ -d node_modules ] || npm install || fail "npm install failed"
[ -f public/tilawa/models/spliced-clean/1-int8/model.onnx ] || npm run fetch-model || fail "could not download Tilawa's model"

# Rebuild when the source is newer than the last build.
if [ ! -f dist/index.html ] || [ -n "$(find src index.html -newer dist/index.html -print -quit)" ]; then
  node_modules/.bin/vite build || fail "the build failed"
fi

# Ubuntu 23.10+ lets a program create the user namespace Electron's sandbox
# needs only if an AppArmor profile says so. Without it Electron aborts.
if ! unshare --user --map-root-user true 2>/dev/null && [ ! -f /etc/apparmor.d/hifz-electron ]; then
  fail "Ubuntu needs a one-time permission for Electron's sandbox. In a terminal, run: sudo $(pwd)/packaging/allow-sandbox.sh"
fi

exec node_modules/.bin/electron . "$@"
