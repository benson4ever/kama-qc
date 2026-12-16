const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

/* Where photo bytes live. Both stores use the same relative path
   ({entity}/{ownerId}/{uuid}.jpg) that the DB keeps in file_path, so switching
   between them needs no data change.
     - local: files under UPLOADS_DIR (default)
     - oss:   a private Alibaba Cloud OSS bucket, when OSS_BUCKET is set
   read() and open() resolve to null when the photo does not exist. */

const MIME_BY_EXT = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const mimeFor = (rel) => MIME_BY_EXT[path.extname(rel).toLowerCase()] || 'application/octet-stream';

// Normalise a stored relative path, guarding against traversal.
function cleanPath(rel) {
  const p = path.posix.normalize(String(rel));
  if (!rel || p === '.' || p.startsWith('/') || p === '..' || p.startsWith('../') || /[\\\0]/.test(p)) {
    throw new Error('Invalid upload path');
  }
  return p;
}

function localStore(dir) {
  const root = path.resolve(dir);
  const abs = (rel) => path.join(root, cleanPath(rel));
  const orNull = (e) => {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(e.code)) return null;
    throw e;
  };
  return {
    kind: 'local',
    async write(rel, buffer) {
      const target = abs(rel);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      // temp file first so a concurrent request never sees a half-written photo
      const tmp = `${target}.${crypto.randomUUID()}.tmp`;
      try {
        await fsp.writeFile(tmp, buffer);
        await fsp.rename(tmp, target);
      } catch (e) {
        await fsp.rm(tmp, { force: true });
        throw e;
      }
    },
    read: (rel) => fsp.readFile(abs(rel)).catch(orNull),
    async open(rel) {
      const st = await fsp.stat(abs(rel)).catch(orNull);
      if (!st || !st.isFile()) return null;
      return { stream: fs.createReadStream(abs(rel)), size: st.size };
    },
    remove: (rel) => fsp.rm(abs(rel), { force: true }),
  };
}

function ossStore(cfg) {
  const OSS = require('ali-oss');
  const client = new OSS({
    region: cfg.region,
    bucket: cfg.bucket,
    accessKeyId: cfg.accessKeyId,
    accessKeySecret: cfg.accessKeySecret,
    authorizationV4: true, // this account rejects V1 signatures
    secure: true,
    timeout: 30000,
    retryMax: 2,
  });
  // SDK errors carry OSS's own HTTP status; rethrow without it so a storage
  // problem reaches the client as a 500, never as a misleading 401/403.
  const fail = (e) => {
    throw new Error(`OSS ${e.code || e.name}: ${e.message}`);
  };
  const orNull = (e) => (e.status === 404 && e.code !== 'NoSuchBucket' ? null : fail(e));
  return {
    kind: 'oss',
    async write(rel, buffer) {
      await client.put(cleanPath(rel), buffer, { headers: { 'Content-Type': mimeFor(rel) } }).catch(fail);
    },
    async read(rel) {
      const r = await client.get(cleanPath(rel)).catch(orNull);
      return r && r.content;
    },
    async open(rel) {
      const r = await client.getStream(cleanPath(rel)).catch(orNull);
      return r && { stream: r.stream, size: Number(r.res.headers['content-length']) || undefined };
    },
    async remove(rel) {
      await client.delete(cleanPath(rel)).catch(fail);
    },
  };
}

const store = config.oss.enabled ? ossStore(config.oss) : localStore(config.uploadsDir);

module.exports = { store, mimeFor, cleanPath, localStore, ossStore };
