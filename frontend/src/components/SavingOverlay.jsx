// Covers the form while it saves, so nothing can be edited and then lost.
export default function SavingOverlay({ progress }) {
  if (!progress) return null;
  const { done, total, retrying } = progress;
  return (
    <div className="saving-overlay" role="status" aria-live="polite">
      <div className="card">
        <strong>{total > 0 && done < total ? `Saving photo ${done + 1} of ${total}` : 'Saving…'}</strong>
        <div className="zh">{total > 0 && done < total ? `正在保存照片 ${done + 1}/${total}` : '正在保存…'}</div>
        {total > 0 && <progress max={total} value={done} />}
        <div className="muted">
          {retrying ? 'Weak connection, trying again… 网络不稳定，正在重试…' : 'Please keep the app open. 请不要关闭应用。'}
        </div>
      </div>
    </div>
  );
}
