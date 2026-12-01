#!/usr/bin/env bash
# Pulls the latest MunkiVault, rebuilds and restarts it. Database changes apply on start.
source "$(dirname "$0")/lib.sh"
[ -f .env ] || die "No .env yet. Run ./scripts/docker-setup.sh first."

if ! grep -q '^TZ=' .env; then
  tz=$(cat /etc/timezone 2>/dev/null || readlink /etc/localtime 2>/dev/null | sed 's|.*/zoneinfo/||' || true)
  [ -n "$tz" ] && [ "$tz" != "Etc/UTC" ] && echo "TZ=$tz" >> .env && echo "Using timezone $tz for displayed times."
fi

say "Getting the latest version"
git pull --ff-only
say "Rebuilding and restarting"
docker compose up -d --build
wait_healthy
docker image prune -f >/dev/null
say "Updated. MunkiVault is running at $(app_url)"
