/* What Claude can ask. Everything goes through the app's own read queries, so the
   numbers are the ones the app shows. Only SELECTs: the database user has no other rights. */
const { pool } = require('../db/pool');
const { httpError } = require('../middleware/error');
const inspections = require('../controllers/inspectionsController');
const samples = require('../controllers/ppSamplesController');
const { failedEntries } = require('../controllers/dashboardController');

const read = (handler) => new Promise((resolve, reject) => { handler({}, { json: resolve }).catch(reject); });

// Calendar dates arrive as midnight on this server, moments as a time: show the Hong Kong date.
const day = (d) => (d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' }) : null);
const both = (en, zh) => [en, zh].filter(Boolean).join(' / ');
const pct = (n, of) => (of ? `${((n / of) * 100).toFixed(2)}%` : null);
const has = (q, ...fields) => !q || fields.some((f) => f && String(f).toLowerCase().includes(String(q).trim().toLowerCase()));

const text = (description) => ({ type: 'string', description });
const DATES = {
  from: { ...text('First date, YYYY-MM-DD'), pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  to: { ...text('Last date, YYYY-MM-DD'), pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
};
const FACTORY = { factory: text('Part of the factory name, English or Chinese') };
const LIMIT = { limit: { type: 'integer', minimum: 1, maximum: 200, description: 'How many to return, default 50' } };
const ID = { id: text('Report id, from a list') };
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

function checkDates({ from, to }) {
  for (const d of [from, to]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw httpError(400, 'Dates must look like 2026-12-31');
}
function checkId(id) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id || '')) throw httpError(400, 'Give the id of a report from a list');
}
const inPeriod = ({ from, to }, d) => (!from || d >= from) && (!to || d <= to);
function page(a, rows) {
  const n = Math.min(Math.max(parseInt(a.limit, 10) || 50, 1), 200);
  return { total: rows.length, shown: Math.min(n, rows.length), items: rows.slice(0, n) };
}
const groupBy = (rows, key) => {
  const m = new Map();
  for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m];
};

