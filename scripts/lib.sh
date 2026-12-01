# Shared helpers for the MunkiVault scripts.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

command -v docker >/dev/null || die "Docker is not installed. Install Docker Desktop and turn on WSL integration for this distro (Settings > Resources > WSL integration)."
docker compose version >/dev/null 2>&1 || die "Docker Compose is not available. Update Docker Desktop, or install the docker-compose-plugin package."
docker info >/dev/null 2>&1 || die "Docker is installed but not running. Start Docker Desktop and try again."

# Waits until the app container reports healthy, or fails after about two minutes.
wait_healthy() {
  local id status
  for _ in $(seq 1 60); do
    id=$(docker compose ps -q app 2>/dev/null || true)
    status=$([ -n "$id" ] && docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo starting)
    [ "$status" = healthy ] && return 0
    sleep 2
  done
  docker compose logs --tail 40 app
  die "MunkiVault did not become healthy. The log above should say why."
}

app_url() {
  local port; port=$(grep -E '^MUNKIVAULT_PORT=' .env 2>/dev/null | cut -d= -f2 || true)
  echo "http://localhost:${port:-3000}"
}
