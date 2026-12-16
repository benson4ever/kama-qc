import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';
import { fmtDate } from '../lib/format';
import PhotoGallery from '../components/PhotoGallery';
import ReportHead, { Facts } from '../components/ReportHead';
import Status from '../components/Status';

export default function PPSampleDetail() {
  const { id } = useParams();
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => { api.get(`/pp-samples/${id}`).then(setS).catch((e) => setErr(e.message)); }, [id]);

  if (!s) return err ? <div className="error" role="alert">{err}</div> : <p className="muted">Loading…</p>;
  return (
    <div>
      <ReportHead path="/pp-samples" entry={s} back="PP samples" onError={setErr} />
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row between wrap" style={{ gap: 12, marginBottom: 4 }}>
        <div className="row wrap"><h1>{s.po_number || 'No PO'}</h1><span className="tag">PP sample</span></div>
        <strong style={{ fontSize: 18 }}><Status result={s.result} /></strong>
      </div>
      <p className="muted" style={{ margin: '0 0 20px' }}>{s.supplier_name}{s.supplier_name_zh ? ` ${s.supplier_name_zh}` : ''}</p>
      <section className="tile">
        <Facts rows={[
          ['Style ID', s.style_id],
          ['Style / 款式', s.fit],
          ['Comments / issues found', s.issues_text],
          ['Recorded', `${fmtDate(s.created_at)}${s.created_by_name ? ` by ${s.created_by_name}` : ''}`],
        ]} />
      </section>
      {s.photos && s.photos.length > 0 && <section className="tile"><h2>Photos ({s.photos.length})</h2><PhotoGallery photos={s.photos} /></section>}
    </div>
  );
}
