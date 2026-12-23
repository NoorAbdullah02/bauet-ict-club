import { useEffect, useState } from 'react';
import { Check, Eye, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore, { api } from '../context/store';
import { Panel, PageTitle, Drawer, inputCls } from './ui';
import { canDelete } from './roles';
import { toDhakaInput, fromDhakaInput, whenLabel } from '../lib/schedule';

const blankQuestion = () => ({ q: '', options: ['', '', '', ''], answer: 0 });
const blank = () => ({ title: '', description: '', opens_at: new Date().toISOString(), closes_at: new Date(Date.now() + 7 * 864e5).toISOString(), minutes: 10, points_each: 2, published: false, questions: [blankQuestion()] });
const label = 'mb-1.5 block text-xs font-semibold text-fg2';

/** Weekly quizzes: write the questions, set when it is open, see who played. */
export default function Quizzes() {
  const user = useStore((s) => s.user);
  const [rows, setRows] = useState(null);
  const [f, setF] = useState(null); // the quiz being written
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/quizzes/admin').then((r) => setRows(r.data)).catch(() => setRows(false));
  useEffect(() => { load(); }, []);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setQ = (i, change) => setF((x) => ({ ...x, questions: x.questions.map((q, n) => (n === i ? { ...q, ...change } : q)) }));
  const save = async () => {
    setBusy(true);
    // empty choice boxes are dropped, and the mark follows the right answer to its new place
    const questions = f.questions.map((q) => {
      const kept = q.options.map((text, n) => ({ text: text.trim(), n })).filter((o) => o.text);
      return { q: q.q, options: kept.map((o) => o.text), answer: kept.findIndex((o) => o.n === q.answer) };
    });
    const body = { ...f, questions };
    try {
      if (f.id) await api.put(`/quizzes/${f.id}`, body); else await api.post('/quizzes', body);
      toast.success('Quiz saved'); setF(null); await load();
    } catch (e) { toast.error(e.response?.data?.error || 'Could not save'); }
    setBusy(false);
  };
  const remove = async (q) => {
    if (!window.confirm(`Move "${q.title}" to the Trash?`)) return;
    try { await api.delete(`/quizzes/${q.id}`); toast.success('Moved to Trash'); load(); }
    catch (e) { toast.error(e.response?.data?.error || 'Could not delete'); }
  };
  const showResults = async (q) => {
    try { setResults({ title: q.title, rows: (await api.get(`/quizzes/${q.id}/results`)).data }); }
    catch (e) { toast.error(e.response?.data?.error || 'Could not load'); }
  };

  return (
    <div>
      <PageTitle title="Quizzes" sub="Members play each quiz once. Every right answer adds leaderboard points.">
        <button className="btn-primary" onClick={() => setF(blank())}><Plus size={15} /> New quiz</button>
      </PageTitle>
      {rows === null && <div className="h-40 animate-pulse rounded-2xl bg-alt" />}
      {rows === false && <p className="text-fg2">Could not load the quizzes.</p>}
      {rows && rows.length === 0 && <Panel className="p-8 text-center text-fg2">No quiz yet. Press “New quiz” to write the first one.</Panel>}
      <div className="grid gap-4 lg:grid-cols-2">
        {rows && rows.map((q) => (
          <Panel key={q.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg text-fg">{q.title}</h3>
              <span className="shrink-0 rounded-full bg-accent/10 px-2.5 py-1 text-[11px] font-semibold uppercase text-accent">{!q.published ? 'draft' : q.state === 'soon' ? 'scheduled' : q.state}</span>
            </div>
            <p className="mt-1 text-xs text-muted">{whenLabel(q.opens_at)} → {whenLabel(q.closes_at)} · {q.count} questions · {q.minutes} min · {q.players} played</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-outline" onClick={() => setF({ ...q, description: q.description || '' })}><Pencil size={14} /> Edit</button>
              <button className="btn-outline" onClick={() => showResults(q)}><Eye size={14} /> Results</button>
              {canDelete(user) && <button className="btn-outline" onClick={() => remove(q)}><Trash2 size={14} /> Delete</button>}
            </div>
          </Panel>
        ))}
      </div>

      <Drawer open={!!f} title={f?.id ? 'Edit quiz' : 'New quiz'} onClose={() => setF(null)}
        footer={<button className="btn-primary" disabled={busy} onClick={save}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Save</button>}>
        {f && (
          <div className="space-y-4">
            <label className="block"><span className={label}>Title</span><input className={inputCls} value={f.title} maxLength={120} onChange={(e) => set('title', e.target.value)} /></label>
            <label className="block"><span className={label}>Short note (optional)</span><input className={inputCls} value={f.description} maxLength={500} onChange={(e) => set('description', e.target.value)} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className={label}>Opens (Dhaka time)</span><input type="datetime-local" className={inputCls} value={toDhakaInput(f.opens_at)} onChange={(e) => set('opens_at', fromDhakaInput(e.target.value))} /></label>
              <label><span className={label}>Closes</span><input type="datetime-local" className={inputCls} value={toDhakaInput(f.closes_at)} onChange={(e) => set('closes_at', fromDhakaInput(e.target.value))} /></label>
              <label><span className={label}>Time limit (minutes)</span><input type="number" min="1" max="120" className={inputCls} value={f.minutes} onChange={(e) => set('minutes', Number(e.target.value))} /></label>
              <label><span className={label}>Points per right answer</span><input type="number" min="1" max="10" className={inputCls} value={f.points_each} onChange={(e) => set('points_each', Number(e.target.value))} /></label>
            </div>
            <label className="flex items-center gap-2 text-sm text-fg"><input type="checkbox" checked={f.published} onChange={(e) => set('published', e.target.checked)} /> Show on the website and app</label>
            {f.questions.map((q, i) => (
              <Panel key={i} className="space-y-2 p-4">
                <div className="flex items-center justify-between"><span className={label}>Question {i + 1}</span>
                  {f.questions.length > 1 && <button type="button" aria-label={`Remove question ${i + 1}`} className="text-muted hover:text-accent" onClick={() => set('questions', f.questions.filter((_, n) => n !== i))}><X size={15} /></button>}
                </div>
                <textarea className={inputCls} rows={2} value={q.q} onChange={(e) => setQ(i, { q: e.target.value })} />
                {[0, 1, 2, 3, 4, 5].slice(0, Math.max(4, q.options.length)).map((n) => (
                  <div key={n} className="flex items-center gap-2">
                    <input type="radio" name={`answer-${i}`} aria-label={`Choice ${n + 1} is right`} checked={q.answer === n} onChange={() => setQ(i, { answer: n })} />
                    <input className={inputCls} placeholder={`Choice ${n + 1}`} value={q.options[n] || ''} onChange={(e) => { const options = [...q.options]; options[n] = e.target.value; setQ(i, { options }); }} />
                  </div>
                ))}
                <p className="text-[11px] text-muted">Select the circle beside the right answer. Empty boxes are ignored.</p>
              </Panel>
            ))}
            {f.questions.length < 30 && <button type="button" className="btn-outline" onClick={() => set('questions', [...f.questions, blankQuestion()])}><Plus size={14} /> Add question</button>}
          </div>
        )}
      </Drawer>

      <Drawer open={!!results} title={results ? `Results: ${results.title}` : ''} onClose={() => setResults(null)}>
        {results && (results.rows.length === 0 ? <p className="text-sm text-fg2">Nobody has played yet.</p> : (
          <ol className="space-y-2">
            {results.rows.map((r, i) => (
              <li key={r.email} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3 text-sm">
                <div className="min-w-0"><div className="truncate font-medium text-fg">{i + 1}. {r.name}</div><div className="truncate text-xs text-muted">{r.email}</div></div>
                <div className="shrink-0 text-right"><div className="font-display text-lg text-accent">{r.score ?? '–'}/{r.total}</div><div className="text-[11px] text-muted">{r.seconds != null ? `${Math.floor(r.seconds / 60)}m ${r.seconds % 60}s` : 'not sent'}</div></div>
              </li>
            ))}
          </ol>
        ))}
      </Drawer>
    </div>
  );
}
