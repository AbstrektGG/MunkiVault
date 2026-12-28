#!/usr/bin/env bash
# Installs MunkiVault on a Linux server that already has Docker.
#
# Two ways to run it:
#
#   From a release: unpack munkivault-<version>.tar.gz (Downloads, MunkiVault) and run ./install.sh in it.
#   On its own:     copy just this file to the server and run it. It downloads the latest release from
#                   the Munki download server and checks it against its published SHA-256 first.
#
# It copies MunkiVault into its own folder, writes its settings (.env, with a new encryption key),
# then builds and starts it with its own PostgreSQL (scripts/docker-setup.sh). Both restart by
# themselves whenever Docker starts. Updates afterwards: ./scripts/update.sh in that folder.
#
#   ./install.sh                                  asks for anything it needs to know
#   ./install.sh --dir /opt/munkivault --port 3000 --bind 0.0.0.0 \
#       --url https://vault.example.com --licence-key XXXX --yes
#
# Options:
#   --dir PATH          where to install (default /opt/munkivault as root, else ~/munkivault)
#   --port N            port on this server (default 3000)
#   --bind ADDRESS      127.0.0.1 (this server only, the default) or 0.0.0.0 (the network)
#   --url URL           the address people will use, e.g. https://vault.example.com
#                       (default http://localhost:<port>). Needed for single sign-on and secure cookies.
#   --licence-key KEY   your MunkiWho licence key (can also be entered later under Settings)
#   --file TARBALL      install from a downloaded munkivault-<version>.tar.gz instead
#   --server URL        the download server (default https://api.munkisee.com)
#   --yes               do not ask anything; use the options and defaults
set -euo pipefail

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

dir=""; port=""; bind=""; url=""; licence=""; file=""; server="${MUNKIVAULT_DOWNLOADS_URL:-https://api.munkisee.com}"; yes=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) dir="${2:?--dir needs a path}"; shift 2 ;;
    --port) port="${2:?--port needs a number}"; shift 2 ;;
    --bind) bind="${2:?--bind needs an address}"; shift 2 ;;
    --url) url="${2:?--url needs an address}"; shift 2 ;;
    --licence-key|--license-key) licence="${2:?--licence-key needs a key}"; shift 2 ;;
    --file) file="${2:?--file needs a path}"; shift 2 ;;
    --server) server="${2:?--server needs a URL}"; shift 2 ;;
    --yes|-y) yes=1; shift ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed -e '$d' -e 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

# Asks on the terminal when there is one (also when this script is piped in), else takes the default.
can_ask() { [ "$yes" != 1 ] && { : </dev/tty; } 2>/dev/null; }
ask() {
  local prompt="$1" default="$2" answer
  if ! can_ask; then echo "$default"; return; fi
  read -r -p "$prompt [$default]: " answer </dev/tty
  echo "${answer:-$default}"
}

# 1. What this server needs
say "Checking this server"
[ "$(uname -s)" = Linux ] || die "This installer is for Linux. On Windows, use WSL with Docker Desktop and follow the README."
for tool in curl tar openssl; do command -v "$tool" >/dev/null || die "$tool is not installed. Install it (for example: sudo apt-get install -y $tool) and run this again."; done
command -v sha256sum >/dev/null || command -v shasum >/dev/null || die "sha256sum is not installed (package coreutils)."
command -v docker >/dev/null || die "Docker is not installed. This installer needs Docker Engine with the Compose plugin: https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "Docker Compose is not available. Install the docker-compose-plugin package."
if ! docker_error=$(docker info 2>&1 >/dev/null); then
  if echo "$docker_error" | grep -qi "permission denied"; then
    die "This user may not use Docker. Run this with sudo, or add yourself to the docker group (sudo usermod -aG docker \$USER, then sign out and in again)."
  fi
  die "Docker is installed but not running. Start it (sudo systemctl enable --now docker) and run this again."
fi
echo "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') with Compose $(docker compose version --short 2>/dev/null || echo '?')."

sha256_of() { if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi; }
version_of() { sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([0-9][0-9.]*\)".*/\1/p' "$1/package.json" | head -1; }
is_release() { [ -f "$1/package.json" ] && [ -f "$1/scripts/docker-setup.sh" ] && [ -f "$1/docker-compose.yml" ] && grep -q '"name": *"munkivault"' "$1/package.json"; }

work=$(mktemp -d "${TMPDIR:-/tmp}/munkivault-install.XXXXXX")
trap 'rm -rf "$work"' EXIT

# 2. The release: the folder this script came in, a tarball given with --file, or the latest download
here=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo "")
if [ -n "$file" ]; then
  [ -f "$file" ] || die "No such file: $file"
  say "Unpacking $(basename "$file")"
  tar -xzf "$file" -C "$work" || die "Could not unpack $file."
  src=$(find "$work" -mindepth 1 -maxdepth 1 -type d -name 'munkivault-*' | head -1)
  [ -n "$src" ] && is_release "$src" || die "$file is not a MunkiVault release."
elif [ -n "$here" ] && is_release "$here"; then
  src="$here"
