/* Full-resolution upload test. Mounted only when PHOTO_TEST=1.
   GET /api/photo-test is a standalone page: it uploads a photo as the app
   does today (shrunk on the phone), at a medium size and untouched, then compares
   time and quality. Test files live under _test/ and are deleted straight after;
   results are appended to photo-test.jsonl in UPLOADS_DIR. Never touches reports. */
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream');
const multer = require('multer');
const router = require('express').Router();
const config = require('../config');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');
const { store, mimeFor } = require('../services/blobStore');
const { makeThumb, thumbPathFor } = require('../services/photoStorage');
const { preparePhoto } = require('../services/pdf/layout');

const DIR = '_test/photo-test/';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heic' };

function testPath(name) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|heic|bin)$/.test(name)) throw httpError(400, 'Invalid name');
  return DIR + name;
}
async function timed(fn) {
  const t = process.hrtime.bigint();
  let ok = true;
  try { ok = (await fn()) !== null; } catch (e) { ok = false; }
  return { ok, ms: Math.round(Number(process.hrtime.bigint() - t) / 1e6) };
}

router.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'photoTest.html'));
});

router.post('/file', requireAuth, upload.single('photo'), asyncHandler(async (req, res) => {
  if (!req.file) throw httpError(400, 'No photo uploaded');
  const name = crypto.randomUUID() + (EXT[req.file.mimetype] || '.bin');
  const t = Date.now();
  await store.write(testPath(name), req.file.buffer);
  res.status(201).json({ name, storeMs: Date.now() - t });
}));

router.get('/file/:name', requireAuth, asyncHandler(async (req, res) => {
  const rel = testPath(req.params.name);
  const found = await store.open(rel);
  if (!found) throw httpError(404, 'Not found');
  res.set({ 'Cache-Control': 'no-store', 'Content-Type': mimeFor(rel) });
  if (found.size) res.set('Content-Length', String(found.size));
  pipeline(found.stream, res, () => {});
}));

// Can the server make a thumbnail and a PDF image from it, and how long does that take?
router.post('/file/:name/process', requireAuth, asyncHandler(async (req, res) => {
  const rel = testPath(req.params.name);
  const original = await store.read(rel);
  if (!original) throw httpError(404, 'Not found');
  const thumb = await timed(() => makeThumb(rel, original));
  const pdf = await timed(() => preparePhoto(rel));
  res.json({ thumb, pdf });
}));

router.delete('/file/:name', requireAuth, asyncHandler(async (req, res) => {
  const rel = testPath(req.params.name);
  await store.remove(rel);
  await store.remove(thumbPathFor(rel));
  res.json({ ok: true });
}));

const num = (v) => (Number.isFinite(v) ? Math.round(v) : null);
const side = (s = {}) => ({
  bytes: num(s.bytes), width: num(s.width), height: num(s.height), type: String(s.type || '').slice(0, 40),
  uploadMs: num(s.uploadMs), storeMs: num(s.storeMs), downloadMs: num(s.downloadMs),
  thumbOk: s.thumbOk === true, pdfOk: s.pdfOk === true, pdfMs: num(s.pdfMs),
});
router.post('/result', requireAuth, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const row = {
    at: new Date().toISOString(), user: req.user.email || req.user.id,
    device: String(req.headers['user-agent'] || '').slice(0, 200), shrinkMs: num(b.shrinkMs),
    order: String(b.order || '').slice(0, 40), small: side(b.small), medium: side(b.medium), full: side(b.full),
  };
  await fsp.mkdir(config.uploadsDir, { recursive: true });
  await fsp.appendFile(path.join(config.uploadsDir, 'photo-test.jsonl'), JSON.stringify(row) + '\n');
  res.status(201).json({ ok: true });
}));

module.exports = router;
