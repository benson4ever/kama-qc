/* Saving, sessions and login limits against a real, THROWAWAY database:
   TEST_DB_PORT=55432 node --test test/api.test.js   (skipped when unset) */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TEST_DB_PORT } = process.env;
const skip = !TEST_DB_PORT && 'TEST_DB_PORT is not set';
Object.assign(process.env, {
  DB_HOST: '127.0.0.1', DB_PORT: TEST_DB_PORT || '1', DB_NAME: 'qctest', DB_USER: 'qctest', DB_PASSWORD: 'qctest',
  JWT_SECRET: 'test', OSS_BUCKET: '', ADMIN_EMAIL: 'admin@qc.test', ADMIN_PASSWORD: 'test-admin-pw',
  UPLOADS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'qc-api-')),
});
const sharp = require('sharp');
const { pool } = require('../src/db/pool');

let server, base, admin, supplier, jpg;
const run = Date.now();
const call = async (method, p, { token = admin, body, key, ip } = {}) => {
  const form = body instanceof FormData;
  const r = await fetch(base + p, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(key && { 'X-Request-Key': key }),
      ...(ip && { 'X-Forwarded-For': ip }), ...(body && !form && { 'Content-Type': 'application/json' }) },
    body: form ? body : body && JSON.stringify(body),
  });
  return { status: r.status, replayed: r.headers.get('x-replayed'), data: await r.json().catch(() => null) };
};
const login = (email, password, ip) => call('POST', '/auth/login', { token: null, body: { email, password }, ip });
const photo = (extra = {}, buf = jpg) => {
  const fd = new FormData();
  for (const k in extra) fd.append(k, extra[k]);
  fd.append('photo', new Blob([buf], { type: 'image/jpeg' }), 'photo.jpg');
  return fd;
};
const report = () => ({ supplier_id: supplier, type: 'final', result: 'pass', po_number: `T${run}`, issues: [] });
const count = async (sql, v) => Number((await pool.query(`SELECT count(*) FROM ${sql}`, v)).rows[0].count);

before(async () => {
  if (skip) return;
  await require('../src/db/migrate').runMigrations();
  await require('../src/db/seeds').runSeeds();
  server = require('../src/app').listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#357' } }).jpeg().toBuffer();
  admin = (await login('admin@qc.test', 'test-admin-pw')).data.token;
  supplier = (await call('POST', '/suppliers', { body: { name: `Test supplier ${run}` } })).data.id;
});
after(async () => {
  if (skip) return;
  server.close(); await pool.end(); fs.rmSync(process.env.UPLOADS_DIR, { recursive: true });
});

