# Server files

Templates of the files that run outside the app. Hostnames, the bucket and the
Drive account are placeholders, and secrets belong only in `.env` on the server.

## caddy/ - server with Caddy (HTTPS) and photos in Alibaba OSS
1. Put the files in `~/qc/` and the app source in `~/qc/src`. Set your hostname in `Caddyfile`.
2. Create `.env` from the repo's `.env.example` (`chmod 600`).
3. `docker build -t qc-app:local -f src/backend/Dockerfile src && docker compose up -d`
   For your own name and logo see [brands/README.md](../brands/README.md).
4. `./set-oss-key.sh <bucket>` asks for the OSS key, tests it, then switches photo storage to OSS.
5. `backup-db.sh <backup-bucket>` dumps the database, keeps 14 copies on the server and sends
   each to a separate private bucket. Cron (04:30 Hong Kong when the server is on Los Angeles winter time):
   `30 12 * * * ~/qc/backup-db.sh <backup-bucket> >> ~/qc-backups/backup.log 2>&1`
   Give the app's OSS user only `oss:PutObject` on `db/*` there, and turn versioning on.
   Restore into an empty database: `gunzip -c qc_<date>.sql.gz | docker exec -i qc_postgres psql -v ON_ERROR_STOP=1 -U <user> <db>`

### Claude connector (optional)
What it does and how to end access: [docs/connector.md](../docs/connector.md).
1. `mkdir -m 700 connector-data`. It must belong to user id 1000, the `node` user in the container.
2. Create `connector.env` (`chmod 600`), with a new password from `openssl rand -hex 24`:
   ```
   DB_HOST=qc_postgres
   DB_NAME=<as in .env>
   DB_USER=qc_connector
   DB_PASSWORD=<new password>
   JWT_SECRET=unused
   PUBLIC_URL=https://qc.example.com
   APP_URL=http://qc_app:3000
   ```
3. Create its read-only database user:
   ```bash
   export CONNECTOR_DB_PASSWORD=$(grep '^DB_PASSWORD=' connector.env | cut -d= -f2-)
   docker exec -i -e CONNECTOR_DB_PASSWORD qc_postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB" -f -' < src/backend/scripts/connector-role.sql
   ```
4. Remove the `#` signs of the connector in `docker-compose.yml` and `Caddyfile`, then
   `docker compose up -d qc_connector && docker compose restart caddy`.

## Nginx Proxy Manager (older setup)
The `docker-compose.yml` in the main folder uses the image from GitHub and expects Nginx Proxy Manager
on an external Docker network called `web`:
1. `docker network create web`, `cp .env.example .env`, fill it in, `docker compose up -d`.
2. Add a proxy host in Nginx Proxy Manager: your domain to `qc_app`, port `3000`, with a Let's Encrypt
   certificate, Force SSL and HTTP/2. Change its default admin login first.

Photos stay in the volume `qc_uploads`. `backup/backup.sh` backs up the database and
the photos and can send them to a WebDAV server (`BACKUP_WEBDAV_URL`, `BACKUP_WEBDAV_USER`,
`BACKUP_WEBDAV_PASSWORD` in `.env`). To update: `docker compose pull app && docker compose up -d app`.

## backup/ - weekly backup of the Nginx Proxy Manager server
- `weekly-backup.sh`: database, photos and code, keeps the two newest sets. Cron:
  `30 2 * * 0 ~/kama-qc-backups/weekly-backup.sh >> ~/kama-qc/backup/backup.log 2>&1`

`weekly-backup.sh` backs up photos from the Docker volume, not from OSS.

- `check-db-backup.sh <backup-bucket>`: run daily at 09:30 on a Mac (launchd). Shows an alert when the
  newest database backup from `caddy/backup-db.sh` is missing, over 26 hours old or suddenly much smaller.
