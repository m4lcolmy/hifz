#!/bin/bash
# Hifz launcher: installs what is missing on the first run, then opens the app.
set -e
cd "$(dirname "$(readlink -f "$0")")"

# Desktop entries start without the login shell's PATH; find nvm's node if needed.
if ! command -v npm >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh"
fi

[ -d node_modules ] || npm install
[ -f public/tilawa/models/spliced-clean/1-int8/model.onnx ] || npm run fetch-model

# Rebuild when the source is newer than the last build.
if [ ! -f dist/index.html ] || [ -n "$(find src index.html -newer dist/index.html -print -quit)" ]; then
  npx vite build
fi

exec npx electron . "$@"
