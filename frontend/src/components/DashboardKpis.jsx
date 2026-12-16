import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { fmtN, plural } from '../lib/format';
import Icon from './Icon';

/* Dashboard figures, last 3 calendar months.
   Inline and final inspections are shown side by side, never mixed: an inline
   fail is usually followed by a final inspection of the same goods, so a
   combined rate would count those pieces twice. */
const TYPES = [
  { key: 'inline', label: 'Inline', color: 'var(--type-inline)' },
  { key: 'final', label: 'Final', color: 'var(--type-final)' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pct = (n, base) => (base ? (n / base) * 100 : 0);
const fmtPct = (n, base) => (base ? `${pct(n, base).toFixed(2)}%` : '—');
const totalDef = (m) => m.major_pcs + m.minor_pcs + m.other_pcs;
const monthName = (ym) => MONTHS[parseInt(ym.slice(5), 10) - 1];
const Key = ({ type }) => <i className="key" style={{ background: type.color }} />;
const Legend = () => <div className="legend">{TYPES.map((t) => <span key={t.key}><Key type={t} />{t.label}</span>)}</div>;
const openFails = (d) => d.suppliers.reduce((s, x) => s + x.fails, 0);

function Figures({ data }) {
  const [inl, fin] = [data.inline, data.final];
  return (
    <div className="figures">
      {TYPES.map((t) => (
        <div key={t.key}><span><Key type={t} />{t.label} defect rate</span>
          <b>{fmtPct(data[t.key].tiles.defects, data[t.key].tiles.pcs)}</b>
          {fmtN(data[t.key].tiles.defects)} of {fmtN(data[t.key].tiles.pcs)} pcs
        </div>
      ))}
      <div>Inspections<b>{inl.tiles.inspections + fin.tiles.inspections}</b>{inl.tiles.inspections} inline, {fin.tiles.inspections} final</div>
      <div>Open fails<b>{openFails(inl) + openFails(fin)}</b>{openFails(inl)} inline, {openFails(fin)} final</div>
    </div>
  );
}

function Trend({ data }) {
  const [tip, setTip] = useState(null);
  const months = data.final.months.map((m, i) => ({ month: m.month, inline: data.inline.months[i] || m, final: m }));
  const rate = (d) => pct(totalDef(d), d.pcs);
  const max = Math.max(...months.flatMap((m) => TYPES.map((t) => rate(m[t.key]))), 0.5);
  const show = (e, m, t) => {
    const host = e.currentTarget.closest('.chart').getBoundingClientRect();
    const r = e.currentTarget.getBoundingClientRect();
    const half = Math.min(130, host.width / 2);
    setTip({ x: Math.min(Math.max(r.left - host.left + r.width / 2, half), host.width - half), y: r.top - host.top + 40, m, t });
  };
  const d = tip && tip.m[tip.t.key];
  return (
    <section className="tile">
      <h3>Defect rate by month</h3>
      <Legend />
      <div className="chart">
        <div className="bars">
          {months.map((m) => (
            <div className="month" key={m.month}>
              {TYPES.map((t) => {
                const x = m[t.key];
                return (
                  <button type="button" className="bar" key={t.key} aria-label={`${t.label}, ${m.month}: ${fmtPct(totalDef(x), x.pcs)}`}
                    onMouseEnter={(e) => show(e, m, t)} onMouseLeave={() => setTip(null)}
                    onFocus={(e) => show(e, m, t)} onBlur={() => setTip(null)}>
                    {fmtPct(totalDef(x), x.pcs)}
                    <i style={{ height: x.pcs ? Math.max(Math.round((rate(x) / max) * 164), 2) : 0, background: t.color }} />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="months">{months.map((m) => <span key={m.month}>{monthName(m.month)}</span>)}</div>
        {tip && (
          <div className="tip" style={{ left: tip.x, top: tip.y }}>
            <strong>{tip.t.label}, {monthName(tip.m.month)}</strong><br />
            {fmtN(totalDef(d))} defects in {fmtN(d.pcs)} pcs, {plural(d.inspections, 'inspection')}<br />
            Major {fmtPct(d.major_pcs, d.pcs)}, minor {fmtPct(d.minor_pcs, d.pcs)}{d.other_pcs > 0 && `, other ${fmtPct(d.other_pcs, d.pcs)}`}
          </div>
        )}
      </div>
      <details>
        <summary><Icon name="go" size={16} />Show as table</summary>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Month</th>{TYPES.map((t) => <th className="n" key={t.key}>{t.label}</th>)}</tr></thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month}><td>{m.month}</td>
                  {TYPES.map((t) => <td className="n" key={t.key}>{fmtPct(totalDef(m[t.key]), m[t.key].pcs)}<span className="sub">{fmtN(m[t.key].pcs)} pcs</span></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// One bar per defect, split inline and final; the numbers stand next to it.
function TopDefects({ defects }) {
  const max = Math.max(...defects.map((d) => d.inline_pcs + d.final_pcs), 1);
  return (
    <section className="tile">
      <h3>Top defects, pieces found</h3>
      {defects.length === 0 ? <p className="muted">No defects logged in the last 3 months.</p> : <Legend />}
      {defects.map((d) => (
        <div className="top-defect" key={d.key}>
          <div className="row between">
            <span>{d.name_zh || d.name_en}{d.name_zh && d.name_en ? <span className="sub"> {d.name_en}</span> : null}</span>
            <span className="sub row nowrap"><i className={`sev ${d.classification}`} />{{ major: 'Major', minor: 'Minor' }[d.classification] || 'Other'}</span>
          </div>
          <div className="row" style={{ marginTop: 4 }}>
            <div className="split">
              {TYPES.filter((t) => d[`${t.key}_pcs`] > 0).map((t) => (
                <i key={t.key} style={{ width: `${(d[`${t.key}_pcs`] / max) * 100}%`, background: t.color }} />
              ))}
            </div>
            <span className="val" aria-label={`Inline ${d.inline_pcs}, final ${d.final_pcs}`}>{d.inline_pcs} / {d.final_pcs}</span>
          </div>
        </div>
      ))}
    </section>
  );
}

function Factories({ data }) {
  const byId = {};
  for (const t of TYPES) {
    for (const s of data[t.key].suppliers) {
      byId[s.id] = byId[s.id] || { id: s.id, name: s.name };
      byId[s.id][t.key] = s;
    }
  }
  const pcsOf = (s) => TYPES.reduce((n, t) => n + (s[t.key] ? s[t.key].pcs : 0), 0);
  const list = Object.values(byId).sort((a, b) => pcsOf(b) - pcsOf(a));
  return (
    <section className="tile flush">
      <div className="tile-head"><h3>Defect rate by factory</h3></div>
      {list.length === 0 ? <p className="muted" style={{ padding: '0 16px 16px', margin: 0 }}>No inspections in the last 3 months.</p> : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Factory</th>{TYPES.map((t) => <th className="n" key={t.key}>{t.label}</th>)}</tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id}><td>{s.name}</td>
                  {TYPES.map((t) => {
                    const d = s[t.key];
                    return (
                      <td className="n" key={t.key}>{d ? fmtPct(d.defect_pcs, d.pcs) : '—'}
                        {d && <span className="sub">{fmtN(d.pcs)} pcs{d.fails > 0 && <><br />{plural(d.fails, 'open fail')}</>}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function DashboardKpis() {
  const [data, setData] = useState(null);
  useEffect(() => { api.get('/kpis').then(setData).catch(() => {}); }, []);
  if (!data || !data.inline || !data.final) return null;
  return (
    <>
      <h2>Last 3 months</h2>
      <Figures data={data} />
      <div className="cols">
        <div><Trend data={data} /><Factories data={data} /></div>
        <TopDefects defects={data.top_defects || []} />
      </div>
      <p className="help">Inline is checked during production, final before shipping. An open fail has no later pass for the same PO.</p>
    </>
  );
}
