import { openDB } from 'idb';

const DB_NAME = 'kama-qc';
const STORE = 'drafts';

const dbPromise = openDB(DB_NAME, 1, {
  upgrade(db) {
    if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
  },
});

/* A draft is one small record plus one record per photo ("<draft>:photo:<key>").
   Photos never change once added, so each is written once, not on every edit.
   Drafts from before this split have the photos inside the record; those still load. */
const photoPrefix = (key) => `${key}:photo:`;
const photoRange = (key) => IDBKeyRange.bound(photoPrefix(key), `${photoPrefix(key)}￿`);
const isPlain = (v) => v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

// Copy a draft value, letting `fn` replace photo objects (undefined = keep walking, DROP = leave it out).
const DROP = Symbol('drop');
function walk(v, fn) {
  if (Array.isArray(v)) return v.map((x) => walk(x, fn)).filter((x) => x !== DROP);
  if (!isPlain(v)) return v;
  const swapped = fn(v);
  if (swapped !== undefined) return swapped;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, fn)]));
}

// One operation at a time, so a late autosave can never land after a clear.
let queue = Promise.resolve();
function enqueue(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

export const getDraft = (key) => enqueue(async () => {
  const db = await dbPromise;
  const draft = await db.get(STORE, key);
  if (!draft) return draft;
  const [keys, blobs] = await Promise.all([db.getAllKeys(STORE, photoRange(key)), db.getAll(STORE, photoRange(key))]);
  const byKey = new Map(keys.map((k, i) => [k.slice(photoPrefix(key).length), blobs[i]]));
  return walk(draft, (o) => {
    if (!o.stored) return undefined;
    const { stored, ...photo } = o;
    const blob = byKey.get(photo.key);
    return blob ? { ...photo, blob } : DROP;
  });
});

export const setDraft = (key, value) => enqueue(async () => {
  const db = await dbPromise;
  const blobs = new Map();
  const slim = walk(value, (o) => {
    if (!(o.blob instanceof Blob) || !o.key) return undefined;
    const { blob, ...photo } = o;
    blobs.set(photoPrefix(key) + photo.key, blob);
    return { ...photo, stored: true };
  });
  const tx = db.transaction(STORE, 'readwrite');
  const have = new Set(await tx.store.getAllKeys(photoRange(key)));
  const writes = [tx.store.put(slim, key)];
  for (const [k, blob] of blobs) if (!have.has(k)) writes.push(tx.store.put(blob, k));
  for (const k of have) if (!blobs.has(k)) writes.push(tx.store.delete(k));
  await Promise.all([...writes, tx.done]);
});

export const clearDraft = (key) => enqueue(async () => {
  const tx = (await dbPromise).transaction(STORE, 'readwrite');
  await Promise.all([tx.store.delete(key), tx.store.delete(photoRange(key)), tx.done]);
});
