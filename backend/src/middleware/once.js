const { pool } = require('../db/pool');
const { asyncHandler, httpError } = require('./error');

/* Wrap a create handler so repeating a request with the same X-Request-Key
   returns the original response (with X-Replayed: 1) instead of creating twice.
   Requests without a key behave as before. A key whose first request never
   finished (server restarted mid-way) can be claimed again after 2 minutes. */
const once = (handler) => asyncHandler(async (req, res) => {
  const key = req.get('X-Request-Key');
  if (!key) return handler(req, res);
  if (!/^[\w:-]{8,120}$/.test(key)) throw httpError(400, 'Invalid request key');
  const id = [req.user.id, key];

  const claim = await pool.query(
    `INSERT INTO request_keys (user_id, key) VALUES ($1, $2)
     ON CONFLICT (user_id, key) DO UPDATE SET created_at = now()
       WHERE request_keys.response IS NULL AND request_keys.created_at < now() - interval '2 minutes'
     RETURNING key`,
    id
  );
  if (!claim.rowCount) {
    const { rows } = await pool.query('SELECT response FROM request_keys WHERE user_id = $1 AND key = $2', id);
    if (rows[0] && rows[0].response) {
      res.set('X-Replayed', '1');
      return res.status(201).json(rows[0].response);
    }
    throw httpError(409, 'Still saving, please wait a moment');
  }

  // Hold the response until it is stored, so a lost reply can always be replayed.
  const send = res.json.bind(res);
  let body;
  res.json = (b) => { body = b; return res; };
  try {
    await handler(req, res);
  } catch (e) {
    await pool.query('DELETE FROM request_keys WHERE user_id = $1 AND key = $2', id);
    throw e;
  } finally {
    res.json = send;
  }
  await pool.query('UPDATE request_keys SET response = $3 WHERE user_id = $1 AND key = $2', [...id, JSON.stringify(body)]);
  return send(body);
});

// Keys are only needed while a phone may still retry (drafts included).
const cleanRequestKeys = () => pool.query("DELETE FROM request_keys WHERE created_at < now() - interval '60 days'");

module.exports = { once, cleanRequestKeys };
