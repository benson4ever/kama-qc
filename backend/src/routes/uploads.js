const { pipeline } = require('stream');
const router = require('express').Router();
const { requirePhotoAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/error');
const { cleanPath, mimeFor } = require('../services/blobStore');
const { openPhoto } = require('../services/photoStorage');

/* Serve uploaded photos. Auth is the JWT either as a Bearer header or as the
   qc_photo cookie (set at login / photo-session), so plain <img src> tags can
   load photos directly and the browser can cache them. Filenames are random
   UUIDs and never change, so responses are immutable for a year.
   ?size=thumb serves the small JPEG (generated on first request for older photos).
   Photos kept in OSS are streamed through here too: the bucket stays private
   and links, login checks and caching are the same for either store. */
const CACHE_CONTROL = 'private, max-age=31536000, immutable';

router.get('/*', requirePhotoAuth, asyncHandler(async (req, res) => {
  let rel;
  try {
    rel = cleanPath(req.params[0]);
  } catch (e) {
    return res.status(400).json({ error: 'Invalid path' });
  }
  const photo = await openPhoto(rel, { thumb: req.query.size === 'thumb' });
  if (!photo) return res.status(404).json({ error: 'Not found' });

  res.set('Cache-Control', CACHE_CONTROL);
  res.set('Content-Type', mimeFor(photo.path));
  res.set('ETag', `"${photo.path}"`); // content never changes for a given path
  if (req.fresh || req.method === 'HEAD') {
    photo.stream.on('error', () => {});
    photo.stream.destroy();
    if (req.fresh) return res.status(304).end();
    if (photo.size) res.set('Content-Length', String(photo.size));
    return res.end();
  }
  if (photo.size) res.set('Content-Length', String(photo.size));
  pipeline(photo.stream, res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[photos] stream failed for', photo.path, err.message);
  });
}));

module.exports = router;
