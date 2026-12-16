/* Photo storage through the real upload route. Runs against local disk, or the
   OSS bucket when OSS_* is set:  node --test test/photos.test.js */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
Object.assign(process.env, { DB_NAME: 'x', DB_USER: 'x', DB_PASSWORD: 'x', JWT_SECRET: 'test' });
for (const k of ['NEXTCLOUD_URL', 'NEXTCLOUD_USER', 'NEXTCLOUD_PASSWORD']) process.env[k] = '';
process.env.UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-photos-'));
const express = require('express');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const { errorHandler } = require('../src/middleware/error');
const { pool } = require('../src/db/pool');
const { store } = require('../src/services/blobStore');
const ps = require('../src/services/photoStorage');
const { preparePhoto } = require('../src/services/pdf/layout');

let server, base, jpg, rel;
const auth = { Cookie: `qc_photo=${jwt.sign({ sub: 1, role: 'admin' }, 'test')}` };
const get = (p, opt = {}) => fetch(`${base}/${p}`, { ...opt, headers: { ...auth, ...opt.headers } });

pool.query = async () => ({ rows: [{ id: 1, role: 'admin', email: 't', active: true }] }); // no database in this file

before(async () => {
  const app = express();
  app.use('/api/uploads', require('../src/routes/uploads'));
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/uploads`;
  jpg = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#a43' } }).jpeg().toBuffer();
  rel = await ps.savePhoto({ entity: '_test', ownerId: 1, file: { mimetype: 'image/jpeg', originalname: 'a.jpg', buffer: jpg } });
});
after(async () => { await ps.removePhoto(rel); server.close(); fs.rmSync(process.env.UPLOADS_DIR, { recursive: true }); });

test(`original is served byte for byte (${store.kind})`, async () => {
  const r = await get(rel);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal(r.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), jpg);
  assert.equal((await get(rel, { headers: { 'If-None-Match': r.headers.get('etag'), 'Cache-Control': 'max-age=0' } })).status, 304);
  const h = await get(rel, { method: 'HEAD' });
  assert.equal(Number(h.headers.get('content-length')), jpg.length);
});
test('thumbnail is served, and regenerated when missing', async () => {
  await store.remove(ps.thumbPathFor(rel));
  const r = await get(`${rel}?size=thumb`);
  assert.equal(r.status, 200);
  assert.equal((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).width, 480);
  assert.ok(await store.read(ps.thumbPathFor(rel)));
});
test('login is required', async () => assert.equal((await fetch(`${base}/${rel}`)).status, 401));
test('missing photos give 404', async () => {
  assert.equal((await get('_test/1/none.jpg')).status, 404);
  assert.equal((await get('_test/1/none.jpg?size=thumb')).status, 404);
});
test('path traversal is refused', async () => assert.equal((await get('..%2f..%2fetc%2fpasswd')).status, 400));
test('PDF export reads the photo', async () => {
  assert.ok((await preparePhoto(rel)).length > 0);
  assert.equal(await preparePhoto('_test/1/none.jpg'), null);
});
test('storage errors reach the client as 500', async () => {
  const { open } = store;
  store.open = async () => { throw new Error('OSS AccessDenied'); };
  try { assert.equal((await get(rel)).status, 500); } finally { store.open = open; }
});
test('removed photos are gone', async () => {
  const p = await ps.savePhoto({ entity: '_test', ownerId: 2, file: { mimetype: 'image/jpeg', buffer: jpg } });
  await ps.removePhoto(p);
  assert.equal((await get(p)).status, 404);
  assert.equal((await get(`${p}?size=thumb`)).status, 404);
});
