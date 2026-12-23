const express = require('express');
const crypto = require('crypto');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('./config/db');
const { UPLOAD_DIR } = require('./utils/saveImage');
const initDb = require('./config/initDb');
const { positionRank, leadershipConflict } = require('./utils/positions');
const mail = require('./utils/mailer');
const createCrudRouter = require('./routes/crud');
const { notifySubscribers } = require('./utils/notify');
const { formalDate, formalTime } = require('./utils/format');
const { sanitizeForm } = require('./utils/forms');
const { authMiddleware, isAdminRequest } = require('./middleware/auth');
const { LIVE, maybeTick, setNotifier, isHidden } = require('./utils/schedule');
const publicCache = require('./utils/publicCache');

const app = express();
const PORT = process.env.PORT || 5000;

const isProd = process.env.NODE_ENV === 'production';
const { cleanAddress, webhookBase } = require('./utils/siteAddress');
if (process.env.PUBLIC_URL && cleanAddress(process.env.PUBLIC_URL) !== process.env.PUBLIC_URL.trim().replace(/\/+$/, '')) console.warn('PUBLIC_URL holds more than a web address: check it in the host settings (one setting per box).');
if (process.env.PUBLIC_URL !== undefined) process.env.PUBLIC_URL = cleanAddress(process.env.PUBLIC_URL);
const publicSite = process.env.PUBLIC_URL || '';
const isHttps = /^https:\/\//i.test(publicSite || process.env.RENDER_EXTERNAL_URL || '');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY); // behind Render/Railway/Nginx: real client IP for rate limits

// the SPA is served by this server in production, so a strict CSP applies to it.
// Only force HTTPS upgrade / HSTS when PUBLIC_URL (or Render) actually uses https://, so raw HTTP VPS IPs still work.
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // uploaded photos are embedded by the site/app
  contentSecurityPolicy: !isProd ? false : {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'connect-src': ["'self'", 'https://res.cloudinary.com'], // the picture editor re-opens Cloudinary pictures to crop them
      'worker-src': ["'self'", 'blob:'],
      'object-src': ["'none'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'upgrade-insecure-requests': isHttps ? [] : null,
    },
  },
  hsts: (isProd && isHttps) ? { maxAge: 31536000, includeSubDomains: true } : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
app.use(compression({ threshold: 512 }));

// browsers only: the site and the admin panel call this API from their own origin. Add other origins (e.g. the mobile web build) via CORS_ORIGINS.
const defaultOrigins = [
  'https://bauetictclub.eu.org',
  'https://www.bauetictclub.eu.org',
  'https://bauet-ict-club.onrender.com',
  ...(publicSite ? [publicSite] : []),
];
const allowed = [...new Set([...defaultOrigins, ...(process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean)])];
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // mobile apps, curl and same-origin requests send no Origin header
    if (allowed.includes(origin) || (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) return cb(null, true);
    return cb(null, false);
  },
  maxAge: 600,
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
// express 5 leaves req.body undefined when a request carries no body; the handlers read it as an object
app.use((req, _res, next) => { if (req.body === undefined) req.body = {}; next(); });

// uptime check for Render / UptimeRobot; also tells whether the database answers
app.get('/api/health', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await pool.query('SELECT 1'); res.json({ ok: true, db: true, uptime: Math.round(process.uptime()) }); }
  catch { res.status(503).json({ ok: false, db: false }); }
});
// wakes a sleeping free-plan server and runs the scheduled jobs (reminders, digest, purge). Needs CRON_SECRET; call it every 10-15 min from cron-job.org
app.all('/api/jobs/run', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const given = String(req.get('x-cron-secret') || req.query.key || '');
  if (!secret || secret.length < 16 || given.length !== secret.length || !require('crypto').timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return res.status(404).json({ error: 'Not found' });
  const jobs = require('./utils/analyticsJobs');
  await Promise.allSettled([
    jobs.purge(),
    jobs.weeklyDigest(),
    jobs.reminders(),
    require('./utils/push').remindDue(),
    require('./utils/schedule').publishDue(),
    require('./routes/eventRegs').processCertQueue(),
    require('./utils/remoteJobs').maybeRefresh(),
    require('./utils/backupTelegram').maybeDailyBackup(),
  ]);
  res.set('Cache-Control', 'no-store').json({ ok: true });
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.API_RATE_MAX) || 3000, // per address per 15 minutes; one app start is about 10 requests and a campus shares one address
  message: { error: 'Too many requests, please try again later' },
});
app.use('/api/', apiLimiter);

