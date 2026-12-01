#!/usr/bin/env bash
# Updates a MunkiVault that runs with npm (not Docker): gets the latest code, installs any new
# packages, applies database changes and builds. Stop the running server first (Ctrl+C), then
# start it again with `npm start` when this finishes.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
[ -f .env.local ] || [ -f .env ] || { echo "No .env.local found. See README.md, 'Running with npm'."; exit 1; }

say "Getting the latest version"
git pull --ff-only
say "Installing packages"
npm install --no-audit --no-fund
say "Updating the database"
npm run db:migrate
say "Building"
npm run build
say "Done. Start MunkiVault with: npm start"
