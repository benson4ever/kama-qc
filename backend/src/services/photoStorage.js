const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { store, cleanPath } = require('./blobStore');
const nextcloud = require('./nextcloudSync');

const EXT_BY_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/* Thumbnails: every stored photo gets a small JPEG next to it
   (uuid.jpg -> uuid.thumb.jpg) for photo grids; the lightbox and PDF export
   keep using the full-size original. Thumbs are made at upload time and
   lazily on first request for older photos (see openPhoto). The DB only
   stores the original's file_path; the thumb path is derived from it. */
const THUMB_SUFFIX = '.thumb.jpg';
const THUMB_MAX = 480; // px, longest side — grid cells are ≤ ~200 css px at 2–3× DPR

function isThumbPath(relPath) {
  return relPath.endsWith(THUMB_SUFFIX);
}

function thumbPathFor(relPath) {
  return relPath.replace(/\.[^./]+$/, '') + THUMB_SUFFIX;
}

// Make and store the thumbnail for a photo whose bytes are already in memory.
async function makeThumb(relPath, original) {
  const thumb = await sharp(original)
    .rotate() // honour EXIF orientation
    .resize({ width: THUMB_MAX, height: THUMB_MAX, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
  await store.write(thumbPathFor(relPath), thumb);
}

/* Open a stored photo for serving: { stream, size, path }, or null if missing.
   With thumb: true the small JPEG is returned, generated on first use; if that
   fails the original is served instead. */
async function openPhoto(relPath, { thumb = false } = {}) {
  const rel = cleanPath(relPath);
  if (thumb && !isThumbPath(rel)) {
    const thumbPath = thumbPathFor(rel);
    try {
      let found = await store.open(thumbPath);
      if (!found) {
        const original = await store.read(rel);
        if (!original) return null;
        await makeThumb(rel, original);
        found = await store.open(thumbPath);
      }
      if (found) return { ...found, path: thumbPath };
    } catch (e) {
      console.error('[thumb] could not serve for', rel, e.message);
    }
  }
  const found = await store.open(rel);
  return found && { ...found, path: rel };
}

// Full-size photo bytes (PDF export), or null if missing.
function readPhoto(relPath) {
  return store.read(relPath);
}

// Persist an uploaded photo under {entity}/{ownerId}/ and (optionally)
// mirror it to Nextcloud. Returns the stored relative file_path.
async function savePhoto({ entity, ownerId, file, nextcloudInfo }) {
  const ext = EXT_BY_MIME[file.mimetype] || path.extname(file.originalname || '').toLowerCase() || '.jpg';
  const filename = crypto.randomUUID() + ext;
  const filePath = path.posix.join(entity, String(ownerId), filename);
  await store.write(filePath, file.buffer);

  // thumbnail failure must never block the upload itself
  try {
    await makeThumb(filePath, file.buffer);
  } catch (e) {
    console.error('[thumb] failed for', filePath, e.message);
  }

  if (nextcloud.enabled() && nextcloudInfo) {
    nextcloud
      .uploadPhoto(file.buffer, { ...nextcloudInfo, filename })
      .catch((e) => console.error('[nextcloud] photo sync failed:', e.message));
  }
  return filePath;
}

// Best-effort: a storage error must not stop the photo from being removed from the report.
async function removePhoto(relPath) {
  for (const p of [relPath, thumbPathFor(relPath)]) {
    try {
      await store.remove(p);
    } catch (e) {
      console.error('[photos] could not remove', p, e.message);
    }
  }
}

module.exports = { savePhoto, removePhoto, openPhoto, readPhoto, makeThumb, thumbPathFor, isThumbPath };
