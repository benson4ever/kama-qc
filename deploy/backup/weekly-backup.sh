#!/usr/bin/env bash
# Weekly QC Tracker backup: database + uploaded photos + app code/config.
# Run by cron. A Mac job copies each finished set to Google Drive.
# A set is complete only once its sha256_<TS>.txt exists.
# .env is deliberately excluded: it holds plaintext passwords.
set -euo pipefail
umask 077

APP_DIR="$HOME/kama-qc"
OUT="$APP_DIR/backup"
KEEP_DAYS=10   # with weekly runs this leaves the two newest backups
cd "$OUT"
exec 9>"$HOME/kama-qc-backups/.weekly.lock"
flock -n 9 || { echo "another backup is running"; exit 1; }

log() { echo "[$(date '+%F %T')] $*"; }
TS="$(date +%Y%m%d_%H%M%S)"
DB="db_$TS.sql.gz"; UP="uploads_$TS.tar.gz"; CODE="code_$TS.tar.gz"
trap 'rc=$?; rm -f "$OUT"/*_"$TS".*.partial; [ $rc = 0 ] || log "ERROR: backup $TS FAILED (exit $rc); old backups kept"' EXIT

log "=== weekly backup $TS starting ==="
need=$(( $(docker run --rm -v kama-qc_qc_uploads:/data:ro alpine du -sk /data | cut -f1) + 512000 ))
free=$(df -Pk "$OUT" | awk 'NR==2{print $4}')
[ "$free" -gt "$need" ] || { log "ERROR: need ${need}K free, have ${free}K"; exit 1; }

docker exec qc_postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$DB.partial"
# log-driver none: otherwise Docker also writes the whole archive to its own log
docker run --rm --log-driver none -v kama-qc_qc_uploads:/data:ro alpine tar czf - -C /data . > "$UP.partial"
tar czf "$CODE.partial" -C "$HOME" --exclude=node_modules --exclude='.env' \
  --exclude=kama-qc/backup/'*.gz' --exclude=kama-qc/backup/'*.partial' --exclude=kama-qc/backup/'*.log' kama-qc

gzip -t "$DB.partial" "$UP.partial" "$CODE.partial"
[ "$(gunzip -c "$DB.partial" | tail -n 20 | grep -c 'PostgreSQL database dump complete')" = 1 ]
for f in "$DB" "$UP" "$CODE"; do mv "$f.partial" "$f"; done
sha256sum "$DB" "$UP" "$CODE" > "sha256_$TS.txt.partial"
mv "sha256_$TS.txt.partial" "sha256_$TS.txt"
log "OK: $(du -ch "$DB" "$UP" "$CODE" | tail -1 | cut -f1) total"

# Reached only after a verified new backup. The container is needed for old root-owned files.
docker run --rm -v "$OUT:/b" alpine find /b -maxdepth 1 -type f \
  \( -name 'db_*.sql.gz' -o -name 'uploads_*.tar.gz' -o -name 'code_*.tar.gz' -o -name 'sha256_*.txt' \) \
  -mtime +"$KEEP_DAYS" -print -delete
log "=== done ==="
