import Select from './Select';
import { thumb, downloadUrl } from '../lib/img';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Crown, Users, Megaphone, Check, X, Pencil, Trash2, Download, Loader2, UserCheck, Search, FileSpreadsheet, FileText, FileType2, Mail, Phone, Hash, GraduationCap, Building2, User, CalendarDays, Sparkles, Briefcase, ExternalLink, Eye, Share2, EyeOff } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import useStore, { api } from '../context/store';
import { askConfirm, toastTrashed } from '../admin/ui';
import { cn } from '../lib/cn';
import { Donut, HBars, VBars, tally } from '../admin/charts';
import { POSTS } from '../lib/posts';
import { saveFile } from '../lib/download';
import ApplicationsTable from '../admin/ApplicationsTable';
import { canDelete } from '../admin/roles';
import { Field, PhotoDrop, DEPARTMENTS, BATCHES } from './join/shared';
import { compressImage } from '../lib/compressImage';


const STATUS_STYLE = {
  pending: 'bg-amber-500/15 text-amber-600',
  approved: 'bg-emerald-500/15 text-emerald-600',
  rejected: 'bg-red-500/15 text-red-600',
};

// a leading ' stops spreadsheets from running text such as =HYPERLINK(...) as a formula
const csvCell = (v) => { let s = String(Array.isArray(v) ? v.join('; ') : v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };

function exportCsv(rows, type) {
  const cols = ['full_name', 'student_id', 'batch', 'department', 'phone', 'email', 'gender', type === 'committee' ? 'post' : 'interests', 'experience', 'status', 'created_at'];
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `${type}-applications.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function defaultSession() {
  const d = new Date();
  return `${d.getMonth() < 6 ? 'Summer' : 'Winter'} ${d.getFullYear()}`;
}

function Tile({ icon: Icon, label, children, wide }) {
  return (
    <div className={cn('flex gap-3 rounded-2xl border border-line bg-surface p-3.5', wide && 'sm:col-span-2')}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon size={16} /></span>
      <div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">{label}</div><div className="mt-0.5 break-words text-sm font-medium text-fg">{children}</div></div>
    </div>
  );
}

/** Everything about one applicant in a pop-up, with the same actions as the card. */
function ApplicantModal({ r, onClose, onApprove, onReject, onTrash, onPick, onEdit, busy }) {
  const user = useStore((s) => s.user);
  const [zoom, setZoom] = useState(false); // full-screen photo viewer
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && (zoom ? setZoom(false) : onClose());
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, zoom]);
  const typeName = { committee: 'Committee applicant', ambassador: 'Department ambassador', general: 'General member' }[r.type] || r.type;
  return createPortal(
    <div className="fixed inset-0 z-[350] grid place-items-center p-4">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
      <motion.div role="dialog" aria-label={`${r.full_name} application`} initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-bg shadow-[var(--shadow-xl)]">
        <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 z-10 grid size-9 place-items-center rounded-full bg-black/30 text-white backdrop-blur hover:bg-black/50"><X size={18} /></button>
        <div className="overflow-y-auto">
          <div className="relative px-6 pb-6 pt-8 text-white" style={{ background: 'linear-gradient(120deg,#0A1A4A,#1F4FD8 70%,#17A2D8)' }}>
            <div className="flex flex-wrap items-center gap-5">
              <div className="size-28 shrink-0 overflow-hidden rounded-3xl bg-white/15 ring-4 ring-white/25">
                {r.photo_url ? <button type="button" onClick={() => setZoom(true)} aria-label="View full-size photo" className="group relative block size-full cursor-zoom-in"><img src={thumb(r.photo_url, 280)} alt={r.full_name} className="size-full object-cover transition duration-500 group-hover:scale-105" /><span className="absolute inset-0 grid place-items-center bg-black/35 text-white opacity-0 transition group-hover:opacity-100"><Eye size={20} /></span></button>
                  : <div className="grid size-full place-items-center font-display text-4xl">{r.full_name[0]}</div>}
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-block rounded-full bg-white/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em]">{typeName}</span>
                <h3 className="mt-2 font-display text-3xl leading-tight">{r.full_name}</h3>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/80">
                  <span className={cn('rounded-full px-2.5 py-0.5 font-mono uppercase tracking-wider', r.status === 'approved' ? 'bg-emerald-400/90 text-emerald-950' : r.status === 'rejected' ? 'bg-red-400/90 text-red-950' : 'bg-amber-300 text-amber-950')}>{r.status}</span>
                  <span>{r.department} · {r.batch}th batch</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-3 p-6 sm:grid-cols-2">
            {r.post && <Tile icon={Briefcase} label="Post applied for" wide>{r.post}</Tile>}
            <Tile icon={Hash} label="Student ID">{r.student_id}</Tile>
            <Tile icon={Building2} label="Department">{r.department}</Tile>
            <Tile icon={GraduationCap} label="Batch">{r.batch}</Tile>
            {r.gender && <Tile icon={User} label="Gender">{r.gender}</Tile>}
            <Tile icon={Phone} label="Phone"><a href={`tel:${r.phone}`} className="hover:text-tech">{r.phone}</a></Tile>
            <Tile icon={Mail} label="Email"><a href={`mailto:${r.email}`} className="hover:text-tech">{r.email}</a></Tile>
            {(r.interests || []).length > 0 && (
              <Tile icon={Sparkles} label="Interests" wide>
                <span className="flex flex-wrap gap-1.5">{r.interests.map((i) => <span key={i} className="rounded-full bg-tech/10 px-2.5 py-1 text-xs text-tech">{i}</span>)}</span>
              </Tile>
            )}
            {r.experience && <Tile icon={Briefcase} label="Experience">{r.experience}</Tile>}
            <Tile icon={CalendarDays} label="Applied on">{r.created_at && new Date(r.created_at).toLocaleString()}</Tile>
            {r.note && <Tile icon={Mail} label="Note from the applicant" wide><span className="whitespace-pre-line font-normal leading-6 text-fg2">{r.note}</span></Tile>}
            {r.photo_url && <button type="button" onClick={() => setZoom(true)} className="flex items-center gap-2 text-xs font-semibold text-tech sm:col-span-2"><ExternalLink size={13} /> View full-size photo</button>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line bg-surface px-6 py-4">
          {r.type !== 'general'
            ? <button disabled={busy} onClick={onPick} className="flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"><UserCheck size={14} /> Select for session</button>
            : <button disabled={busy || r.status === 'approved'} onClick={onApprove} className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"><Check size={14} /> Approve</button>}
          <button disabled={busy} onClick={onEdit} className="flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech disabled:opacity-40"><Pencil size={14} /> Edit details</button>
          <button disabled={busy || r.status === 'rejected'} onClick={onReject} className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-600 disabled:opacity-40"><X size={14} /> Reject</button>
          {canDelete(user) && <button disabled={busy} onClick={onTrash} className="ml-auto flex items-center gap-1.5 rounded-lg bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-600"><Trash2 size={14} /> Trash</button>}
        </div>
      </motion.div>
      {zoom && r.photo_url && (
        <div className="fixed inset-0 z-[380] grid place-items-center bg-black/90 p-4" onClick={() => setZoom(false)} role="dialog" aria-label={`${r.full_name} photo`}>
          <button type="button" onClick={() => setZoom(false)} aria-label="Close photo" className="absolute right-5 top-5 grid size-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"><X size={20} /></button>
          <img src={r.photo_url} alt={r.full_name} onClick={(e) => e.stopPropagation()} className="max-h-[88vh] max-w-[94vw] rounded-2xl object-contain shadow-2xl" />
          <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-white/10 px-5 py-2 text-sm text-white backdrop-blur">
            <span className="font-medium">{r.full_name}</span>
            {/^(https?:)?\/|^\/uploads\//.test(r.photo_url) && <a href={downloadUrl(r.photo_url, r.full_name)} download target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-white/80 underline decoration-dotted underline-offset-2 hover:text-white">Download full quality</a>}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

const EDIT_INPUT = 'w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg outline-none transition focus:border-tech focus:ring-4 focus:ring-tech/15';

/** The admin corrects what the applicant typed (a wrong phone, ID, batch, department or photo). The Team member follows. */
function EditApplicantModal({ r, onClose }) {
  const { updateRegistration, uploadApplicantPhoto } = useStore(useShallow((s) => ({ updateRegistration: s.updateRegistration, uploadApplicantPhoto: s.uploadApplicantPhoto })));
  const [f, setF] = useState({ full_name: r.full_name || '', student_id: r.student_id || '', batch: r.batch || '', department: r.department || '', phone: r.phone || '', email: r.email || '', gender: r.gender || '', post: r.post || '', experience: r.experience || '', note: r.note || '', photo_url: r.photo_url || '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, saving]);

  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const batches = BATCHES.includes(f.batch) || !f.batch ? BATCHES : [f.batch, ...BATCHES];
  const posts = !f.post || POSTS.includes(f.post) ? POSTS : [f.post, ...POSTS];

  const onPhoto = async (file) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return toast.error('Please choose a JPG or PNG image');
    setUploading(true);
    try {
      const small = await compressImage(file, { max: 1200 });
      if (small.size > 3 * 1024 * 1024) return toast.error('Image is still too large, please pick another photo');
      const url = await uploadApplicantPhoto(small);
      setF((x) => ({ ...x, photo_url: url })); setErrors((x) => ({ ...x, photo_url: undefined }));
    } catch (e) { toast.error(e.response?.data?.error || 'Photo upload failed'); } finally { setUploading(false); }
  };

  const save = async (e) => {
    e.preventDefault();
    if (saving || uploading) return;
    setSaving(true);
    try {
      const body = { ...f };
      if (r.type !== 'committee') delete body.post; // an ambassador's post is fixed and a general member has none
      await updateRegistration(r.id, body);
      toast.success('Details saved');
      onClose();
    } catch (err) {
      setErrors(err.response?.data?.fields || {});
      toast.error(err.response?.data?.error || 'Could not save');
    }
    setSaving(false);
  };

  return createPortal(
    <div className="fixed inset-0 z-[360] grid place-items-center p-4">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => !saving && onClose()} className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
      <motion.form onSubmit={save} role="dialog" aria-label={`Edit ${r.full_name}`} initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-bg shadow-[var(--shadow-xl)]">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div><h3 className="font-display text-xl text-fg">Edit details</h3><p className="text-xs text-muted">Fix what the applicant typed. If they are already on the Team page, it is updated too.</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full text-fg2 hover:bg-accent/10"><X size={18} /></button>
        </div>
        <div className="grid gap-4 overflow-y-auto p-6 sm:grid-cols-2">
          <Field label="Full name" required error={errors.full_name} className="sm:col-span-2"><input value={f.full_name} onChange={set('full_name')} maxLength={100} className={EDIT_INPUT} /></Field>
          <Field label="Student ID" required error={errors.student_id}><input value={f.student_id} onChange={set('student_id')} maxLength={30} className={EDIT_INPUT} /></Field>
          <Field label="Batch" required error={errors.batch}>
            <Select aria-label="Batch" value={f.batch} onChange={set('batch')} className={EDIT_INPUT}>{batches.map((b) => <option key={b} value={b}>{b}</option>)}</Select>
          </Field>
          <Field label="Department" required error={errors.department}>
            <Select aria-label="Department" value={f.department} onChange={set('department')} className={EDIT_INPUT}>{DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</Select>
          </Field>
          <Field label="Gender" error={errors.gender}>
            <Select aria-label="Gender" value={f.gender} onChange={set('gender')} className={EDIT_INPUT}><option value="">Not given</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></Select>
          </Field>
          <Field label="Phone" required error={errors.phone}><input value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={20} className={EDIT_INPUT} /></Field>
          <Field label="Email" required error={errors.email}><input type="email" value={f.email} onChange={set('email')} maxLength={100} className={EDIT_INPUT} /></Field>
          {r.type === 'committee' && (
            <Field label="Post applied for" required error={errors.post} className="sm:col-span-2">
              <Select aria-label="Post applied for" value={f.post} onChange={set('post')} className={EDIT_INPUT}>{posts.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
            </Field>
          )}
          {r.type === 'general' && <Field label="Experience" error={errors.experience}><input value={f.experience} onChange={set('experience')} maxLength={20} className={EDIT_INPUT} /></Field>}
          <Field label="Note" error={errors.note} className="sm:col-span-2"><textarea value={f.note} onChange={set('note')} maxLength={600} rows={3} className={EDIT_INPUT} /></Field>
          <div className="sm:col-span-2"><PhotoDrop value={f.photo_url} onFile={onPhoto} uploading={uploading} error={errors.photo_url} optional={r.type === 'general'} /></div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-surface px-6 py-4">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-line px-4 py-2 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech">Cancel</button>
          <button type="submit" disabled={saving || uploading} className="flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save changes</button>
        </div>
      </motion.form>
    </div>,
    document.body,
  );
}


function Card({ r, selected, onToggle, onShare, sharing }) {
  const { setRegistrationStatus, setRegistrationPost, deleteRegistration, selectRegistration } = useStore(useShallow((s) => ({ setRegistrationStatus: s.setRegistrationStatus, setRegistrationPost: s.setRegistrationPost, deleteRegistration: s.deleteRegistration, selectRegistration: s.selectRegistration })));
  const user = useStore((s) => s.user);
  const sessions = useStore((st) => st.sessions);
  const currentSessionName = useMemo(() => {
    const cur = sessions.find((s) => s.is_current);
    if (cur) return cur.label;
    const withPeople = sessions.find((s) => s.members > 0);
    if (withPeople) return withPeople.label;
    return sessions[0]?.label || defaultSession();
  }, [sessions]);

  const [picking, setPicking] = useState(false);
  const [session, setSession] = useState(currentSessionName);
  const [position, setPosition] = useState(r.post || POSTS[0]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(false);
  const [editing, setEditing] = useState(false);
  const sessionNames = useStore((st) => st.sessions).map((x) => x.label);

  useEffect(() => {
    if (!session && currentSessionName) {
      setSession(currentSessionName);
    }
  }, [currentSessionName, session]);

  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); toast.success(ok); } catch (e) { toast.error(e.response?.data?.error || e.message); }
    setBusy(false);
  };

  const confirmSelect = async () => {
    const targetSession = (session || currentSessionName || '').trim();
    if (!targetSession) {
      toast.error('Please choose a committee session');
      return;
    }
    const label = r.type === 'committee' ? position : 'Department Ambassador';
    if (!(await askConfirm({ title: `Select ${r.full_name}?`, message: `${r.type === 'committee' && r.post && r.post !== label ? `${r.full_name} applied for ${r.post}, and will be placed as ${label}` : `${r.full_name} will be placed as ${label}`} on the ${targetSession} Team. They stay hidden from the website until you share the team, and they get a congratulations email.`, confirmText: 'Yes, select' }))) return;
    run(async () => {
      await selectRegistration(r.id, { session: targetSession, position });
      setPicking(false); setView(false);
    }, `${r.full_name} added as ${label} — hidden until you share the team`);
  };
  const changePost = async (next) => {
    if (!next || next === r.post) return;
    if (!(await askConfirm({ title: `Change post for ${r.full_name}?`, message: `From ${r.post || 'no post'} to ${next}. You can still pick a different post when you select them.`, confirmText: 'Yes, change' }))) return;
    run(() => setRegistrationPost(r.id, next), `Post changed to ${next}`);
  };
  const approve = async () => {
    if (!(await askConfirm({ title: `Approve ${r.full_name}?`, message: 'Their application will be marked as approved.', confirmText: 'Yes, approve' }))) return;
    run(() => setRegistrationStatus(r.id, 'approved'), 'Approved');
  };
  const reject = async () => {
    if (!(await askConfirm({ title: `Reject ${r.full_name}?`, message: 'They will receive a polite email saying the application was not accepted.', confirmText: 'Yes, reject', danger: true }))) return;
    run(() => setRegistrationStatus(r.id, 'rejected'), 'Rejected');
  };
  const trash = async () => {
    if (!(await askConfirm({ title: `Delete ${r.full_name}'s application?`, message: 'It will be moved to the Trash. You can restore it for 20 days.', confirmText: 'Move to Trash', danger: true }))) return;
    setBusy(true);
    try { await deleteRegistration(r.id); setView(false); toastTrashed('Application', () => useStore.getState().restoreTrash('registrations', r.id)); } catch (e) { toast.error(e.response?.data?.error || 'Could not delete'); }
    setBusy(false);
  };

  const inputCls = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg outline-none focus:border-tech';

  return (
    <div className={cn('relative min-w-0 rounded-2xl border bg-surface p-5 transition', selected ? 'border-accent ring-2 ring-accent/30' : 'border-line')}>
      <label className="absolute right-4 top-4 cursor-pointer" title="Select for bulk actions">
        <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${r.full_name}`} className="size-4 cursor-pointer accent-[#1F4FD8]" />
      </label>
      <div className="flex gap-4 pr-6">
        <button type="button" onClick={() => setView(true)} aria-label={`View ${r.full_name}`} className="group relative size-16 shrink-0 overflow-hidden rounded-xl bg-alt ring-1 ring-line transition hover:ring-2 hover:ring-accent">
          {r.photo_url ? <img loading="lazy" decoding="async" src={thumb(r.photo_url, 200)} alt={r.full_name} className="size-full object-cover" />
            : <div className="grid size-full place-items-center font-display text-lg text-muted">{r.full_name[0]}</div>}
          <span className="absolute inset-0 grid place-items-center bg-[#0A1A4A]/55 text-white opacity-0 transition group-hover:opacity-100"><Eye size={18} /></span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display text-lg text-fg"><button type="button" onClick={() => setView(true)} className="text-left hover:text-tech">{r.full_name}</button></h4>
            <span className={cn('rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider', STATUS_STYLE[r.status])}>{r.status}</span>
            {r.member_id && r.member_public === false && <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-600">Not public</span>}
          </div>
          <p className="mt-0.5 text-xs text-muted">{r.department} · {r.batch}th batch · ID {r.student_id}</p>
          <p className="mt-0.5 break-all text-xs text-fg2">{r.email} · {r.phone}</p>
        </div>
      </div>

      {r.type !== 'general' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-fg2">
          {r.type === 'committee' ? (
            <>
              <span>Post:</span>
              <Select value={r.post || ''} onChange={(e) => changePost(e.target.value)} className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-fg">
                {[...new Set([r.post, ...POSTS].filter(Boolean))].map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </>
          ) : <span>Applied for <b className="text-fg">{r.post}</b></span>}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(r.interests || []).map((i) => <span key={i} className="rounded-full bg-tech/10 px-2.5 py-1 text-[11px] text-tech">{i}</span>)}
          {r.experience && <span className="rounded-full bg-alt px-2.5 py-1 text-[11px] text-fg2">{r.experience}</span>}
        </div>
      )}
      {r.note && <p className="mt-3 rounded-lg bg-alt p-3 text-xs leading-6 text-fg2">{r.note}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2"><button onClick={() => setView(true)} className="flex items-center gap-1.5 text-xs font-semibold text-tech"><Eye size={14} /> View all details</button><button onClick={() => setEditing(true)} className="flex items-center gap-1.5 text-xs font-semibold text-fg2 hover:text-tech"><Pencil size={14} /> Edit details</button></div>
      <AnimatePresence>{view && <ApplicantModal r={r} busy={busy} onClose={() => setView(false)} onApprove={approve} onReject={reject} onTrash={trash} onPick={() => { setView(false); setPicking(true); }} onEdit={() => { setView(false); setEditing(true); }} />}</AnimatePresence>
      <AnimatePresence>{editing && <EditApplicantModal r={r} onClose={() => setEditing(false)} />}</AnimatePresence>

      {picking && (
        <div className="mt-4 grid gap-3 rounded-xl border border-accent/30 bg-accent/5 p-4 sm:grid-cols-2">
          <label className="text-xs text-fg2">Session
            {sessions?.length > 0 ? (
              <Select className={cn(inputCls, 'mt-1')} value={session || currentSessionName} onChange={(e) => setSession(e.target.value)}>
                {sessions.map((s) => (
                  <option key={s.label} value={s.label}>
                    {s.label} {s.is_current ? '★ Current' : ''}
                  </option>
                ))}
              </Select>
            ) : (
              <>
                <input list="session-list" className={cn(inputCls, 'mt-1')} value={session} onChange={(e) => setSession(e.target.value)} placeholder="e.g. Winter 2026" />
                <datalist id="session-list">{sessionNames.map((n) => <option key={n} value={n} />)}</datalist>
              </>
            )}
          </label>
          {r.type === 'committee' ? <label className="text-xs text-fg2">Post (President, VP, …)
            <Select className={cn(inputCls, 'mt-1')} value={position} onChange={(e) => setPosition(e.target.value)}>
              {[...new Set([r.post, ...POSTS].filter(Boolean))].map((p) => <option key={p}>{p}</option>)}
            </Select>
          </label> : <p className="self-end text-xs text-fg2">Listed as <b className="text-fg">{r.department} Ambassador</b> on the Ambassadors page.</p>}
          <div className="flex gap-2 sm:col-span-2">
            <button disabled={busy || !(session || currentSessionName)?.trim()} onClick={confirmSelect}
              className="flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <UserCheck size={13} />} Confirm & add to Team
            </button>
            <button onClick={() => setPicking(false)} className="rounded-lg border border-line px-4 py-2 text-xs text-fg2">Cancel</button>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        {r.type !== 'general' ? (
          <button disabled={busy} onClick={() => setPicking((p) => !p)}
            className="flex items-center gap-1.5 rounded-lg bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/20">
            {r.type === 'ambassador' ? <Megaphone size={13} /> : <Crown size={13} />} Select for session
          </button>
        ) : (
          <button disabled={busy || r.status === 'approved'} onClick={approve}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-600 disabled:opacity-40">
            <Check size={13} /> Approve
          </button>
        )}
        {r.member_id && r.member_public === false && (
          <button disabled={busy || sharing} onClick={onShare}
            className="flex items-center gap-1.5 rounded-lg bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/20 disabled:opacity-40">
            <Share2 size={13} /> Share to public
          </button>
        )}
        <button disabled={busy || r.status === 'rejected'} onClick={reject}
          className="flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 disabled:opacity-40">
          <X size={13} /> Reject
        </button>
        {canDelete(user) && <button disabled={busy} onClick={trash}
          className="ml-auto flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-600">
          <Trash2 size={13} /> Trash
        </button>}
      </div>
    </div>
  );
}

/** Download the applications that match the current filters as a PDF, Word, Excel or CSV file. */
async function exportDoc(format, { type, status, q, ids }) {
  try {
    const { data } = await api.get('/registrations/export', { params: { format, type, status, q, ids: ids?.join(',') || undefined }, responseType: 'blob' });
    const url = URL.createObjectURL(data);
    const a = Object.assign(document.createElement('a'), { href: url, download: `applications-${type}-${new Date().toISOString().slice(0, 10)}.${format}` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch { toast.error('Could not export. Please try again.'); }
}

async function emailDoc(format, filters, to) {
  try {
    const { data } = await api.post('/registrations/export/email', { format, ...filters, to: to || undefined });
    toast.success(`Sent ${data.count} application${data.count === 1 ? '' : 's'} to ${data.to}`);
  } catch (e) { toast.error(e.response?.data?.error || 'Could not send the email'); }
}

/** Charts for the applications in the current tab: who they are, from where, and how many per day. */
function Insights({ rows }) {
  const [open, setOpen] = useState(true);
  const status = ['pending', 'approved', 'rejected'].map((s) => ({ name: s, value: rows.filter((r) => r.status === s).length }));
  const dept = tally(rows, (r) => r.department).slice(0, 7);
  const batch = tally(rows, (r) => (r.batch ? `${r.batch}th` : '')).slice(0, 7);
  const days = Array.from({ length: 10 }, (_, i) => { const d = new Date(Date.now() - (9 - i) * 864e5); return d.toISOString().slice(0, 10); })
    .map((d) => ({ name: d.slice(5), value: rows.filter((r) => String(r.created_at).slice(0, 10) === d).length }));
  return (
    <div className="mb-5 rounded-2xl border border-line bg-surface">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between px-5 py-3.5 text-left">
        <span className="font-display text-lg text-fg">Insights <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-muted">{rows.length} applicants</span></span>
        <span className="text-xs font-semibold text-tech">{open ? 'Hide charts' : 'Show charts'}</span>
      </button>
      {open && rows.length > 0 && (
        <div className="grid gap-6 border-t border-line p-5 md:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0">
          <div><h4 className="mb-1 text-sm font-semibold text-fg2">Status</h4><Donut data={status} colors={['#F5A524', '#18A957', '#EF6B8A']} height={160} /></div>
          <div><h4 className="mb-1 text-sm font-semibold text-fg2">By department</h4><HBars data={dept} color="#1F4FD8" /></div>
          <div><h4 className="mb-1 text-sm font-semibold text-fg2">By batch</h4><HBars data={batch} color="#17A2D8" /></div>
          <div><h4 className="mb-1 text-sm font-semibold text-fg2">Last 10 days</h4><VBars data={days} height={170} /></div>
        </div>
      )}
    </div>
  );
}

export default function AdminApplications() {
  const user = useStore((s) => s.user);
  const { registrations, fetchRegistrations, shareMembers } = useStore(useShallow((s) => ({ registrations: s.registrations, fetchRegistrations: s.fetchRegistrations, shareMembers: s.shareMembers })));
  const [type, setType] = useState('committee');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [allTypes, setAllTypes] = useState(false);
  const [mailTo, setMailTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [view, setView] = useState('cards'); // cards for actions, table for the full sheet

  // applicants whose team row is still hidden from the public Team page
  const unshared = useMemo(() => registrations.filter((r) => r.type === type && r.member_id && r.member_public === false), [registrations, type]);

  useEffect(() => {
    fetchRegistrations().catch(() => toast.error('Could not load applications')).finally(() => setLoading(false));
  }, []);

  const rows = useMemo(() => registrations
    .filter((r) => r.type === type && (status === 'all' || r.status === status))
    .filter((r) => !q || `${r.full_name} ${r.email} ${r.student_id}`.toLowerCase().includes(q.toLowerCase())),
  [registrations, type, status, q]);

  const picked = useMemo(() => rows.filter((r) => sel.has(r.id)), [rows, sel]);
  const pickedUnshared = useMemo(() => picked.filter((r) => r.member_id && r.member_public === false), [picked]);
  const allPicked = rows.length > 0 && picked.length === rows.length;
  const toggle = (id) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSel(allPicked ? new Set() : new Set(rows.map((r) => r.id)));
  useEffect(() => { setSel(new Set()); }, [type]);

  /** Run one action over every selected application, after a yes/no popup, and say how many worked. */
  const bulk = async (kind) => {
    const targets = kind === 'approve' ? picked.filter((r) => r.type === 'general' && r.status !== 'approved')
      : kind === 'reject' ? picked.filter((r) => r.status !== 'rejected') : picked;
    if (!targets.length) return toast('Nothing to change in the selected applications');
    const n = targets.length;
    const copy = {
      approve: { title: `Approve ${n} application${n === 1 ? '' : 's'}?`, message: 'They will be marked as approved.', confirmText: `Yes, approve ${n}` },
      reject: { title: `Reject ${n} application${n === 1 ? '' : 's'}?`, message: 'Each applicant gets a polite rejection email.', confirmText: `Yes, reject ${n}`, danger: true },
      trash: { title: `Move ${n} application${n === 1 ? '' : 's'} to Trash?`, message: 'You can restore them from the Trash for 20 days.', confirmText: `Move ${n} to Trash`, danger: true },
    }[kind];
    if (!(await askConfirm(copy))) return;
    setBulkBusy(true);
    const { setRegistrationStatus, deleteRegistration } = useStore.getState();
    let ok = 0;
    for (const r of targets) {
      try { await (kind === 'trash' ? deleteRegistration(r.id) : setRegistrationStatus(r.id, kind === 'approve' ? 'approved' : 'rejected')); ok += 1; } catch { /* counted below */ }
    }
    setBulkBusy(false);
    setSel(new Set());
    (ok === n ? toast.success : toast.error)(`${ok} of ${n} ${kind === 'trash' ? 'moved to Trash' : kind === 'approve' ? 'approved' : 'rejected'}`);
  };

  /** Put the people behind these applications on the public Team page — sharing keeps the row, post and photo editable. */
  const shareToPublic = async (list) => {
    const people = (list || []).filter((r) => r.member_id && r.member_public === false);
    if (!people.length) return toast('Nobody here is waiting to be shared');
    setSharing(true);
    try {
      const res = await shareMembers(people.map((r) => r.member_id), true);
      await fetchRegistrations().catch(() => {}); // refresh the "Not public" badges
      toast.success(`${res.shared} ${res.shared === 1 ? 'person is' : 'people are'} on the public Team page now`);
    } catch (e) { toast.error(e.response?.data?.error || 'Could not share the team'); }
    setSharing(false);
  };

  const count = (t) => registrations.filter((r) => r.type === t).length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-bold">Applications</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="mr-1 flex cursor-pointer items-center gap-2 text-xs text-fg2"><input type="checkbox" checked={allTypes} onChange={(e) => setAllTypes(e.target.checked)} className="accent-[#1F4FD8]" /> All types in PDF/Word</label>
          <button onClick={() => saveFile('/registrations/zip', { type: allTypes ? 'all' : type, status, q }, `applications-${allTypes ? 'all' : type}.zip`)} disabled={!rows.length} title="The list as PDF, Word and CSV plus every applicant's photo in full quality" className="flex items-center gap-2 rounded-lg border border-accent bg-accent/10 px-4 py-2 text-xs font-semibold text-accent hover:bg-accent hover:text-white disabled:opacity-40"><Download size={14} /> ZIP with photos</button>
          {[['PDF', FileText, () => exportDoc('pdf', { type: allTypes ? 'all' : type, status, q })], ['Word', FileType2, () => exportDoc('docx', { type: allTypes ? 'all' : type, status, q })], ['Excel', FileSpreadsheet, () => exportDoc('xlsx', { type: allTypes ? 'all' : type, status, q })], ['CSV', Download, () => exportCsv(rows, type)]].map(([label, Icon, fn]) => (
            <button key={label} onClick={fn} disabled={!rows.length}
              className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech disabled:opacity-40">
              <Icon size={14} /> Export {label}
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <input type="email" value={mailTo} onChange={(e) => setMailTo(e.target.value)} aria-label="Send report to e-mail" placeholder="Email to (blank = admin email)" autoComplete="email"
            className="w-56 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-tech" />
          {[['pdf', 'PDF'], ['docx', 'Word']].map(([f, label]) => (
            <button key={f} onClick={() => emailDoc(f, { type: allTypes ? 'all' : type, status, q }, mailTo.trim())} disabled={!rows.length}
              className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech disabled:opacity-40">
              <Mail size={14} /> Email {label}
            </button>
          ))}
        </div>
      </div>

      <Insights rows={registrations.filter((r) => r.type === type)} />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        {[['committee', Crown, 'Committee'], ['ambassador', Megaphone, 'Ambassador'], ['general', Users, 'General']].map(([k, Icon, label]) => (
          <button key={k} onClick={() => setType(k)}
            className={cn('flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition',
              type === k ? 'border-accent bg-accent text-white' : 'border-line text-fg2 hover:border-accent')}>
            <Icon size={15} /> {label} <span className="rounded-full bg-black/10 px-2 text-xs">{count(k)}</span>
          </button>
        ))}
        <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-full border border-line bg-surface px-4 py-2 text-sm text-fg2">
          <option value="all">All status</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
        </Select>
        <div className="relative min-w-48 flex-1">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search applications" placeholder="Search name, email, ID"
            className="w-full rounded-full border border-line bg-surface py-2 pl-9 pr-4 text-sm text-fg outline-none focus:border-tech" />
        </div>
        <div className="flex gap-1 rounded-full bg-alt p-1">
          {[['cards', 'Cards'], ['table', 'Table']].map(([k, label]) => (
            <button key={k} onClick={() => setView(k)} aria-pressed={view === k}
              className={cn('rounded-full px-4 py-1.5 text-xs font-semibold transition', view === k ? 'bg-surface text-fg shadow-sm' : 'text-fg2')}>{label}</button>
          ))}
        </div>
      </div>

      {unshared.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-600"><EyeOff size={16} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-fg">{unshared.length} selected {unshared.length === 1 ? 'applicant is' : 'applicants are'} not on the public Team page yet</p>
            <p className="text-xs text-fg2">They are already in the team but hidden from the website. Share them here, then keep editing freely.</p>
          </div>
          <button disabled={sharing} onClick={() => shareToPublic(unshared)}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">
            {sharing ? <Loader2 size={14} className="animate-spin" /> : <Share2 size={14} />} Share to public
          </button>
        </div>
      )}

      {rows.length > 0 && (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-[var(--shadow-md)] backdrop-blur">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-fg2">
            <input type="checkbox" checked={allPicked} onChange={toggleAll} className="size-4 cursor-pointer accent-[#1F4FD8]" />
            {picked.length ? <b className="text-fg">{picked.length} selected</b> : `Select all (${rows.length})`}
          </label>
          {picked.length > 0 && (
            <>
              <span className="hidden h-5 w-px bg-line sm:block" />
              {type === 'general' && <button disabled={bulkBusy} onClick={() => bulk('approve')} className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-600 disabled:opacity-40"><Check size={13} /> Approve</button>}
              <button disabled={bulkBusy} onClick={() => bulk('reject')} className="flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 disabled:opacity-40"><X size={13} /> Reject</button>
              {canDelete(user) && <button disabled={bulkBusy} onClick={() => bulk('trash')} className="flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-600 disabled:opacity-40"><Trash2 size={13} /> Trash</button>}
              {pickedUnshared.length > 0 && <button disabled={sharing} onClick={() => shareToPublic(pickedUnshared)} className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"><Share2 size={13} /> Share {pickedUnshared.length} to public</button>}
              <button onClick={() => exportDoc('pdf', { type, status, q, ids: picked.map((r) => r.id) })} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech"><FileText size={13} /> PDF</button>
              <button onClick={() => saveFile('/registrations/zip', { type, status, q, ids: picked.map((r) => r.id).join(',') }, 'applications-selected.zip')} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech"><Download size={13} /> ZIP + photos</button>
              <button onClick={() => exportDoc('docx', { type, status, q, ids: picked.map((r) => r.id) })} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech"><FileType2 size={13} /> Word</button>
              <button onClick={() => emailDoc('pdf', { type, status, q, ids: picked.map((r) => r.id) }, mailTo.trim())} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech"><Mail size={13} /> Email PDF</button>
              {bulkBusy && <Loader2 size={15} className="animate-spin text-muted" />}
              <button onClick={() => setSel(new Set())} className="ml-auto text-xs text-muted hover:text-fg">Clear</button>
            </>
          )}
        </div>
      )}

      {loading ? <Loader2 className="animate-spin text-muted" /> : rows.length === 0 ? (
        <p className="text-sm text-muted">No applications found.</p>
      ) : view === 'table' ? (
        <ApplicationsTable rows={rows} q={q} onOpen={(r) => { setQ(r.student_id || r.full_name); setView('cards'); }} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">{rows.map((r) => <Card key={r.id} r={r} selected={sel.has(r.id)} onToggle={() => toggle(r.id)} onShare={() => shareToPublic([r])} sharing={sharing} />)}</div>
      )}
    </div>
  );
}
