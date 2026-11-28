#!/bin/bash
# Double-click launcher (macOS): serves the game and opens it in the browser.
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8787}"
URL="http://127.0.0.1:$PORT/game/"
echo "Country Balls: World War"
echo "serving on $URL  (Ctrl+C to stop)"
( sleep 1; open "$URL" >/dev/null 2>&1 ) &
exec node tools/serve.mjs "$PORT" .
