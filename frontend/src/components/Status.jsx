import { resultLabel } from '../lib/format';

/* A result is always shown with its own shape, never by colour alone:
   circle = pass, octagon = fail, triangle = fail during production (inline). */
export function StatusIcon({ result, type, size = 20 }) {
  const svg = { width: size, height: size, viewBox: '0 0 20 20', 'aria-hidden': true };
  if (result === 'pass' || result === 'approved') {
    return <svg {...svg}><circle cx="10" cy="10" r="9" fill="var(--pass)" /><path d="m5.8 10.3 2.8 2.8 5.6-5.8" fill="none" stroke="#fff" strokeWidth="1.8" /></svg>;
  }
  if (type === 'inline') {
    return <svg {...svg}><path d="M10 1 19.5 18.5H.5Z" fill="var(--warn)" /><path d="M10 7v6m0 2v1.6" stroke="#161616" strokeWidth="1.8" /></svg>;
  }
  return <svg {...svg}><path d="M6.2 1h7.6L19 6.2v7.6L13.8 19H6.2L1 13.8V6.2Z" fill="var(--fail)" /><path d="m6.5 6.5 7 7m0-7-7 7" stroke="#fff" strokeWidth="1.8" /></svg>;
}

export default function Status({ result, type }) {
  return (
    <span className={`status${result === 'not_approved' ? ' wide' : ''}`}>
      <StatusIcon result={result} type={type} />{resultLabel(result)}
    </span>
  );
}

export function TypeTag({ type }) {
  return <span className={`tag ${type}`}>{type === 'final' ? 'Final' : 'Inline'}</span>;
}