else
  server="${server%/}"
  case "$server" in
    https://*|http://localhost|http://localhost:*|http://127.0.0.1|http://127.0.0.1:*) ;;
    *) die "Refusing a non-HTTPS download server ($server)." ;;
  esac
  say "Finding the latest MunkiVault release"
  info=$(curl -sS --max-time 30 -w '\n%{http_code}' "$server/updates/munkivault") || die "Could not reach $server. Check this server's internet access, or download the release yourself and use --file."
  code=$(printf '%s' "$info" | tail -1); info=$(printf '%s' "$info" | sed '$d')
  [ "$code" = 404 ] && die "No MunkiVault release has been published yet."
  [ "$code" = 200 ] || die "The download server answered $code."
  field() { printf '%s' "$info" | tr -d '\n' | sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p"; }
  rel_version=$(field version); rel_sha=$(field sha256); rel_url=$(field url)
  [[ "$rel_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$rel_sha" =~ ^[0-9a-f]{64}$ && "$rel_url" =~ ^/downloads/[a-z0-9-]+$ ]] \
    || die "The download server sent release details this installer does not understand."
  echo "MunkiVault $rel_version."
  say "Downloading"
  curl -fsSL --max-time 900 -o "$work/release.tar.gz" "$server$rel_url" || die "The download failed."
  [ "$(sha256_of "$work/release.tar.gz")" = "$rel_sha" ] || die "The download does not match its published SHA-256. Nothing was installed."
  echo "Checked against its SHA-256."
  tar -xzf "$work/release.tar.gz" -C "$work" || die "Could not unpack the release."
  src="$work/munkivault-$rel_version"
  is_release "$src" && [ "$(version_of "$src")" = "$rel_version" ] || die "The download does not look like MunkiVault $rel_version."
fi
version=$(version_of "$src")

# 3. Where and how
default_dir=$([ "$(id -u)" = 0 ] && echo /opt/munkivault || echo "$HOME/munkivault")
dir=${dir:-$(ask "Install folder" "$default_dir")}
case "$dir" in /*) ;; *) dir="$PWD/$dir" ;; esac
[ "$dir" != "$src" ] || die "That is the folder the release is in. Choose another install folder."
if [ -f "$dir/.env" ]; then
  die "MunkiVault is already installed in $dir. To update it: cd $dir && ./scripts/update.sh"
fi
if [ -d "$dir" ] && [ -n "$(ls -A "$dir" 2>/dev/null)" ]; then
  die "$dir already exists and is not empty. Choose an empty or new folder with --dir."
fi

port=${port:-$(ask "Port on this server" 3000)}
[[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "Not a port number: $port"
port_taken() {
  if command -v ss >/dev/null; then ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$1\$"; return; fi
  (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
}
if port_taken "$port"; then
  die "Something on this server already listens on port $port. Choose another with --port."
fi
if [ -z "$bind" ]; then
  share=$(ask "Reach it from other computers on the network? (put it behind HTTPS first) y/N" n)
  [[ "$share" =~ ^[Yy] ]] && bind=0.0.0.0 || bind=127.0.0.1
fi
[[ "$bind" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "--bind takes an IPv4 address, such as 127.0.0.1 or 0.0.0.0."
url=${url:-$(ask "Address people will open it at" "http://localhost:$port")}
url="${url%/}"
[[ "$url" =~ ^https?://[^[:space:]/]+(/[^[:space:]]*)?$ ]] || die "Not a web address: $url"
[[ "$url" =~ ^https?://[^/]+/ ]] && die "MunkiVault serves from the root of its address. Use just https://host, not a path."

say "Installing MunkiVault $version"
echo "Folder:  $dir"
echo "Address: $url (port $port on $bind)"
if can_ask; then
  go=$(ask "Go ahead? Y/n" y); [[ "$go" =~ ^[Yy] ]] || die "Stopped. Nothing was installed."
fi

# 4. Copy it into place, owned by whoever ran sudo (so they can update it without sudo later)
mkdir -p "$dir"
cp -a "$src/." "$dir/"
chmod +x "$dir"/scripts/*.sh "$dir/install.sh" 2>/dev/null || true
owner="${SUDO_USER:-}"
if [ "$(id -u)" = 0 ] && [ -n "$owner" ] && [ "$owner" != root ]; then chown -R "$owner": "$dir"; fi

# 5. Settings and first start (docker-setup.sh reads these when it writes .env)
cd "$dir"
export MUNKIVAULT_PORT="$port" MUNKIVAULT_BIND="$bind" APP_URL="$url"
[ -n "$licence" ] && export MUNKIVAULT_LICENSE_KEY="$licence"
[ "$server" != https://api.munkisee.com ] && export MUNKIVAULT_DOWNLOADS_URL="$server"
./scripts/docker-setup.sh --no-import
[ "$(id -u)" = 0 ] && [ -n "$owner" ] && [ "$owner" != root ] && chown "$owner": .env 2>/dev/null || true

say "Done. MunkiVault $version is installed in $dir"
echo "Open $url and create the administrator account. Do it now: the first person to open it gets that account."
echo
echo "IMPORTANT: copy MUNKIVAULT_MASTER_KEY from $dir/.env somewhere safe, away from this server."
echo "Without it no backup can be read."
echo
echo "Update:  cd $dir && ./scripts/update.sh"
echo "Backup:  cd $dir && ./scripts/backup.sh"
echo "Logs:    cd $dir && docker compose logs -f app"
