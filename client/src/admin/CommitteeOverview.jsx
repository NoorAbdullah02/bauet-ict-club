import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Rocket, ArrowRightLeft, Trash2, Users, CalendarPlus, UserPlus, ClipboardList, Star, CalendarClock, CalendarCheck, AlertTriangle, PlusCircle, CalendarRange, FileSpreadsheet, Loader2, Pencil, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import useStore from '../context/store';
import { canDelete } from './roles';
import { sessionRank, termLeft } from '../lib/sessions';
import { Panel, Drawer, askConfirm, inputCls } from './ui';
import { cn } from '../lib/cn';
import { saveFile } from '../lib/download';
import { formalDate } from '../lib/format';

const STEPS = [
  [CalendarPlus, 'Launch', 'A committee serves six months. Launch the next one when the term ends.'],
  [ArrowRightLeft, 'Bring people', 'Copy the leaders, copy everyone, or use “Transfer people” to pick who continues.'],
  [ClipboardList, 'Select applicants', 'Applications → “Select for session” (they get an email, and you can change their post).'],
  [UserPlus, 'Add anyone', 'Someone who never applied? “Add Member” puts them straight into the committee.'],
];

const day = (iso) => (iso ? formalDate(iso, { short: true }) : '—');
/** Days covered by two ISO dates, last day included (0 when they are unusable). */
const spanDays = (a, b) => (a && b && b > a ? Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5) + 1 : 0);

