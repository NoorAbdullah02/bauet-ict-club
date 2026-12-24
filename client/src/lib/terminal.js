// The home page "Club Terminal": turns a typed line into printed lines. Pure, so it can be tested without a browser.
export const COMMANDS = [
  ['help', 'what you can type'],
  ['next', 'the next event and how long until it'],
  ['events', 'upcoming events'],
  ['week', 'weekly practice sessions'],
  ['notices', 'latest notices'],
  ['wings', 'the club wings'],
  ['join', 'open the join page'],
  ['quiz', 'open the weekly quiz'],
  ['theme', 'switch light / dark'],
  ['clear', 'clean the screen'],
];

export const PAGES = ['about', 'events', 'projects', 'team', 'gallery', 'contact', 'notices', 'leaderboard', 'contests', 'resources', 'faq', 'quiz', 'join'];

const day = (d) => String(d || '').slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');
export const localDay = (now) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

export const upcoming = (events, now) => events
  .filter((e) => day(e.date) >= localDay(now))
  .sort((a, b) => day(a.date).localeCompare(day(b.date)));

const daysUntil = (date, now) => Math.round((Date.parse(`${day(date)}T00:00:00Z`) - Date.parse(`${localDay(now)}T00:00:00Z`)) / 86400000);
const eventLine = (e) => `${day(e.date)}  ${e.title}${e.location ? ` @ ${e.location}` : ''}`;

/** Returns { lines, open?, theme?, clear?, ask? }. Anything that is not a command is a question for the club AI. */
export function run(input, data) {
  const { events = [], notices = [], weekly = [], wings = [], now = new Date() } = data;
  const text = input.trim();
  const [word = '', ...rest] = text.toLowerCase().split(/\s+/);
  if (!text) return { lines: [] };

  if (word === 'open' || word === 'cd') {
    const page = (rest[0] || '').replace(/^[~/.]+|\/+$/g, '');
    return PAGES.includes(page) ? { lines: [`opening /${page} …`], open: `/${page}` } : { lines: [`open what? try: ${PAGES.join(' ')}`] };
  }
  // a sentence that merely starts with a command word ("join korbo kivabe?") is a question, not the command
  if (rest.length) return { lines: [], ask: text.replace(/^ask\s+/i, '') };

  switch (word) {
    case 'help':
      return { lines: [...COMMANDS.map(([c, d]) => `${c.padEnd(9)}${d}`), 'open <page>  go to any page', '…or just ask a question, in English or বাংলা'] };
    case 'next': {
      const e = upcoming(events, now)[0];
      if (!e) return { lines: ['No event is announced yet. Type "week" for the practice sessions.'] };
      const left = daysUntil(e.date, now);
      return { lines: [eventLine(e), left === 0 ? 'That is today!' : `${left} day${left > 1 ? 's' : ''} to go`] };
    }
    case 'events': {
      const list = upcoming(events, now).slice(0, 5);
      return { lines: list.length ? list.map(eventLine) : ['No upcoming event right now.'] };
    }
    case 'week':
      return { lines: weekly.length ? weekly.map((s) => [s.day, s.time, s.title, s.location && `@ ${s.location}`].filter(Boolean).join('  ')) : ['No weekly session is set yet.'] };
    case 'notices':
      return { lines: notices.length ? notices.slice(0, 5).map((n) => `• ${n.title}`) : ['No notices right now.'] };
    case 'wings':
      return { lines: wings.map((w) => `${w.title}/`) };
    case 'join': return { lines: ['opening /join …'], open: '/join' };
    case 'quiz': return { lines: ['opening /quiz …'], open: '/quiz' };
    case 'theme': return { lines: ['theme switched'], theme: true };
    case 'clear': return { lines: [], clear: true };
    default: return { lines: [], ask: text };
  }
}

/** The AI answers in light markdown; a terminal shows plain text. */
export const plain = (s) => String(s || '')
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
  .replace(/\*\*|__|`/g, '')
  .replace(/^#+\s*/gm, '')
  .trim();
