#!/usr/bin/env bash
# Deploy on the VPS:  sudo bash /var/www/spendflow/scripts/deploy.sh
# Pulls the latest code, then rebuilds / restarts only what changed.
set -euo pipefail

cd "$(dirname "$0")/.."

OLD=$(git rev-parse HEAD)
git pull --ff-only
chmod +x scripts/run-cron.sh # cron executes it directly
NEW=$(git rev-parse HEAD)

if [ "$OLD" = "$NEW" ]; then
  echo "Already up to date ($NEW). Nothing to deploy."
  exit 0
fi

CHANGED=$(git diff --name-only "$OLD" "$NEW")
echo "Changed files:"; echo "$CHANGED" | sed 's/^/  /'
changed() { echo "$CHANGED" | grep -qE "$1"; }

if changed '^package(-lock)?\.json$'; then
  echo "==> npm install (root)"; npm install --no-audit --no-fund
fi
if changed '^frontend/package(-lock)?\.json$'; then
  echo "==> npm install (frontend)"; npm --prefix frontend install --no-audit --no-fund
fi
if changed '^frontend/'; then
  echo "==> building frontend"; npm --prefix frontend run build
fi
if changed '^(scripts/|package(-lock)?\.json$)'; then
  echo "==> restarting spendflow-api"; pm2 restart spendflow-api
  sleep 2; pm2 describe spendflow-api | grep -E 'status|restarts' || true
fi
if changed '^supabase/.*\.sql$'; then
  echo "!! SQL files changed: run them in the Supabase SQL editor (not applied automatically)."
fi

echo "Deployed $OLD -> $NEW"
