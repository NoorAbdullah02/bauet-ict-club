import { sessionRank, isAmbassador, leaderRank } from './sessions';

const isLeader = (p = '') => /^((Vice President|VP)\b|President)/i.test(p);
const isCore = (p = '') => /Secretary|Treasurer/.test(p) && !/^Executive/.test(p);

/** The committee session shown on the home page. When the running committee is known it takes priority:
 *  - if it has members, show it as the current committee;
 *  - if it is still empty, show nothing, so the home page never advertises a different committee as "current".
 *  When the running committee is unknown (sessions not loaded yet), fall back to the newest session that has people. */
export function latestPanel(members, currentLabel = null) {
  const withSession = members.filter((m) => m.committee_session && m.active !== false);
  const committee = withSession.filter((m) => !isAmbassador(m.position));

  // running committee is known: only it may be featured as "current"
  if (currentLabel) {
    const inCurrent = committee.filter((m) => m.committee_session === currentLabel);
    if (!inCurrent.length) {
      return { label: null, leaders: [], core: [], chiefs: [], total: 0, ambassadors: [], ambLabel: null, isCurrent: false };
    }
    const byOrder = (a, b) => (a.display_order ?? 99) - (b.display_order ?? 99);
    const leaders = inCurrent.filter((m) => isLeader(m.position)).sort((a, b) => leaderRank(a.position) - leaderRank(b.position) || byOrder(a, b));
    const core = inCurrent.filter((m) => !isLeader(m.position) && isCore(m.position)).sort(byOrder);
    const chiefs = inCurrent.filter((m) => !isLeader(m.position) && !isCore(m.position) && /^Chief/.test(m.position)).sort(byOrder);
    const amb = withSession.filter((m) => isAmbassador(m.position));
    const ambLabel = [...new Set(amb.map((m) => m.committee_session))].sort((a, b) => sessionRank(b) - sessionRank(a))[0] || null;
    return { label: currentLabel, leaders, core, chiefs, total: inCurrent.length, ambassadors: amb.filter((m) => m.committee_session === ambLabel), ambLabel, isCurrent: true };
  }

  const label = [...new Set(committee.map((m) => m.committee_session))].sort((a, b) => sessionRank(b) - sessionRank(a))[0];
  if (!label) return { label: null, leaders: [], core: [], chiefs: [], total: 0, ambassadors: [], ambLabel: null, isCurrent: false };
  const inSession = committee.filter((m) => m.committee_session === label);
  const byOrder = (a, b) => (a.display_order ?? 99) - (b.display_order ?? 99);
  const leaders = inSession.filter((m) => isLeader(m.position)).sort((a, b) => leaderRank(a.position) - leaderRank(b.position) || byOrder(a, b));
  const core = inSession.filter((m) => !isLeader(m.position) && isCore(m.position)).sort(byOrder);
  const chiefs = inSession.filter((m) => !isLeader(m.position) && !isCore(m.position) && /^Chief/.test(m.position)).sort(byOrder);
  const amb = withSession.filter((m) => isAmbassador(m.position));
  const ambLabel = [...new Set(amb.map((m) => m.committee_session))].sort((a, b) => sessionRank(b) - sessionRank(a))[0] || null;
  return { label, leaders, core, chiefs, total: inSession.length, ambassadors: amb.filter((m) => m.committee_session === ambLabel), ambLabel, isCurrent: false };
}
