#!/usr/bin/env bash
# Usage: set-oss-key.sh <bucket> [region]
# Enter the qc-app user's OSS key, switch photo storage to OSS and test it.
# Nothing typed here is shown or saved in shell history.
set -euo pipefail
bucket="${1:?Usage: set-oss-key.sh <bucket> [region]}"; region="${2:-oss-cn-hongkong}"
cd ~/qc; umask 077
read -rp  "AccessKey ID: " id
read -rsp "AccessKey Secret (hidden): " secret; echo
[[ "$id" =~ ^[A-Za-z0-9]{12,40}$ && "$secret" =~ ^[A-Za-z0-9]{20,60}$ ]] || { echo "That doesn't look like an AccessKey pair. Nothing changed."; exit 1; }
cp -p .env .env.before-oss
{ grep -v '^OSS_' .env.before-oss || true; printf 'OSS_BUCKET=%s\nOSS_REGION=%s\nOSS_ACCESS_KEY_ID=%s\nOSS_ACCESS_KEY_SECRET=%s\n' "$bucket" "$region" "$id" "$secret"; } > .env.new
echo "Testing the key (write, read, delete a small test file)..."
if docker compose run --rm --no-deps -T --env-from-file .env.new qc_app node -e '
const { store } = require("./src/services/blobStore"); const k = "_test/key-check.txt";
(async () => { await store.write(k, Buffer.from("ok")); if (String(await store.read(k)) !== "ok") throw new Error("read mismatch"); await store.remove(k); console.log("Key works, store:", store.kind); })().catch((e) => { console.error(e.message); process.exit(1); });'
then mv .env.new .env; rm -f .env.before-oss; docker compose up -d qc_app; echo "Done: photos now use OSS."
else rm -f .env.new .env.before-oss; echo "The key did not work. Nothing changed."; exit 1; fi
