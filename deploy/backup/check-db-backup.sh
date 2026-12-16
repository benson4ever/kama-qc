#!/bin/bash
# Alerts on this Mac when the nightly database backup is missing, old or too small.
# Looks at the stored backups themselves, so it also notices a dead server.
# Usage (launchd, daily): check-db-backup.sh <backup-bucket> [oss-region]
# Needs ossutil with a key that may list the bucket. The alert stays until closed.
set -uo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
umask 077
BUCKET="${1:?Usage: check-db-backup.sh <backup-bucket> [oss-region]}"; REGION="${2:-cn-hongkong}"
MAX_AGE_H=26        # nightly plus a clock change; a missed night is ~29 h old by the 09:30 check
MAX_BLIND_DAYS=3    # alert when the check itself has not worked for this long
STATE="$HOME/Library/Caches/kama-qc-backup-check"; mkdir -p "$STATE"
NOW=$(date +%s)
log() { echo "[$(date '+%F %T')] $*"; }
alert() {
  log "ALERT: $1"
  osascript -e 'on run a' -e 'display alert "QC backup problem" message (item 1 of a) as critical' -e 'end run' "$1" >/dev/null || log "could not show the alert"
  exit 1
}

# The Mac may have just woken up, so give the network a few tries.
for wait in 0 30 120; do
  sleep "$wait"
  if LIST=$(ossutil ls "oss://$BUCKET/db/" --sign-version v4 --region "$REGION" -e "oss-$REGION.aliyuncs.com" 2>&1); then ok=1; break; fi
done
if [ -z "${ok:-}" ]; then
  [ -f "$STATE/last-ok" ] || echo "$NOW" > "$STATE/last-ok"
  days=$(( (NOW - $(cat "$STATE/last-ok")) / 86400 ))
  [ "$days" -ge "$MAX_BLIND_DAYS" ] && alert "The database backups could not be checked for $days days. Is this Mac online, and is the OSS key still valid?"
  log "could not check today, will try again tomorrow: $(echo "$LIST" | grep -i error | head -1 | cut -c1-200)"
  exit 0
fi
echo "$NOW" > "$STATE/last-ok"

# "<size> <time>" of the two newest backups; names look like qc_YYYYMMDD_HHMMSS.sql.gz (Hong Kong time)
NEW=$(echo "$LIST" | awk '$NF ~ /\/qc_[0-9]+_[0-9]+\.sql\.gz$/ { f=$NF; sub(/.*\/qc_/, "", f); sub(/\.sql\.gz$/, "", f); print f, $5 }' | sort -r | head -2)
[ -n "$NEW" ] || alert "No database backups were found in storage."
read -r TS SIZE <<< "$NEW"
read -r _ PREV <<< "$(echo "$NEW" | sed -n 2p)"
AGE_H=$(( (NOW - $(TZ=Asia/Hong_Kong date -j -f %Y%m%d_%H%M%S "$TS" +%s)) / 3600 ))
[ "$AGE_H" -le "$MAX_AGE_H" ] || alert "The newest database backup is $AGE_H hours old. The nightly backup on the new server is not working. Details are in ~/qc-backups/backup.log on the server."
[ -z "${PREV:-}" ] || [ "$((SIZE * 2))" -ge "$PREV" ] || alert "The newest database backup is less than half the size of the one before it ($SIZE instead of $PREV bytes). Data may be missing."
log "OK: newest backup is $AGE_H hours old, $SIZE bytes"
