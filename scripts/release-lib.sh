# Getting a MunkiVault release from the Munki download server (the admin plane), the same way the
# MunkiWho Linux server updates itself (MunkiSee repo: installer/munkiwho-server-linux/munkiwho-update):
#
#   GET  <server>/updates/munkivault   -> { version, sha256, sizeBytes, publishedAt, url }
#   GET  <server><url>                 -> munkivault-<version>.tar.gz
#
# The download is checked against the published SHA-256 before anything is unpacked, and nothing is
# taken from GitHub. Sourced by update.sh (Docker) and update-local.sh (npm). Needs curl, tar and
# sha256sum (or shasum on macOS).

# The server: MUNKIVAULT_DOWNLOADS_URL, else MUNKIVAULT_LICENSE_SERVER_URL, from the environment or
# .env / .env.local, else the public https://api.munkisee.com. HTTPS only, except on this machine.
release_base() {
  local v=""
  for name in MUNKIVAULT_DOWNLOADS_URL MUNKIVAULT_LICENSE_SERVER_URL; do
    v="${!name:-}"
    for f in .env .env.local; do
      [ -n "$v" ] && break
      [ -f "$f" ] && v=$(grep -E "^$name=" "$f" | tail -1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]$//" || true)
    done
    [ -n "$v" ] && break
  done
  v="${v:-https://api.munkisee.com}"; v="${v%/}"
  case "$v" in
    https://*|http://localhost|http://localhost:*|http://127.0.0.1|http://127.0.0.1:*) echo "$v" ;;
    *) die "Refusing a non-HTTPS update server ($v)." ;;
  esac
}

current_version() {
  sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([0-9][0-9.]*\)".*/\1/p' package.json | head -1
}

# True when $1 is a newer x.y.z than $2.
newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" = "$1" ]
}

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi
}

# Sets REL_BASE, REL_VERSION, REL_SHA and REL_URL. Returns 1 when nothing has been published yet.
fetch_release() {
  command -v curl >/dev/null || die "curl is not installed."
  REL_BASE=$(release_base)
  local info code
  info=$(curl -sS --max-time 30 -w '\n%{http_code}' "$REL_BASE/updates/munkivault") || die "Could not reach $REL_BASE to check for updates."
  code=$(printf '%s' "$info" | tail -1); info=$(printf '%s' "$info" | sed '$d')
  [ "$code" = 404 ] && return 1
  [ "$code" = 200 ] || die "The update server answered $code."
  field() { printf '%s' "$info" | tr -d '\n' | sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p"; }
  REL_VERSION=$(field version); REL_SHA=$(field sha256); REL_URL=$(field url)
  [[ "$REL_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$REL_SHA" =~ ^[0-9a-f]{64}$ && "$REL_URL" =~ ^/downloads/[a-z0-9-]+$ ]] \
    || die "The update server sent release details this script does not understand."
}

# Downloads and checks the release, and unpacks it. Sets REL_WORK (a temporary folder) and REL_DIR.
download_release() {
  REL_WORK=$(mktemp -d "${TMPDIR:-/tmp}/munkivault-update.XXXXXX")
  local tarball="$REL_WORK/release.tar.gz"
  curl -fsSL --max-time 900 -o "$tarball" "$REL_BASE$REL_URL" || die "The download failed."
  [ "$(sha256_of "$tarball")" = "$REL_SHA" ] || die "The download does not match its published SHA-256. Nothing was installed."
  tar -xzf "$tarball" -C "$REL_WORK" || die "Could not unpack the release."
  REL_DIR="$REL_WORK/munkivault-$REL_VERSION"
  [ -f "$REL_DIR/package.json" ] && [ -f "$REL_DIR/scripts/lib.sh" ] || die "The release does not look like MunkiVault $REL_VERSION."
  [ "$(cd "$REL_DIR" && current_version)" = "$REL_VERSION" ] || die "The release's package.json does not say $REL_VERSION."
}

# Replaces the code with the release's, keeping everything that is yours: .env files, data/, backups/,
# your certificates in certs/, node_modules/ and the build. Saves the code being replaced first, in
# backups/, so a failed update can be put back. Sets REL_CODE_BACKUP.
install_release() {
  local from stamp entry
  from=$(current_version); stamp=$(date -u +%Y%m%d-%H%M%S)
  mkdir -p backups
  REL_CODE_BACKUP="backups/code-$from-before-$REL_VERSION-$stamp.tar.gz"
  # The same top-level entries the release has, as they are now, so put_back_code restores exactly them.
  (cd "$REL_DIR" && ls -A) > "$REL_WORK/entries"
  local existing=()
  while IFS= read -r entry; do [ -e "$entry" ] && existing+=("$entry"); done < "$REL_WORK/entries"
  tar -czf "$REL_CODE_BACKUP" --exclude='certs/*.pem' --exclude='certs/*.crt' "${existing[@]}" || die "Could not save the current code. Nothing was changed."
  chmod 600 "$REL_CODE_BACKUP"
  while IFS= read -r entry; do
    if [ "$entry" = certs ]; then
      mkdir -p certs && cp -an "$REL_DIR/certs/." certs/   # never overwrite your own certificates
    else
      rm -rf "./$entry" && cp -a "$REL_DIR/$entry" "./$entry"
    fi
  done < "$REL_WORK/entries"
  chmod +x scripts/*.sh
}

# Puts back the code install_release replaced.
put_back_code() {
  while IFS= read -r entry; do [ "$entry" = certs ] || rm -rf "./$entry"; done < "$REL_WORK/entries"
  tar -xzf "$REL_CODE_BACKUP"
}

release_cleanup() { [ -n "${REL_WORK:-}" ] && rm -rf "$REL_WORK"; return 0; }
