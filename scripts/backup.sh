#!/usr/bin/env bash
# Writes a compressed database backup to ./backups. The encryption key is NOT in the backup:
# keep a copy of MUNKIVAULT_MASTER_KEY from .env somewhere safe and separate.
# Another compose project (the hosted vault, docker-compose.cloud.yml) is backed up by naming it:
#   MUNKIVAULT_COMPOSE="docker compose -f docker-compose.cloud.yml -p munkivault-cloud --env-file .env.cloud" ./scripts/backup.sh
source "$(dirname "$0")/lib.sh"
compose=${MUNKIVAULT_COMPOSE:-docker compose}
mkdir -p backups
file="backups/munkivault-$(date +%Y%m%d-%H%M%S).sql.gz"
$compose exec -T db pg_dump -U munki --no-owner munkivault | gzip > "$file"
chmod 600 "$file"
files="backups/munkivault-files-$(date +%Y%m%d-%H%M%S).tar.gz"
$compose exec -T app tar -cz -C /app data > "$files"
chmod 600 "$files"
say "Saved $file ($(du -h "$file" | cut -f1)) and the attachments in $files ($(du -h "$files" | cut -f1))"
echo "Attachments stay encrypted in the archive; they need the same MUNKIVAULT_MASTER_KEY."
echo "Restore into an empty database with:"
echo "  gunzip -c $file | $compose exec -T db psql -U munki -d munkivault"
