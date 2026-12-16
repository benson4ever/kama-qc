import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { fmtDate, fmtRange } from '../lib/format';
import DashboardKpis from '../components/DashboardKpis';
import Icon from '../components/Icon';
import { StatusIcon } from '../components/Status';
import { InspectionEntries, InspectionItem, SampleEntries, SampleItem } from '../components/Entries';

// What cleared a failed entry. Entries with several POs can be cleared by a pass on one of them: say which.
function passedNote(e) {
  const p = e.passed;
  if (!p) return null;
  const po = p.matched_po && p.matched_po.toUpperCase() !== (e.po_number || '').trim().toUpperCase() ? ` (${p.matched_po})` : '';
  return (
    <span className="sub">
      {e.kind === 'inspection' ? `Passed ${p.type}${po}, ${fmtRange(p.date_from, p.date_to) || fmtDate(p.created_at)}` : `Approved later${po}, ${fmtDate(p.created_at)}`}
    </span>
  );
}
const Entry = ({ e }) => (e.kind === 'inspection' ? <InspectionItem i={e} note={passedNote(e)} /> : <SampleItem s={e} tag note={passedNote(e)} />);

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => { api.get('/dashboard').then(setData).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="error" role="alert">{err}</div>;
  if (!data) return <p className="muted">Loading…</p>;
  const { latest_pp_samples, latest_inspections, recently_visited, failed_entries } = data;
  const failed = [...(failed_entries?.inspections || []).map((i) => ({ kind: 'inspection', ...i })),
                  ...(failed_entries?.pp_samples || []).map((s) => ({ kind: 'pp', ...s }))];
  const waiting = failed.filter((e) => !e.passed);
  const passed = failed.filter((e) => e.passed);

  return (
    <div>
      <div className="page-head"><h1>Dashboard</h1>
        <div className="actions">
          <Link className="btn" to="/pp-samples/new">New PP sample<Icon name="plus" /></Link>
          <Link className="btn primary" to="/inspections/new">New inspection<Icon name="plus" /></Link>
        </div>
      </div>

      <section className={`tile flush ${waiting.length ? 'alert' : ''}`}>
        {waiting.length > 0
          ? <><div className="tile-head"><h3>Waiting for reinspection ({waiting.length})</h3></div>{waiting.map((e) => <Entry key={e.id} e={e} />)}</>
          : <div className="tile-head"><span className="calm"><StatusIcon result="pass" />Nothing is waiting for reinspection</span></div>}
        {passed.length > 0 && (
          <details>
            <summary><Icon name="go" size={16} />Failed, passed later ({passed.length})</summary>
            {passed.map((e) => <Entry key={e.id} e={e} />)}
          </details>
        )}
      </section>

      <DashboardKpis />

      <h2>Latest activity</h2>
      <section className="tile flush">
        <div className="tile-head"><h3>Inspections</h3><Link to="/inspections">View all</Link></div>
        {latest_inspections.length === 0 ? <p className="muted" style={{ padding: '0 16px 16px', margin: 0 }}>No inspections yet.</p> : <InspectionEntries items={latest_inspections} />}
      </section>
      <section className="tile flush">
        <div className="tile-head"><h3>PP samples</h3><Link to="/pp-samples">View all</Link></div>
        {latest_pp_samples.length === 0 ? <p className="muted" style={{ padding: '0 16px 16px', margin: 0 }}>No PP samples yet.</p> : <SampleEntries items={latest_pp_samples} />}
      </section>
      {recently_visited.length > 0 && (
        <section className="tile flush">
          <div className="tile-head"><h3>Last visit per factory</h3></div>
          <table className="data"><tbody>
            {recently_visited.map((r) => <tr key={r.supplier_id}><td>{r.supplier_name}</td><td className="n">{fmtRange(r.date_from, r.date_to) || '—'}</td></tr>)}
          </tbody></table>
        </section>
      )}
    </div>
  );
}
