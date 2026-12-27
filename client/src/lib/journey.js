// A member's journey, worked out only from real numbers: club points and events attended.
// The same rules are in app/lib/core/utils.dart (memberJourney), so the website and the app always agree.
export const POINTS_PER_LEVEL = 50;
export const MILESTONES = [
  { key: 'first', icon: '🌱', name: 'First Step', need: 1, of: 'events' },
  { key: 'regular', icon: '⭐', name: 'Regular', need: 3, of: 'events' },
  { key: 'star', icon: '🏅', name: 'Club Star', need: 5, of: 'events' },
  { key: 'legend', icon: '🏆', name: 'Club Legend', need: 10, of: 'events' },
  { key: 'century', icon: '💯', name: 'Century', need: 100, of: 'points' },
];

export function journey({ points = 0, eventsCount = 0 } = {}) {
  const p = Math.max(0, Number(points) || 0);
  const e = Math.max(0, Number(eventsCount) || 0);
  const level = Math.floor(p / POINTS_PER_LEVEL) + 1;
  const into = p % POINTS_PER_LEVEL;
  const milestones = MILESTONES.map((m) => {
    const have = m.of === 'events' ? e : p;
    return { ...m, have: Math.min(have, m.need), earned: have >= m.need, pct: Math.min(100, Math.round((have / m.need) * 100)) };
  });
  const next = milestones.find((m) => !m.earned) || null;
  return { level, into, toNext: POINTS_PER_LEVEL - into, pct: Math.round((into / POINTS_PER_LEVEL) * 100), milestones, next };
}
