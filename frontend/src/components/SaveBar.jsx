import Icon from './Icon';
import { StatusIcon } from './Status';

// Fixed at the bottom of a form: what will be saved, any problem, and Save.
export default function SaveBar({ summary, detail, err, onCloseErr, onSave, busy }) {
  return (
    <div className="savebar">
      {err && (
        <div className="error" role="alert">
          <StatusIcon result="fail" /><span>{err}</span>
          <button type="button" onClick={onCloseErr} aria-label="Close message"><Icon name="close" /></button>
        </div>
      )}
      <div className="inner">
        <div className="sum"><b>{summary}</b>{detail}</div>
        <button type="button" className="btn primary" onClick={onSave} disabled={busy}>{busy ? 'Saving…' : 'Save'}<Icon name="save" /></button>
      </div>
    </div>
  );
}