/** Every committee at a glance (newest first) with its six-month term, plus the four steps to start a new one. */
export default function CommitteeOverview({ onLaunch, onTransfer, onOpen }) {
  const sessions = useStore((s) => s.sessions);
  const user = useStore((s) => s.user);
  const remove = useStore((s) => s.deleteCommittee);
  const updateTerm = useStore((s) => s.updateCommitteeTerm);
  const setCurrentCommittee = useStore((s) => s.setCurrentCommittee);
  const editCommittee = useStore((s) => s.editCommittee);

  const [busy, setBusy] = useState('');
  const [dates, setDates] = useState(null); // { label, start, end } while the date editor is open
  const [saving, setSaving] = useState(false);
  const [editItem, setEditItem] = useState(null); // { oldLabel, label, start, end, is_current }
  const [editSaving, setEditSaving] = useState(false);
  const [q, setQ] = useState('');

  const list = useMemo(() => [...sessions].sort((a, b) => sessionRank(b.label) - sessionRank(a.label)), [sessions]);
  const filteredList = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter((item) => item.label.toLowerCase().includes(s) || `${item.members}`.includes(s));
  }, [list, q]);
  const current = list.find((s) => s.is_current) || list.find((s) => s.members > 0);
  const t = current?.term;

  const extend = async (label) => {
    if (!(await askConfirm({ title: `Give ${label} six more months?`, message: 'The end date moves six months later; the committee, its people and its pictures stay exactly as they are.', confirmText: 'Extend 6 months' }))) return;
    setBusy(label);
    try { const r = await updateTerm(label, { months: 6 }); toast.success(`${label} now runs to ${day(r?.term?.end)}`); } catch (e) { toast.error(e.response?.data?.error || 'Could not extend the term'); }
    setBusy('');
  };

  const handleMakeCurrent = async (label) => {
    setBusy(label);
    try {
      const r = await setCurrentCommittee(label);
      // the site follows the choice at once; an empty committee is named on the Team page as not announced yet
      const live = (r?.sessions || []).find((s) => s.is_current);
      if (live && live.label === label && !live.members) {
        toast(`“${label}” is now the Current Committee. Nobody is in it yet — the Team page says its team is not announced yet.`, { icon: 'ℹ️', duration: 6000 });
      } else {
        toast.success(`“${label}” is now the Current Committee on the website.`);
      }
    } catch (e) {
      toast.error(e.response?.data?.error || 'Could not set current committee');
    }
    setBusy('');
  };

  const saveDates = async () => {
    if (!dates) return;
    setSaving(true);
    try {
      const r = await updateTerm(dates.label, { start: dates.start, end: dates.end });
      toast.success(`${dates.label} now runs ${day(r?.term?.start)} – ${day(r?.term?.end)}`);
      setDates(null);
    } catch (e) { toast.error(e.response?.data?.error || 'Could not save the dates'); }
    setSaving(false);
  };

  const saveEdit = async () => {
    if (!editItem || !editItem.label?.trim()) return;
    setEditSaving(true);
    try {
      const r = await editCommittee(editItem.oldLabel, {
        label: editItem.label.trim(),
        start: editItem.start || null,
        end: editItem.end || null,
        is_current: editItem.is_current,
      });
      const live = (r?.sessions || []).find((s) => s.is_current);
      if (editItem.is_current && live && live.label !== editItem.label.trim()) {
        toast(`Saved. “${editItem.label.trim()}” has nobody yet, so the Team page still shows “${live.label}”.`, { icon: 'ℹ️', duration: 6000 });
      } else {
        toast.success(`“${editItem.label.trim()}” updated successfully!`);
      }
      setEditItem(null);
    } catch (e) {
      toast.error(e.response?.data?.error || 'Could not update committee');
    }
    setEditSaving(false);
  };

  const del = async (s) => {
    if (!(await askConfirm({ title: `Delete the ${s.label} committee?`, message: `${s.members} ${s.members === 1 ? 'person goes' : 'people go'} to the Trash and can be restored for 20 days. Other committees and their pictures are not touched.`, confirmText: 'Move to Trash', danger: true }))) return;
    setBusy(s.label);
    try { const r = await remove(s.label); toast.success(`${s.label} moved to the Trash (${r.trashed} people)`); } catch (e) { toast.error(e.response?.data?.error || 'Could not delete'); }
    setBusy('');
  };

  const progress = t ? Math.min(100, Math.max(0, Math.round(((t.days_total - t.days_left) / t.days_total) * 100))) : 0;
  const editedDays = spanDays(dates?.start, dates?.end);
  const editItemDays = spanDays(editItem?.start, editItem?.end);

  return (
    <div className="mb-6 space-y-4">
      {current && t && (
        <Panel className={cn('overflow-hidden p-5 sm:p-6', t.expired && 'ring-1 ring-amber-400/50')}>
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-fg2"><CalendarClock size={12} /> Running committee</div>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-display text-2xl text-fg">{current.label}</span>
                <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold', t.expired ? 'bg-amber-500/15 text-amber-600' : 'bg-emerald-500/12 text-emerald-600')}>
                  {t.expired ? <AlertTriangle size={12} /> : <CalendarCheck size={12} />} {termLeft(t)}
                </span>
                {current.is_current && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-accent">
                    <Star size={10} /> Active on site
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-fg2">Runs <b className="text-fg">{day(t.start)}</b> → <b className="text-fg">{day(t.end)}</b> · {t.months} month term</p>
              {!current.members && (
                <p className="mt-2 max-w-xl rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                  Nobody is in {current.label} yet, so the Team page says its team is not announced. Add people below (or from Applications) and they appear at once.
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={onLaunch} className="btn-primary !px-4 !py-2.5 text-xs"><Rocket size={14} /> {t.expired ? 'Launch the next committee' : 'Launch new committee'}</button>
              <button onClick={() => setEditItem({ oldLabel: current.label, label: current.label, start: t.start || '', end: t.end || '', is_current: true })} className="btn-outline !px-4 !py-2.5 text-xs"><Pencil size={14} /> Edit committee</button>
              <button onClick={() => setDates({ label: current.label, start: t.start, end: t.end })} className="btn-outline !px-4 !py-2.5 text-xs"><CalendarRange size={14} /> Change dates</button>
              <button onClick={() => extend(current.label)} disabled={busy === current.label} className="btn-outline !px-4 !py-2.5 text-xs disabled:opacity-50"><PlusCircle size={14} /> Extend 6 months</button>
            </div>
          </div>
          <div className="mt-5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-line"><div className={cn('h-full rounded-full transition-all', t.expired ? 'bg-amber-500' : 'bg-gradient-to-r from-emerald-500 to-tech')} style={{ width: `${t.expired ? 100 : progress}%` }} /></div>
            <div className="mt-1.5 flex justify-between font-mono text-[10px] uppercase tracking-wider text-muted"><span>{t.started ? 'In term' : `Starts ${day(t.start)}`}</span><span>{progress}% elapsed</span></div>
          </div>
          {t.expired && <p className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">The {current.label} term ended on {day(t.end)}. Launch the next committee and bring the continuing people across — the old one stays on the Team page as history.</p>}
        </Panel>
      )}

      <div className="grid gap-3 md:grid-cols-4">
        {STEPS.map(([Icon, title, d], i) => (
          <Panel key={title} className="relative p-4">
            <span className="absolute right-3 top-3 font-display text-3xl text-line">{i + 1}</span>
            <span className="grid size-9 place-items-center rounded-xl bg-accent/10 text-accent"><Icon size={17} /></span>
            <div className="mt-3 text-sm font-semibold text-fg">{title}</div>
            <p className="mt-1 text-xs leading-5 text-fg2">{d}</p>
          </Panel>
        ))}
      </div>

      <Panel className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="text-lg text-fg">Committees</h3><p className="text-xs text-muted">Two a year, six months each. You can select which committee is currently displayed on the website.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            {list.length > 0 && (
              <div className="relative">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search committees" placeholder="Search committees…" className={`${inputCls} !w-48 !rounded-full !py-2 pl-9 text-xs`} />
              </div>
            )}
            <button onClick={onLaunch} className="btn-primary !px-5 !py-2.5 text-xs"><Rocket size={14} /> Launch new committee</button>
          </div>
        </div>
        {list.length === 0 ? <p className="text-sm text-muted">No committee yet. Launch the first one.</p> : filteredList.length === 0 ? <p className="text-sm text-muted">No matching committees.</p> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredList.map((s) => (
              <div key={s.label} className={cn('rounded-2xl border p-4 transition', s.is_current ? 'border-accent bg-accent/5 ring-1 ring-accent/30' : 'border-line')}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-xl text-fg">{s.label}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-fg2"><Users size={13} /> {s.members} {s.members === 1 ? 'person' : 'people'}</div>
                    {s.term && (
                      <div className={cn('mt-1.5 flex items-center gap-1.5 text-[11px]', s.term.expired ? 'text-muted' : 'text-fg2')}>
                        <CalendarClock size={12} /> {day(s.term.start)} – {day(s.term.end)} · {termLeft(s.term)}
                      </div>
                    )}
                  </div>
                  {s.is_current && <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-white"><Star size={10} /> Current</span>}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button onClick={() => onOpen(s.label)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 transition hover:border-tech hover:text-tech">View people</button>
                  <button onClick={() => onTransfer(s.label)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 transition hover:border-tech hover:text-tech">Copy people to…</button>
                  <button onClick={() => setEditItem({ oldLabel: s.label, label: s.label, start: s.term?.start || '', end: s.term?.end || '', is_current: !!s.is_current })} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 transition hover:border-tech hover:text-tech"><Pencil size={12} /> Edit</button>
                  {!s.is_current && (
                    <button disabled={busy === s.label} onClick={() => handleMakeCurrent(s.label)} title="Set as the active committee shown on the website" className="rounded-lg border border-accent/40 bg-accent/5 px-2.5 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent hover:text-white disabled:opacity-50">Set as Current</button>
                  )}
                  <button disabled={!s.members} onClick={() => saveFile(`/committees/${encodeURIComponent(s.label)}/export`, { format: 'xlsx' }, `committee-${s.label.replace(/\s+/g, '-')}.xlsx`)} title="The people list as an Excel workbook" className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 transition hover:border-tech hover:text-tech disabled:opacity-40"><FileSpreadsheet size={12} /> Excel</button>
                  <button disabled={!s.members} onClick={() => saveFile(`/committees/${encodeURIComponent(s.label)}/zip`, {}, `committee-${s.label.replace(/\s+/g, '-')}.zip`)} title="List and every picture in full quality" className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 transition hover:border-tech hover:text-tech disabled:opacity-40">Download</button>
                  {canDelete(user) && <button disabled={busy === s.label} onClick={() => del(s)} aria-label={`Delete ${s.label}`} className="ml-auto grid size-8 place-items-center rounded-lg text-fg2 transition hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50"><Trash2 size={15} /></button>}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-4 text-xs text-muted">Not sure who to select yet? <Link to="/admin/applications" className="font-semibold text-tech">Open Applications</Link></p>
      </Panel>

      {/* Edit Committee Drawer */}
      <Drawer open={!!editItem} title={`Edit Committee: ${editItem?.oldLabel || ''}`} onClose={() => setEditItem(null)}
        footer={<>
          <button onClick={() => setEditItem(null)} className="btn-outline !px-5 !py-2.5 text-xs">Cancel</button>
          <button onClick={saveEdit} disabled={editSaving || !editItem?.label?.trim() || (editItem?.start && editItem?.end && editItem.end <= editItem.start)} className="btn-primary !px-5 !py-2.5 text-xs disabled:opacity-50">{editSaving ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />} Save changes</button>
        </>}>
        <div className="space-y-5">
          <p className="text-sm leading-6 text-fg2">Modify committee name, term dates, or toggle current active status.</p>
          <div>
            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.14em] text-fg2">Committee Name</label>
            <input className={inputCls} value={editItem?.label || ''} onChange={(e) => setEditItem((d) => ({ ...d, label: e.target.value }))} placeholder="e.g. Winter 2026 or Executive Committee 2026" />
            <p className="mt-1 text-[11px] text-muted">Renaming will automatically update all members assigned to this committee.</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <label className="block"><span className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.14em] text-fg2">First day</span>
              <input className={inputCls} type="date" value={editItem?.start || ''} onChange={(e) => setEditItem((d) => ({ ...d, start: e.target.value }))} /></label>
            <label className="block"><span className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.14em] text-fg2">Last day</span>
              <input className={inputCls} type="date" value={editItem?.end || ''} onChange={(e) => setEditItem((d) => ({ ...d, end: e.target.value }))} /></label>
          </div>
          {editItemDays > 0 && <p className="text-xs text-fg2">Term duration: {editItemDays} days · about {Math.max(1, Math.round(editItemDays / 30.44))} months.</p>}
          {editItem?.start && editItem?.end && editItem.end <= editItem.start && <p className="text-xs font-medium text-red-500">The last day has to be after the first day.</p>}

          <div className="rounded-2xl border border-line bg-surface p-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={!!editItem?.is_current} onChange={(e) => setEditItem((d) => ({ ...d, is_current: e.target.checked }))} className="size-4 rounded accent-[#1F4FD8] cursor-pointer" />
              <div>
                <div className="text-sm font-semibold text-fg">Set as Current Committee</div>
                <div className="text-xs text-muted">Displays this committee as the active one on the public website. An empty committee is shown too — the Team page then says that its team is not announced yet.</div>
              </div>
            </label>
          </div>
        </div>
      </Drawer>

      {/* Date-only Drawer */}
      <Drawer open={!!dates} title={`Dates of ${dates?.label || ''}`} onClose={() => setDates(null)}
        footer={<>
          <button onClick={() => setDates(null)} className="btn-outline !px-5 !py-2.5 text-xs">Cancel</button>
          <button onClick={saveDates} disabled={saving || !dates?.start || !dates?.end || dates.end <= dates.start} className="btn-primary !px-5 !py-2.5 text-xs disabled:opacity-50">{saving ? <Loader2 size={14} className="animate-spin" /> : <CalendarRange size={14} />} Save dates</button>
        </>}>
        <p className="mb-5 text-sm leading-6 text-fg2">The first and last day of <b className="text-fg">{dates?.label}</b>. Its people, pictures and place on the Team page stay the same.</p>
        <div className="grid grid-cols-2 gap-4">
          <label className="block"><span className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.14em] text-fg2">First day</span>
            <input className={inputCls} type="date" value={dates?.start || ''} onChange={(e) => setDates((d) => ({ ...d, start: e.target.value }))} /></label>
          <label className="block"><span className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.14em] text-fg2">Last day</span>
            <input className={inputCls} type="date" value={dates?.end || ''} onChange={(e) => setDates((d) => ({ ...d, end: e.target.value }))} /></label>
        </div>
        {editedDays > 0 && <p className="mt-4 text-xs text-fg2">That is {editedDays} days · about {Math.max(1, Math.round(editedDays / 30.44))} months.</p>}
        {dates?.start && dates?.end && dates.end <= dates.start && <p className="mt-4 text-xs font-medium text-red-500">The last day has to be after the first day.</p>}
      </Drawer>
    </div>
  );
}