// public read-only lists are revalidated on every visit (cheap 304 answers), so admin changes appear immediately (admin routes stay uncached)
const PUBLIC_LISTS = ['/events', '/notices', '/members', '/gallery', '/achievements', '/posts', '/settings'];
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD'].includes(req.method) && PUBLIC_LISTS.some((p) => req.path === p)) res.set('Cache-Control', 'public, max-age=0, must-revalidate'); // always asks the server, which answers 304 (no body) when nothing changed, so new items show at once
  else res.set('Cache-Control', 'no-store');
  next();
});

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true, index: false }));

const short = require('./routes/short');
app.use('/s', short.redirect); // short links: /s/ab3x9k
app.use('/api/short', short.api);
app.use('/api/team', require('./routes/team'));
app.use('/api/audit', require('./routes/audit'));
app.use('/api/backup', require('./routes/backup'));
app.use('/api/downloads', require('./routes/downloads')); // admin: any list as CSV, Excel or JSON (see Admin → Downloads)
app.use('/api/exports', require('./routes/exports')); // admin: the rows a table is showing, as an Excel workbook
app.use('/api/auth', require('./routes/auth'));
app.use('/api/telegram', require('./routes/telegram'));
app.use('/api/push', require('./routes/push'));
app.use('/api/upload', authMiddleware, require('./routes/upload'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/event-registrations', require('./routes/eventRegs'));
app.use('/api/forms', require('./routes/forms'));
// the assistant reads the live data: forget what it remembered as soon as an admin saves something
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      require('./utils/knowledge').clear();
      // every other device (website, app) notices this and refreshes its lists
      require('./utils/dataVersion').bump();
    });
  }
  next();
});

// Public and tiny: clients poll it and refetch only when the number moved
app.get('/api/version', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ v: await require('./utils/dataVersion').get() });
});
app.use('/api/search', require('./routes/search'));
app.use('/api/dataset', require('./routes/dataset'));
app.use('/api/pay', require('./routes/pay'));
app.use('/api/card', require('./routes/card'));
app.use('/api/points', require('./routes/points'));
app.use('/api/quizzes', require('./routes/quizzes'));
app.use('/api/contest-teams', require('./routes/contestTeams'));
app.use('/api/remote-jobs', require('./routes/remoteJobs'));
app.use('/api/email', require('./routes/email'));
app.use('/api/registrations', require('./routes/registrations'));
app.use('/api/settings', require('./routes/settings'));

