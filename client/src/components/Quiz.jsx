import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Brain, Check, Clock, Loader2, MailCheck, Timer, Trophy, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { api } from '../context/store';
import { useT } from '../lib/i18n';
import { whenLabel } from '../lib/schedule';
import { cn } from '../lib/cn';

const KEY = 'quiz_player';
const field = 'w-full rounded-xl border border-line bg-bg/60 px-4 py-3 text-sm text-fg outline-none transition focus:border-tech focus:ring-4 focus:ring-tech/15';
const card = 'rounded-3xl border border-line bg-surface p-5 shadow-sm sm:p-6';
const why = (e) => e.response?.data?.error || 'Something went wrong. Please try again.';
const stored = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
const keep = (v) => { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch { /* private window */ } };
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** "6 days", "3 hours", "12 minutes": how long until [iso]. */
const until = (iso) => {
  const m = Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  const [n, unit] = m >= 2880 ? [Math.round(m / 1440), 'day'] : m >= 120 ? [Math.round(m / 60), 'hour'] : [m, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
};

const STEPS = [[MailCheck, 'Confirm your e-mail', 'A 6-digit code, no password.'], [Timer, 'Beat the clock', 'One try for each quiz.'], [Trophy, 'Climb the board', 'Right answers become points.']];

function HowItWorks() {
  return (
    <ol className="mb-6 grid gap-3 sm:grid-cols-3">
      {STEPS.map(([Icon, title, text], i) => (
        <motion.li key={title} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-col sm:text-center">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent"><Icon size={18} /></span>
          <span><span className="block text-sm font-semibold text-fg">{title}</span><span className="block text-xs text-muted">{text}</span></span>
        </motion.li>
      ))}
    </ol>
  );
}

/** The score as a ring that fills up. */
function ScoreRing({ score, total }) {
  const r = 52, around = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto size-36">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" className="stroke-accent/15" />
        <motion.circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" strokeLinecap="round" className="stroke-accent" strokeDasharray={around}
          initial={{ strokeDashoffset: around }} animate={{ strokeDashoffset: around * (1 - (total ? score / total : 0)) }} transition={{ duration: 1.1, ease: 'easeOut' }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center font-display text-4xl text-accent">{score}/{total}</div>
    </div>
  );
}

const praise = (score, total) => (score === total ? 'Perfect score!' : score * 2 >= total ? 'Well done!' : 'Good try. There is another one next week.');

/** Confirm the e-mail with a 6-digit code; no password needed. */
function SignIn({ onDone }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (!sent) { await api.post('/card/otp/request', { email }); setSent(true); toast.success('If you are a member, a code is on its way.'); }
      else onDone((await api.post('/card/otp/verify', { email, code })).data.player);
    } catch (ex) { toast.error(why(ex)); }
    setBusy(false);
  };
  return (
    <form onSubmit={go} className={cn(card, 'mb-6')}>
      <p className="mb-3 text-sm text-fg2">{sent ? `Enter the 6-digit code sent to ${email}.` : 'To play, confirm the e-mail you joined the club with.'}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        {sent
          ? <input key="code" className={field} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="Code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
          : <input key="email" className={field} type="email" autoComplete="email" placeholder="your@email.com" aria-label="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />}
        <button className="btn-primary shrink-0 justify-center" disabled={busy}>{busy && <Loader2 size={15} className="animate-spin" />}{sent ? 'Confirm' : 'Send code'}</button>
      </div>
      {sent && <button type="button" className="mt-3 text-xs text-accent" onClick={() => { setSent(false); setCode(''); }}>Use another e-mail</button>}
    </form>
  );
}

