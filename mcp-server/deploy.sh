#!/usr/bin/env bash
# Auto-deploy for the standalone MCP server, run by POST /deploy (see
# server.ts) after a signed GitHub push to DEPLOY_BRANCH. Pulls the branch,
# reinstalls dependencies only if package-lock.json changed, regenerates the
# Prisma client, then restarts the systemd service. It never runs database
# migrations: the database belongs to the CRM, which migrates it itself.
set -euo pipefail
cd "$(dirname "$0")/.."
LOG=mcp-server/deploy.log
exec >>"$LOG" 2>&1
echo "=== $(date -u +%FT%TZ) deploy start"
BRANCH="${DEPLOY_BRANCH:?DEPLOY_BRANCH not set}"
OLD=$(git rev-parse HEAD)
git fetch --quiet origin "$BRANCH"
git reset --hard --quiet "origin/$BRANCH"
NEW=$(git rev-parse HEAD)
echo "commit $OLD -> $NEW"
if ! git diff --quiet "$OLD" "$NEW" -- package-lock.json; then
  echo "package-lock.json changed: npm ci"
  npm ci --no-audit --no-fund
fi
npx prisma generate
# Restarting the service ends this script too (it runs in the service's
# process group), so log first and restart last.
echo "=== $(date -u +%FT%TZ) deploy done, restarting"
sudo -n systemctl restart gotka-mcp
