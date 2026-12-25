import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Check, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import Select from './Select';
import { Field, DEPARTMENTS, BATCHES, INTERESTS } from './join/shared';
import { cn } from '../lib/cn';

const INPUT = 'w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg outline-none transition focus:border-tech focus:ring-4 focus:ring-tech/15';

/** A verified member changes their own details. E-mail, student ID and post are not here: they identify the person. */
export default function ProfileEditModal({ initial, onSave, onClose }) {
  const [f, setF] = useState({ ...initial, interests: initial.interests || [] });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, saving]);

  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const toggle = (i) => { setF((x) => ({ ...x, interests: x.interests.includes(i) ? x.interests.filter((v) => v !== i) : [...x.interests, i].slice(0, 8) })); setErrors((x) => ({ ...x, interests: undefined })); };
  const batches = !f.batch || BATCHES.includes(f.batch) ? BATCHES : [f.batch, ...BATCHES];
  const general = initial.type === 'general';
  const hasReg = initial.has_registration;

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const body = { name: f.name, department: f.department, batch: f.batch, social_fb: f.social_fb, social_gh: f.social_gh, social_li: f.social_li };
      if (hasReg) Object.assign(body, { phone: f.phone, gender: f.gender, bio: f.bio });
      if (general) body.interests = f.interests;
      await onSave(body);
    } catch (err) {
      setErrors(err.response?.data?.fields || {});
      toast.error(err.response?.data?.error || 'Could not save your profile');
    }
    setSaving(false);
  };

  return createPortal(
    <div className="fixed inset-0 z-[360] grid place-items-center p-4">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => !saving && onClose()} className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
      <motion.form onSubmit={save} role="dialog" aria-label="Edit your profile" initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        className="relative flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-line bg-bg shadow-[var(--shadow-xl)]">
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div><h3 className="font-display text-xl text-fg">Edit your profile</h3><p className="text-xs text-muted">Your e-mail and student ID can only be changed by the club.</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-full text-fg2 hover:bg-accent/10"><X size={18} /></button>
        </div>
        <div className="grid gap-4 overflow-y-auto p-6 sm:grid-cols-2">
          <Field label="Full name" required error={errors.name} className="sm:col-span-2"><input value={f.name} onChange={set('name')} maxLength={100} className={INPUT} /></Field>
          <Field label="Department" required error={errors.department}>
            <Select aria-label="Department" value={f.department} onChange={set('department')} className={INPUT}>{DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</Select>
          </Field>
          <Field label="Batch" required error={errors.batch}>
            <Select aria-label="Batch" value={f.batch} onChange={set('batch')} className={INPUT}>{batches.map((b) => <option key={b} value={b}>{b}</option>)}</Select>
          </Field>
          {hasReg && (
            <>
              <Field label="Phone" required error={errors.phone}><input value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={20} className={INPUT} /></Field>
              <Field label="Gender" error={errors.gender}>
                <Select aria-label="Gender" value={f.gender} onChange={set('gender')} className={INPUT}><option value="">Not given</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></Select>
              </Field>
              <Field label="About you" error={errors.bio} className="sm:col-span-2"><textarea value={f.bio} onChange={set('bio')} rows={3} maxLength={600} placeholder="A line or two about you" className={INPUT} /></Field>
            </>
          )}
          {general && (
            <div className="sm:col-span-2">
              <span className="mb-1.5 flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-fg2">Interests<span className="ml-auto normal-case tracking-normal text-muted">{f.interests.length}/8</span></span>
              <div className="flex flex-wrap gap-2">
                {INTERESTS.map((i) => (
                  <button key={i} type="button" onClick={() => toggle(i)} aria-pressed={f.interests.includes(i)}
                    className={cn('rounded-full border px-3 py-1.5 text-xs font-medium transition', f.interests.includes(i) ? 'border-tech bg-tech/10 text-tech' : 'border-line text-fg2 hover:border-tech/50')}>{i}</button>
                ))}
              </div>
              {errors.interests && <span className="mt-1.5 block text-xs text-red-500">{errors.interests}</span>}
            </div>
          )}
          <Field label="LinkedIn link" error={errors.social_li}><input value={f.social_li} onChange={set('social_li')} maxLength={200} placeholder="https://linkedin.com/in/…" className={INPUT} /></Field>
          <Field label="GitHub link" error={errors.social_gh}><input value={f.social_gh} onChange={set('social_gh')} maxLength={200} placeholder="https://github.com/…" className={INPUT} /></Field>
          <Field label="Facebook link" error={errors.social_fb} className="sm:col-span-2"><input value={f.social_fb} onChange={set('social_fb')} maxLength={200} placeholder="https://facebook.com/…" className={INPUT} /></Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-line bg-surface px-6 py-4">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-line px-4 py-2 text-xs font-semibold text-fg2 hover:border-tech hover:text-tech">Cancel</button>
          <button type="submit" disabled={saving} className="flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save</button>
        </div>
      </motion.form>
    </div>,
    document.body,
  );
}
