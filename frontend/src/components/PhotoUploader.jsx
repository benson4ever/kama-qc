import { useEffect, useRef, useState } from 'react';
import { compressImage } from '../lib/imageCompress';
import { uid } from '../lib/uid';
import { usePhotoUrl } from '../lib/usePhotoUrl';
import Icon from './Icon';
import Lightbox from './Lightbox';

// How many photos are still being prepared anywhere in the open form; saving waits for them.
let preparing = 0;
export const photosPreparing = () => preparing > 0;
export const PREPARING_MESSAGE = 'Photos are still being prepared. Please wait a moment and save again. 照片还在处理中，请稍后再保存。';

function Thumb({ photo, onClick }) {
  const url = usePhotoUrl(photo, 'thumb');
  return (
    <button type="button" className="open" onClick={onClick} aria-label={`Open photo or edit caption${photo.caption ? `: ${photo.caption}` : ''}`}>
      <img src={url || ''} alt="" loading="lazy" decoding="async" />
    </button>
  );
}

// photos: array of { key?, id?, file_path?, blob?, caption }
// Tapping a photo opens it full size, where its caption can be edited.
export default function PhotoUploader({ photos = [], onChange }) {
  const [open, setOpen] = useState(null);
  const [left, setLeft] = useState(0);
  const [failed, setFailed] = useState([]);
  // Always work from the newest list: preparing takes seconds, and captions may be typed meanwhile.
  const latest = useRef(photos); latest.current = photos;
  const change = useRef(onChange); change.current = onChange;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  function commit(next) { latest.current = next; change.current(next); }

  async function addFiles(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setFailed([]);
    setLeft((n) => n + files.length);
    preparing += files.length;
    for (const f of files) {
      try {
        if (!mounted.current) continue; // its section was removed meanwhile
        const blob = await compressImage(f);
        if (mounted.current) commit([...latest.current, { key: uid(), blob, caption: '' }]);
      } catch {
        if (mounted.current) setFailed((l) => [...l, f.name || 'photo']);
      } finally {
        preparing -= 1;
        if (mounted.current) setLeft((n) => n - 1);
      }
    }
  }
  function update(idx, patch) {
    const next = latest.current.slice(); next[idx] = { ...next[idx], ...patch }; commit(next);
  }
  function remove(idx) {
    const next = latest.current.slice(); next.splice(idx, 1); commit(next);
  }
  return (
    <>
      <div className="photo-grid">
        <label className="add-photo">
          <Icon name="plus" />Add
          <input type="file" accept="image/*" multiple onChange={addFiles} aria-label="Add photos" />
        </label>
        {photos.map((p, i) => (
          <div className="photo-item" key={p.key || p.id}>
            <Thumb photo={p} onClick={() => setOpen(p)} />
            <button type="button" className="rm" onClick={() => remove(i)} aria-label="Remove photo"><Icon name="close" size={16} /></button>
            {p.caption ? <div className="cap-text">{p.caption}</div> : null}
          </div>
        ))}
      </div>
      {left > 0 && <div className="photo-note" role="status">Preparing {left} photo{left > 1 ? 's' : ''}… 正在处理 {left} 张照片…</div>}
      {failed.length > 0 && (
        <div className="error">
          {failed.length} photo{failed.length > 1 ? 's' : ''} could not be read and {failed.length > 1 ? 'were' : 'was'} not added: {failed.join(', ')}.
          {' '}有 {failed.length} 张照片无法读取，未添加。
        </div>
      )}
      <Lightbox photo={open} photos={photos} onClose={() => setOpen(null)} onCaption={(i, caption) => update(i, { caption })} />
    </>
  );
}
