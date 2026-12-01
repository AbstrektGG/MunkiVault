#!/usr/bin/env bash
# Writes a compressed database backup to ./backups. The encryption key is NOT in the backup:
# keep a copy of MUNKIVAULT_MASTER_KEY from .env somewhere safe and separate.
source "$(dirname "$0")/lib.sh"
mkdir -p backups
file="backups/munkivault-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U munki --no-owner munkivault | gzip > "$file"
chmod 600 "$file"
say "Saved $file ($(du -h "$file" | cut -f1))"
echo "Restore into an empty database with:"
echo "  gunzip -c $file | docker compose exec -T db psql -U munki -d munkivault"
