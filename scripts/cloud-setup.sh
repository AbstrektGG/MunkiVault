#!/usr/bin/env bash
# First-time setup for our hosted MunkiVault (docker-compose.cloud.yml). Creates .env.cloud with a
# fresh encryption key, database password and gate secret, then builds and starts it.
source "$(dirname "$0")/lib.sh"

if [ -f .env.cloud ]; then
  say "Keeping the existing .env.cloud"
else
  say "Creating .env.cloud"
  {
    echo "# Our hosted MunkiVault. See docker-compose.cloud.yml."
    echo "# Encrypts every stored secret. Keep a copy somewhere safe: backups are useless without it."
    echo "MUNKIVAULT_MASTER_KEY=$(openssl rand -base64 32)"
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "# Shared with the MunkiSee app server, which is the only thing allowed to reach this vault."
    echo "MUNKIVAULT_GATE_SECRET=$(openssl rand -hex 32)"
    echo "# Optional: the MunkiWho licence key (or enter it under Settings, Licence and updates)."
    echo "# MUNKIVAULT_LICENSE_KEY="
  } > .env.cloud
  chmod 600 .env.cloud
fi

# Times (audit log, schedules) are shown in this server's timezone, as for a normal install.
if ! grep -q '^TZ=' .env.cloud; then
  tz=$(cat /etc/timezone 2>/dev/null || readlink /etc/localtime 2>/dev/null | sed 's|.*/zoneinfo/||' || true)
  [ -n "$tz" ] && [ "$tz" != "Etc/UTC" ] && echo "TZ=$tz" >> .env.cloud && echo "Using timezone $tz."
fi

docker network inspect munkisee-edge >/dev/null 2>&1 || die "The munkisee-edge network does not exist. Start the MunkiSee app first (see its docker-compose.yml)."

say "Building and starting the hosted vault"
docker compose -f docker-compose.cloud.yml -p munkivault-cloud --env-file .env.cloud up -d --build

secret=$(grep -E '^MUNKIVAULT_GATE_SECRET=' .env.cloud | cut -d= -f2)
say "Done. Add these to the MunkiSee app's .env, then restart it (docker compose up -d):"
echo "MUNKIVAULT_CLOUD_TARGET=http://munkivault-cloud:3000"
echo "MUNKIVAULT_CLOUD_TENANTS=<your internal tenant slug>"
echo "MUNKIVAULT_CLOUD_GATE_SECRET=$secret"
echo
echo "Then open MunkiVault from MunkiWho's sidebar straight away and create the administrator account."
echo "Copy MUNKIVAULT_MASTER_KEY from .env.cloud somewhere safe, away from this server."
