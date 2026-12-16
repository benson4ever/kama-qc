#!/bin/bash
# Copies the newest finished Kama QC backup from myvps into the KAMA Google Drive.
# launchd runs this daily; it only copies when there is a new weekly backup,
# so a week when the Mac was off on the day is caught up later.
# myvps is the server's name in ~/.ssh/config.
# Never deletes anything from Google Drive.
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
umask 077
ACCOUNT="${QC_DRIVE_ACCOUNT:?Set QC_DRIVE_ACCOUNT to the Google Drive email}"
DRIVE="$HOME/Library/CloudStorage/GoogleDrive-$ACCOUNT/My Drive"
DEST="$DRIVE/Kama QC Backups"
STAGE="$HOME/Library/Caches/kama-qc-backup"
REMOTE=kama-qc/backup
SSH="ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30"
log() { echo "[$(date '+%F %T')] $*"; }
fail() { log "ERROR: $*"; osascript -e 'display notification "See ~/Library/Logs/kama-qc-drive-backup.log" with title "Kama QC backup problem"' || true; trap - EXIT; exit 1; }
trap 'rc=$?; [ $rc = 0 ] || fail "stopped with exit $rc"' EXIT

[ -d "$DRIVE/" ] || fail "KAMA Google Drive folder not found"
SUM=$($SSH myvps "cd $REMOTE && ls -1 sha256_*.txt | sort | tail -1")
[[ "$SUM" =~ ^sha256_([0-9]{8})_[0-9]{6}\.txt$ ]] || fail "no finished backup on myvps"
DAY=${BASH_REMATCH[1]}; TS=${SUM#sha256_}; TS=${TS%.txt}
AGE=$(( ($(date +%s) - $(date -j -f %Y%m%d "$DAY" +%s)) / 86400 ))

if [ -f "$DEST/$TS/$SUM" ]; then
  log "already copied: $TS"
else
  mkdir -p "$STAGE/$TS" "$DEST"
  for f in "db_$TS.sql.gz" "code_$TS.tar.gz" "uploads_$TS.tar.gz" "$SUM"; do
    rsync -t --partial -e "$SSH" "myvps:$REMOTE/$f" "$STAGE/$TS/"
  done
  (cd "$STAGE/$TS" && shasum -a 256 -c "$SUM") || { rm -rf "${STAGE:?}/$TS"; fail "checksum mismatch for $TS"; }
  mv "$STAGE/$TS" "$DEST/$TS"
  log "copied to Google Drive folder: $TS"
fi
[ "$AGE" -le 9 ] || fail "newest VPS backup is $AGE days old; the weekly job may be failing"
