import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useDraft } from '../hooks/useDraft';
import DefectChecklist from '../components/DefectChecklist';
import PhotoUploader, { photosPreparing, PREPARING_MESSAGE } from '../components/PhotoUploader';
import ResultToggle from '../components/ResultToggle';
import SectionTabs, { goToSection } from '../components/SectionTabs';
import SaveBar from '../components/SaveBar';
import Icon from '../components/Icon';
import SavingOverlay from '../components/SavingOverlay';
import { useSaver, savedPhoto, isNewPhoto, markPhoto, unsavePhotos } from '../lib/useSaver';
import { uid } from '../lib/uid';
import { fmtN, resultLabel } from '../lib/format';

const EMPTY = {
  supplier_id: '', po_number: '', date_from: '', date_to: '',
  type: 'final', total_order_qty: '', total_inspected: '', comment: '', result: '', // chosen by the inspector, never preset
};
const DRAFT_KEY = 'draft:inspection';
const SECTIONS = [['details', 'Details'], ['products', 'Products'], ['defects', 'Defects'], ['photos', 'Photos'], ['result', 'Result']];

const DISCARD_MESSAGE = 'Discard this report? The text and photos you added will be deleted. 放弃此报告？已填写的内容和照片将被删除。';

function numericForm(f) {
  return {
    ...f,
    total_order_qty: f.total_order_qty === '' ? null : parseInt(f.total_order_qty, 10),
    total_inspected: f.total_inspected === '' ? null : parseInt(f.total_inspected, 10),
  };
}
function trackRemoved(cur, nextPhotos) {
  const still = new Set(nextPhotos.filter((p) => p.id).map((p) => p.id));
  const removed = [...(cur.removedPhotoIds || [])];
  for (const p of cur.photos) if (p.id && !still.has(p.id) && !removed.includes(p.id)) removed.push(p.id);
  return removed;
}

const emptyProduct = () => ({ key: uid(), productId: null, product_ref: '', front: [], back: [] });

