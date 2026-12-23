import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import Lenis from 'lenis';
import { Toaster } from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import useStore from './context/store';
import Preloader from './components/Preloader';
import SiteLayout from './layouts/SiteLayout';
import PageShell from './components/PageShell';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import InstallPrompt from './components/InstallPrompt';

const AdminApp = lazy(() => import('./admin/AdminApp'));
const page = (loader, pick = 'default') => lazy(() => loader().then((m) => ({
  default: function WrappedPage(props) { const Comp = m[pick]; return <PageShell><Comp {...props} /></PageShell>; },
})));
const AboutPage = page(() => import('./components/About'));
const EventsPage = page(() => import('./components/Events'));
const EventDetailPage = page(() => import('./components/EventDetail'));
const FormPageRoute = page(() => import('./components/FormPage'));
const TicketRoute = page(() => import('./components/TicketPage'));
const VerifyRoute = page(() => import('./components/VerifyPage'));
const CertificateRoute = page(() => import('./components/VerifyPage'), 'CertificateRedirect');
const NoticesPage = page(() => import('./components/Notices'));
const TeamPage = page(() => import('./components/Team'));
const GalleryPage = page(() => import('./components/Gallery'));
const AchievementsPage = page(() => import('./components/Achievements'));
const ContactPage = page(() => import('./components/Contact'));
const ProjectsPage = page(() => import('./components/Projects'));
const ResourcesPage = page(() => import('./components/Resources'));
const LeaderboardPage = page(() => import('./components/Leaderboard'));
const QuizPage = page(() => import('./components/Quiz'));
const ContestsPage = page(() => import('./components/Contests'));
const JobsPage = page(() => import('./components/Jobs'));
const MyCardRoute = page(() => import('./components/MyCardPage'));
const RemoteJobsPage = page(() => import('./components/Jobs'), 'RemoteJobsPage');
const ContestDetailPage = page(() => import('./components/ContestDetail'));
const FaqPage = page(() => import('./components/Faq'));
const ClubDataPage = page(() => import('./components/ClubData'));
const TicketFindPage = page(() => import('./components/TicketFind'));
const JoinHubPage = lazy(() => import('./pages/JoinHub'));
const JoinCommitteePage = lazy(() => import('./components/join/JoinCommittee'));
const JoinGeneralPage = lazy(() => import('./components/join/JoinGeneral'));
const JoinAmbassadorPage = lazy(() => import('./components/join/JoinAmbassador'));
const AmbassadorsPage = lazy(() => import('./pages/Ambassadors'));
const GetAppPage = page(() => import('./components/GetApp'));
const MemberCardRoute = page(() => import('./components/MemberCardPage'));
const MemberProfileRoute = page(() => import('./components/MemberProfile'));

const Fallback = () => <div className="grid min-h-[60vh] place-items-center"><span className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" /></div>;

