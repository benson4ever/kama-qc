/* The Claude connector: who gets in, what it may read, and that it can never write.
   Needs a THROWAWAY database prepared with scripts/connector-role.sql:
   TEST_DB_PORT=55432 TEST_CONNECTOR_PW=... node --test test/connector.test.js */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client } = require('pg');
const { TEST_DB_PORT, TEST_CONNECTOR_PW } = process.env;
const skip = (!TEST_DB_PORT || !TEST_CONNECTOR_PW) && 'TEST_DB_PORT or TEST_CONNECTOR_PW is not set';

const APP = 4101; const CON = 4102;
const PUBLIC = 'https://qc.test';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-con-'));
const base = { ...process.env, TZ: 'UTC', DB_HOST: '127.0.0.1', DB_PORT: TEST_DB_PORT, DB_NAME: 'qctest', JWT_SECRET: 'test', OSS_BUCKET: '' };
const url = `http://127.0.0.1:${CON}`;
const kids = []; let db;
const start = async (file, env, health) => {
  const p = spawn('node', [file], { env: { ...base, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  kids.push(p);
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(health).then((r) => r.ok, () => false)) return p;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${file} did not start`);
};
const startConnector = () => start('src/connector/server.js', {
  PORT: CON, DB_USER: 'qc_connector', DB_PASSWORD: TEST_CONNECTOR_PW, PUBLIC_URL: PUBLIC, APP_URL: `http://127.0.0.1:${APP}`, CONNECTOR_DATA: dir,
}, `${url}/api/connector/health`);

const form = (p, b) => fetch(url + p, { method: 'POST', redirect: 'manual', body: new URLSearchParams(b) });
const pkce = () => { const v = crypto.randomBytes(32).toString('base64url'); return { v, c: crypto.createHash('sha256').update(v).digest('base64url') }; };
const ask = (c, extra) => ({ client_id: 'claude', redirect_uri: CALLBACK, response_type: 'code', code_challenge: c, code_challenge_method: 'S256', state: 'st', resource: `${PUBLIC}/mcp`, ...extra });
const token = async (b) => { const r = await form('/api/connector/token', { client_id: 'claude', ...b }); return { status: r.status, ...(await r.json()) }; };
const admin = { email: 'con-admin@qc.test', password: 'con-admin-pw' };
async function code(who = admin, p = pkce()) {
  const r = await form('/api/connector/authorize', ask(p.c, who));
  return { r, p, code: r.status === 303 ? new URL(r.headers.get('location')).searchParams.get('code') : null };
}
async function connect() {
  const s = await code();
  return token({ grant_type: 'authorization_code', code: s.code, code_verifier: s.p.v, redirect_uri: CALLBACK });
}
const rpc = async (key, method, params) => {
  const r = await fetch(`${url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return { status: r.status, body: await r.json() };
};
const tool = async (key, name, args = {}) => { const { body } = await rpc(key, 'tools/call', { name, arguments: args }); return { error: body.result.isError, text: body.result.content[0].text }; };

before(async () => {
  if (skip) return;
  await start('src/server.js', { PORT: APP, DB_USER: 'qctest', DB_PASSWORD: 'qctest', ADMIN_EMAIL: 'admin@qc.test', ADMIN_PASSWORD: 'test-admin-pw', UPLOADS_DIR: dir }, `http://127.0.0.1:${APP}/api/health`);
  db = new Client({ host: '127.0.0.1', port: TEST_DB_PORT, user: 'qctest', password: 'qctest', database: 'qctest' });
  await db.connect();
  const hash = (p) => require('bcryptjs').hashSync(p, 4);
  for (const [email, pw, role] of [[admin.email, admin.password, 'admin'], ['con-staff@qc.test', 'con-staff-pw', 'staff']]) {
    await db.query(`INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Connector test', $2, $3)
                    ON CONFLICT (email) DO UPDATE SET password_hash = $2, role = $3, active = true`, [email, hash(pw), role]);
  }
  await startConnector();
});
after(async () => { kids.forEach((k) => k.kill()); if (db) await db.end(); });

test('without a key there is no access, and Claude is told where to sign in', { skip }, async () => {
  for (const method of ['GET', 'POST']) {
    const r = await fetch(`${url}/mcp`, { method });
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate'), /resource_metadata="https:\/\/qc\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
  }
  assert.equal((await rpc('wrong', 'tools/list')).status, 401);
});

test('only Claude can receive a sign-in', { skip }, async () => {
  const { c } = pkce();
  const get = (extra) => fetch(`${url}/api/connector/authorize?${new URLSearchParams(ask(c, extra))}`);
  assert.equal((await get()).status, 200);
  assert.equal((await get({ redirect_uri: 'https://evil.test/cb' })).status, 400);
  assert.equal((await get({ redirect_uri: `${CALLBACK}.evil.test` })).status, 400);
  assert.equal((await get({ code_challenge_method: 'plain' })).status, 400);
  assert.equal((await get({ resource: 'https://other.test/mcp' })).status, 400);
  assert.equal((await form('/api/connector/authorize', ask(c, { ...admin, redirect_uri: 'https://evil.test/cb' }))).status, 400);
  const page = await (await get({ state: '"><script>x</script>' })).text();
  assert.ok(!page.includes('<script>'));
  const reg = (redirect_uris) => fetch(`${url}/api/connector/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris }) });
  assert.equal((await reg([CALLBACK])).status, 201);
  assert.equal((await reg([CALLBACK, 'https://evil.test/cb'])).status, 400);
});

test('wrong password and staff logins are refused', { skip }, async () => {
  assert.equal((await code({ ...admin, password: 'no' })).r.status, 401);
  assert.equal((await code({ email: 'con-staff@qc.test', password: 'con-staff-pw' })).r.status, 403);
});

test('a sign-in code works once and only with its own proof', { skip }, async () => {
  const s = await code();
  assert.equal(s.r.status, 303);
  const get = (x, v) => token({ grant_type: 'authorization_code', code: x.code, code_verifier: v, redirect_uri: CALLBACK });
  assert.equal((await get(s, 'wrong')).error, 'invalid_grant');
  assert.equal((await get(s, s.p.v)).error, 'invalid_grant'); // used up by the wrong try
  const t = await code();
  assert.ok((await get(t, t.p.v)).access_token);
  assert.equal((await get(t, t.p.v)).error, 'invalid_grant');
});

test('refreshing keeps the connection, also after a restart', { skip }, async () => {
  const a = await connect();
  kids.pop().kill(); await new Promise((r) => setTimeout(r, 300));
  await startConnector();
  assert.equal((await rpc(a.access_token, 'ping')).status, 401); // short keys end, the refresh key stays
  const b = await token({ grant_type: 'refresh_token', refresh_token: a.refresh_token });
  assert.equal((await rpc(b.access_token, 'ping')).status, 200);
  assert.equal((await token({ grant_type: 'refresh_token', refresh_token: a.refresh_token })).status, 200); // lost answer, tried again
  assert.equal((await token({ grant_type: 'refresh_token', refresh_token: 'x' })).error, 'invalid_grant');
  assert.ok(!fs.readFileSync(path.join(dir, 'grants.json'), 'utf8').includes(b.refresh_token));
});

test('the figures match the database and every tool answers', { skip }, async () => {
  const { access_token: k } = await connect();
  const init = await rpc(k, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  const { tools } = (await rpc(k, 'tools/list')).body.result;
  assert.ok(tools.length === 6 && tools.every((t) => t.annotations.readOnlyHint));
  const sum = JSON.parse((await tool(k, 'qc_summary')).text);
  const { rows: [d] } = await db.query(`SELECT count(*)::int n, COALESCE(sum(total_inspected),0)::int pcs,
    (SELECT COALESCE(sum(pcs_found),0)::int FROM inspection_issues) bad FROM inspections`);
  const { inline, final } = sum.inspections;
  assert.deepEqual([inline.inspections + final.inspections, inline.inspected_pcs + final.inspected_pcs, inline.defective_pcs + final.defective_pcs], [d.n, d.pcs, d.bad]);
  const list = JSON.parse((await tool(k, 'qc_list_inspections', { result: 'fail', limit: 3 })).text);
  assert.ok(list.items.every((i) => i.result === 'fail'));
  for (const i of list.items) assert.equal(JSON.parse((await tool(k, 'qc_get_inspection', { id: i.id })).text).defective_pcs, i.defective_pcs);
  const pp = JSON.parse((await tool(k, 'qc_list_pp_samples', { limit: 1 })).text);
  if (pp.total) assert.ok(!(await tool(k, 'qc_get_pp_sample', { id: pp.items[0].id })).error);
  assert.ok(!(await tool(k, 'qc_waiting_for_reinspection')).error);
  assert.ok((await tool(k, 'qc_get_inspection', { id: "1' OR 1=1" })).error);
  assert.ok((await tool(k, 'qc_summary', { from: 'yesterday' })).error);
});

test('its database user cannot write or read logins', { skip }, async () => {
  const ro = new Client({ host: '127.0.0.1', port: TEST_DB_PORT, user: 'qc_connector', password: TEST_CONNECTOR_PW, database: 'qctest' });
  await ro.connect();
  const refused = (sql) => assert.rejects(ro.query(sql), /permission denied|must be owner/);
  await ro.query('SET default_transaction_read_only = off'); // even with the safety off
  for (const sql of ['DELETE FROM inspections', "UPDATE suppliers SET name = 'x'", "INSERT INTO defects (code, name_en) VALUES ('x','x')",
    'DROP TABLE inspections', 'CREATE TABLE x (a int)', 'SELECT password_hash FROM users', 'SELECT email FROM users', 'SELECT * FROM request_keys',
    "UPDATE connector_users SET role = 'admin'"]) await refused(sql);
  await ro.end();
});

test('a new password, a lost admin role or deactivation ends access at once', { skip }, async () => {
  for (const [sql, undo] of [["active = false", 'active = true'], ["role = 'staff'", "role = 'admin'"], ["password_hash = password_hash || 'x'", null]]) {
    const t = await connect();
    assert.equal((await rpc(t.access_token, 'ping')).status, 200);
    await db.query(`UPDATE users SET ${sql} WHERE email = $1`, [admin.email]);
    assert.equal((await rpc(t.access_token, 'ping')).status, 401);
    assert.equal((await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token })).error, 'invalid_grant');
    if (undo) await db.query(`UPDATE users SET ${undo} WHERE email = $1`, [admin.email]);
  }
});
