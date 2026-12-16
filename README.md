# QC Tracker

**Version 3.2.0** · Quality control for garment factories, made for the phone on the factory floor.

Inspectors record inspections and PP samples with photos, in English and Chinese. The office sees
defect rates per month, factory and defect, and what still has to be reinspected.

React PWA, Node/Express and PostgreSQL in Docker. Design: [IBM Carbon](https://carbondesignsystem.com).

![Dashboard](docs/screenshots/desktop-dashboard.png)

> All screenshots show invented factories, orders, people and drawn pictures.

## On the phone

| Dashboard | Inspections | Defects found | Result |
|---|---|---|---|
| ![Dashboard on a phone](docs/screenshots/mobile-dashboard.png) | ![List of inspections on a phone](docs/screenshots/mobile-inspections.png) | ![Recording defects with pieces and photos](docs/screenshots/mobile-defects.png) | ![Totals and the choice between pass and fail](docs/screenshots/mobile-result.png) |

## On the computer

**Inspections**: search, quick filters and factory filter

![List of inspections](docs/screenshots/desktop-inspections.png)

**A report**: figures, defects with photos, products, measurements and packaging, PDF export

![Inspection report](docs/screenshots/desktop-report.png)

## What it does

- **Inspections**, inline (during production) and final (before shipping): pieces found per defect,
  major or minor, photos with captions, measurement charts, packaging, pass or fail.
- **PP samples**: pre-production samples, approved or not approved, with photos.
- **Bilingual defect list** (English/中文), managed by admins. Other issues can be described freely.
- **Dashboard**: defect rates for the last 3 months. Inline and final are never added together,
  because they often cover the same pieces.
- **Waiting for reinspection**: failed reports stay on top until the same factory and PO passes.
- **Safe on a bad connection**: every form is kept on the phone while you type. Saving tries again by
  itself and never creates a report twice.
- **Sharp photos**: up to 3500 px, so labels and stitching stay readable.
- **PDF reports**, including Chinese text.
- **Claude connector** (optional): lets Claude read the reports and answer questions about them. It
  can never change anything. See [docs/connector.md](docs/connector.md).

Everyone sees all reports. Staff edit and delete their own; admins edit everything and manage users,
factories and defects. There is no public sign-up. The app installs on the home screen from the
browser menu.

## Your own brand

The app is neutral. Name, logo and accent colour come from a small folder that you make on your own
server, and Git ignores it: [brands/README.md](brands/README.md). You can run several brands from the
same code, each with its own database, photo storage and address.

## Install on a server

You need a server with Docker and a domain name that points to it. With
[Caddy](https://caddyserver.com), HTTPS is automatic. Photos can stay on the server or go to
Alibaba Cloud OSS.

```bash
git clone https://github.com/benson4ever/kama-qc.git ~/qc/src
cd ~/qc
cp src/deploy/caddy/* .
cp src/.env.example .env && chmod 600 .env
```

1. In `.env`, fill in `DB_PASSWORD`, `JWT_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Make strong
   values with `openssl rand -hex 32`.
2. In `Caddyfile`, replace `qc.example.com` with your domain name.
3. Build and start:

```bash
docker build -t qc-app:local -f src/backend/Dockerfile src
docker compose up -d
docker compose logs -f qc_app
```

The database is set up on the first start. Sign in with the admin login from `.env` and change the
password under your name. Later changes to `ADMIN_PASSWORD` have no effect once the user exists.

With your own brand, add `--build-arg BRAND=mycompany` to every build, also when you update.

Photo storage in OSS, nightly backups and the older setup with Nginx Proxy Manager are described in
[deploy/README.md](deploy/README.md).

## Update

Back up the database first, then:

```bash
cd ~/qc/src && git pull && cd ..
docker build -t qc-app:local -f src/backend/Dockerfile src
docker compose up -d qc_app
```

Database changes run by themselves at the start and only add to what is there. To be able to go back
quickly, build each version under its own tag and change the tag in `docker-compose.yml`.

Every push to `master` also builds `ghcr.io/benson4ever/kama-qc-app:latest` with the neutral brand.

## Keep the data safe

- **Never run `docker compose down -v`.** The `-v` deletes the database and any photos on the server.
- The database is in the volume `pgdata`. Photos are in OSS, or in the volume `uploads`.
- Run `backup-db.sh` every night and try a restore now and then. It backs up the database only:
  without OSS, back up the photos as well.
- Passwords and keys belong only in `.env` on the server, never in this repository.

## Development

Node 24 and a PostgreSQL 16 database are needed. Put the settings from `.env.example` in
`backend/.env`, with `DB_HOST` and `DB_PORT` for your database.

```bash
cd backend && npm ci && npm run dev      # API on port 3000
cd frontend && npm ci && npm run dev     # app with live reload, uses the API on port 3000
```

Tests write to the database, so use an empty or copied one, never the real one. It must be called
`qctest`, with user and password `qctest`:

```bash
cd backend && TEST_DB_PORT=55432 npm test
```

Without `TEST_DB_PORT` the tests that need a database are skipped. The connector tests also need
`TEST_CONNECTOR_PW`, see the top of `backend/test/connector.test.js`.

```
backend/    API, PDF reports, database migrations, Claude connector (src/connector)
frontend/   React app
brands/     name, logo and colours
deploy/     server files: Caddy, Docker Compose, backups
docs/       connector guide and screenshots
.github/    builds the Docker image
```

## Versions

Numbers follow [Semantic Versioning](https://semver.org): fixes raise the last number, new features the
middle one, and changes that need work on the server the first one.

**3.2.0** (December 2026)
- Neutral app: name, logo and colour are set in a brand folder on your own server
- New design on all screens, based on IBM Carbon
- The result is no longer preselected: inspectors choose pass or fail themselves
- Claude connector, read-only
- Photos in Alibaba Cloud OSS, sharper photos, safer saving on a bad connection
- A weak signal when opening the app no longer signs you out
