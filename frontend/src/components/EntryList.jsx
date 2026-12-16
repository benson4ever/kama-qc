import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { resultLabel } from '../lib/format';
import Icon from './Icon';

/* The list page for inspections and for PP samples: quick filters, search,
   factory. tabs: [[label, test]]; text(item): what search looks through. */
export default function EntryList({ title, path, newLabel, tabs, text, Entries }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState(0);
  const [q, setQ] = useState('');
  const [factory, setFactory] = useState('');

  useEffect(() => { api.get(path).then(setItems).catch((e) => setErr(e.message)); }, [path]);

  const factories = useMemo(() => {
    const m = new Map();
    (items || []).forEach((i) => m.set(i.supplier_id, i.supplier_name));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);

  const query = q.trim().toLowerCase();
  const shown = (items || []).filter((i) => tabs[tab][1](i) && (!factory || i.supplier_id === factory)
    && (!query || [i.supplier_name, i.supplier_name_zh, i.po_number, i.created_by_name, resultLabel(i.result), ...text(i)].filter(Boolean).join(' ').toLowerCase().includes(query)));
  const filtered = tab > 0 || query || factory;

  return (
    <div>
      <div className="page-head"><h1>{title}</h1>
        <div className="actions"><Link className="btn primary" to={`${path}/new`}>{newLabel}<Icon name="plus" /></Link></div>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="tabs" role="group" aria-label="Quick filters">
        {tabs.map(([label], i) => <button type="button" key={label} className={i === tab ? 'on' : ''} aria-pressed={i === tab} onClick={() => setTab(i)}>{label}</button>)}
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search PO…" aria-label="Search by PO, factory, inspector or result" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Factory" value={factory} onChange={(e) => setFactory(e.target.value)}>
          <option value="">All factories</option>
          {factories.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      {items && filtered && (
        <div className="result-count">{shown.length} of {items.length}
          <button type="button" className="btn ghost small" onClick={() => { setTab(0); setQ(''); setFactory(''); }}>Clear filters</button>
        </div>
      )}
      {!items && !err && <p className="muted">Loading…</p>}
      {items && shown.length === 0 && <div className="tile muted">{items.length ? 'Nothing matches these filters.' : 'Nothing here yet.'}</div>}
      {shown.length > 0 && <div className="tile flush"><Entries items={shown} full /></div>}
    </div>
  );
}
