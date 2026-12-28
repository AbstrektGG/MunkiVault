#!/usr/bin/env bash
# First-time setup for running MunkiVault in Docker.
#   ./scripts/docker-setup.sh                   creates .env, builds and starts MunkiVault
#   ./scripts/docker-setup.sh --import URL      also copies the data from an existing database first
#   ./scripts/docker-setup.sh --no-import       never offers to copy existing data
source "$(dirname "$0")/lib.sh"

import_from=""; offer_import=1
while [ $# -gt 0 ]; do
  case "$1" in
    --import) import_from="${2:?--import needs a postgres:// URL}"; shift 2 ;;
    --no-import) offer_import=0; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done

local_value() { grep -E "^$1=" .env.local 2>/dev/null | head -1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]$//" || true; }

# 1. Configuration
if [ -f .env ]; then
  say "Keeping the existing .env"
else
  say "Creating .env"
  key=$(local_value MUNKIVAULT_MASTER_KEY)
  if [ -n "$key" ]; then
    echo "Reusing the encryption key from .env.local, so existing secrets stay readable."
  else
    key=$(openssl rand -base64 32)
    echo "Generated a new encryption key."
  fi
  {
    echo "# MunkiVault settings for Docker. Keep this file private and back it up:"
    echo "# without MUNKIVAULT_MASTER_KEY the stored passwords cannot be decrypted."
    echo "MUNKIVAULT_MASTER_KEY=$key"
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    # install.sh passes its answers in the environment; otherwise these are the defaults.
    echo "APP_URL=${APP_URL:-http://localhost:${MUNKIVAULT_PORT:-3000}}"
    echo "SESSION_HOURS=12"
    if [ -n "${MUNKIVAULT_PORT:-}" ]; then echo "MUNKIVAULT_PORT=$MUNKIVAULT_PORT"; else echo "# MUNKIVAULT_PORT=3000"; fi
    if [ -n "${MUNKIVAULT_BIND:-}" ]; then echo "MUNKIVAULT_BIND=$MUNKIVAULT_BIND"; else echo "# MUNKIVAULT_BIND=127.0.0.1"; fi
    [ -n "${MUNKIVAULT_LICENSE_KEY:-}" ] && echo "MUNKIVAULT_LICENSE_KEY=$MUNKIVAULT_LICENSE_KEY"
    [ -n "${MUNKIVAULT_DOWNLOADS_URL:-}" ] && echo "MUNKIVAULT_DOWNLOADS_URL=$MUNKIVAULT_DOWNLOADS_URL"
    for v in OIDC_ISSUER OIDC_CLIENT_ID OIDC_CLIENT_SECRET OIDC_NAME OIDC_ALLOWED_DOMAINS OIDC_AUTO_PROVISION; do
      val=$(local_value "$v"); [ -n "$val" ] && echo "$v=$val"
    done
  } > .env
  chmod 600 .env
fi

# Times (audit log, change schedules) are shown in this computer's timezone.
if ! grep -q '^TZ=' .env; then
  tz=$(cat /etc/timezone 2>/dev/null || readlink /etc/localtime 2>/dev/null | sed 's|.*/zoneinfo/||' || true)
  [ -n "$tz" ] && [ "$tz" != "Etc/UTC" ] && echo "TZ=$tz" >> .env && echo "Using timezone $tz."
fi

# 2. Certificates for networks that inspect HTTPS (needed for the build to download packages)
if ! ls certs/*.pem certs/*.crt >/dev/null 2>&1 && [ -f "$HOME/windows-roots.pem" ]; then
  cp "$HOME/windows-roots.pem" certs/windows-roots.pem
  echo "Using the Windows root certificates from ~/windows-roots.pem for the build."
fi

# 3. Database, and optionally a copy of the data from the previous (npm) install
say "Starting the database"
docker compose up -d --wait db
if [ -z "$import_from" ] && [ "$offer_import" = 1 ]; then
  old=$(local_value DATABASE_URL)
  if [ -n "$old" ] && [ -t 0 ]; then
    read -r -p "Copy your existing data from ${old%%:*}://...@${old##*@} into Docker? [Y/n] " answer
    [[ "${answer:-y}" =~ ^[Yy] ]] && import_from="$old"
  fi
fi
if [ -n "$import_from" ]; then
  command -v pg_dump >/dev/null || die "pg_dump is needed to copy the data. Install it with: sudo apt-get install -y postgresql-client"
  tables=$(docker compose exec -T db psql -U munki -d munkivault -Atc "select count(*) from information_schema.tables where table_schema='public'")
  [ "$tables" = 0 ] || die "The Docker database already has data, so nothing was copied. To start again: docker compose down -v (this deletes the Docker database)."
  say "Copying data from the existing database"
  # Settings newer clients add that an older server would reject are left out.
  pg_dump --no-owner --no-acl "$import_from" | sed -e '/^SET transaction_timeout/d' \
    | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U munki -d munkivault >/dev/null
  echo "Copied $(docker compose exec -T db psql -U munki -d munkivault -Atc 'select count(*) from users') user(s) and $(docker compose exec -T db psql -U munki -d munkivault -Atc 'select count(*) from organizations') vault(s)."
fi

# 4. Build and start
say "Building and starting MunkiVault (the first build takes a few minutes)"
docker compose up -d --build
wait_healthy
docker image prune -f >/dev/null
say "MunkiVault is running at $(app_url)"
echo "It starts by itself whenever Docker starts. To update later: ./scripts/update.sh"