/** One quiz being played. The sheet is sent by the button, or by itself when the time is up. */
function Play({ quiz, player, sheet, onFinish }) {
  const [answers, setAnswers] = useState(() => sheet.questions.map(() => null));
  const [left, setLeft] = useState(sheet.seconds_left);
  const [busy, setBusy] = useState(false);
  const latest = useRef(answers);
  latest.current = answers;
  const end = useRef(Date.now() + sheet.seconds_left * 1000);
  const sending = useRef(false);
  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    try { onFinish((await api.post(`/quizzes/${quiz.id}/submit`, { player, answers: latest.current })).data); }
    catch (e) { toast.error(why(e)); sending.current = false; setBusy(false); }
  }, [quiz.id, player, onFinish]);
  useEffect(() => {
    const tick = setInterval(() => {
      const s = Math.max(0, Math.round((end.current - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) { clearInterval(tick); send(); }
    }, 500);
    return () => clearInterval(tick);
  }, [send]);
  const done = answers.filter((a) => a !== null).length;
  return (
    <div>
      <div className="sticky top-20 z-20 mb-5 rounded-2xl border border-line bg-surface/95 p-3 shadow-sm backdrop-blur">
        <div className="flex items-center justify-between text-sm">
          <span className="text-fg2">{done}/{answers.length} answered</span>
          <span role="timer" className={cn('flex items-center gap-1.5 font-mono font-bold', left <= 30 ? 'text-red-500' : 'text-accent')}><Clock size={14} />{clock(left)}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-alt"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(done / answers.length) * 100}%` }} /></div>
      </div>
      <ol className="space-y-4">
        {sheet.questions.map((q, i) => (
          <motion.li key={i} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 6) * 0.05 }} className={card}>
            <fieldset>
              <legend className="mb-3 font-semibold text-fg">{i + 1}. {q.q}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {q.options.map((o, n) => (
                  <label key={n} className={cn('flex cursor-pointer items-center gap-3 rounded-2xl border p-3 text-sm transition', answers[i] === n ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg2 hover:border-accent/50')}>
                    <input type="radio" className="sr-only" name={`q${i}`} checked={answers[i] === n} onChange={() => setAnswers((a) => a.map((v, k) => (k === i ? n : v)))} />
                    <span className={cn('grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold', answers[i] === n ? 'bg-accent text-[var(--on-accent)]' : 'bg-alt')}>{String.fromCharCode(65 + n)}</span>
                    <span className="min-w-0 break-words">{o}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </motion.li>
        ))}
      </ol>
      <button className="btn-primary mt-5 w-full justify-center" disabled={busy} onClick={() => { if (done === answers.length || window.confirm('Some questions are not answered. Send anyway?')) send(); }}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Send my answers
      </button>
    </div>
  );
}

export default function Quiz() {
  const t = useT();
  const [quizzes, setQuizzes] = useState(null);
  const [player, setPlayer] = useState(stored);
  const [active, setActive] = useState(null); // { quiz, sheet | result | review }
  const [busy, setBusy] = useState(null);
  const load = useCallback(() => api.get('/quizzes').then((r) => setQuizzes(r.data)).catch(() => setQuizzes(false)), []);
  useEffect(() => { load(); }, [load]);
  const signIn = (p) => { keep(p || ''); setPlayer(p || ''); };
  const finish = useCallback((result) => { setActive((a) => ({ quiz: a.quiz, result })); window.scrollTo({ top: 0, behavior: 'smooth' }); }, []);

  const open = async (quiz) => {
    if (!player) { toast('Confirm your e-mail first.'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (quiz.state === 'open' && !window.confirm(`${quiz.count} questions, ${quiz.minutes} minutes. The clock starts now and you get one try. Start?`)) return;
    setBusy(quiz.id);
    try {
      if (quiz.state === 'closed') setActive({ quiz, review: (await api.post(`/quizzes/${quiz.id}/review`, { player })).data });
      else {
        const { data } = await api.post(`/quizzes/${quiz.id}/start`, { player });
        setActive(data.done ? { quiz, result: data } : { quiz, sheet: data });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { if (e.response?.status === 401) signIn(''); toast.error(why(e)); }
    setBusy(null);
  };

  const { quiz, sheet, result, review } = active || {};
  return (
    <section className="section">
      <div className="container max-w-3xl">
        <div className="section-header">
          <div className="section-tag">{t('Points')}</div>
          <h2 className="section-title">{quiz ? quiz.title : 'Weekly Quiz'}</h2>
          <p className="section-desc">{quiz ? quiz.description : 'Test what you know, earn points and climb the leaderboard.'}</p>
          <div className="divider" />
        </div>

        {!active && (player
          ? <p className="mb-5 text-right text-xs"><button className="text-accent" onClick={() => signIn('')}>Sign out of quiz</button></p>
          : <SignIn onDone={signIn} />)}

        {!active && (
          <>
            <HowItWorks />
            {quizzes === null && <div className="h-48 animate-pulse rounded-3xl bg-alt" />}
            {quizzes === false && <p className="py-10 text-center text-fg2">The quizzes could not load. Please try again.</p>}
            {quizzes && quizzes.length === 0 && <div className="py-12 text-center text-fg2"><Brain size={44} className="mx-auto mb-3 text-muted" /><p>No quiz yet. Check back soon.</p></div>}
            <div className="space-y-4">
              {quizzes && quizzes.map((q) => (
                <motion.div key={q.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className={cn(card, 'flex flex-col gap-4 sm:flex-row sm:items-center', q.state === 'open' && 'border-accent/50')}>
                  <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', q.state === 'open' ? 'bg-accent text-[var(--on-accent)]' : 'bg-alt text-muted')}><Brain size={22} /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="flex flex-wrap items-center gap-2 text-lg text-fg">{q.title}
                      {q.state === 'open' && <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 font-sans text-[11px] font-semibold text-emerald-600"><span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />Live now</span>}
                    </h3>
                    <p className="text-xs text-muted">{q.count} questions · {q.minutes} min · {q.points_each} points each</p>
                    <p className="text-xs text-muted">{q.state === 'soon' ? `Opens in ${until(q.opens_at)} · ${whenLabel(q.opens_at)}` : q.state === 'open' ? `Closes in ${until(q.closes_at)} · ${whenLabel(q.closes_at)}` : `Closed ${whenLabel(q.closes_at)}`}</p>
                  </div>
                  {q.state !== 'soon' && <button className={cn(q.state === 'open' ? 'btn-primary' : 'btn-outline', 'justify-center')} disabled={busy === q.id} onClick={() => open(q)}>{busy === q.id && <Loader2 size={15} className="animate-spin" />}{q.state === 'open' ? 'Play' : 'See answers'}</button>}
                </motion.div>
              ))}
            </div>
          </>
        )}

        {sheet && <Play quiz={quiz} player={player} sheet={sheet} onFinish={finish} />}

        {result && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className={cn(card, 'text-center')}>
            <ScoreRing score={result.score} total={result.total} />
            <p className="mt-4 text-lg font-semibold text-fg">{praise(result.score, result.total)}</p>
            <p className="mt-1 inline-flex items-center gap-2 rounded-full bg-amber-500/10 px-4 py-1.5 text-sm font-semibold text-fg"><Trophy size={16} className="text-amber-500" />+{result.points} points</p>
            {result.late && <p className="mt-1 text-sm text-red-500">The answers arrived after the time limit, so they did not count.</p>}
            <p className="mt-1 text-sm text-fg2">The right answers open after {whenLabel(result.closes_at)}.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link to="/leaderboard" className="btn-primary">Leaderboard</Link>
              <button className="btn-outline" onClick={() => { setActive(null); load(); }}>All quizzes</button>
            </div>
          </motion.div>
        )}

        {review && (
          <div>
            <p className="mb-4 text-center text-fg2">{review.done ? `Your score: ${review.score}/${review.total}` : 'You did not play this one.'}</p>
            <ol className="space-y-4">
              {review.questions.map((q, i) => (
                <li key={i} className={card}>
                  <p className="mb-3 font-semibold text-fg">{i + 1}. {q.q}</p>
                  <ul className="space-y-2">
                    {q.options.map((o, n) => {
                      const mine = review.chosen[i] === n;
                      const right = q.answer === n;
                      return (
                        <li key={n} className={cn('flex items-center gap-2 rounded-2xl border p-3 text-sm', right ? 'border-emerald-500 bg-emerald-500/10 text-fg' : mine ? 'border-red-500 bg-red-500/10 text-fg' : 'border-line text-fg2')}>
                          {right ? <Check size={15} className="shrink-0 text-emerald-500" /> : mine ? <X size={15} className="shrink-0 text-red-500" /> : <span className="w-[15px] shrink-0" />}
                          <span className="min-w-0 break-words">{o}</span>{mine && <span className="ml-auto shrink-0 text-xs text-muted">your answer</span>}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
            <button className="btn-outline mt-5" onClick={() => setActive(null)}>All quizzes</button>
          </div>
        )}
      </div>
    </section>
  );
}