export default function App() {
  const { fetchAll, theme, adminTheme } = useStore(useShallow((s) => ({ fetchAll: s.fetchAll, theme: s.resolvedTheme, adminTheme: s.adminTheme })));
  const { pathname } = useLocation();
  const isAdmin = pathname.startsWith('/admin');

  useEffect(() => {
    fetchAll();
  }, []);
  // the admin console has its own theme (white by default); the public site keeps the visitor's choice
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', isAdmin ? adminTheme : theme);
    document.body.classList.toggle('admin-mode', isAdmin);
  }, [theme, adminTheme, isAdmin]);

  // smooth inertial scrolling (desktop mouse wheel only — phones use native touch inertia; pauses when hidden)
  useEffect(() => {
    if (isAdmin || window.matchMedia('(prefers-reduced-motion: reduce)').matches || window.matchMedia('(pointer: coarse)').matches) return;
    const lenis = new Lenis({ lerp: 0.18, wheelMultiplier: 1, smoothWheel: true });
    let raf = 0;
    const loop = (t) => { lenis.raf(t); raf = requestAnimationFrame(loop); };
    const sync = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(loop);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => { document.removeEventListener('visibilitychange', sync); cancelAnimationFrame(raf); lenis.destroy(); };
  }, [isAdmin]);

  // scroll-reveal for headers and cards, including ones rendered after data loads
  useEffect(() => {
    const SEL = '.section-header, .spot, .team-card, .marquee';
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); pending.delete(e.target); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    const seen = new WeakSet();
    const pending = new Set(); // tagged but not revealed yet
    const tag = (el) => {
      if (seen.has(el) || el.classList.contains('in')) return;
      seen.add(el);
      pending.add(el);
      const i = [...(el.parentElement?.children || [])].indexOf(el);
      el.style.setProperty('--d', `${Math.min(i, 6) * 45}ms`);
      el.classList.add('reveal');
      io.observe(el);
      // failsafe: never leave something near the viewport invisible if the observer is slow
      setTimeout(() => { if (el.isConnected && !el.classList.contains('in') && el.getBoundingClientRect().top < innerHeight * 1.2) el.classList.add('in'); }, 2500);
    };
    const scan = (root) => {
      if (root.matches?.(SEL)) tag(root);
      root.querySelectorAll?.(SEL).forEach(tag);
    };
    // safety net: whenever scrolling settles, anything visible but still hidden is revealed (covers fast jumps and throttled observers)
    let settle;
    const sweep = () => {
      pending.forEach((el) => {
        if (!el.isConnected) { pending.delete(el); return; }
        const r = el.getBoundingClientRect();
        if (r.bottom > 0 && r.top < innerHeight) { el.classList.add('in'); pending.delete(el); io.unobserve(el); }
      });
    };
    const onScroll = () => { clearTimeout(settle); settle = setTimeout(sweep, 140); };
    window.addEventListener('scroll', onScroll, { passive: true });
    scan(document.getElementById('root'));
    // only inspect nodes that were actually added (ignores text/typing churn)
    const mo = new MutationObserver((records) => { records.forEach((r) => r.addedNodes.forEach((n) => n.nodeType === 1 && scan(n))); onScroll(); });
    mo.observe(document.getElementById('root'), { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); clearTimeout(settle); window.removeEventListener('scroll', onScroll); };
  }, []);

  // cursor-following aurora + spotlight cards (one rAF-throttled listener)
  useEffect(() => {
    const glow = document.querySelector('.cursor-glow');
    let raf = 0, last = null;
    const frame = () => {
      raf = 0;
      if (!last) return;
      glow?.style.setProperty('--px', `${last.clientX}px`);
      glow?.style.setProperty('--py', `${last.clientY}px`);
      const el = last.target.closest?.('.spot');
      if (el) {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${last.clientX - r.left}px`);
        el.style.setProperty('--my', `${last.clientY - r.top}px`);
      }
    };
    const move = (e) => { last = e; if (!raf) raf = requestAnimationFrame(frame); };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(raf); };
  }, []);

  return (
    <>
      <Preloader />
      <InstallPrompt />
      <div className="cursor-glow" />
      <Toaster position="top-right" toastOptions={{
        duration: 3000,
        style: { background: 'var(--bg-surface)', color: 'var(--fg)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 14, boxShadow: 'var(--shadow-lg)' },
      }} />
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<Home />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="app" element={<GetAppPage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="events/:id" element={<EventDetailPage />} />
          <Route path="f/:slug" element={<FormPageRoute />} />
          <Route path="ticket" element={<TicketFindPage />} />
          <Route path="ticket/:code" element={<TicketRoute />} />
          <Route path="card/:id" element={<MemberCardRoute />} />
          <Route path="member/:id" element={<MemberProfileRoute />} />
          <Route path="profile/:id" element={<MemberProfileRoute />} />
          <Route path="my-card" element={<MyCardRoute />} />
          <Route path="verify" element={<VerifyRoute />} />
          <Route path="verify/:code" element={<VerifyRoute />} />
          <Route path="certificate" element={<VerifyRoute />} />
          <Route path="certificate/:code" element={<CertificateRoute />} />
          <Route path="notices" element={<NoticesPage />} />
          <Route path="team" element={<TeamPage />} />
          <Route path="gallery" element={<GalleryPage />} />
          <Route path="achievements" element={<AchievementsPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="resources" element={<ResourcesPage />} />
          <Route path="leaderboard" element={<LeaderboardPage />} />
          <Route path="quiz" element={<QuizPage />} />
          <Route path="contests" element={<ContestsPage />} />
          <Route path="jobs" element={<JobsPage />} />
          <Route path="jobs/remote" element={<RemoteJobsPage />} />
          <Route path="contests/:id" element={<ContestDetailPage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="data" element={<ClubDataPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="join" element={<JoinHubPage />} />
          <Route path="join/committee" element={<JoinCommitteePage />} />
          <Route path="join/general" element={<JoinGeneralPage />} />
          <Route path="join/ambassador" element={<JoinAmbassadorPage />} />
          <Route path="ambassadors" element={<AmbassadorsPage />} />
          {/* common misspellings and old links land on the right page instead of a 404 */}
          {[['faqs', '/faq'], ['faq-1', '/faq'], ['event', '/events'], ['notice', '/notices'], ['project', '/projects'], ['resource', '/resources'], ['contest', '/contests'], ['job', '/jobs'], ['job/remote', '/jobs/remote'], ['member', '/team'], ['members', '/team'], ['advisors', '/team'], ['sponsors', '/about'], ['about-us', '/about'], ['contact-us', '/contact'], ['join-us', '/join'], ['login', '/admin'], ['signin', '/admin'], ['admin/login', '/admin']].map(([from, to]) => <Route key={from} path={from} element={<Navigate to={to} replace />} />)}
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="/admin/*" element={<Suspense fallback={<Fallback />}><AdminApp /></Suspense>} />
        </Routes>
    </>
  );
}
