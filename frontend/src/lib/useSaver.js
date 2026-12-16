import { useCallback, useRef, useState } from 'react';
import { api } from '../api/client';

/* Everything a form needs to save over a weak connection:
   - each step is retried, and "create" steps carry a key so the server never
     creates the same thing twice, even when its reply was lost;
   - progress counts photos, and the screen is kept awake meanwhile. */
export function useSaver() {
  const [progress, setProgress] = useState(null); // null | { done, total, retrying }
  const running = useRef(false);

  const run = useCallback(async (total, steps) => {
    if (running.current) return;
    running.current = true;
    setProgress({ done: 0, total, retrying: false });
    const release = keepAwake();
    const onRetry = (retrying) => setProgress((p) => p && { ...p, retrying });
    const opt = { retry: true, onRetry };
    const net = {
      create: (path, body, key) => api.post(path, body, { ...opt, key }),
      patch: (path, body) => api.patch(path, body, opt),
      // already gone is fine: an earlier try may have removed it
      del: (path) => api.del(path, opt).catch((e) => { if (e.status !== 404) throw e; }),
      async photo(url, photo, fields = {}) {
        const fd = new FormData();
        for (const [k, v] of Object.entries({ ...fields, caption: photo.caption || '' })) if (v != null) fd.append(k, v);
        fd.append('photo', photo.blob, 'photo.jpg');
        const saved = await api.upload(url, fd, { ...opt, key: `photo:${url.split('/')[2]}:${photo.key}` });
        setProgress((p) => p && { ...p, done: p.done + 1 });
        return { id: saved.id, file_path: saved.file_path, savedCaption: saved.caption || '' };
      },
      // upload new photos and store changed captions; onSaved(photo, patch) records each one
      async photos(url, list, fields, onSaved) {
        for (const ph of list) {
          let cur = ph;
          if (!ph.id && ph.blob) {
            const patch = await net.photo(url, ph, fields);
            onSaved(ph, patch);
            cur = { ...ph, ...patch };
          }
          if (cur.id && cur.savedCaption !== undefined && (cur.caption || '') !== cur.savedCaption) {
            await net.patch(`${url}/${cur.id}`, { caption: cur.caption || '' });
            onSaved(ph, { savedCaption: cur.caption || '' });
          }
        }
      },
    };
    try {
      return await steps(net);
    } finally {
      release();
      running.current = false;
      setProgress(null);
    }
  }, []);

  return { progress, run };
}

// photo as loaded from the server, remembering its caption so edits are noticed
export const savedPhoto = (p) => ({ id: p.id, file_path: p.file_path, caption: p.caption || '', savedCaption: p.caption || '' });
export const isNewPhoto = (p) => !p.id && !!p.blob;
export const markPhoto = (list, photo, patch) =>
  list.map((x) => ((photo.key ? x.key === photo.key : x.id === photo.id) ? { ...x, ...patch } : x));
// forget server ids, so a photo still held on the phone can be uploaded again
export const unsavePhotos = (list) => list.filter((p) => p.blob).map(({ id, file_path, savedCaption, ...p }) => p);

function keepAwake() {
  let lock = null; let over = false;
  const get = async () => {
    if (over || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    try {
      const l = await navigator.wakeLock.request('screen');
      if (over) l.release(); else lock = l;
    } catch { /* not allowed, e.g. low battery: saving still works */ }
  };
  get();
  document.addEventListener('visibilitychange', get); // the phone drops the lock when you switch apps
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', get);
    if (lock) lock.release().catch(() => {});
  };
}
