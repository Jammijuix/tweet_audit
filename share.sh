#!/bin/bash
# Runs the website and backend together on one port, so one forwarded link works for other people.
# Usage: ./share.sh        Stop it with Ctrl+C.
set -e
cd "$(dirname "$0")"
PORT="${PORT:-8080}"

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. Stop that program first, or run: PORT=8090 ./share.sh"
  exit 1
fi

# People need this code to sign up. Without one, anybody with the link could spend your AI credit.
if [ -z "$INVITE_CODE" ]; then
  INVITE_CODE="$(.venv/bin/python -c 'from scr.config import settings; print(settings.invite_code)')"
fi
if [ -z "$INVITE_CODE" ]; then
  INVITE_CODE="$(.venv/bin/python -c 'import secrets; print(secrets.token_hex(4))')"
  echo "INVITE_CODE is blank in .env, so here is one for this run. It changes each time."
fi
export INVITE_CODE

# Hosted mode refuses to start without a database address, so use the local file when there is none.
if [ -z "$DATABASE_URL" ]; then
  DATABASE_URL="$(.venv/bin/python -c 'from scr.config import settings; print(settings.database_url or "sqlite:///data/tweetaudit.db")')"
fi
export DATABASE_URL

# Node installed with nvm or Homebrew is missing from some terminals, so look for it.
if ! command -v npm >/dev/null 2>&1; then
  for dir in $(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -rV) /opt/homebrew/bin /usr/local/bin; do
    if [ -x "$dir/npm" ]; then
      export PATH="$dir:$PATH"
      break
    fi
  done
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js was not found. Install it from https://nodejs.org, then run this again."
  exit 1
fi

echo "Building the website..."
(cd frontend && npm run build >/tmp/tweetaudit-build.log 2>&1) || { cat /tmp/tweetaudit-build.log; exit 1; }

echo
echo "Ready. In VS Code, open the Ports tab and forward port $PORT."
echo "Invite code to give people: $INVITE_CODE"
echo
# Keep the Mac awake until this stops. Closing the lid still puts it to sleep.
command -v caffeinate >/dev/null 2>&1 && caffeinate -i -w $$ &

# Forwarding tools reuse quiet connections. If the app closes one first, the next request gets lost
# and the page waits forever, so keep them open for an hour instead of the usual 5 seconds.
APP_ENV=production exec .venv/bin/uvicorn scr.main:app --port "$PORT" --proxy-headers --timeout-keep-alive 3600
