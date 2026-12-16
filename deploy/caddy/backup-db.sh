#!/usr/bin/env bash
# Nightly database backup for the Caddy/OSS server.
# Usage (cron): backup-db.sh <backup-bucket>
# Keeps the 14 newest dumps in ~/qc-backups and sends each one to a separate private
# OSS bucket, under db/. The app's OSS key needs only oss:PutObject there, so this
# server can add backups but never read or delete them. Photos already live in OSS.
set -euo pipefail
umask 077
export TZ=Asia/Hong_Kong
BUCKET="${1:?Usage: backup-db.sh <backup-bucket>}"
OUT="$HOME/qc-backups"; KEEP=14
mkdir -p "$OUT"; cd "$OUT"
exec 9>.lock; flock -n 9 || { echo "another backup is running"; exit 1; }
log() { echo "[$(date '+%F %T')] $*"; }
F="qc_$(date +%Y%m%d_%H%M%S).sql.gz"
trap 'rc=$?; rm -f "$F.partial"; [ $rc = 0 ] || log "ERROR: backup $F FAILED (exit $rc); older backups kept"' EXIT

docker exec qc_postgres sh -c 'pg_dump -U "$POSTGRES_USER" --no-owner --no-acl "$POSTGRES_DB"' | gzip > "$F.partial"
gzip -t "$F.partial"
[ "$(gunzip -c "$F.partial" | tail -n 20 | grep -c 'PostgreSQL database dump complete')" = 1 ]
mv "$F.partial" "$F"

MD5=$(md5sum "$F" | cut -d' ' -f1)
upload() {
  docker exec -i -e BACKUP_BUCKET="$BUCKET" -e KEY="db/$F" -e MD5="$MD5" qc_app node -e '
    const OSS = require("ali-oss"); const e = process.env; const parts = [];
    process.stdin.on("data", (d) => parts.push(d)).on("end", async () => {
      try {
        const c = new OSS({ bucket: e.BACKUP_BUCKET, region: e.OSS_REGION, accessKeyId: e.OSS_ACCESS_KEY_ID,
          accessKeySecret: e.OSS_ACCESS_KEY_SECRET, authorizationV4: true, secure: true, timeout: 120000 });
        const r = await c.put(e.KEY, Buffer.concat(parts));
        if (r.res.headers.etag.replace(/"/g, "").toLowerCase() !== e.MD5) throw new Error("checksum mismatch");
      } catch (err) { console.error(err.code || "", err.message); process.exit(1); }
    });' < "$F"
}
ok=0; for wait in 0 60 300; do sleep "$wait"; if upload; then ok=1; break; fi; done
[ "$ok" = 1 ]

# Only reached after a verified new backup.
ls -1 qc_*.sql.gz | sort -r | tail -n +$((KEEP + 1)) | xargs -r rm --
log "OK: $F ($(du -h "$F" | cut -f1)) saved here and in OSS"
