#!/usr/bin/env bash
# =============================================================================
# Example Agency Funds Tracker: VPS Cron Runner
# =============================================================================
# Usage:
#   /path/to/FundsTracker/scripts/run-cron.sh sync
#   /path/to/FundsTracker/scripts/run-cron.sh daily
#   /path/to/FundsTracker/scripts/run-cron.sh monthly
# =============================================================================

set -e

# Detect script and project directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_DIR"

# Ensure logs directory exists
mkdir -p "$PROJECT_DIR/logs"

# Ensure PATH includes common Node locations on Linux VPS (nvm, n, /usr/local/bin)
export PATH="/usr/local/bin:/usr/bin:/bin:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH"

TASK="${1:-sync}"
TIMESTAMP="$(date '+%Y-%m-%d %H:%M:%S %Z')"

case "$TASK" in
  sync)
    echo "[$TIMESTAMP] 🔄 Running Ad Platforms Sync (Google & Meta)..." >> "$PROJECT_DIR/logs/sync.log"
    node scripts/sync-all-supabase.mjs >> "$PROJECT_DIR/logs/sync.log" 2>&1
    ;;
  daily)
    echo "[$TIMESTAMP] 🔄 Pulling live on-the-spot ad spend from Google & Meta..." >> "$PROJECT_DIR/logs/reports.log"
    node scripts/sync-all-supabase.mjs >> "$PROJECT_DIR/logs/reports.log" 2>&1 || true
    echo "[$TIMESTAMP] 📊 Running Daily Executive Digest Report with fresh data..." >> "$PROJECT_DIR/logs/reports.log"
    node scripts/send-scheduled-reports.mjs daily --no-sync >> "$PROJECT_DIR/logs/reports.log" 2>&1
    ;;
  monthly)
    echo "[$TIMESTAMP] 🔄 Pulling live on-the-spot ad spend from Google & Meta..." >> "$PROJECT_DIR/logs/reports.log"
    node scripts/sync-all-supabase.mjs >> "$PROJECT_DIR/logs/reports.log" 2>&1 || true
    echo "[$TIMESTAMP] 📈 Running Monthly Performance Reports (30th / Feb 28th)..." >> "$PROJECT_DIR/logs/reports.log"
    node scripts/send-scheduled-reports.mjs monthly-scheduled --no-sync >> "$PROJECT_DIR/logs/reports.log" 2>&1
    ;;
  *)
    echo "Unknown task: $TASK. Available: sync | daily | monthly"
    exit 1
    ;;
esac
