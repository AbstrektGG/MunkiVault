#!/usr/bin/env bash
# Updates a MunkiVault that runs with npm (not Docker) to the latest release published on the Munki
# download server (the admin plane). Stop the running server first (Ctrl+C), then start it again with
# `npm start` when this finishes. Your .env.local, data and backups are kept; the code being replaced
# is saved in backups/ and put back if the new version does not build.
#
#   ./scripts/update-local.sh          update to the latest release
#   ./scripts/update-local.sh --check  only say whether a newer release exists
set -euo pipefail
cd "$(dirname "$0")/.."
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
source scripts/release-lib.sh
[ -f .env.local ] || [ -f .env ] || die "No .env.local found. See README.md, 'Running with npm'."
trap release_cleanup EXIT

say "Checking for a new version"
fetch_release || { echo "No MunkiVault release has been published yet."; exit 0; }
from=$(current_version)
if ! newer "$REL_VERSION" "$from"; then echo "Already up to date ($from)."; exit 0; fi
echo "MunkiVault $REL_VERSION is available (this is $from)."
[ "${1:-}" = --check ] && exit 0

say "Downloading MunkiVault $REL_VERSION"
download_release
say "Installing $REL_VERSION"
install_release

if (say "Installing packages" && npm install --no-audit --no-fund \
    && say "Updating the database" && npm run db:migrate \
    && say "Building" && npm run build); then
  say "Updated from $from to $REL_VERSION. Start MunkiVault with: npm start"
  echo "The previous code is kept in $REL_CODE_BACKUP."
  exit 0
fi

say "$REL_VERSION did not build. Putting $from back"
put_back_code
npm install --no-audit --no-fund && npm run build || die "$from did not build again either; see the output above."
die "$REL_VERSION did not install, so $from was put back. Start it with: npm start"