const COLS = {
  events: ['title', 'date', 'time', 'location', 'description', 'image_url', 'featured', 'category', 'reg_url', 'capacity', 'reg_open', 'reg_form', 'publish_at', 'is_draft'],
  notices: ['title', 'date', 'content', 'priority', 'pinned', 'expiry_date', 'image_url', 'publish_at', 'is_draft'],
  members: ['name', 'position', 'department', 'batch', 'committee_session', 'image_url', 'social_fb', 'social_gh', 'social_li', 'display_order', 'active'],
  gallery: ['title', 'image_url', 'category', 'date', 'description'],
  achievements: ['title', 'date', 'description', 'icon', 'image_url'],
  posts: ['title', 'content', 'image_url', 'author'],
};
// An item is announced when it goes live, and again only when the words people read really changed.
// notified_snapshot holds a hash of the last announced text, so saving a pin, a picture or the same words
// twice sends nothing, while a real change reaches subscribers and phones once.
const copyHash = (parts) => crypto.createHash('sha1').update(parts.map((v) => String(v ?? '').trim()).join('\n')).digest('hex');
const eventCopy = (r) => copyHash([r.title, r.date, r.time, r.location, r.description]);
const noticeCopy = (r) => copyHash([r.title, r.content, r.priority || 'normal']);
/** True when this edit changed nothing a subscriber would read. */
const sameCopy = (copyOf, row, old) => copyOf(row) === String(old.notified_snapshot || '');
async function markAnnounced(table, row, copy) {
  await pool.query(`UPDATE ${table} SET notified_snapshot = $1, pending_notify = FALSE WHERE id = $2`, [copy, row.id]).catch(() => {});
}
const eventWhen = (r) => [formalDate(r.date), formalTime(r.time), r.location].filter(Boolean).join(' · ');
async function announceEvent(row, { updated = false } = {}) {
  await markAnnounced('events', row, eventCopy(row));
  return notifySubscribers('event', { title: row.title, when: eventWhen(row), summary: row.description, path: '/events', updated });
}
async function announceNotice(row, { updated = false } = {}) {
  if (row.expiry_date && String(row.expiry_date).slice(0, 10) < new Date().toISOString().slice(0, 10)) return 0; // an old notice is not news
  await markAnnounced('notices', row, noticeCopy(row));
  return notifySubscribers('notice', { title: row.title, summary: row.content, path: '/notices', updated });
}

app.use('/api/events', createCrudRouter('events', { scheduled: true, orderBy: 'date', orderDir: 'DESC', columns: COLS.events, imageCols: ['image_url'], auth: authMiddleware,
  validate: async (d) => {
    if (typeof d.reg_url === 'string') { // a link to another form (Google Forms ...): only real web links, never javascript: or similar
      const u = d.reg_url.trim();
      if (u) { try { const x = new URL(u); if (!['http:', 'https:'].includes(x.protocol) || u.length > 500) return 'Enter a full web link starting with https://'; } catch { return 'Enter a full web link starting with https://'; } }
      d.reg_url = u || null;
    }
    if (d.reg_form === undefined) return null; const r = sanitizeForm(d.reg_form); if (r.error) return r.error; d.reg_form = r.form ? JSON.stringify(r.form) : null; return null; },
  onCreate: (r) => announceEvent(r),
  // a changed time, room or wording is news too: subscribers and phones hear it once, as "Updated event"
  onUpdate: (row, old) => {
    if (isHidden(row) || sameCopy(eventCopy, row, old)) return;
    return announceEvent(row, { updated: !isHidden(old) }); // a draft going live is new; a later change is an update
  } }));
app.use('/api/notices', createCrudRouter('notices', { scheduled: true, orderBy: 'pinned DESC, created_at', orderDir: 'DESC', columns: COLS.notices, imageCols: ['image_url'], auth: authMiddleware,
  onCreate: (r) => announceNotice(r),
  // editing a published notice is news too: subscribers and phones get the corrected text, once
  onUpdate: (row, old) => {
    if (isHidden(row) || sameCopy(noticeCopy, row, old)) return; // drafts/future posts wait for publishDue; a pin or picture is not news
    return announceNotice(row, { updated: !isHidden(old) }); // a draft going live is new; a later change is an update
  } }));
