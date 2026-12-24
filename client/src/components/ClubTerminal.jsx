import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import useStore, { api } from '../context/store';
import { run, plain } from '../lib/terminal';
import { WINGS } from './ClubWings';

const CHIPS = ['help', 'next', 'week', 'wings', 'join'];

/** A terminal that really works: it answers from the live club data and passes questions to the club AI. */
export default function ClubTerminal() {
  const navigate = useNavigate();
  const { events, notices, chatWithAI, resolvedTheme, setTheme } = useStore(useShallow((s) => ({
    events: s.events, notices: s.notices, chatWithAI: s.chatWithAI, resolvedTheme: s.resolvedTheme, setTheme: s.setTheme,
  })));
  const [log, setLog] = useState([]); // { cmd, lines }
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [weekly, setWeekly] = useState([]);
  const history = useRef({ list: [], at: 0 });
  const screen = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    api.get('/weekly_sessions').then((r) => setWeekly((r.data || []).filter((x) => x.active !== false))).catch(() => {});
    return () => clearTimeout(timer.current);
  }, []);
  // show the newest command at the top of the screen, so a long answer is read from its start (the page itself stays put)
  useEffect(() => {
    const el = screen.current;
    const last = el && [...el.querySelectorAll('[data-entry]')].pop();
    if (el) el.scrollTop = last ? el.scrollTop + last.getBoundingClientRect().top - el.getBoundingClientRect().top - 8 : 0;
  }, [log]);

  const exec = async (input) => {
    const cmd = input.trim();
    if (!cmd || busy) return;
    setValue('');
    history.current.list.push(cmd);
    history.current.at = history.current.list.length;
    const out = run(cmd, { events, notices, weekly, wings: WINGS });
    if (out.clear) { setLog([]); return; }
    if (out.theme) setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
    setLog((l) => [...l.slice(-20), { cmd, lines: out.lines }]);
    // a moment to read the line before the page changes
    if (out.open) timer.current = setTimeout(() => navigate(out.open), 600);
    if (out.ask) {
      setBusy(true);
      let reply;
      try { reply = plain(await chatWithAI(out.ask, [])); } catch { reply = 'Could not reach the server. Please try again.'; }
      setLog((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, lines: [reply] } : x)));
      setBusy(false);
    }
  };

  const onKey = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const h = history.current;
    h.at = Math.min(h.list.length, Math.max(0, h.at + (e.key === 'ArrowUp' ? -1 : 1)));
    setValue(h.list[h.at] || '');
  };

  return (
    <div className="code-window">
      <div className="code-bar">
        <i style={{ background: '#FF5F57' }} /><i style={{ background: '#FEBC2E' }} /><i style={{ background: '#28C840' }} />
        <span>~/bauet-ict-club — live terminal</span>
      </div>
      <div ref={screen} className="code-body term-screen" role="log" aria-live="polite" aria-label="Club terminal output" tabIndex={0}>
        <div className="tok-c">{'// this terminal is real: it reads the club’s live data.\n// type a command, or ask anything.'}</div>
        {log.map((x, i) => (
          <div key={i} data-entry className="mt-2">
            <div><span className="tok-f">$ </span><span className="tok-v">{x.cmd}</span></div>
            {x.lines.map((l, j) => <div key={j} className="break-words">{l}</div>)}
          </div>
        ))}
        {busy && <div className="tok-c">thinking…</div>}
      </div>
      <div className="code-foot">
        <form onSubmit={(e) => { e.preventDefault(); exec(value); }} className="flex items-center gap-2">
          <span className="tok-f" aria-hidden="true">$</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={onKey} maxLength={300}
            aria-label="Terminal command or question" placeholder="help" autoComplete="off" autoCapitalize="none" spellCheck={false}
            className="term-input" />
          <button type="submit" disabled={busy || !value.trim()} className="term-chip disabled:opacity-40">run</button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2">
          {CHIPS.map((c) => <button key={c} type="button" disabled={busy} onClick={() => exec(c)} className="term-chip">{c}</button>)}
        </div>
      </div>
    </div>
  );
}
