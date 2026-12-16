const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool } = require('../db/pool');
const { httpError } = require('./error');

// Photos are loaded by plain <img> tags, which cannot send an Authorization
// header, so the same JWT is also kept in an HttpOnly cookie scoped to
// /api/uploads (set at login and by POST /api/auth/photo-session).
const PHOTO_COOKIE = 'qc_photo';

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer (.+)$/i);
  return match ? match[1] : null;
}

// Current user row, remembered briefly so a page full of photos is one query.
// Deactivating someone or changing their role takes effect within USER_TTL_MS
// (at once on this server: usersController calls forgetUser).
const USER_TTL_MS = 30 * 1000;
const users = new Map(); // id -> { at, user }
async function currentUser(id) {
  const hit = users.get(id);
  if (hit && Date.now() - hit.at < USER_TTL_MS) return hit.user;
  const { rows } = await pool.query('SELECT id, role, email, active FROM users WHERE id = $1', [id]);
  const user = rows[0] && rows[0].active ? { id: rows[0].id, role: rows[0].role, email: rows[0].email } : null;
  users.set(id, { at: Date.now(), user });
  return user;
}
const forgetUser = (id) => users.delete(id);

async function authenticate(req, token) {
  if (!token) throw httpError(401, 'Authentication required');
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret);
  } catch (e) {
    throw httpError(401, 'Invalid or expired session');
  }
  const user = await currentUser(payload.sub);
  if (!user) throw httpError(401, 'User is no longer active');
  req.user = { ...user };
}

// Verify the JWT and attach req.user = { id, role, email }.
function requireAuth(req, res, next) {
  authenticate(req, bearerToken(req)).then(() => next(), next);
}

// Like requireAuth but also accepts the photo cookie (for <img> requests).
function requirePhotoAuth(req, res, next) {
  authenticate(req, bearerToken(req) || readCookie(req, PHOTO_COOKIE)).then(() => next(), next);
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(httpError(403, 'Admin access required'));
  }
  next();
}

module.exports = { requireAuth, requirePhotoAuth, requireAdmin, bearerToken, forgetUser, PHOTO_COOKIE };
