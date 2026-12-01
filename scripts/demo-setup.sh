#!/usr/bin/env bash
# First-time setup for the private MunkiVault demo (docker-compose.demo.yml). Creates .env.demo with a
# fresh encryption key, database password and gate secret, then builds and starts it.
source "$(dirname "$0")/lib.sh"

if [ -f .env.demo ]; then
  say "Keeping the existing .env.demo"
else
  say "Creating .env.demo"
  {
    echo "# The private MunkiVault demo. See docker-compose.demo.yml."
    echo "MUNKIVAULT_MASTER_KEY=$(openssl rand -base64 32)"
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "# Shared with the MunkiSee app server, which is the only thing allowed to reach the demo."
    echo "MUNKIVAULT_DEMO_GATE_SECRET=$(openssl rand -hex 32)"
    echo "# Minutes between resets (10 to 1440)."
    echo "MUNKIVAULT_DEMO_RESET_MINUTES=60"
  } > .env.demo
  chmod 600 .env.demo
fi

docker network inspect munkisee-edge >/dev/null 2>&1 || die "The munkisee-edge network does not exist. Start the MunkiSee app first (see its docker-compose.yml)."

say "Building and starting the demo"
docker compose -f docker-compose.demo.yml -p munkivault-demo --env-file .env.demo up -d --build

secret=$(grep -E '^MUNKIVAULT_DEMO_GATE_SECRET=' .env.demo | cut -d= -f2)
say "Done. Add these to the MunkiSee app's .env, then restart it (docker compose up -d):"
echo "MUNKIVAULT_DEMO_TARGET=http://munkivault-demo:3000"
echo "MUNKIVAULT_DEMO_TENANTS=<your tenant slug>"
echo "MUNKIVAULT_DEMO_GATE_SECRET=$secret"
