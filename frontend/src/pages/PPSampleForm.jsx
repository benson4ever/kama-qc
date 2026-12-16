import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useDraft } from '../hooks/useDraft';
import PhotoUploader, { photosPreparing, PREPARING_MESSAGE } from '../components/PhotoUploader';
import ResultToggle from '../components/ResultToggle';
import { goToSection } from '../components/SectionTabs';
import SaveBar from '../components/SaveBar';
import Icon from '../components/Icon';
import SavingOverlay from '../components/SavingOverlay';
import { useSaver, savedPhoto, isNewPhoto, markPhoto, unsavePhotos } from '../lib/useSaver';
import { uid } from '../lib/uid';
import { resultLabel } from '../lib/format';

const EMPTY = { supplier_id: '', po_number: '', style_id: '', fit: '', issues_text: '', result: '' }; // the result is chosen by the inspector, never preset
const DRAFT_KEY = 'draft:pp_sample';

const DISCARD_MESSAGE = 'Discard this report? The text and photos you added will be deleted. 放弃此报告？已填写的内容和照片将被删除。';

export default function PPSampleForm() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();

  const [form, setForm] = useState(EMPTY);
  const [photos, setPhotos] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(isNew);
  const [draftRestored, setDraftRestored] = useState(false);
  const { progress, run } = useSaver();
  const [saveKey, setSaveKey] = useState(uid);     // marks this report, so an interrupted save is never created twice
  const [savedId, setSavedId] = useState(null);    // set once the server has the report but not yet all photos
  const removedIds = useRef([]);                   // changed in place: the draft holds the same array
  const applied = useRef(false);

  const { restored, loaded: draftLoaded, discard } = useDraft(
    DRAFT_KEY, { form, photos, saveKey, savedId, removedIds: removedIds.current }, { enabled: isNew }
  );

  useEffect(() => { api.get('/suppliers?active=1').then(setSuppliers).catch(() => {}); }, []);

  // load existing entry
  useEffect(() => {
    if (isNew) return;
    api.get(`/pp-samples/${id}`).then((s) => {
      setForm({ supplier_id: s.supplier_id, po_number: s.po_number || '', style_id: s.style_id || '',
        fit: s.fit || '', issues_text: s.issues_text || '', result: s.result });
      setPhotos((s.photos || []).map(savedPhoto));
      setReady(true);
    }).catch((e) => { setErr(e.message); setReady(true); });
  }, [id, isNew]);

  // restore draft (new only, once)
  useEffect(() => {
    if (!isNew || applied.current || !draftLoaded) return;
    applied.current = true;
    if (restored && restored.form) {
      setForm(restored.form);
      setPhotos(restored.photos || []);
      if (restored.saveKey) setSaveKey(restored.saveKey);
      setSavedId(restored.savedId || null);
      removedIds.current.push(...(restored.removedIds || []));
      setDraftRestored(true);
    }
  }, [isNew, draftLoaded, restored]);

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  // Create the report, or update it. A report begun by an interrupted save is
  // continued; if someone deleted it meanwhile, start over with everything on this phone.
  async function ensureSample(net) {
    if (!isNew) { await net.patch(`/pp-samples/${id}`, form); return { sampleId: id, list: photos }; }
    let sid = savedId; let key = saveKey; let list = photos;
    for (let again = false; ; again = true) {
      try {
        if (!sid) {
          const created = await net.create('/pp-samples', form, `report:${key}`);
          sid = created.id; setSavedId(sid);
          if (!created.replayed) return { sampleId: sid, list };
        }
        await net.patch(`/pp-samples/${sid}`, form);
        return { sampleId: sid, list };
      } catch (e) {
        if (e.status !== 404 || again) throw e;
        sid = null; setSavedId(null);
        key = uid(); setSaveKey(key);
        list = unsavePhotos(list); setPhotos(list);
        removedIds.current.length = 0;
      }
    }
  }

  async function save() {
    setErr('');
    if (!form.supplier_id) { setErr('Please choose a supplier. 请选择供应商。'); goToSection('details'); return; }
    if (!form.result) { setErr('Please choose Approved or Not approved. 请选择批准或不批准。'); goToSection('result'); return; }
    if (photosPreparing()) { setErr(PREPARING_MESSAGE); return; }
    setBusy(true);
    try {
      const sampleId = await run(photos.filter(isNewPhoto).length, async (net) => {
        const { sampleId: sid, list } = await ensureSample(net);
        const url = `/pp-samples/${sid}/photos`;
        while (removedIds.current.length) { await net.del(`${url}/${removedIds.current[0]}`); removedIds.current.shift(); }
        await net.photos(url, list, {}, (ph, patch) => setPhotos((cur) => markPhoto(cur, ph, patch)));
        return sid;
      });
      if (isNew) discard();
      navigate(`/pp-samples/${sampleId}`);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  async function cancel() {
    if (!isNew) { navigate(`/pp-samples/${id}`); return; }
    const hasContent = savedId || photos.length || ['supplier_id', 'po_number', 'style_id', 'fit', 'issues_text'].some((k) => form[k]);
    if (hasContent && !window.confirm(DISCARD_MESSAGE)) return;
    if (savedId) {
      setBusy(true);
      try { await api.del(`/pp-samples/${savedId}`); }
      catch (e) { if (e.status !== 404) { setErr(e.message); setBusy(false); return; } }
    }
    discard(); navigate('/pp-samples');
  }

  async function remove() {
    if (!window.confirm('Delete this PP sample? This cannot be undone.')) return;
    setBusy(true);
    try { await api.del(`/pp-samples/${id}`); navigate('/pp-samples'); }
    catch (e) { setErr(e.message); setBusy(false); }
  }

  function onPhotosChange(next) {
    // track deletions of server-side photos for edit mode
    const stillThere = new Set(next.filter((p) => p.id).map((p) => p.id));
    for (const p of photos) if (p.id && !stillThere.has(p.id) && !removedIds.current.includes(p.id)) removedIds.current.push(p.id);
    setPhotos(next);
  }

  if (!ready) return <p className="muted">Loading…</p>;

  return (
    <div className="form-page">
      <div className="row between">
        <button type="button" className="btn ghost flush-left" onClick={cancel} disabled={busy}><Icon name="back" size={18} />Cancel</button>
        {!isNew && <button type="button" className="btn ghost danger" onClick={remove} disabled={busy}>Delete</button>}
      </div>
      <h1 style={{ margin: '4px 0 16px' }}>{isNew ? 'New PP sample' : 'Edit PP sample'}</h1>
      {draftRestored && <div className="notice">Restored an unsaved draft. 已恢复未保存的草稿。</div>}

      <section className="tile section" id="details">
        <h2>Details</h2>
        <div className="cols">
          <label className="field"><span>Supplier</span>
            <select value={form.supplier_id} onChange={(e) => set('supplier_id', e.target.value)}>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.name_zh ? ` (${s.name_zh})` : ''}</option>)}
            </select>
          </label>
          <label className="field"><span>PO number</span>
            <input value={form.po_number} onChange={(e) => set('po_number', e.target.value)} />
          </label>
          <label className="field"><span>Style ID</span>
            <input value={form.style_id} onChange={(e) => set('style_id', e.target.value)} />
          </label>
          <label className="field"><span>Style / 款式</span>
            <input value={form.fit} onChange={(e) => set('fit', e.target.value)} />
          </label>
        </div>
        <label className="field last"><span>Comments / issues found</span>
          <textarea value={form.issues_text} onChange={(e) => set('issues_text', e.target.value)} />
        </label>
      </section>

      <section className="tile">
        <h2 style={{ marginBottom: 0 }}>Photos</h2>
        <p className="help">Tap a photo to add a caption.</p>
        <PhotoUploader photos={photos} onChange={onPhotosChange} />
      </section>

      <section className="tile section" id="result">
        <h2>Result</h2>
        <ResultToggle label="Result" value={form.result} onChange={(v) => { set('result', v); setErr(''); }}
          options={[{ value: 'approved', label: 'Approved', color: 'green' }, { value: 'not_approved', label: 'Not approved', color: 'red' }]} />
      </section>

      <SaveBar
        summary={`${photos.length} photo${photos.length === 1 ? '' : 's'}`}
        detail={form.result ? `Result: ${resultLabel(form.result)}` : 'No result yet'}
        err={err} onCloseErr={() => setErr('')} onSave={save} busy={busy}
      />
      <SavingOverlay progress={progress} />
    </div>
  );
}
