/* Sign-in for the connector: OAuth 2.1 (authorization code + PKCE), the way
   Claude expects it. An admin signs in with their normal app login; the app itself
   checks the password, so its limit on wrong passwords applies here too.

   Only Claude can finish a sign-in: the code is sent to Claude's own address and
   nowhere else. Access keys last an hour and live in memory. Refresh keys are stored
   hashed, change on every use, and end after 30 days without use. Deactivating the
   user, removing their admin role or changing their password ends access at once. */
const crypto = require('crypto');
const fs = require('fs');
const express = require('express');
const { pool } = require('../db/pool');
const { asyncHandler } = require('../middleware/error');

const CLIENT_ID = 'claude';
const REDIRECTS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const SCOPE = 'qc.read';
const CODE_MS = 60 * 1000;
const ACCESS_MS = 60 * 60 * 1000;
const REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 1000; // a refresh answer can get lost: the previous key still works this long

const newKey = () => crypto.randomBytes(32).toString('base64url');
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
const str = (v) => (typeof v === 'string' ? v : '');
const esc = (s) => str(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

module.exports = function connectorAuth({ publicUrl, appUrl, file, name }) {
  const resource = `${publicUrl}/mcp`;
  const codes = new Map(); // hash -> { user, stamp, challenge, redirect, exp }
  const access = new Map(); // hash -> { grant, exp }
  let grants = {}; // id -> { user, stamp, refresh, prev, prevUntil, exp }
  if (fs.existsSync(file)) grants = JSON.parse(fs.readFileSync(file, 'utf8'));

  function store() {
    const now = Date.now();
    for (const id in grants) if (grants[id].exp < now) delete grants[id];
    for (const m of [codes, access]) for (const [k, v] of m) if (v.exp < now) m.delete(k);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(grants), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }

  // The admin behind a grant, or null once they may no longer use the connector.
  async function adminOf(userId, stamp) {
    const { rows: [u] } = await pool.query('SELECT id, role, active, login_stamp FROM connector_users WHERE id = $1', [userId]);
    return u && u.active && u.role === 'admin' && (!stamp || u.login_stamp === stamp) ? u : null;
  }

  function issue(id) {
    const key = newKey(); const refresh = newKey();
    Object.assign(grants[id], { refresh: hash(refresh), exp: Date.now() + REFRESH_MS });
    access.set(hash(key), { grant: id, exp: Date.now() + ACCESS_MS });
    store();
    return { access_token: key, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: SCOPE };
  }

  // ---- sign-in page ----
  const FIELDS = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope'];
  function problem(q) {
    if (q.client_id !== CLIENT_ID || !REDIRECTS.includes(q.redirect_uri)) return 'Only Claude can connect here.';
    if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(str(q.code_challenge))) return 'This sign-in link is not valid. Start again from Claude.';
    if (q.resource && str(q.resource).replace(/\/$/, '') !== resource) return 'This sign-in link is for another address.';
    return null;
  }
  function page(res, status, body) {
    res.status(status).set({
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https://claude.ai https://claude.com; frame-ancestors 'none'; base-uri 'none'`,
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    }).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Claude to ${esc(name)}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:#f4f4f4;color:#161616;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
main{width:min(400px,100%);background:#fff;padding:24px 16px}h1{font-size:20px;line-height:1.4;margin:16px 0 8px}p{margin:0 0 16px;color:#525252}img{display:block;width:32px;height:32px}
label{display:block;font-size:14px;color:#525252;margin-bottom:16px}input{display:block;width:100%;height:48px;margin-top:6px;padding:0 16px;font:inherit;font-size:16px;color:#161616;background:#f4f4f4;border:0;border-bottom:1px solid #8d8d8d;border-radius:0}
button{width:100%;height:48px;padding:0 16px;font:inherit;text-align:left;color:#fff;background:#161616;border:0;border-radius:0;cursor:pointer}:focus-visible{outline:2px solid #0f62fe;outline-offset:2px}
.error{background:#fff1f1;border-left:3px solid #da1e28;color:#161616;padding:12px 16px}</style></head><body><main><img src="/favicon.svg" alt="">${body}</main></body></html>`);
  }
  const form = (res, status, q, err = '') => page(res, status, `<h1>Connect Claude to ${esc(name)}</h1>
<p>Claude will be able to read inspections, PP samples, defects and factories. It cannot change or delete anything. Sign in with your admin login.</p>
${err ? `<p class="error" role="alert">${esc(err)}</p>` : ''}<form method="post" action="/api/connector/authorize">
${FIELDS.map((f) => (q[f] ? `<input type="hidden" name="${f}" value="${esc(q[f])}">` : '')).join('')}
<label>Email<input type="email" name="email" autocomplete="username" required value="${esc(q.email)}"></label>
<label>Password<input type="password" name="password" autocomplete="current-password" required></label>
<button>Sign in and connect</button></form>`);

  const r = express.Router();
  const body = express.urlencoded({ extended: false, limit: '20kb' });

  r.get('/api/connector/authorize', (req, res) => {
    const bad = problem(req.query);
    if (bad) return page(res, 400, `<h1>Cannot connect</h1><p>${esc(bad)}</p>`);
    return form(res, 200, { ...req.query, email: '' });
  });

  r.post('/api/connector/authorize', body, asyncHandler(async (req, res) => {
    const q = req.body;
    const bad = problem(q);
    if (bad) return page(res, 400, `<h1>Cannot connect</h1><p>${esc(bad)}</p>`);
    const login = await fetch(`${appUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': req.ip },
      body: JSON.stringify({ email: str(q.email), password: str(q.password) }), signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    if (!login || login.status >= 500) return form(res, 502, q, 'The QC app is not answering. Try again in a minute.');
    const data = await login.json().catch(() => ({}));
    if (!login.ok) return form(res, login.status, q, data.error || 'Sign-in failed.');
    const admin = await adminOf(data.user.id);
    if (!admin) return form(res, 403, q, 'Only an admin can connect Claude.');
    const code = newKey();
    codes.set(hash(code), { user: admin.id, stamp: admin.login_stamp, challenge: q.code_challenge, redirect: q.redirect_uri, exp: Date.now() + CODE_MS });
    const to = new URL(q.redirect_uri);
    to.searchParams.set('code', code);
    if (q.state) to.searchParams.set('state', str(q.state));
    to.searchParams.set('iss', publicUrl);
    console.log(`[connector] sign-in by user ${admin.id}`);
    return res.redirect(303, to.href);
  }));

  // ---- keys ----
  r.post('/api/connector/token', body, asyncHandler(async (req, res) => {
    const b = req.body || {};
    const refuse = (error) => res.status(400).json({ error });
    if (b.client_id && b.client_id !== CLIENT_ID) return refuse('invalid_client');
    if (b.resource && str(b.resource).replace(/\/$/, '') !== resource) return refuse('invalid_target');

    if (b.grant_type === 'authorization_code') {
      const k = hash(str(b.code)); const c = codes.get(k);
      codes.delete(k); // one use only
      if (!c || c.exp < Date.now() || c.redirect !== b.redirect_uri || hash(str(b.code_verifier)) !== c.challenge) return refuse('invalid_grant');
      if (!(await adminOf(c.user, c.stamp))) return refuse('invalid_grant');
      const id = crypto.randomUUID();
      grants[id] = { user: c.user, stamp: c.stamp };
      return res.json(issue(id));
    }
    if (b.grant_type === 'refresh_token') {
      const k = hash(str(b.refresh_token));
      const id = Object.keys(grants).find((g) => grants[g].refresh === k || grants[g].prev === k);
      const g = id && grants[id];
      if (!g || g.exp < Date.now()) return refuse('invalid_grant');
      const current = g.refresh === k;
      // an old key used again later may be stolen: end this connection
      if ((!current && g.prevUntil < Date.now()) || !(await adminOf(g.user, g.stamp))) {
        delete grants[id]; store();
        return refuse('invalid_grant');
      }
      if (current) Object.assign(g, { prev: k, prevUntil: Date.now() + RETRY_MS });
      return res.json(issue(id));
    }
    return refuse('unsupported_grant_type');
  }));

  // Claude registers itself before the first sign-in. Nothing is stored: there is one client.
  r.post('/api/connector/register', express.json({ limit: '20kb' }), (req, res) => {
    const uris = (req.body && req.body.redirect_uris) || [];
    if (!Array.isArray(uris) || !uris.length || !uris.every((u) => REDIRECTS.includes(u))) {
      return res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'Only Claude can connect here.' });
    }
    return res.status(201).json({
      client_id: CLIENT_ID, client_name: 'Claude', redirect_uris: uris, token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: SCOPE,
    });
  });

  r.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => res.json({
    resource, authorization_servers: [publicUrl], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: name,
  }));
  r.get('/.well-known/oauth-authorization-server', (req, res) => res.json({
    issuer: publicUrl,
    authorization_endpoint: `${publicUrl}/api/connector/authorize`,
    token_endpoint: `${publicUrl}/api/connector/token`,
    registration_endpoint: `${publicUrl}/api/connector/register`,
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE], authorization_response_iss_parameter_supported: true,
  }));

  const required = asyncHandler(async (req, res, next) => {
    const m = /^Bearer (.+)$/i.exec(req.headers.authorization || '');
    const a = m && access.get(hash(m[1]));
    const g = a && a.exp > Date.now() && grants[a.grant];
    if (!g || !(await adminOf(g.user, g.stamp))) {
      return res.status(401)
        .set('WWW-Authenticate', `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"${m ? ', error="invalid_token"' : ''}`)
        .json({ error: 'Sign in first' });
    }
    req.userId = g.user;
    return next();
  });

  return { routes: r, required };
};