app.use('/api/members', require('./routes/memberShare')); // POST /api/members/share: the "Share to public" button of the Team page
app.use('/api/members', createCrudRouter('members', {
  draft: true, // a person added from an application stays off the public Team page until they are shared
  orderBy: 'display_order', orderDir: 'ASC', columns: COLS.members, imageCols: ['image_url'], auth: authMiddleware,
  // a changed photo must show on the member's card and certificate too, not only on the Team page
  onSave: require('./utils/people').syncPersonPicture,
  // one President and two Vice Presidents per session; everything else can have several people
  validate: async (data, old) => {
    if (data.display_order == null || data.display_order === 99) data.display_order = positionRank(data.position);
    const position = data.position ?? old?.position;
    const session = data.committee_session ?? old?.committee_session;
    if (old && position === old.position && session === old.committee_session) return null; // unrelated edit of an existing row
    return leadershipConflict(pool, session, position, old?.id);
  },
}));
app.use('/api/gallery', createCrudRouter('gallery', { columns: COLS.gallery, imageCols: ['image_url'], auth: authMiddleware }));
app.use('/api/achievements', createCrudRouter('achievements', { orderBy: 'date', orderDir: 'DESC', columns: COLS.achievements, imageCols: ['image_url'], auth: authMiddleware }));
app.use('/api/posts', createCrudRouter('posts', { columns: COLS.posts, imageCols: ['image_url'], auth: authMiddleware }));
const features = require('./features');

// newsletter signup is public (rate limited, one row per email); reading or deleting subscribers needs an admin login
const subscribeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again later.' } });
app.post('/api/subscribers', subscribeLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
  try {
    const dup = await pool.query('SELECT 1 FROM subscribers WHERE email = $1 AND deleted_at IS NULL', [email]);
    if (!dup.rows.length) {
      await pool.query('INSERT INTO subscribers (email) VALUES ($1)', [email]);
      mail.sendMail({ to: email, ...mail.templates.subscribeWelcome(email) });
    }
    res.status(201).json({ success: true }); // same answer for new and existing emails
  } catch (e) { console.error('subscribe failed:', e.message); res.status(500).json({ error: 'Could not subscribe right now' }); }
});

