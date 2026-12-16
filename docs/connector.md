# Claude connector

Lets Claude read the QC reports (claude.ai, desktop and phone). It can never change them.

- Address to add in Claude: `https://<app address>/mcp`. Sign in with an **admin** login of the app.
- Runs as its own container from the same image: `node src/connector/server.js`.
- Uses its own database user, `qc_connector`, which may only read report data. Create it, and
  run this again after restoring a backup (dumps do not contain users and rights):
  `CONNECTOR_DB_PASSWORD=... psql -v ON_ERROR_STOP=1 -f backend/scripts/connector-role.sql`
- Photos are not sent, only their number and captions.

## Settings

`PUBLIC_URL` (address of the app), `APP_URL` (the app inside the network, default
`http://qc_app:3000`), `DB_HOST`, `DB_NAME`, `DB_USER=qc_connector`, `DB_PASSWORD`, and
`JWT_SECRET` (any text, not used). `/data` keeps the connections and must be writable.

The web server sends these paths to the connector and everything else to the app:
`/mcp`, `/api/connector/*`, `/.well-known/oauth-*`, `/.well-known/openid-configuration`.

## End access

- One person: change their password, remove their admin role or deactivate them. Works at once.
- Everybody: stop the container, or delete `grants.json` in `/data` and restart it.
