#!/bin/bash
# ABOUTME: Starts the review server for a video folder and opens the review page.
# ABOUTME: Usage: review.sh <video folder> [draft.mp4]   |   review.sh stop [folder]
# ABOUTME: Writes the server pid to <folder>/.review.pid. Default draft = newest file in drafts/.
# ABOUTME: Env: PORT (default 8765), NO_OPEN=1 skips the browser.
set -e
SKILL="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8765}"

if [ "$1" = "stop" ]; then
  F="$(cd "${2:-.}" && pwd)"
  if [ -f "$F/.review.pid" ]; then kill "$(cat "$F/.review.pid")" 2>/dev/null || true; rm -f "$F/.review.pid"; echo "stopped"; else echo "no server recorded in $F"; fi
  exit 0
fi

F="$(cd "${1:?usage: review.sh <video folder> [draft.mp4] | review.sh stop}" && pwd)"
if [ -z "$2" ] && [ -f "$F/drafts/.latest" ] && [ -f "$F/drafts/$(cat "$F/drafts/.latest")" ]; then D="$(cat "$F/drafts/.latest")"; else D="${2:-$(ls -t "$F"/drafts/*.mp4 2>/dev/null | head -1)}"; fi
[ -n "$D" ] || { echo "no draft found in $F/drafts"; exit 1; }
D="drafts/$(basename "$D")"

# Copy the page when it is missing or older than the skill copy; copy the server too.
for f in review.html serve.mjs; do
  [ -f "$F/$f" ] && [ ! "$SKILL/$f" -nt "$F/$f" ] || cp "$SKILL/$f" "$F/$f"
done

# Reuse the server only when this folder started it (live pid) and it answers. A server for another folder blocks the port.
if curl -sf -o /dev/null --max-time 2 "http://localhost:$PORT/review.html"; then
  if [ -f "$F/.review.pid" ] && kill -0 "$(cat "$F/.review.pid")" 2>/dev/null && cmp -s "$SKILL/serve.mjs" "$F/serve.mjs" && [ "$(lsof -nP -iTCP:$PORT -sTCP:LISTEN -t | head -1)" = "$(cat "$F/.review.pid")" ]; then
    echo "reusing server on port $PORT"
  else
    echo "port $PORT is used by a server for another folder. Run review.sh stop on that folder, or set PORT." >&2; exit 1
  fi
else
  nohup node "$F/serve.mjs" "$F" "$PORT" > "$F/.review.log" 2>&1 &
  echo $! > "$F/.review.pid"
  for _ in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "http://localhost:$PORT/review.html" && break; sleep 0.3; done
fi

echo "Dictation and auto-saved notes: http://localhost:$PORT/review.html?v=$D"
echo "No server (no dictation): file://$F/review.html?v=$D"
[ -n "$NO_OPEN" ] || open "http://localhost:$PORT/review.html?v=$D"