module.exports = function tools(publicUrl) {
  // All inspections, newest first, each with its defects. Dated by inspection date, else by the day it was recorded.
  async function allInspections() {
    const [rows, issues] = await Promise.all([
      read(inspections.list),
      pool.query(`SELECT ii.inspection_id, ii.pcs_found, COALESCE(d.name_en, ii.custom_description) AS name_en, d.name_zh,
                         COALESCE(d.classification, ii.classification, 'other') AS severity
                  FROM inspection_issues ii LEFT JOIN defects d ON d.id = ii.defect_id ORDER BY ii.pcs_found DESC`),
    ]);
    const of = new Map(groupBy(issues.rows, (x) => x.inspection_id));
    return rows
      .map((i) => ({ ...i, date: day(i.date_from || i.created_at), defects: (of.get(i.id) || []).map((x) => ({ defect: both(x.name_en, x.name_zh), severity: x.severity, pcs: x.pcs_found })) }))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }
  const brief = (i) => ({
    id: i.id, po: i.po_number, type: i.type, result: i.result, factory: both(i.supplier_name, i.supplier_name_zh),
    date: i.date, date_to: day(i.date_to), inspector: i.created_by_name, order_qty: i.total_order_qty, inspected: i.total_inspected,
    defective_pcs: i.with_issues, defect_rate: pct(i.with_issues, i.total_inspected), defects: i.defects, comment: i.comment || undefined,
    link: `${publicUrl}/inspections/${i.id}`,
  });
  const briefSample = (s) => ({
    id: s.id, po: s.po_number, style_id: s.style_id, style: s.fit, result: s.result, factory: both(s.supplier_name, s.supplier_name_zh),
    date: day(s.created_at), inspector: s.created_by_name, issues: s.issues_text || undefined, comment: s.comment || undefined,
    link: `${publicUrl}/pp-samples/${s.id}`,
  });
  const captions = (photos) => photos.map((p) => p.caption).filter(Boolean);

  function figures(rows) {
    const out = {};
    for (const type of ['inline', 'final']) {
      const r = rows.filter((i) => i.type === type);
      const inspected = r.reduce((n, i) => n + (i.total_inspected || 0), 0);
      const defective = r.reduce((n, i) => n + i.with_issues, 0);
      out[type] = { inspections: r.length, passed: r.filter((i) => i.result === 'pass').length, failed: r.filter((i) => i.result === 'fail').length, inspected_pcs: inspected, defective_pcs: defective, defect_rate: pct(defective, inspected) };
    }
    return out;
  }

  return [
    {
      name: 'qc_summary', title: 'QC summary',
      description: 'Figures for a period: inspections, pass/fail and defect rate for inline and final, per month, per factory, the most frequent defects, and PP sample results. Without dates it covers everything recorded.',
      inputSchema: schema({ ...DATES, ...FACTORY }),
      async run(a) {
        checkDates(a);
        const [insp, pp] = await Promise.all([allInspections(), read(samples.list)]);
        const rows = insp.filter((i) => inPeriod(a, i.date) && has(a.factory, i.supplier_name, i.supplier_name_zh));
        const pps = pp.filter((s) => inPeriod(a, day(s.created_at)) && has(a.factory, s.supplier_name, s.supplier_name_zh));
        const found = rows.flatMap((i) => i.defects.map((d) => ({ ...d, type: i.type })));
        const pcs = (list, type) => list.filter((d) => !type || d.type === type).reduce((n, d) => n + d.pcs, 0);
        return {
          period: { from: a.from || null, to: a.to || null }, inspections: figures(rows),
          per_month: groupBy(rows, (i) => i.date.slice(0, 7)).sort(([x], [y]) => (x < y ? -1 : 1)).map(([month, r]) => ({ month, ...figures(r) })),
          per_factory: groupBy(rows, (i) => both(i.supplier_name, i.supplier_name_zh)).map(([factory, r]) => ({ factory, ...figures(r) })),
          top_defects: groupBy(found, (d) => `${d.severity}|${d.defect}`)
            .map(([, l]) => ({ defect: l[0].defect, severity: l[0].severity, inline_pcs: pcs(l, 'inline'), final_pcs: pcs(l, 'final'), reports: l.length }))
            .sort((x, y) => y.inline_pcs + y.final_pcs - x.inline_pcs - x.final_pcs).slice(0, 20),
          pp_samples: { total: pps.length, approved: pps.filter((s) => s.result === 'approved').length, not_approved: pps.filter((s) => s.result === 'not_approved').length },
        };
      },
    },
    {
      name: 'qc_list_inspections', title: 'Find inspections',
      description: 'Inspections, newest first, with result, quantities, defect rate and defects found. Filter by PO, factory, type, result, defect, inspector or date.',
      inputSchema: schema({
        po: text('PO number or part of it'), ...FACTORY, type: { type: 'string', enum: ['inline', 'final'] }, result: { type: 'string', enum: ['pass', 'fail'] },
        defect: text('Part of a defect name, English or Chinese'), inspector: text('Part of the inspector name'), ...DATES, ...LIMIT,
      }),
      async run(a) {
        checkDates(a);
        const rows = (await allInspections()).filter((i) => inPeriod(a, i.date) && has(a.po, i.po_number) && has(a.factory, i.supplier_name, i.supplier_name_zh)
          && (!a.type || i.type === a.type) && (!a.result || i.result === a.result) && has(a.inspector, i.created_by_name) && (!a.defect || i.defects.some((d) => has(a.defect, d.defect))));
        const p = page(a, rows);
        return { ...p, items: p.items.map(brief) };
      },
    },
    {
      name: 'qc_get_inspection', title: 'Read an inspection',
      description: 'One inspection in full: figures, every defect with photo captions, and products.',
      inputSchema: schema(ID, ['id']),
      async run(a) {
        checkId(a.id);
        const i = await inspections.withDetail(a.id);
        if (!i) throw httpError(404, 'Inspection not found');
        const defects = i.issues.map((x) => ({ defect: x.defect_id ? both(x.defect_name_en, x.defect_name_zh) : x.custom_description, severity: x.defect_classification, pcs: x.pcs_found, photos: x.photos.length, captions: captions(x.photos) }));
        return {
          ...brief({ ...i, date: day(i.date_from || i.created_at), defects }), recorded: day(i.created_at),
          products: (i.products || []).map((p) => p.product_ref).filter(Boolean), other_photos: i.photos.length, other_photo_captions: captions(i.photos),
        };
      },
    },
    {
      name: 'qc_list_pp_samples', title: 'Find PP samples',
      description: 'PP samples (pre-production samples), newest first, with result and the issues noted.',
      inputSchema: schema({ po: text('PO number or part of it'), style: text('Part of the style id or style name'), ...FACTORY, result: { type: 'string', enum: ['approved', 'not_approved'] }, ...DATES, ...LIMIT }),
      async run(a) {
        checkDates(a);
        const rows = (await read(samples.list)).filter((s) => inPeriod(a, day(s.created_at)) && has(a.po, s.po_number) && has(a.style, s.style_id, s.fit)
          && has(a.factory, s.supplier_name, s.supplier_name_zh) && (!a.result || s.result === a.result));
        const p = page(a, rows);
        return { ...p, items: p.items.map((s) => ({ ...briefSample(s), photos: s.photo_count })) };
      },
    },
    {
      name: 'qc_get_pp_sample', title: 'Read a PP sample',
      description: 'One PP sample in full, with photo captions.',
      inputSchema: schema(ID, ['id']),
      async run(a) {
        checkId(a.id);
        const s = await samples.withDetail(a.id);
        if (!s) throw httpError(404, 'PP sample not found');
        return { ...briefSample(s), photos: s.photos.length, captions: captions(s.photos) };
      },
    },
    {
      name: 'qc_waiting_for_reinspection', title: 'Waiting for reinspection',
      description: 'Failed inspections and PP samples that have no later pass for the same factory and PO, as on the dashboard. Fails from before October 2026 without a later pass are left out: their reinspections were not logged.',
      inputSchema: schema({}),
      async run() {
        const f = await failedEntries();
        const open = (kind, list, path) => list.filter((e) => !e.passed).map((e) => ({
          kind, id: e.id, po: e.po_number, type: e.type, style_id: e.style_id, factory: both(e.supplier_name, e.supplier_name_zh), date: day(e.date_from || e.created_at), link: `${publicUrl}/${path}/${e.id}`,
        }));
        const items = [...open('inspection', f.inspections, 'inspections'), ...open('pp_sample', f.pp_samples, 'pp-samples')];
        return { total: items.length, items };
      },
    },
  ];
};
