/* One-off: generate missing thumbnails for every photo in the database, in
   whichever photo store is configured. Safe to re-run. Run inside the app container:
     docker exec qc_app node scripts/backfill-thumbs.js
*/
const { pool } = require('../src/db/pool');
const { store } = require('../src/services/blobStore');
const { makeThumb, thumbPathFor } = require('../src/services/photoStorage');

(async () => {
  const { rows } = await pool.query(
    `SELECT file_path FROM inspection_issue_photos
     UNION SELECT file_path FROM inspection_photos
     UNION SELECT file_path FROM pp_sample_photos`
  );
  let made = 0, skipped = 0, missing = 0, failed = 0;
  for (const { file_path: rel } of rows) {
    try {
      if (await store.read(thumbPathFor(rel))) { skipped++; continue; }
      const original = await store.read(rel);
      if (!original) { missing++; console.error('missing original:', rel); continue; }
      await makeThumb(rel, original);
      made++;
    } catch (e) {
      failed++;
      console.error('failed:', rel, e.message);
    }
  }
  console.log(`thumbnails: made ${made}, already had ${skipped}, original missing ${missing}, failed ${failed}`);
  await pool.end();
})();
