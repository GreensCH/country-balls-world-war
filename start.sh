#!/usr/bin/env bash
# Serves the game and opens it in the browser.
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8787}"
URL="http://127.0.0.1:$PORT/game/"
echo "Country Balls: World War"
echo "serving on $URL  (Ctrl+C to stop)"
( sleep 1; (command -v open >/dev/null && open "$URL") || (command -v xdg-open >/dev/null && xdg-open "$URL") || true ) &
exec node tools/serve.mjs "$PORT" .
