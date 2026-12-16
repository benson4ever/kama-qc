const path = require('path');
const config = require('../config');

const { runner } = require('node-pg-migrate');

// Forward-only, additive migrations. Runs every boot; already-applied
// migrations are skipped. Never rolls back automatically.
async function runMigrations() {
  console.log('[migrate] applying pending migrations...');
  await runner({
    databaseUrl: config.databaseUrl,
    dir: path.join(__dirname, 'migrations'),
    direction: 'up',
    migrationsTable: 'pgmigrations',
    count: Infinity,
    checkOrder: false, // existing databases ran 1753200000000 before 1737200000000
    ignorePattern: '.*\\.map',
    log: (msg) => console.log('[migrate]', msg),
  });
  console.log('[migrate] migrations up to date.');
}

module.exports = { runMigrations };
