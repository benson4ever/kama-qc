const { httpError } = require('./error');

/* Slow down password guessing: after too many failed logins from one address,
   for one email or in total, refuse further tries for a while. The total is
   generous because a whole factory can share one address. Kept in memory. */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_EMAIL = 10;
const MAX_PER_ADDRESS = 60;
const fails = new Map(); // key -> { count, resetAt }

const read = (key) => {
  const f = fails.get(key);
  if (f && f.resetAt <= Date.now()) { fails.delete(key); return null; }
  return f;
};
const keysFor = (req) => {
  const email = String((req.body && req.body.email) || '').toLowerCase().trim().slice(0, 200);
  return { one: `${req.ip}|${email}`, all: `${req.ip}|` };
};

function check(req) {
  const { one, all } = keysFor(req);
  const blocked = [[read(one), MAX_PER_EMAIL], [read(all), MAX_PER_ADDRESS]].find(([f, max]) => f && f.count >= max);
  if (blocked) {
    const min = Math.max(1, Math.ceil((blocked[0].resetAt - Date.now()) / 60000));
    throw httpError(429, `Too many failed logins. Try again in ${min} min. 登录失败次数过多，请 ${min} 分钟后再试。`);
  }
}
function failed(req) {
  const { one, all } = keysFor(req);
  for (const key of new Set([one, all])) {
    const f = read(key);
    if (f) f.count += 1;
    else fails.set(key, { count: 1, resetAt: Date.now() + WINDOW_MS });
  }
  if (fails.size > 5000) for (const key of fails.keys()) read(key);
}
function succeeded(req) { fails.delete(keysFor(req).one); }

module.exports = { check, failed, succeeded };
