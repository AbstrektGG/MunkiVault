#!/usr/bin/env bash
# Updates a Docker install of MunkiVault to the latest release published on the Munki download
# server (the admin plane), the same way the MunkiWho Linux server updates itself:
#
#   1. asks the server which version is current, and stops if this one already is;
#   2. downloads it and checks it against its published SHA-256;
#   3. backs up the database and attachments (scripts/backup.sh) and the code being replaced;
#   4. installs the new code, rebuilds and restarts, and waits until it is healthy;
#   5. if it does not come up, puts the previous code back and starts that again.
#
# Your .env, data, backups and certificates are kept. Database changes apply when it starts.
#
#   ./scripts/update.sh          update to the latest release
#   ./scripts/update.sh --check  only say whether a newer release exists
source "$(dirname "$0")/lib.sh"
source "$(dirname "$0")/release-lib.sh"
[ -f .env ] || die "No .env yet. Run ./scripts/docker-setup.sh first."
trap release_cleanup EXIT

if ! grep -q '^TZ=' .env; then
  tz=$(cat /etc/timezone 2>/dev/null || readlink /etc/localtime 2>/dev/null | sed 's|.*/zoneinfo/||' || true)
  [ -n "$tz" ] && [ "$tz" != "Etc/UTC" ] && echo "TZ=$tz" >> .env && echo "Using timezone $tz for displayed times."
fi

say "Checking for a new version"
fetch_release || { echo "No MunkiVault release has been published yet."; exit 0; }
from=$(current_version)
if ! newer "$REL_VERSION" "$from"; then echo "Already up to date ($from)."; exit 0; fi
echo "MunkiVault $REL_VERSION is available (this is $from)."
[ "${1:-}" = --check ] && exit 0

say "Downloading MunkiVault $REL_VERSION"
download_release

say "Backing up the database and attachments"
./scripts/backup.sh

say "Installing $REL_VERSION"
install_release

say "Rebuilding and restarting"
if docker compose up -d --build && try_healthy; then
  docker image prune -f >/dev/null
  say "Updated from $from to $REL_VERSION. MunkiVault is running at $(app_url)"
  echo "The previous code is kept in $REL_CODE_BACKUP."
  exit 0
fi

say "$REL_VERSION did not start. Putting $from back"
put_back_code
docker compose up -d --build && try_healthy || die "$from did not start again either. The database backup is in backups/; see the log above."
die "$REL_VERSION did not start, so $from was put back and is running. See the log above."
