# Shared helpers for the MunkiVault scripts.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

command -v docker >/dev/null || die "Docker is not installed. Install Docker Desktop and turn on WSL integration for this distro (Settings > Resources > WSL integration)."
docker compose version >/dev/null 2>&1 || die "Docker Compose is not available. Update Docker Desktop, or install the docker-compose-plugin package."
if ! docker_error=$(docker info 2>&1 >/dev/null); then
  echo "$docker_error" | grep -iv "^\s*$" | tail -3 >&2
  if echo "$docker_error" | grep -qi "permission denied"; then
    die "Docker is running, but this Linux user may not use it. Run: sudo usermod -aG docker \$USER
Then close this terminal, run 'wsl --shutdown' in Windows PowerShell, reopen Ubuntu and try again."
  fi
  die "This terminal cannot reach Docker. In Docker Desktop open Settings > Resources > WSL integration,
turn on your Ubuntu distro, click Apply & restart, then close and reopen this terminal and try again."
fi

# Waits until the app container reports healthy. Returns 1 after about two minutes if it does not.
try_healthy() {
  local id status
  for _ in $(seq 1 60); do
    id=$(docker compose ps -q app 2>/dev/null || true)
    status=$([ -n "$id" ] && docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo starting)
    [ "$status" = healthy ] && return 0
    sleep 2
  done
  docker compose logs --tail 40 app
  return 1
}

# The same, but stops the script when MunkiVault does not come up.
wait_healthy() {
  try_healthy || die "MunkiVault did not become healthy. The log above should say why."
}

app_url() {
  local port; port=$(grep -E '^MUNKIVAULT_PORT=' .env 2>/dev/null | cut -d= -f2 || true)
  echo "http://localhost:${port:-3000}"
}
