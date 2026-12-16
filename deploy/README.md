# Server files

Templates of the files that run outside the app. Hostnames, the bucket and the
Drive account are placeholders, and secrets belong only in `.env` on the server.

## caddy/ - server with Caddy (HTTPS) and photos in Alibaba OSS
1. Put the files in `~/qc/` and the app source in `~/qc/src`. Set your hostname in `Caddyfile`.
2. Create `.env` from the repo's `.env.example` (`chmod 600`).
3. `docker build -t kama-qc-app:local -f src/backend/Dockerfile src && docker compose up -d`
4. `./set-oss-key.sh <bucket>` asks for the OSS key, tests it, then switches photo storage to OSS.

`max_size` in `Caddyfile` is 55MB for the photo size test page; 20MB is enough without it.

## backup/ - weekly backup of the Nginx Proxy Manager server
- `weekly-backup.sh`: database, photos and code, keeps the two newest sets. Cron:
  `30 2 * * 0 ~/kama-qc-backups/weekly-backup.sh >> ~/kama-qc/backup/backup.log 2>&1`
- `copy-to-google-drive.sh`: run daily on a Mac; copies each new set to Google Drive.
  Needs `QC_DRIVE_ACCOUNT`. **Not working reliably yet:** the server drops the long transfer.

These scripts back up photos from the Docker volume, not from OSS.
