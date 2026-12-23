import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CalendarPlus, MapPin, Clock } from 'lucide-react';
import { cn } from '../lib/cn';
import { formalDate, formalTime } from '../lib/format';
import { eventStart } from '../lib/ics';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => String(d || '').slice(0, 10);

/** Google Calendar "add event" link (a Bangladesh-time start, two hours long). */
export function googleCalendarUrl(ev) {
  const s = eventStart(ev);
  const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const start = s || new Date(`${dayOf(ev.date)}T10:00:00`);
  const end = new Date(start.getTime() + 2 * 3600e3);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates: `${fmt(start)}/${fmt(end)}`, ctz: 'Asia/Dhaka', details: `${ev.description || ''}\n${window.location.origin}/events/${ev.id}`.trim(), location: ev.location || 'BAUET' });
  return `https://calendar.google.com/calendar/render?${p}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// the viewer's own date: toISOString() is UTC, which in Bangladesh is still "yesterday" until 6 in the morning
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// the admin types the day of a weekly session by hand: "Friday", "Thu", "Sun & Tue", "Every day"
const meetsOn = (session, weekday) => /every|daily/i.test(session.day || '') || new RegExp(`\\b${WEEKDAYS[weekday]}`, 'i').test(session.day || '');

/** Month view: events on their dates and weekly sessions on their weekdays. Tap a day to see what is on. */
export default function EventCalendar({ events, sessions = [] }) {
  const todayStr = localDay();
  const first = useMemo(() => { const e = events.map((x) => dayOf(x.date)).filter(Boolean).sort(); const up = e.find((d) => d >= localDay()); return up || (sessions.length ? localDay() : e[e.length - 1]) || localDay(); }, [events, sessions]);
  const monthOf = (day) => { const [y, m] = day.split('-').map(Number); return { y, m: m - 1 }; };
  const [cursor, setCursor] = useState(() => monthOf(first));
  const [picked, setPicked] = useState(null);
  const byDay = useMemo(() => { const m = new Map(); events.forEach((e) => { const d = dayOf(e.date); if (d) m.set(d, [...(m.get(d) || []), e]); }); return m; }, [events]);

  const startWeekday = new Date(cursor.y, cursor.m, 1).getDay();
  const daysIn = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const cells = [...Array(startWeekday).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  const key = (d) => `${cursor.y}-${pad(cursor.m + 1)}-${pad(d)}`;
  // past dates get no sessions: nobody recorded whether they met then
  const sessionsOn = (day) => (day < todayStr ? [] : sessions.filter((x) => meetsOn(x, new Date(`${day}T12:00:00`).getDay())));
  const move = (n) => { setPicked(null); setCursor((c) => { const t = new Date(c.y, c.m + n, 1); return { y: t.getFullYear(), m: t.getMonth() }; }); };
  const inMonth = `${cursor.y}-${pad(cursor.m + 1)}`;
  const monthEvents = [...byDay.entries()].filter(([d]) => d.startsWith(inMonth)).sort((a, b) => a[0].localeCompare(b[0]));
  const shown = picked ? (byDay.get(picked) || []) : monthEvents.flatMap(([, l]) => l);
  const pickedSessions = picked ? sessionsOn(picked) : [];
  const round = 'grid size-10 place-items-center rounded-full border border-line text-fg2 transition hover:border-accent hover:text-accent';

  return (
    <div className="mx-auto max-w-4xl">
      <div className="rounded-3xl border border-line bg-surface p-3 shadow-[var(--shadow-md)] sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <button onClick={() => move(-1)} aria-label="Previous month" className={round}><ChevronLeft size={18} /></button>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <h3 className="font-display text-xl text-fg sm:text-2xl" aria-live="polite">{MONTHS[cursor.m]} {cursor.y}</h3>
            {!todayStr.startsWith(inMonth) && <button onClick={() => { setPicked(null); setCursor(monthOf(todayStr)); }} className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-tech transition hover:border-tech">Today</button>}
          </div>
          <button onClick={() => move(1)} aria-label="Next month" className={round}><ChevronRight size={18} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px] uppercase tracking-wider text-muted">{WEEKDAYS.map((d) => <div key={d} className={cn('py-1', d === 'Fri' && 'text-accent')}>{d}</div>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} />;
            const list = byDay.get(key(d)) || [];
            const weekly = sessionsOn(key(d));
            const busy = list.length + weekly.length > 0;
            const sel = picked === key(d);
            const today = key(d) === todayStr;
            const label = [`${d} ${MONTHS[cursor.m]}`, today && 'today', list.length && `${list.length} event${list.length > 1 ? 's' : ''}`, weekly.length && `${weekly.length} weekly session${weekly.length > 1 ? 's' : ''}`].filter(Boolean).join(', ');
            const chips = [...list.map((e) => ({ id: `e${e.id}`, title: e.title, event: true })), ...weekly.map((x) => ({ id: `s${x.id}`, title: x.title }))];
            return (
              <button key={d} type="button" disabled={!busy} onClick={() => setPicked(sel ? null : key(d))} aria-label={label} aria-pressed={sel}
                className={cn('flex aspect-square min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-transparent p-1 text-sm transition sm:aspect-auto sm:min-h-24 sm:items-stretch sm:justify-start sm:rounded-2xl sm:border-line/60',
                  busy ? 'cursor-pointer font-semibold text-fg hover:border-accent hover:bg-accent/5' : 'cursor-default text-muted',
                  key(d) < todayStr && !list.length && 'opacity-50', list.length > 0 && 'bg-accent/10', sel && 'border-accent bg-accent/15 sm:border-accent')}>
                <span className={cn('grid size-6 place-items-center rounded-full sm:self-end', today && 'bg-accent text-white')}>{d}</span>
                {busy && <span className="flex gap-0.5 sm:hidden">{chips.slice(0, 3).map((c) => <i key={c.id} className={cn('size-1.5 rounded-full', c.event ? 'bg-accent' : 'bg-tech')} />)}</span>}
                {chips.slice(0, 2).map((c) => <span key={c.id} className={cn('hidden truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium leading-4 sm:block', c.event ? 'bg-accent text-white' : 'bg-tech/10 text-tech')}>{c.title}</span>)}
                {chips.length > 2 && <span className="hidden text-left text-[10px] text-muted sm:block">+{chips.length - 2} more</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-4 text-xs text-fg2">
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-accent" /> Event</span>
          {sessions.length > 0 && <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-tech" /> Weekly session</span>}
        </div>
      </div>

      <div className="mt-6 space-y-3">
        {picked && <p className="text-sm font-semibold text-fg">{formalDate(picked, { weekday: true })} <button onClick={() => setPicked(null)} className="ml-2 text-xs font-normal text-tech underline">Show the whole month</button></p>}
        {shown.length === 0 && !pickedSessions.length && <p className="rounded-2xl bg-alt px-5 py-6 text-center text-sm text-muted">No events in {MONTHS[cursor.m]}. Use the arrows to look at other months.</p>}
        {shown.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4">
            <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent/10 text-center leading-tight text-accent"><span className="font-display text-xl">{Number(dayOf(e.date).slice(8))}</span><span className="font-mono text-[9px] uppercase">{MONTHS[Number(dayOf(e.date).slice(5, 7)) - 1].slice(0, 3)}</span></div>
            <div className="min-w-44 flex-1">
              <Link to={`/events/${e.id}`} className="block break-words font-display text-lg text-fg hover:text-accent">{e.title}</Link>
              <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg2">{e.time && <span className="inline-flex items-center gap-1"><Clock size={12} /> {formalTime(e.time)}</span>}{e.location && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {e.location}</span>}</p>
            </div>
            <a href={googleCalendarUrl(e)} target="_blank" rel="noopener noreferrer" className="btn-outline !px-4 !py-2 text-xs"><CalendarPlus size={14} /> Google Calendar</a>
          </div>
        ))}
        {pickedSessions.map((x) => (
          <div key={`s${x.id}`} className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-display text-lg text-fg">{x.title}</p>
            <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg2"><span className="font-semibold text-tech">Weekly session</span>{x.time && <span className="inline-flex items-center gap-1"><Clock size={12} /> {x.time}</span>}{x.place && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {x.place}</span>}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
