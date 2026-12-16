import { Link, useNavigate } from 'react-router-dom';
import { fmtDate, fmtRange, plural } from '../lib/format';
import Icon from './Icon';
import Status, { TypeTag } from './Status';

/* Inspections and PP samples in lists: rows on a phone, a table on a computer.
   The PO number comes first, the result is always in the same place. */
const inspDate = (i) => fmtRange(i.date_from, i.date_to) || fmtDate(i.created_at);
const defects = (i) => (i.issue_count == null ? null : i.issue_count > 0 ? plural(i.issue_count, 'defect') : 'No defects');
const join = (...parts) => parts.filter(Boolean).map((p, i) => <span key={p}>{i > 0 && ' · '}<span className="nowrap">{p}</span></span>);

export function InspectionItem({ i, note }) {
  return (
    <Link className="item" to={`/inspections/${i.id}`}>
      <span className="main">
        <span className="po">{i.po_number || 'No PO'}<TypeTag type={i.type} /></span>
        <span className="sub">{i.supplier_name}</span>
        <span className="sub">{join(inspDate(i), defects(i), i.created_by_name)}</span>
        {note}
      </span>
      <Status result={i.result || 'fail'} type={i.type} /><span className="go"><Icon name="go" size={18} /></span>
    </Link>
  );
}

export function SampleItem({ s, tag, note }) {
  return (
    <Link className="item" to={`/pp-samples/${s.id}`}>
      <span className="main">
        <span className="po">{s.po_number || 'No PO'}{tag && <span className="tag">PP sample</span>}</span>
        {s.style_id && <span className="sub">Style {s.style_id}</span>}
        <span className="sub">{s.supplier_name}</span>
        <span className="sub">{join(fmtDate(s.created_at), s.photo_count > 0 && plural(s.photo_count, 'photo'), s.created_by_name)}</span>
        {note}
      </span>
      <Status result={s.result || 'not_approved'} /><span className="go"><Icon name="go" size={18} /></span>
    </Link>
  );
}

const open = (navigate, url) => (e) => { if (!e.target.closest('a')) navigate(url); };

export function InspectionEntries({ items, full }) {
  const navigate = useNavigate();
  return (
    <>
      <div className="show-mobile">{items.map((i) => <InspectionItem key={i.id} i={i} />)}</div>
      <div className="hide-mobile table-wrap">
        <table className="data">
          <thead><tr><th>PO</th><th>Type</th><th>Factory</th><th>Date</th>{full && <><th>Inspector</th><th className="n">Defects</th></>}<th>Result</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr className="clickable" key={i.id} onClick={open(navigate, `/inspections/${i.id}`)}>
                <td><Link to={`/inspections/${i.id}`}>{i.po_number || 'No PO'}</Link></td><td><TypeTag type={i.type} /></td><td>{i.supplier_name}</td>
                <td className="nowrap">{inspDate(i)}</td>{full && <><td className="nowrap">{i.created_by_name}</td><td className="n">{i.issue_count}</td></>}
                <td><Status result={i.result} type={i.type} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SampleEntries({ items, full }) {
  const navigate = useNavigate();
  return (
    <>
      <div className="show-mobile">{items.map((s) => <SampleItem key={s.id} s={s} />)}</div>
      <div className="hide-mobile table-wrap">
        <table className="data">
          <thead><tr><th>PO</th><th>Style</th><th>Factory</th><th>Date</th>{full && <><th>Inspector</th><th className="n">Photos</th></>}<th>Result</th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr className="clickable" key={s.id} onClick={open(navigate, `/pp-samples/${s.id}`)}>
                <td><Link to={`/pp-samples/${s.id}`}>{s.po_number || 'No PO'}</Link></td><td>{s.style_id}</td><td>{s.supplier_name}</td>
                <td className="nowrap">{fmtDate(s.created_at)}</td>{full && <><td className="nowrap">{s.created_by_name}</td><td className="n">{s.photo_count}</td></>}
                <td><Status result={s.result} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