// one-click unsubscribe from the link inside every newsletter (signed, so nobody can unsubscribe others)
app.get('/api/subscribers/unsubscribe', async (req, res) => {
  const email = String(req.query.e || '').toLowerCase();
  const page = (msg) => res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title><body style="font-family:system-ui;background:#F5F8FF;display:grid;place-items:center;min-height:100vh;margin:0"><div style="background:#fff;padding:32px;border-radius:20px;border:1px solid #D5E1F5;max-width:380px;text-align:center"><h2 style="margin:0 0 8px;color:#0A1A3F">BAUET ICT Club</h2><p style="color:#41527A">${msg}</p><a href="/" style="color:#1F4FD8">Back to the website</a></div>`);
  if (!email || !mail.validUnsubscribe(email, req.query.t)) return page('This unsubscribe link is not valid.');
  try { await pool.query('UPDATE subscribers SET deleted_at = NOW() WHERE email = $1 AND deleted_at IS NULL', [email]); } catch (e) { console.warn('unsubscribe failed:', e.message); }
  return page('You have been unsubscribed. You will not get our emails any more.');
});

features.forEach((f) => {
  app.use(`/api/${f.table}`, createCrudRouter(f.table, { scheduled: !!f.scheduled, orderBy: f.orderBy, orderDir: f.orderDir, columns: f.columns, imageCols: f.imageCols, validate: f.validate, readAuth: f.readAuth, auth: authMiddleware, onCreate: f.notify ? (r) => notifySubscribers(f.notify.kind, f.notify.item(r)) : (f.push ? (r) => require('./utils/push').announce(f.push.kind, f.push.item(r)).catch(() => {}) : undefined) }));
  if (f.public) PUBLIC_LISTS.push(`/${f.table}`);
});
// the announcement e-mail of a draft or scheduled post is sent when it goes live
setNotifier('events', (r) => announceEvent(r));
setNotifier('jobs', (r) => require('./utils/push').announce('job', require('./features/jobs').push.item(r)).catch(() => {}));
setNotifier('notices', (r) => announceNotice(r));
// One round trip for the whole public site (the website used to make nine separate requests on every first visit).
PUBLIC_LISTS.push('/bootstrap');
app.get('/api/bootstrap', async (req, res) => {
  try {
    await publicCache.serve('bootstrap', req, res, async (admin) => {
      const list = async (sql) => { try { return (await pool.query(sql)).rows; } catch { return []; } };
      maybeTick();
      const live = admin ? '' : ` AND ${LIVE}`; // drafts and scheduled posts are for admins only
      const [events, notices, members, gallery, achievements, settingsRows, ...featureRows] = await Promise.all([
        list(`SELECT * FROM events WHERE deleted_at IS NULL${live} ORDER BY date DESC`),
        list(`SELECT * FROM notices WHERE deleted_at IS NULL${live} ORDER BY pinned DESC, created_at DESC`),
        list(`SELECT * FROM members WHERE deleted_at IS NULL${admin ? '' : ' AND NOT COALESCE(is_draft, FALSE)'} ORDER BY display_order ASC`),
        list('SELECT * FROM gallery WHERE deleted_at IS NULL ORDER BY created_at DESC'),
        list('SELECT * FROM achievements WHERE deleted_at IS NULL ORDER BY date DESC'),
        list("SELECT value FROM settings WHERE key = 'site'"),
        ...features.filter((f) => f.public).map((f) =>
          list(`SELECT * FROM ${f.table} WHERE deleted_at IS NULL${f.scheduled ? live : ''} ORDER BY ${f.orderBy || 'created_at'} ${f.orderDir === 'ASC' ? 'ASC' : 'DESC'}`)
        ),
      ]);
      const out = { events, notices, members, gallery, achievements, settings: settingsRows[0]?.value || null };
      features.filter((f) => f.public).forEach((f, idx) => { out[f.table] = featureRows[idx]; });
      return out;
    }, { ttlMs: 30000 });
  } catch (e) {
    console.error('bootstrap failed:', e.message);
    res.status(500).json({ error: 'Could not load data' });
  }
});

// every event has its own page and registration link: /events/ID
app.get('/sitemap-events.xml', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT id FROM events WHERE deleted_at IS NULL AND ${LIVE}`);
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map((r) => `  <url><loc>${origin(req)}/events/${r.id}</loc></url>`).join('\n')}\n</urlset>\n`);
  } catch { res.status(500).end(); }
});
const SITE_PATHS = ['/', '/data', '/my-card', '/about', '/events', '/notices', '/projects', '/resources', '/leaderboard', '/quiz', '/contests', '/jobs', '/jobs/remote', '/team', '/ambassadors', '/gallery', '/achievements', '/faq', '/contact', '/join', '/join/committee', '/join/general', '/join/ambassador', '/app'];
const origin = (req) => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
app.get('/sitemap.xml', (req, res) => {
  const base = origin(req);
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${SITE_PATHS.map((p) => `  <url><loc>${base}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
});
// Android App Links: this file tells Android that the club app (signed with the club key) may open links of this website directly.
// ANDROID_CERT_SHA256 = the SHA-256 fingerprint(s) of the app's signing certificate, comma separated (the CI build log prints it). Not set = no link is claimed.
app.get('/.well-known/assetlinks.json', (_req, res) => {
  const prints = (process.env.ANDROID_CERT_SHA256 || '').split(',').map((x) => x.trim()).filter(Boolean);
  res.set('Cache-Control', 'public, max-age=3600').json(!prints.length ? [] : [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.bauet.bauet_ict_club', sha256_cert_fingerprints: prints } }]);
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /f/\nDisallow: /s/\nDisallow: /ticket/\nDisallow: /card/\nDisallow: /api/\nSitemap: ${origin(req)}/sitemap.xml\n`));
app.use('/api/trash', require('./routes/trash'));
app.use('/api/committees', require('./routes/committees'));
app.use('/api/messages', require('./routes/messages'));

if (process.env.NODE_ENV === 'production') {
  app.use('/assets', express.static(path.join(__dirname, '..', 'client', 'dist', 'assets'), { maxAge: '1y', immutable: true }));
  // a build file that is gone (an old tab after a deploy) must be a plain 404: answering with the page made browsers cache HTML as JavaScript
  app.use('/assets', (req, res) => res.status(404).type('text/plain').send('Not found'));
  // the page itself is never cached for long (it names the hashed files); the hashed files above are cached for a year
  app.use(express.static(path.join(__dirname, '..', 'client', 'dist'), { maxAge: '1h', setHeaders: (res, file) => { if (file.endsWith('.html') || file.endsWith('sw.js')) res.set('Cache-Control', 'no-cache'); } }));
  // The page head is filled in by the server for shared links, because Facebook and WhatsApp do not run JavaScript.
  const INDEX = path.join(__dirname, '..', 'client', 'dist', 'index.html');
  let indexHtmlCache = null;
  const getIndexHtml = () => (indexHtmlCache ??= fs.readFileSync(INDEX, 'utf8'));
  const escAttr = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const page = (req, meta = {}) => {
    const base = origin(req);
    const m = { title: 'BAUET ICT Club', description: 'Where Technology Meets Innovation. Bangladesh Army University of Engineering & Technology, Rajshahi.', image: '/logos/ict-club.png', url: base + req.path, ...meta };
    const abs = (u) => (/^https?:\/\//.test(u) ? u : base + (u.startsWith('/') ? u : `/${u}`));
    let html = getIndexHtml();
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${escAttr(m.title)}</title>`)
      .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${escAttr(m.title)}$2`)
      .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${escAttr(m.description)}$2`)
      .replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${escAttr(abs(m.image))}$2`)
      .replace('</head>', `${m.jsonld ? `  <script type="application/ld+json">${JSON.stringify(m.jsonld).replace(/</g, '\\u003c')}</script>\n` : ''}  <meta property="og:url" content="${escAttr(m.url)}" />\n  <meta name="twitter:card" content="summary_large_image" />\n  <link rel="canonical" href="${escAttr(m.url)}" />\n</head>`);
    return html;
  };
  /** Event structured data: Google can show the date and place right in the search results. */
  const eventJsonLd = (ev, base, image) => {
    const d = String(ev.date instanceof Date ? ev.date.toISOString() : ev.date || '').slice(0, 10);
    let start = d;
    const t = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(String(ev.time || ''));
    if (d && t) { let h = Number(t[1]); const ap = (t[3] || '').toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; if (h < 24) start = `${d}T${String(h).padStart(2, '0')}:${t[2] || '00'}:00+06:00`; }
    const pay = ev.reg_form?.payment;
    const url = `${base}/events/${ev.id}`;
    return {
      '@context': 'https://schema.org', '@type': 'Event', name: ev.title, startDate: start || undefined,
      eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: ev.location || 'BAUET', address: { '@type': 'PostalAddress', addressCountry: 'BD', streetAddress: ev.location || 'BAUET, Qadirabad Cantonment, Natore' } },
      description: String(ev.description || ev.title).slice(0, 300),
      image: [/^https?:\/\//.test(image) ? image : base + image],
      organizer: { '@type': 'Organization', name: 'BAUET ICT Club', url: base },
      url,
      offers: { '@type': 'Offer', url, price: pay?.enabled ? String(pay.amount) : '0', priceCurrency: 'BDT', availability: ev.reg_open === false ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock' },
    };
  };
  app.get('/f/:slug', async (req, res, next) => {
    try {
      const f = (await pool.query('SELECT title, description FROM forms WHERE deleted_at IS NULL AND (slug = $1 OR id IN (SELECT form_id FROM form_slug_history WHERE slug = $1)) LIMIT 1', [req.params.slug])).rows[0];
      if (!f) return next();
      res.set('Cache-Control', 'no-cache').type('html').send(page(req, { title: `${f.title} | BAUET ICT Club`, description: f.description || 'Fill in this form' }));
    } catch { next(); }
  });
  app.get('/events/:id', async (req, res, next) => {
    try {
      const ev = (await pool.query(`SELECT * FROM events WHERE id = $1 AND deleted_at IS NULL AND ${LIVE}`, [req.params.id])).rows[0];
      if (!ev) return next();
      const when = [formalDate(ev.date), formalTime(ev.time), ev.location].filter(Boolean).join(' · ');
      const image = ev.image_url && /^(https?:\/\/|\/uploads\/)/.test(ev.image_url) ? ev.image_url.replace('/upload/', '/upload/c_fill,w_1200,h_630,f_jpg,q_auto/') : '/logos/ict-club.png';
      res.set('Cache-Control', 'no-cache').type('html').send(page(req, { title: `${ev.title} | BAUET ICT Club`, description: `${when}${ev.description ? `. ${String(ev.description).slice(0, 160)}` : ''}`, image, jsonld: eventJsonLd(ev, origin(req), image) }));
    } catch { next(); }
  });
  // a shared card link: Facebook, WhatsApp and Telegram show the person's name, post and photo (they do not run JavaScript, so the server fills the page head).
  // Committee members and advisors are public on the Team page anyway; an approved applicant's card needs its secret code in the link.
  app.get('/card/:id', async (req, res, next) => {
    try {
      const raw = String(req.params.id);
      let name = ''; let pos = ''; let img = '';
      if (/^\d+$/.test(raw)) {
        const m = (await pool.query('SELECT name, position, image_url FROM members WHERE id = $1 AND deleted_at IS NULL', [raw])).rows[0];
        if (!m) return next();
        ({ name, position: pos, image_url: img } = { name: m.name, position: m.position, image_url: m.image_url });
      } else if (/^a\d+$/.test(raw)) {
        const a = (await pool.query('SELECT name, designation, image_url FROM advisors WHERE id = $1 AND deleted_at IS NULL', [raw.slice(1)])).rows[0];
        if (!a) return next();
        name = a.name; pos = a.designation || 'Advisor'; img = a.image_url;
      } else if (/^r\d+$/.test(raw)) {
        const { cardCode } = require('./routes/card');
        const want = Buffer.from(cardCode(raw)); const got = Buffer.from(String(req.query.c || ''));
        if (want.length !== got.length || !require('crypto').timingSafeEqual(want, got)) return next();
        const r = (await pool.query("SELECT full_name, post, type, photo_url FROM registrations WHERE id = $1 AND status = 'approved' AND deleted_at IS NULL", [raw.slice(1)])).rows[0];
        if (!r) return next();
        name = r.full_name; pos = r.type === 'committee' && r.post ? r.post : ({ general: 'General member', ambassador: 'Department ambassador', committee: 'Committee member' }[r.type] || 'Member'); img = r.photo_url;
      } else return next();
      const image = img && /^(https?:\/\/|\/uploads\/)/.test(img) ? img.replace('/upload/', '/upload/c_fill,w_1200,h_630,g_face,f_jpg,q_auto/') : '/logos/ict-club.png';
      res.set('Cache-Control', 'no-cache').type('html').send(page(req, { title: `${name}${pos ? `, ${pos}` : ''} | BAUET ICT Club`, description: 'Membership card of BAUET ICT Club. Open it and scan the QR code to check that it is genuine.', image }));
    } catch { next(); }
  });
  app.get('/{*splat}', (req, res) => { // express 5 / path-to-regexp 8: a bare '*' no longer names a parameter
    res.set('Cache-Control', 'no-cache').type('html').send(page(req));
  });
}

app.use((err, req, res, _next) => {
  // a broken or oversized request is the sender's mistake (400 / 413), not a server failure
  // multer refuses a file over its size limit with no status of its own, so map its code here
  if (err.name === 'MulterError') return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That request is too large.' : 'The file could not be read.' });
  const status = Number(err.status || err.statusCode);
  if (status >= 400 && status < 500) return res.status(status).json({ error: status === 413 ? 'That request is too large.' : 'The request could not be read.' });
  console.error('Server error:', err.stack);
  res.status(500).json({ error: 'Internal server error' });
});

// one stray error (a dropped database connection, a rejected promise in a background job) must never take the whole server down
process.on('unhandledRejection', (e) => console.error('Unhandled rejection (server keeps running):', e && e.stack ? e.stack : e));
process.on('uncaughtException', (e) => console.error('Uncaught exception (server keeps running):', e && e.stack ? e.stack : e));

async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('PostgreSQL connected');
    if (!require('./utils/saveImage').cloudinaryReady()) console.warn('⚠  Cloudinary not configured: photos will be stored in server/uploads. Add CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET to .env.');
    await initDb(); // creates missing tables, seeds committee data and the admin account (safe to repeat)
    require('./utils/dataVersion').get().catch(() => {});
    require('./routes/trash').purgeExpired().catch((e) => console.warn('Trash purge failed:', e.message));
  } catch (e) {
    // network failures arrive as an AggregateError with an empty message, so show the real codes
    const why = e.message || [...new Set((e.errors || []).map((x) => x.code || x.message))].join(', ') || e.code || 'unknown error';
    console.warn(`PostgreSQL not connected: ${why}`);
    console.warn('Check DATABASE_URL in .env (Neon: copy the connection string again, make sure the project is not paused) and your internet connection.');
  }

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    require('./utils/push').status().then((st) => console.log(`Phone notifications: ${st.enabled ? `ON (Firebase project ${st.project}, ${st.phones} phone${st.phones === 1 ? '' : 's'} registered)` : `OFF (${st.problem})`}`)).catch(() => {});
    const tg = require('./utils/telegram');
    if (tg.configured()) {
      const hookUrl = `${webhookBase(process.env)}/api/telegram/webhook`;
      tg.call('setWebhook', { url: hookUrl, secret_token: tg.webhookSecret(), allowed_updates: ['message', 'callback_query'] })
        .then((r) => {
          if (r.ok) console.log(`Telegram Bot webhook: ACTIVE (${hookUrl})`);
          else console.warn('Telegram Bot setWebhook rejected:', r.body?.description || r.status);
        });
      // the command menu in Telegram must match what the bot actually understands
      tg.call('setMyCommands', {
        commands: [
          { command: 'stats', description: '📊 লাইভ মেম্বার ও ভিজিটর পরিসংখ্যান' },
          { command: 'pending', description: '⏳ পেন্ডিং আবেদন যাচাই ও অনুমোদন' },
          { command: 'events', description: '📅 আসন্ন ক্লাব ইভেন্ট তালিকা' },
          { command: 'quiz', description: '🧠 কুইজ ও কতজন খেলেছে' },
          { command: 'leaderboard', description: '🏆 সেরা পাঁচ সদস্য' },
          { command: 'find', description: '🔍 স্টুডেন্ট আইডি বা নাম সার্চ' },
          { command: 'backup', description: '💾 ডাটাবেজ ব্যাকআপ ফাইল ডাউনলোড' },
          { command: 'link', description: '🔗 কোড দিয়ে এই চ্যাটে অ্যালার্ট চালু করুন' },
          { command: 'unlink', description: '🔕 এই চ্যাটের অ্যালার্ট বন্ধ করুন' },
          { command: 'help', description: '❓ সাহায্য ও সব কমান্ডের গাইড' },
        ],
      }).catch(() => {});
      tg.call('setChatMenuButton', { menu_button: { type: 'commands' } }).catch(() => {});
      tg.recipients().then((list) => {
        if (!list.length) console.warn('Telegram Bot warning: no chat yet — set TELEGRAM_CHAT_ID, or link an admin chat with /link <code>.');
        else console.log(`Telegram Bot: ${list.length} chat${list.length === 1 ? '' : 's'} get the alerts and club news`);
      }).catch(() => {});
    } else {
      console.warn('Telegram Bot: OFF (TELEGRAM_BOT_TOKEN is not set in environment)');
    }
    require('./utils/analyticsJobs').start();
    setTimeout(() => { try { require('./routes/eventRegs').processCertQueue(); } catch { /* the queue starts again at the next run */ } }, 20000); // goes on with certificate emails left over from before a restart
  });
}

start();
