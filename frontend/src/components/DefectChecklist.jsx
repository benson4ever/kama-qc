import { useEffect, useMemo, useRef, useState } from 'react';
import PhotoUploader from './PhotoUploader';
import Icon from './Icon';

const severity = (c) => ({ major: 'Major', minor: 'Minor' }[c] || 'Other');

function Pieces({ value, onChange }) {
  const n = parseInt(value, 10) || 0;
  return (
    <div className="num">
      <button type="button" onClick={() => onChange(String(Math.max(0, n - 1)))} aria-label="One less">−</button>
      <input type="number" min="0" inputMode="numeric" placeholder="0" aria-label="Pieces found"
        value={value} onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.target.select()} />
      <button type="button" onClick={() => onChange(String(n + 1))} aria-label="One more">+</button>
    </div>
  );
}

// Props:
//   defects: active catalogue [{id, code, name_en, name_zh, classification}]
//   selected: { [defectId]: { pcs_found, photos: [], info? } }; info = the defect's
//     names and severity as saved, for defects no longer in the catalogue
//   onToggle(defect), onChangePcs(defectId, val), onPhotos(defectId, photos)
//   customs: [{ key, custom_description, pcs_found, photos: [] }]
//   onAddCustom() returns the new key, onChangeCustom(key, patch), onRemoveCustom(key)
export default function DefectChecklist({
  defects, selected, onToggle, onChangePcs, onPhotos,
  customs, onAddCustom, onChangeCustom, onRemoveCustom,
}) {
  const [q, setQ] = useState('');
  const jump = useRef(null); // a defect just added moves to the top: follow it there

  useEffect(() => {
    if (!jump.current) return;
    const el = document.getElementById(jump.current);
    if (el) { jump.current = null; el.scrollIntoView({ block: 'start' }); }
  });

  const found = useMemo(() => {
    const byId = new Map(defects.map((d) => [d.id, d]));
    return Object.keys(selected).map((id) => byId.get(id) || (selected[id].info && { id, ...selected[id].info })).filter(Boolean);
  }, [defects, selected]);

  const groups = useMemo(() => {
    const query = q.trim().toLowerCase();
    const match = (d) =>
      !query ||
      (d.name_en && d.name_en.toLowerCase().includes(query)) ||
      (d.name_zh && d.name_zh.includes(q.trim())) ||
      (d.code && d.code.toLowerCase().includes(query));
    const build = (cls) => defects.filter((d) => d.classification === cls && !selected[d.id] && match(d));
    return { major: build('major'), minor: build('minor') };
  }, [defects, selected, q]);

  function toggle(d) {
    const cur = selected[d.id];
    if (cur && cur.photos.length && !window.confirm('Remove this defect and its photos? 删除此疵点及其照片？')) return;
    if (!cur) { jump.current = `defect-${d.id}`; setQ(''); }
    onToggle(d);
  }

  const row = (d) => {
    const sel = selected[d.id];
    return (
      <div className="defect" key={d.id} id={sel ? `defect-${d.id}` : undefined}>
        <label className="head">
          <input type="checkbox" checked={!!sel} onChange={() => toggle(d)} />
          <span className="grow">{d.name_zh || d.name_en}{d.name_zh && d.name_en ? <span className="en">{d.name_en}</span> : null}</span>
          {sel && <span className="sub">{severity(d.classification)}</span>}
        </label>
        {sel && (
          <div className="more">
            <span className="label">Pieces found</span>
            <Pieces value={sel.pcs_found} onChange={(v) => onChangePcs(d.id, v)} />
            <span className="label">Photos</span>
            <PhotoUploader photos={sel.photos} onChange={(p) => onPhotos(d.id, p)} />
          </div>
        )}
      </div>
    );
  };

  const customRow = (c) => (
    <div className="defect" key={c.key} id={`defect-${c.key}`}>
      <div className="head" style={{ cursor: 'default' }}>
        <strong className="grow">Other issue</strong>
        <button type="button" className="btn ghost danger small" onClick={() => onRemoveCustom(c.key)}>Remove</button>
      </div>
      <div className="more" style={{ paddingLeft: 0 }}>
        <label className="field"><span>Description</span>
          <input placeholder="Describe the issue" value={c.custom_description}
            onChange={(e) => onChangeCustom(c.key, { custom_description: e.target.value })} />
        </label>
        <label className="field"><span>Severity</span>
          <select required value={c.classification || ''} onChange={(e) => onChangeCustom(c.key, { classification: e.target.value })}>
            <option value="" disabled>Select severity 选择严重程度…</option>
            <option value="major">Major 主要</option>
            <option value="minor">Minor 次要</option>
          </select>
        </label>
        <span className="label">Pieces found</span>
        <Pieces value={c.pcs_found} onChange={(v) => onChangeCustom(c.key, { pcs_found: v })} />
        <span className="label">Photos</span>
        <PhotoUploader photos={c.photos} onChange={(p) => onChangeCustom(c.key, { photos: p })} />
      </div>
    </div>
  );

  const group = (title, cls) => (groups[cls].length > 0 || q) && (
    <>
      <div className="group"><i className={`sev ${cls}`} />{title}</div>
      {groups[cls].length === 0 && <p className="sub">No matches</p>}
      {groups[cls].map(row)}
    </>
  );

  const total = found.length + customs.length;
  return (
    <>
      {total > 0 && <div className="group">Found ({total})</div>}
      {found.map(row)}
      {customs.map(customRow)}
      <div className="field" style={{ margin: '16px 0 12px' }}>
        <input type="search" placeholder="Search defects 搜索疵点" aria-label="Search defects" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <button type="button" className="btn" onClick={() => { jump.current = `defect-${onAddCustom()}`; }}>Add other issue<Icon name="plus" /></button>
      {group('Major 主要', 'major')}
      {group('Minor 次要', 'minor')}
    </>
  );
}