test('repeating a create gives one report, photo, product and issue', { skip }, async () => {
  const key = `report:${run}`;
  const both = await Promise.all([1, 2].map(() => call('POST', '/inspections', { body: report(), key }))); // at the same moment
  assert.ok(both.some((r) => r.status === 201));
  assert.ok(both.every((r) => r.status === 201 || r.status === 409));
  const again = await call('POST', '/inspections', { body: report(), key });
  assert.equal(again.status, 201); assert.equal(again.replayed, '1');
  const { id } = again.data;
  assert.equal(await count('inspections WHERE po_number = $1', [`T${run}`]), 1);
  const product = {}; const issue = {}; const ids = new Set();
  for (let i = 0; i < 2; i += 1) {
    product[i] = await call('POST', `/inspections/${id}/products`, { body: { product_ref: 'A' }, key: `product:${id}:1` });
    issue[i] = await call('POST', `/inspections/${id}/issues`, { body: { custom_description: 'x', classification: 'major', pcs_found: 1 }, key: `issue:${id}:1` });
    ids.add((await call('POST', `/inspections/${id}/photos`, { body: photo({ kind: 'packaging' }), key: `photo:${id}:1` })).data.id);
  }
  assert.equal(product[0].data.id, product[1].data.id);
  assert.equal(issue[0].data.id, issue[1].data.id);
  assert.equal(ids.size, 1);
  assert.equal(await count('inspection_photos WHERE inspection_id = $1', [id]), 1);
  // without a key, as the current live app sends it, nothing changes
  assert.notEqual((await call('POST', '/inspections', { body: report() })).data.id, (await call('POST', '/inspections', { body: report() })).data.id);
});
test('a failed create can be tried again with the same key', { skip }, async () => {
  const key = `report:fail:${run}`;
  assert.equal((await call('POST', '/inspections', { body: { ...report(), type: 'bad' }, key })).status, 400);
  const r = await call('POST', '/inspections', { body: report(), key });
  assert.equal(r.status, 201); assert.equal(r.replayed, null);
});
test('captions of saved photos can be changed, only inside their own report', { skip }, async () => {
  const id = (await call('POST', '/inspections', { body: report() })).data.id;
  const other = (await call('POST', '/inspections', { body: report() })).data.id;
  const issue = (await call('POST', `/inspections/${id}/issues`, { body: { custom_description: 'x', classification: 'minor' } })).data.id;
  const pp = (await call('POST', '/pp-samples', { body: { supplier_id: supplier, result: 'approved' } })).data.id;
  for (const [url, fields] of [[`/inspections/${id}/photos`, { kind: 'measurement' }], [`/inspections/${id}/issues/${issue}/photos`], [`/pp-samples/${pp}/photos`]]) {
    const p = (await call('POST', url, { body: photo(fields) })).data.id;
    assert.equal((await call('PATCH', `${url}/${p}`, { body: { caption: '领口' } })).status, 200);
    assert.equal((await call('PATCH', `${url.replace(id, other)}/${p}`, { body: { caption: 'no' } })).status, url.includes(id) ? 404 : 200);
  }
  const full = (await call('GET', `/inspections/${id}`)).data;
  assert.equal(full.photos[0].caption, '领口'); assert.equal(full.issues[0].photos[0].caption, '领口');
});
test('too large photos get a clear answer', { skip }, async () => {
  const id = (await call('POST', '/inspections', { body: report() })).data.id;
  const r = await call('POST', `/inspections/${id}/photos`, { body: photo({ kind: 'packaging' }, Buffer.alloc(11 * 1024 * 1024)) });
  assert.equal(r.status, 413); assert.match(r.data.error, /too large/);
});
test('sessions: wrong current password keeps you in, deactivation and role changes apply at once', { skip }, async () => {
  const email = `staff${run}@qc.test`;
  const u = (await call('POST', '/users', { body: { email, password: 'staff-pass-1', role: 'staff' } })).data;
  const { token } = (await login(email, 'staff-pass-1')).data;
  assert.equal((await call('POST', '/auth/change-password', { token, body: { currentPassword: 'nope', newPassword: 'new-pass-123' } })).status, 400);
  assert.equal((await call('GET', '/inspections', { token })).status, 200);
  assert.equal((await call('GET', '/users', { token })).status, 403);
  await call('PATCH', `/users/${u.id}`, { body: { role: 'admin' } });
  assert.equal((await call('GET', '/users', { token })).status, 200);
  await call('PATCH', `/users/${u.id}`, { body: { active: false } });
  assert.equal((await call('GET', '/inspections', { token })).status, 401);
  await call('PATCH', `/users/${u.id}`, { body: { active: true } });
  assert.equal((await call('GET', '/inspections', { token })).status, 200);
});
test('dashboard: fails clear on a later pass for the same order, old ones are not listed', { skip }, async () => {
  const insp = async (po_number, result, date_from) =>
    (await call('POST', '/inspections', { body: { ...report(), po_number, result, date_from } })).data.id;
  const open = async () => (await call('GET', '/dashboard')).data.failed_entries.inspections.filter((i) => !i.passed).map((i) => i.id);
  const word = await insp('Abc', 'fail', '2026-11-01');
  const none = await insp('N/A', 'fail', '2026-11-01');
  const old = await insp(`OLD${run}`, 'fail', '2026-09-01');
  let list = await open();
  assert.ok(list.includes(word) && list.includes(none) && !list.includes(old));
  await insp(' ABC', 'pass', '2026-11-02'); await insp('N/A', 'pass', '2026-11-02');
  list = await open();
  assert.ok(!list.includes(word) && list.includes(none));
});
test('login: 10 wrong tries block that email from that address only', { skip }, async () => {
  for (let i = 0; i < 10; i += 1) assert.equal((await login('admin@qc.test', 'wrong', '10.0.0.1')).status, 401);
  const blocked = await login('admin@qc.test', 'test-admin-pw', '10.0.0.1');
  assert.equal(blocked.status, 429); assert.match(blocked.data.error, /15 min/);
  assert.equal((await login('admin@qc.test', 'test-admin-pw', '10.0.0.2')).status, 200);
  assert.equal((await login('admin@qc.test', 'test-admin-pw', '1.2.3.4, 10.0.0.1')).status, 429); // a faked first address does not help
});
