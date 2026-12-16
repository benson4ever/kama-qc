import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';
import { fmtRange, fmtDate, fmtN, plural } from '../lib/format';
import PhotoGallery from '../components/PhotoGallery';
import ReportHead, { Facts } from '../components/ReportHead';
import Status, { TypeTag } from '../components/Status';

function Issue({ issue }) {
  const zh = issue.defect_id && issue.defect_name_zh;
  const en = issue.defect_id ? issue.defect_name_en : issue.custom_description;
  return (
    <div className="product">
      <div className="row between" style={{ alignItems: 'flex-start', marginBottom: 8 }}>
        <span className="grow"><strong>{zh || en}</strong>{zh && en ? <span className="sub"> {en}</span> : null}</span>
        <strong className="nowrap">{issue.pcs_found} pcs</strong>
      </div>
      <PhotoGallery photos={issue.photos} />
    </div>
  );
}

const sideLabel = (p) =>
  p.caption || (p.kind === 'product_front' ? 'Front' : p.kind === 'product_back' ? 'Back' : '');

export default function InspectionDetail() {
  const { id } = useParams();
  const [i, setI] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => { api.get(`/inspections/${id}`).then(setI).catch((e) => setErr(e.message)); }, [id]);

  if (!i) return err ? <div className="error" role="alert">{err}</div> : <p className="muted">Loading…</p>;
  const majors = i.issues.filter((x) => x.defect_classification === 'major');
  const minors = i.issues.filter((x) => x.defect_classification === 'minor');
  const customs = i.issues.filter((x) => !x.defect_classification);

  const sumPcs = (arr) => arr.reduce((n, x) => n + (x.pcs_found || 0), 0);
  const pct = (n) => (i.total_inspected ? `${((n / i.total_inspected) * 100).toFixed(2)}%` : '—');
  const inspectedPct = i.total_order_qty && i.total_inspected != null
    ? ((i.total_inspected / i.total_order_qty) * 100).toFixed(1)
    : null;

  const products = i.products || [];
  const photosByProduct = {};
  const looseProductPhotos = [];
  const packagingPhotos = [];
  const measurementPhotos = [];
  for (const p of i.photos || []) {
    if (p.kind === 'packaging') { packagingPhotos.push(p); continue; }
    if (p.kind === 'measurement') { measurementPhotos.push(p); continue; }
    const labeled = { ...p, caption: sideLabel(p) };
    if (p.product_id) (photosByProduct[p.product_id] ||= []).push(labeled);
    else looseProductPhotos.push(labeled);
  }
  const hasProducts = products.length > 0 || looseProductPhotos.length > 0;

  const groups = [['major', 'Major 主要', majors], ['minor', 'Minor 次要', minors], ['other', 'Other issues', customs]].filter(([, , list]) => list.length);

  return (
    <div>
      <ReportHead path="/inspections" entry={i} back="Inspections" onError={setErr} />
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row between wrap" style={{ gap: 12, marginBottom: 4 }}>
        <div className="row wrap"><h1>{i.po_number || 'No PO'}</h1><TypeTag type={i.type} /></div>
        <strong style={{ fontSize: 18 }}><Status result={i.result} type={i.type} /></strong>
      </div>
      <p className="muted" style={{ margin: '0 0 20px' }}>{i.supplier_name}{i.supplier_name_zh ? ` ${i.supplier_name_zh}` : ''}</p>

      <div className="figures">
        <div>Defect rate<b>{pct(sumPcs(i.issues))}</b>{plural(sumPcs(i.issues), 'piece')} with defects</div>
        <div>Major<b>{pct(sumPcs(majors))}</b>{sumPcs(majors)} pcs</div>
        <div>Minor<b>{pct(sumPcs(minors))}</b>{sumPcs(minors)} pcs</div>
        <div>Inspected<b>{i.total_inspected != null ? fmtN(i.total_inspected) : '—'}</b>
          {i.total_order_qty != null ? `of ${fmtN(i.total_order_qty)} ordered` : 'Order quantity not filled in'}{inspectedPct != null ? ` (${inspectedPct}%)` : ''}</div>
      </div>

      <section className="tile">
        <Facts rows={[
          ['Inspection date', fmtRange(i.date_from, i.date_to)],
          ['Recorded', `${fmtDate(i.created_at)}${i.created_by_name ? ` by ${i.created_by_name}` : ''}`],
          ['Comment', i.comment],
        ]} />
      </section>

      <section className="tile">
        <h2>Defects ({i.issues.length})</h2>
        {i.issues.length === 0 && <p className="muted" style={{ margin: 0 }}>No defects logged.</p>}
        {groups.map(([cls, title, list]) => (
          <div key={cls}><div className="group"><i className={`sev ${cls}`} />{title}</div>{list.map((x) => <Issue key={x.id} issue={x} />)}</div>
        ))}
      </section>

      {hasProducts && (
        <section className="tile">
          <h2>Products ({products.length || 1})</h2>
          {products.map((p, idx) => (
            <div className="product" key={p.id}>
              <div className="row between" style={{ marginBottom: 8 }}>
                <strong className="grow">{p.product_ref || `Product ${idx + 1}`}</strong>
                <span className="sub nowrap">{plural((photosByProduct[p.id] || []).length, 'photo')}</span>
              </div>
              <PhotoGallery photos={photosByProduct[p.id] || []} />
            </div>
          ))}
          {looseProductPhotos.length > 0 && <div className="product"><PhotoGallery photos={looseProductPhotos} /></div>}
        </section>
      )}
      {measurementPhotos.length > 0 && <section className="tile"><h2>Measurements ({measurementPhotos.length})</h2><PhotoGallery photos={measurementPhotos} /></section>}
      {packagingPhotos.length > 0 && <section className="tile"><h2>Packaging ({packagingPhotos.length})</h2><PhotoGallery photos={packagingPhotos} /></section>}
    </div>
  );
}