export default function InspectionForm() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();

  const [form, setForm] = useState(EMPTY);
  const [defects, setDefects] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [selected, setSelected] = useState({});   // defectId -> { issueId?, pcs_found, photos, removedPhotoIds }
  const [customs, setCustoms] = useState([]);      // { key, issueId?, custom_description, pcs_found, photos, removedPhotoIds }
  const [products, setProducts] = useState([]);    // { key, productId?, product_ref, front: [photos], back: [photos] }
  const [packaging, setPackaging] = useState([]);
  const [measurements, setMeasurements] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(isNew);
  const [draftRestored, setDraftRestored] = useState(false);
  const { progress, run } = useSaver();
  const [saveKey, setSaveKey] = useState(uid);     // marks this report, so an interrupted save is never created twice
  const [savedId, setSavedId] = useState(null);    // set once the server has the report but not yet everything in it
  // changed in place, never replaced: the draft holds the same arrays
  const removedIssueIds = useRef([]);
  const removedPhotoIds = useRef([]);
  const removedProductIds = useRef([]);
  const applied = useRef(false);

  const { restored, loaded: draftLoaded, discard } = useDraft(
    DRAFT_KEY, {
      form, selected, customs, products, packaging, measurements, saveKey, savedId,
      removed: { issues: removedIssueIds.current, photos: removedPhotoIds.current, products: removedProductIds.current },
    }, { enabled: isNew }
  );

  useEffect(() => {
    api.get('/suppliers?active=1').then(setSuppliers).catch(() => {});
    api.get('/defects?active=1').then(setDefects).catch(() => {});
  }, []);

  useEffect(() => {
    if (isNew) return;
    api.get(`/inspections/${id}`).then((insp) => {
      setForm({
        supplier_id: insp.supplier_id, po_number: insp.po_number || '',
        date_from: insp.date_from ? insp.date_from.slice(0, 10) : '',
        date_to: insp.date_to ? insp.date_to.slice(0, 10) : '',
        type: insp.type,
        total_order_qty: insp.total_order_qty != null ? insp.total_order_qty : '',
        total_inspected: insp.total_inspected != null ? insp.total_inspected : '',
        comment: insp.comment || '',
        result: insp.result,
      });
      const sel = {}; const cust = [];
      for (const it of insp.issues) {
        const photos = (it.photos || []).map(savedPhoto);
        if (it.defect_id) sel[it.defect_id] = {
          issueId: it.id, pcs_found: String(it.pcs_found), photos, removedPhotoIds: [],
          info: { name_en: it.defect_name_en, name_zh: it.defect_name_zh, classification: it.defect_classification },
        };
        else cust.push({ key: uid(), issueId: it.id, custom_description: it.custom_description || '', pcs_found: String(it.pcs_found), classification: it.defect_classification || '', photos, removedPhotoIds: [] });
      }
      const prods = (insp.products || []).map((p) => ({ key: uid(), productId: p.id, product_ref: p.product_ref || '', front: [], back: [] }));
      const byProductId = {};
      for (const p of prods) byProductId[p.productId] = p;
      const pack = [];
      const meas = [];
      let orphan = null;
      for (const ph of insp.photos || []) {
        const item = savedPhoto(ph);
        if (ph.kind === 'packaging') { pack.push(item); continue; }
        if (ph.kind === 'measurement') { meas.push(item); continue; }
        let target = ph.product_id ? byProductId[ph.product_id] : null;
        if (!target) { orphan = orphan || emptyProduct(); target = orphan; }
        (ph.kind === 'product_front' ? target.front : target.back).push(item);
      }
      if (orphan) prods.push(orphan);
      setProducts(prods); setPackaging(pack); setMeasurements(meas);
      setSelected(sel); setCustoms(cust); setReady(true);
    }).catch((e) => { setErr(e.message); setReady(true); });
  }, [id, isNew]);

  useEffect(() => {
    if (!isNew || applied.current || !draftLoaded) return;
    applied.current = true;
    if (restored && restored.form) {
      setForm(restored.form);
      setSelected(restored.selected || {});
      setCustoms(restored.customs || []);
      let prods = restored.products || [];
      // migrate drafts from the earlier flat front/back shape
      if (!prods.length && (restored.productFront?.length || restored.productBack?.length)) {
        prods = [{ ...emptyProduct(), front: restored.productFront || [], back: restored.productBack || [] }];
      }
      setProducts(prods);
      setPackaging(restored.packaging || []);
      setMeasurements(restored.measurements || []);
      if (restored.saveKey) setSaveKey(restored.saveKey);
      setSavedId(restored.savedId || null);
      const gone = restored.removed || {};
      removedIssueIds.current.push(...(gone.issues || []));
      removedPhotoIds.current.push(...(gone.photos || []));
      removedProductIds.current.push(...(gone.products || []));
      setDraftRestored(true);
    }
  }, [isNew, draftLoaded, restored]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  function toggleDefect(d) {
    const cur = selected[d.id];
    if (cur) {
      if (cur.issueId) removedIssueIds.current.push(cur.issueId);
      const next = { ...selected }; delete next[d.id]; setSelected(next);
    } else {
      setSelected({ ...selected, [d.id]: { key: uid(), pcs_found: '1', photos: [], removedPhotoIds: [] } });
    }
  }
  const changePcs = (defectId, val) => setSelected((p) => ({ ...p, [defectId]: { ...p[defectId], pcs_found: val } }));
  const changePhotos = (defectId, photos) =>
    setSelected((p) => ({ ...p, [defectId]: { ...p[defectId], photos, removedPhotoIds: trackRemoved(p[defectId], photos) } }));

  // remember already-saved direct photos the user removed from a list
  function noteRemovedDirect(prev, next) {
    const still = new Set(next.filter((p) => p.id).map((p) => p.id));
    for (const p of prev) {
      if (p.id && !still.has(p.id) && !removedPhotoIds.current.includes(p.id)) removedPhotoIds.current.push(p.id);
    }
    return next;
  }
  const changePackaging = (next) => setPackaging((prev) => noteRemovedDirect(prev, next));
  const changeMeasurements = (next) => setMeasurements((prev) => noteRemovedDirect(prev, next));

  const addProduct = () => setProducts((prev) => [...prev, emptyProduct()]);
  const changeProduct = (key, patch) => setProducts((prev) => prev.map((p) => {
    if (p.key !== key) return p;
    if (patch.front) noteRemovedDirect(p.front, patch.front);
    if (patch.back) noteRemovedDirect(p.back, patch.back);
    return { ...p, ...patch };
  }));
  function removeProductCard(key) {
    const p = products.find((x) => x.key === key);
    const hasContent = p && ((p.product_ref || '').trim() || p.front.length || p.back.length);
    if (hasContent && !window.confirm('Remove this product and its photos?')) return;
    if (p && p.productId) removedProductIds.current.push(p.productId);
    setProducts((prev) => prev.filter((x) => x.key !== key));
  }

  function addCustom() {
    const key = uid();
    setCustoms((p) => [...p, { key, custom_description: '', pcs_found: '1', classification: '', photos: [], removedPhotoIds: [] }]);
    return key;
  }
  const changeCustom = (key, patch) => setCustoms((prev) => prev.map((c) => {
    if (c.key !== key) return c;
    const removedPhotoIds = patch.photos ? trackRemoved(c, patch.photos) : c.removedPhotoIds;
    return { ...c, ...patch, removedPhotoIds };
  }));
  function removeCustom(key) {
    const c = customs.find((x) => x.key === key);
    if (c && (hasDescription(c) || c.photos.length) && !window.confirm('Remove this issue and its photos? 删除此问题及其照片？')) return;
    if (c && c.issueId) removedIssueIds.current.push(c.issueId);
    setCustoms((prev) => prev.filter((x) => x.key !== key));
  }

  const defectPcs = useMemo(() => {
    const byId = {};
    for (const d of defects) byId[d.id] = d;
    let major = 0; let minor = 0; let other = 0;
    for (const k in selected) {
      const n = parseInt(selected[k].pcs_found, 10) || 0;
      const cls = (byId[k] || selected[k].info || {}).classification;
      if (cls === 'major') major += n; else if (cls === 'minor') minor += n; else other += n;
    }
    for (const c of customs) {
      const n = parseInt(c.pcs_found, 10) || 0;
      if (c.classification === 'major') major += n; else if (c.classification === 'minor') minor += n; else other += n;
    }
    return { major, minor, other, total: major + minor + other };
  }, [selected, customs, defects]);
  const orderQty = parseInt(form.total_order_qty, 10) || 0;
  const inspectedQty = parseInt(form.total_inspected, 10) || 0;
  const pct = (n) => (inspectedQty ? `${((n / inspectedQty) * 100).toFixed(2)}%` : '—');
  const defectCount = Object.keys(selected).length + customs.length;

  const hasDescription = (c) => !!c.custom_description.trim();

  // Create the report, or update it. A report begun by an interrupted save is
  // continued; if someone deleted it meanwhile, start over with everything on this phone.
  async function ensureInspection(net) {
    let doc = { selected, customs, products, packaging, measurements };
    const payload = numericForm(form);
    if (!isNew) { await net.patch(`/inspections/${id}`, payload); return { inspId: id, doc }; }
    let sid = savedId; let key = saveKey;
    for (let again = false; ; again = true) {
      try {
        if (!sid) {
          const created = await net.create('/inspections', { ...payload, issues: [] }, `report:${key}`);
          sid = created.id; setSavedId(sid);
          if (!created.replayed) return { inspId: sid, doc };
        }
        await net.patch(`/inspections/${sid}`, payload);
        return { inspId: sid, doc };
      } catch (e) {
        if (e.status !== 404 || again) throw e;
        sid = null; setSavedId(null);
        key = uid(); setSaveKey(key);
        const fresh = (x) => ({ ...x, issueId: null, photos: unsavePhotos(x.photos), removedPhotoIds: [] });
        doc = {
          selected: Object.fromEntries(Object.entries(selected).map(([k, x]) => [k, fresh(x)])),
          customs: customs.map(fresh),
          products: products.map((p) => ({ ...p, productId: null, front: unsavePhotos(p.front), back: unsavePhotos(p.back) })),
          packaging: unsavePhotos(packaging),
          measurements: unsavePhotos(measurements),
        };
        setSelected(doc.selected); setCustoms(doc.customs); setProducts(doc.products);
        setPackaging(doc.packaging); setMeasurements(doc.measurements);
        for (const r of [removedIssueIds, removedPhotoIds, removedProductIds]) r.current.length = 0;
      }
    }
  }

  // Each saved piece is marked in the form at once, so saving again continues where it stopped.
  async function saveAll(net) {
    const { inspId, doc } = await ensureInspection(net);
    const base = `/inspections/${inspId}`;
    for (const [ref, path] of [[removedIssueIds, 'issues'], [removedProductIds, 'products'], [removedPhotoIds, 'photos']]) {
      while (ref.current.length) { await net.del(`${base}/${path}/${ref.current[0]}`); ref.current.shift(); }
    }

    for (const p of doc.products) {
      const product_ref = (p.product_ref || '').trim();
      if (!p.productId && !p.front.some(isNewPhoto) && !p.back.some(isNewPhoto) && !product_ref) continue; // skip untouched empty cards
      const mark = (fn) => setProducts((cur) => cur.map((x) => (x.key === p.key ? fn(x) : x)));
      let productId = p.productId; let current = !productId;
      if (!productId) {
        const created = await net.create(`${base}/products`, { product_ref }, `product:${inspId}:${p.key}`);
        productId = created.id; current = !created.replayed;
        mark((x) => ({ ...x, productId }));
      }
      if (!current) await net.patch(`${base}/products/${productId}`, { product_ref });
      for (const side of ['front', 'back']) {
        await net.photos(`${base}/photos`, p[side], { kind: `product_${side}`, product_id: productId },
          (ph, patch) => mark((x) => ({ ...x, [side]: markPhoto(x[side], ph, patch) })));
      }
    }
    await net.photos(`${base}/photos`, doc.packaging, { kind: 'packaging' }, (ph, patch) => setPackaging((cur) => markPhoto(cur, ph, patch)));
    await net.photos(`${base}/photos`, doc.measurements, { kind: 'measurement' }, (ph, patch) => setMeasurements((cur) => markPhoto(cur, ph, patch)));

    const issues = [
      ...Object.entries(doc.selected).map(([defectId, s]) => ({
        s, key: s.key || defectId, payload: { defect_id: defectId, pcs_found: s.pcs_found },
        mark: (fn) => setSelected((cur) => (cur[defectId] ? { ...cur, [defectId]: fn(cur[defectId]) } : cur)),
      })),
      ...doc.customs.filter(hasDescription).map((c) => ({
        s: c, key: c.key, payload: { custom_description: c.custom_description, pcs_found: c.pcs_found, classification: c.classification },
        mark: (fn) => setCustoms((cur) => cur.map((x) => (x.key === c.key ? fn(x) : x))),
      })),
    ];
    for (const { s, key, payload, mark } of issues) {
      let issueId = s.issueId; let current = !issueId;
      if (!issueId) {
        const created = await net.create(`${base}/issues`, payload, `issue:${inspId}:${key}`);
        issueId = created.id; current = !created.replayed;
        mark((x) => ({ ...x, issueId }));
      }
      const url = `${base}/issues/${issueId}`;
      if (!current) await net.patch(url, payload);
      for (const pid of s.removedPhotoIds || []) await net.del(`${url}/photos/${pid}`);
      await net.photos(`${url}/photos`, s.photos, {}, (ph, patch) => mark((x) => ({ ...x, photos: markPhoto(x.photos, ph, patch) })));
    }
    return inspId;
  }

  async function save() {
    setErr('');
    if (!form.supplier_id) { setErr('Please choose a supplier. 请选择供应商。'); goToSection('details'); return; }
    if (!customs.every(hasDescription)) { // would not be saved
      setErr('Please describe each other issue, or remove it. 请填写每个其他问题的描述，或将其删除。'); goToSection('defects'); return;
    }
    if (customs.some((c) => c.classification !== 'major' && c.classification !== 'minor')) {
      setErr('Please choose a severity (major or minor) for each other issue. 请为每个其他问题选择严重程度。'); goToSection('defects'); return;
    }
    if (!form.result) { setErr('Please choose Pass or Fail. 请选择合格或不合格。'); goToSection('result'); return; }
    if (photosPreparing()) { setErr(PREPARING_MESSAGE); return; }
    setBusy(true);
    try {
      const all = [...products.flatMap((p) => [...p.front, ...p.back]), ...packaging, ...measurements,
        ...Object.values(selected).flatMap((s) => s.photos), ...customs.filter(hasDescription).flatMap((c) => c.photos)];
      const inspId = await run(all.filter(isNewPhoto).length, saveAll);
      if (isNew) discard();
      navigate(`/inspections/${inspId}`);
    } catch (e) {
      setErr(e.message); setBusy(false);
    }
  }

  async function cancel() {
    if (!isNew) { navigate(`/inspections/${id}`); return; }
    const hasContent = savedId || products.length || packaging.length || measurements.length || customs.length || Object.keys(selected).length
      || ['supplier_id', 'po_number', 'date_from', 'date_to', 'total_order_qty', 'total_inspected', 'comment'].some((k) => form[k]);
    if (hasContent && !window.confirm(DISCARD_MESSAGE)) return;
    if (savedId) {
      setBusy(true);
      try { await api.del(`/inspections/${savedId}`); }
      catch (e) { if (e.status !== 404) { setErr(e.message); setBusy(false); return; } }
    }
    discard(); navigate('/inspections');
  }

  async function remove() {
    if (!window.confirm('Delete this inspection? This cannot be undone.')) return;
    setBusy(true);
    try { await api.del(`/inspections/${id}`); navigate('/inspections'); }
    catch (e) { setErr(e.message); setBusy(false); }
  }

  if (!ready) return <p className="muted">Loading…</p>;

  return (
    <div className="form-page">
      <div className="row between">
        <button type="button" className="btn ghost flush-left" onClick={cancel} disabled={busy}><Icon name="back" size={18} />Cancel</button>
        {!isNew && <button type="button" className="btn ghost danger" onClick={remove} disabled={busy}>Delete</button>}
      </div>
      <h1 style={{ margin: '4px 0 16px' }}>{isNew ? 'New factory inspection' : 'Edit inspection'}</h1>
      <SectionTabs sections={SECTIONS} />
      {draftRestored && <div className="notice">Restored an unsaved draft. 已恢复未保存的草稿。</div>}

      <section className="tile section" id="details">
        <h2>Details</h2>
        <label className="field"><span>Supplier</span>
          <select value={form.supplier_id} onChange={(e) => set('supplier_id', e.target.value)}>
            <option value="">Select supplier…</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.name_zh ? ` (${s.name_zh})` : ''}</option>)}
          </select>
        </label>
        <div className="cols">
          <label className="field"><span>PO number</span>
            <input value={form.po_number} onChange={(e) => set('po_number', e.target.value)} />
          </label>
          <div className="field"><span>Inspection type</span>
            <ResultToggle label="Inspection type" value={form.type} onChange={(v) => set('type', v)}
              options={[{ value: 'inline', label: 'Inline' }, { value: 'final', label: 'Final' }]} />
          </div>
          <div className="cols half">
            <label className="field"><span>From</span><input type="date" value={form.date_from} onChange={(e) => set('date_from', e.target.value)} /></label>
            <label className="field"><span>To</span><input type="date" value={form.date_to} onChange={(e) => set('date_to', e.target.value)} /></label>
          </div>
          <div className="cols half">
            <label className="field"><span>Order quantity</span><input type="number" inputMode="numeric" value={form.total_order_qty} onChange={(e) => set('total_order_qty', e.target.value)} /></label>
            <label className="field"><span>Pieces inspected</span><input type="number" inputMode="numeric" value={form.total_inspected} onChange={(e) => set('total_inspected', e.target.value)} /></label>
          </div>
        </div>
        <label className="field last"><span>Comment (optional)</span>
          <textarea value={form.comment || ''} onChange={(e) => set('comment', e.target.value)} placeholder="Observations, why it passed or failed, follow-up" />
        </label>
      </section>

      <section className="tile section" id="products">
        <h2 style={{ marginBottom: 0 }}>Products</h2>
        <p className="help">One entry per product, with front and back photos. Tap a photo to add a caption.</p>
        {products.map((p, idx) => (
          <div className="product" key={p.key}>
            <div className="row between">
              <strong>Product {idx + 1}</strong>
              <button type="button" className="btn ghost danger small" onClick={() => removeProductCard(p.key)}>Remove</button>
            </div>
            <label className="field"><span>Product ID</span>
              <input value={p.product_ref} onChange={(e) => changeProduct(p.key, { product_ref: e.target.value })} placeholder="Style no. / SKU / item ref" />
            </label>
            <div className="cols">
              <div className="field"><span>Front</span><PhotoUploader photos={p.front} onChange={(next) => changeProduct(p.key, { front: next })} /></div>
              <div className="field"><span>Back</span><PhotoUploader photos={p.back} onChange={(next) => changeProduct(p.key, { back: next })} /></div>
            </div>
          </div>
        ))}
        <button type="button" className="btn" onClick={addProduct}>Add product<Icon name="plus" /></button>
      </section>

      <section className="tile section" id="defects">
        <h2 style={{ marginBottom: 0 }}>Defects</h2>
        <p className="help">Tick what you found. Ticked defects move to the top.</p>
        <DefectChecklist
          defects={defects} selected={selected}
          onToggle={toggleDefect} onChangePcs={changePcs} onPhotos={changePhotos}
          customs={customs} onAddCustom={addCustom} onChangeCustom={changeCustom} onRemoveCustom={removeCustom}
        />
      </section>

      <section className="tile section" id="photos">
        <h2>Photos</h2>
        <div className="cols">
          <div className="field"><span>Measurement charts</span><PhotoUploader photos={measurements} onChange={changeMeasurements} /></div>
          <div className="field last"><span>Packing, cartons, polybags and labels</span><PhotoUploader photos={packaging} onChange={changePackaging} /></div>
        </div>
      </section>

      <section className="tile section" id="result">
        <h2>Result</h2>
        <table className="data">
          <thead><tr><th>Defects</th><th className="n">Pieces</th><th className="n">Of inspected</th></tr></thead>
          <tbody>
            <tr><td>Major</td><td className="n">{defectPcs.major}</td><td className="n">{pct(defectPcs.major)}</td></tr>
            <tr><td>Minor</td><td className="n">{defectPcs.minor}</td><td className="n">{pct(defectPcs.minor)}</td></tr>
            {defectPcs.other > 0 && <tr><td>No severity yet</td><td className="n">{defectPcs.other}</td><td className="n">{pct(defectPcs.other)}</td></tr>}
            <tr><td><strong>Total</strong></td><td className="n"><strong>{defectPcs.total}</strong></td><td className="n"><strong>{pct(defectPcs.total)}</strong></td></tr>
          </tbody>
        </table>
        <p className="help" style={{ marginTop: 8 }}>
          {inspectedQty ? `${fmtN(inspectedQty)}${orderQty ? ` of ${fmtN(orderQty)}` : ''} pcs inspected${orderQty ? ` (${((inspectedQty / orderQty) * 100).toFixed(1)}% of the order)` : ''}` : 'Fill in the pieces inspected to see percentages.'}
        </p>
        <ResultToggle label="Result" value={form.result} onChange={(v) => { set('result', v); setErr(''); }}
          options={[{ value: 'pass', label: 'Pass', color: 'green' }, { value: 'fail', label: 'Fail', color: form.type === 'inline' ? 'yellow' : 'red' }]} />
      </section>

      <SaveBar
        summary={`${defectCount} defect${defectCount === 1 ? '' : 's'}, ${defectPcs.total} pcs`}
        detail={form.result ? `Result: ${resultLabel(form.result)}` : 'No result yet'}
        err={err} onCloseErr={() => setErr('')} onSave={save} busy={busy}
      />
      <SavingOverlay progress={progress} />
    </div>
  );
}
