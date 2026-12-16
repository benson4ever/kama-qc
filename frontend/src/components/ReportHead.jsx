import { useState } from 'react';
import { Link } from 'react-router-dom';
import { downloadFile } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import Icon from './Icon';

// Back, PDF and Edit above a report. path: '/inspections' or '/pp-samples'
export default function ReportHead({ path, entry, back, onError }) {
  const { user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const canEdit = user && (user.role === 'admin' || user.id === entry.created_by);

  async function exportPdf() {
    setExporting(true); onError('');
    try { await downloadFile(`${path}/${entry.id}/pdf`); }
    catch (e) { onError(e.message); }
    finally { setExporting(false); }
  }
  return (
    <div className="page-head">
      <Link className="btn ghost flush-left" to={path}><Icon name="back" size={18} />{back}</Link>
      <div className="actions">
        <button type="button" className="btn" onClick={exportPdf} disabled={exporting}>{exporting ? 'Exporting…' : 'Export PDF'}<Icon name="pdf" /></button>
        {canEdit && <Link className="btn" to={`${path}/${entry.id}/edit`}>Edit<Icon name="edit" /></Link>}
      </div>
    </div>
  );
}

export function Facts({ rows }) {
  return <dl className="facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="pre">{value || '—'}</dd></div>)}</dl>;
}
