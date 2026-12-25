const express = require('express');
const { fail } = require('../utils/http');
const mail = require('../utils/mailer');
const { notifyAdmin, esc: escTg } = require('../utils/adminAlert');
const exporters = require('../utils/exporters');
const { sendZip, safe } = require('../utils/zipper');
const { toCsv } = require('../utils/csv');
const { storeImage, cloneImage } = require('../utils/images');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const pool = require('../config/db');
const { authMiddleware } = require('../middleware/auth');

const { positionRank, leadershipConflict } = require('../utils/positions');

const router = express.Router();

const TYPES = ['committee', 'general', 'ambassador'];
const DEPARTMENTS = ['ICE', 'CSE', 'EEE', 'CE', 'ME', 'BBA', 'LLB', 'ENG', 'ELL', 'Other'];
const GENDERS = ['Male', 'Female', 'Other', ''];
const STATUSES = ['pending', 'approved', 'rejected'];
const MAX_INTERESTS = 8;

const submitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 200, // many students share one campus address
  message: { error: 'Too many submissions from this network. Please try again later.' },
});

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png'].includes(file.mimetype)),
}).single('photo');

// turn multer failures (too large, wrong field) into clean 400s instead of 500s
const upload = { single: () => (req, res, next) => uploader(req, res, (err) => (err
  ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Photo must be under 3MB' : 'Upload a JPG or PNG photo' })
  : next())) };

// photos must come from this club's own storage (local uploads) or its own Cloudinary cloud, never from another account.
// the cloud name is read per call: the qa suite switches Cloudinary on and off inside one run
const photoOk = (u) => {
  const url = String(u || '').trim();
  if (!url) return true;
  if (/^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp)$/.test(url)) return true;
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return !!cloud && new RegExp(`^https://res\\.cloudinary\\.com/${cloud}/`).test(url);
};

const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function validate(body) {
  const type = clean(body.type, 20);
  const errors = {};
  if (!TYPES.includes(type)) return { errors: { type: 'Choose a membership type' } };

  const data = {
    type,
    full_name: clean(body.full_name, 100),
    student_id: clean(body.student_id, 30),
    batch: clean(body.batch, 10),
    department: clean(body.department, 30),
    phone: clean(body.phone, 20),
    email: clean(body.email, 100).toLowerCase(),
    gender: clean(body.gender, 10),
    post: clean(body.post, 100),
    interests: [],
    experience: clean(body.experience, 20),
    note: clean(body.note, 600),
    photo_url: clean(body.photo_url, 500),
  };

  if (data.full_name.length < 2 || !/^[\p{L}\p{M}\s.'-]+$/u.test(data.full_name)) errors.full_name = 'Enter your full name';
  if (data.student_id.length < 2) errors.student_id = 'Student ID is required';
  if (!/^\d{1,3}$/.test(data.batch)) errors.batch = 'Select your batch';
  if (!DEPARTMENTS.includes(data.department)) errors.department = 'Select your department';
  if (!/^(\+?88)?01[3-9]\d{8}$/.test(data.phone.replace(/[\s-]/g, ''))) errors.phone = 'Enter a valid Bangladeshi mobile number';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.email = 'Enter a valid email';
  if (!GENDERS.includes(data.gender)) errors.gender = 'Invalid selection';

  if (data.photo_url && !photoOk(data.photo_url)) errors.photo_url = 'Invalid photo';

  if (type === 'committee') {
    if (data.post.length < 2) errors.post = 'Select the post you are applying for';
    if (!data.photo_url) errors.photo_url = 'A profile photo is required for committee applications';
  } else if (type === 'ambassador') {
    data.post = 'Department Ambassador';
    if (!data.photo_url) errors.photo_url = 'A profile photo is required for ambassador applications';
    if (data.department === 'Other') errors.department = 'Select your department';
  } else {
    const list = Array.isArray(body.interests) ? body.interests : [];
    data.interests = [...new Set(list.map((i) => clean(i, 40)).filter(Boolean))].slice(0, MAX_INTERESTS);
    if (data.interests.length === 0) errors.interests = 'Pick at least one area of interest';
    data.post = '';
  }
  return { data, errors };
}

function notify(reg) {
  // applicants hear from us about decisions (approved, selected, rejected); the "we got it" note is off unless APPLICANT_ACK_EMAIL=true
  if ((process.env.APPLICANT_ACK_EMAIL || '').toLowerCase() === 'true') mail.sendMail({ to: reg.email, ...mail.templates.applicationReceived(reg) });
  mail.sendMail({ to: mail.adminAddress(), ...mail.templates.adminNewApplication(reg) });
  notifyAdmin({
    title: `🔔 New ${reg.type === 'committee' ? 'Committee' : reg.type === 'ambassador' ? 'Ambassador' : 'General'} Member Application`,
    description: `<b>${escTg(reg.full_name)}</b> has applied for ${escTg(reg.type)} membership${reg.post ? ` (${escTg(reg.post)})` : ''}.`,
    path: '/admin/applications',
    callbackButtons: reg.id ? [
      { text: '✅ Instant Approve', callback_data: `appr:${reg.id}` },
    ] : [],
    buttons: [
      ['💬 WhatsApp', reg.phone ? `https://wa.me/${reg.phone.replace(/\D/g, '').replace(/^0/, '880')}` : ''],
    ],
    fields: [
      ['Student ID', reg.student_id],
      ['Department', reg.department],
      ['Batch', reg.batch],
      ['Phone', reg.phone],
      ['Email', reg.email],
    ],
  });
}

router.post('/photo', submitLimiter, upload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a JPG or PNG up to 3MB' });
  try {
    res.json({ url: (await storeImage(req.file.buffer, 'applicant', { area: 'applicants', scope: String(new Date().getFullYear()) })).url });
  } catch (e) {
    console.error('Applicant photo upload failed:', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Photo upload failed. Please try again.' });
  }
});

router.post('/', submitLimiter, async (req, res) => {
  const { data, errors } = validate(req.body || {});
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields', fields: errors });

  try {
    const { rows } = await pool.query(
      `INSERT INTO registrations
        (type, full_name, student_id, batch, department, phone, email, gender, post, interests, experience, note, photo_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id, type, full_name, email, post`,
      [data.type, data.full_name, data.student_id, data.batch, data.department, data.phone, data.email,
        data.gender, data.post, data.interests, data.experience, data.note, data.photo_url]
    );
    notify({ ...data, ...rows[0] });
    res.status(201).json({ success: true, registration: rows[0] });
  } catch (e) {
    if (e.code === '23505') {
      return res.status(409).json({ error: 'This email or student ID has already applied for this membership type' });
    }
    console.error('Registration failed:', e.message);
    res.status(500).json({ error: 'Could not save your application. Please try again.' });
  }
});

// Build the PDF/Word file for the applications that match ?format=pdf|docx&type=committee|general|ambassador|all&status=all|pending|approved|rejected&q=
async function selectRows(src) {
  const type = TYPES.includes(src.type) ? src.type : 'all';
  const status = STATUSES.includes(src.status) ? src.status : 'all';
  const q = String(src.q || '').trim().toLowerCase();
  const ids = new Set((Array.isArray(src.ids) ? src.ids : String(src.ids || '').split(',')).filter((v) => String(v).trim() !== '').map(Number).filter(Number.isInteger));
  let { rows } = await pool.query('SELECT * FROM registrations WHERE deleted_at IS NULL ORDER BY created_at DESC');
  rows = rows.filter((r) => (type === 'all' || r.type === type) && (status === 'all' || r.status === status)
    && (!ids.size || ids.has(r.id))
    && (!q || `${r.full_name} ${r.email} ${r.student_id}`.toLowerCase().includes(q)));
  return { rows, type, status };
}

const APPLICATION_COLS = [
  ['Name', 'full_name'], ['Type', 'type'], ['Post', 'post'], ['Student ID', 'student_id'], ['Batch', 'batch'],
  ['Department', 'department'], ['Gender', 'gender'], ['Phone', 'phone'], ['Email', 'email'],
  ['Interests', (r) => (Array.isArray(r.interests) ? r.interests.join(', ') : r.interests)],
  ['Experience', 'experience'], ['Note', 'note'], ['Status', 'status'],
  ['Applied', (r) => (r.created_at ? new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ') : '')],
];

async function buildExport(src) {
  const format = ['csv', 'xlsx', 'docx'].includes(src.format) ? src.format : 'pdf';
  const { rows, type, status } = await selectRows(src);
  const title = 'BAUET ICT Club: applications';
  const sub = `${rows.length} applicant${rows.length === 1 ? '' : 's'} · ${status === 'all' ? 'every status' : status}`;
  const base = { count: rows.length, format, filename: `applications-${type}-${new Date().toISOString().slice(0, 10)}.${format}` };
  const sheet = (r) => APPLICATION_COLS.map(([, k]) => (typeof k === 'function' ? k(r) : r[k]));
  if (format === 'csv') return { ...base, buffer: Buffer.from(toCsv(APPLICATION_COLS.map((c) => c[0]), rows.map(sheet))), mime: 'text/csv; charset=utf-8' };
  if (format === 'xlsx') return { ...base, buffer: await exporters.tableToXlsx(title, sub, APPLICATION_COLS, rows), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  return {
    ...base,
    buffer: await (format === 'docx' ? exporters.toDocx : exporters.toPdf)(rows, { type, status }),
    mime: format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
  };
}

/** Admin: applications as one ZIP: the list (PDF, Word, CSV) and every applicant's photo in full quality. Same filters as the export. ?format=original|jpg|png */
router.get('/zip', authMiddleware, async (req, res) => {
  try {
    const { rows, type, status } = await selectRows(req.query);
    const cols = ['full_name', 'type', 'post', 'student_id', 'batch', 'department', 'gender', 'phone', 'email', 'interests', 'experience', 'note', 'status', 'created_at'];
    const csv = toCsv(cols, rows.map((r) => cols.map((c) => r[c])));
    const entries = [
      { name: 'applications.csv', data: csv },
      { name: 'applications.xlsx', data: await exporters.tableToXlsx('BAUET ICT Club: applications', `${rows.length} applicants`, APPLICATION_COLS, rows) },
      { name: 'applications.pdf', data: await exporters.toPdf(rows, { type, status }) },
      { name: 'applications.docx', data: await exporters.toDocx(rows, { type, status }) },
      ...rows.filter((r) => r.photo_url).map((r) => ({ name: `photos/${r.type}-${safe(r.full_name, `applicant-${r.id}`)}-${safe(r.student_id, r.id)}`, image: r.photo_url })),
    ];
    await sendZip(res, `applications-${type}-${new Date().toISOString().slice(0, 10)}`, entries, {
      format: req.query.format,
      title: 'Membership applications',
      subtitle: `${rows.length} applicant${rows.length === 1 ? '' : 's'} · ${status === 'all' ? 'every status' : status} · ${type === 'all' ? 'all types' : type}`,
    });
  } catch (e) { if (!res.headersSent) fail(res, e); else res.end(); }
});

router.get('/export', authMiddleware, async (req, res) => {
  try {
    const f = await buildExport(req.query);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.filename}"`, 'Cache-Control': 'no-store' });
    res.send(f.buffer);
  } catch (e) {
    fail(res, e);
  }
});

// Email the same file to the admin (or to `to`). Body: { format, type, status, q, to? }
router.post('/export/email', authMiddleware, rateLimit({ windowMs: 10 * 60 * 1000, max: 10 }), async (req, res) => {
  const to = String(req.body?.to || '').trim() || mail.adminAddress();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return res.status(400).json({ error: 'Enter a valid email address' });
  if (!mail.provider()) return res.status(400).json({ error: 'Email is not configured. Set BREVO_API_KEY and MAIL_FROM in .env.' });
  try {
    const f = await buildExport(req.body || {});
    const label = `${f.count} application${f.count === 1 ? '' : 's'}`;
    await mail.sendNow({
      to, subject: `Applications export (${label})`,
      html: mail.layout({ title: 'Applications export', body: `<p>Your export of <b>${label}</b> is attached as ${f.format.toUpperCase()}.</p>` }),
      text: `Your export of ${label} is attached.`,
      attachments: [{ filename: f.filename, content: f.buffer, contentType: f.mime }],
    });
    res.json({ success: true, to, count: f.count });
  } catch (e) {
    console.warn('Export email failed:', e.message);
    res.status(502).json({ error: `Could not send: ${e.message}` });
  }
});

// The admin can move a committee applicant to a different post before (or without) selecting them
// Admin: correct an applicant's own details (a wrong phone, student ID, batch, department or photo). The same rules as the
// public form apply; the type can not change. The linked Team member and the card photo follow (utils/people.js).
const EDITABLE = ['full_name', 'student_id', 'batch', 'department', 'phone', 'email', 'gender', 'post', 'interests', 'experience', 'note', 'photo_url'];
router.patch('/:id', authMiddleware, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: 'Application not found' });
  try {
    const old = (await pool.query('SELECT * FROM registrations WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!old) return res.status(404).json({ error: 'Application not found' });
    const body = { ...old };
    for (const k of EDITABLE) if (req.body?.[k] !== undefined) body[k] = req.body[k];
    const { data, errors } = validate({ ...body, type: old.type });
    // a photo that is not being changed is kept exactly as stored, even if it is an older kind of link
    const keepPhoto = clean(body.photo_url, 100000) === (old.photo_url || '');
    if (keepPhoto) { data.photo_url = old.photo_url || ''; if (data.photo_url) delete errors.photo_url; }
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields', fields: errors });
    const { rows } = await pool.query(
      `UPDATE registrations SET full_name = $1, student_id = $2, batch = $3, department = $4, phone = $5, email = $6, gender = $7,
              post = $8, interests = $9, experience = $10, note = $11, photo_url = $12
        WHERE id = $13 AND deleted_at IS NULL RETURNING *`,
      [data.full_name, data.student_id, data.batch, data.department, data.phone, data.email, data.gender, data.post, data.interests,
        data.experience, data.note, data.photo_url, id]
    );
    // the same person on the Team page: name, department, batch and ID follow (the picture is copied just below)
    await pool.query(
      'UPDATE members SET name = $1, department = $2, batch = $3, student_id = $4 WHERE registration_id = $5 AND deleted_at IS NULL',
      [data.full_name, data.department, /^\d+$/.test(data.batch) ? ordinal(Number(data.batch)) : (data.batch || null), data.student_id || null, id]
    );
    await require('../utils/people').syncPersonPicture(rows[0]);
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Another application of this type already uses this email or student ID' });
    fail(res, e);
  }
});

router.patch('/:id/post', authMiddleware, async (req, res) => {
  const post = clean(req.body?.post, 100);
  if (post.length < 2) return res.status(400).json({ error: 'Choose a post' });
  try {
    const { rows } = await pool.query("UPDATE registrations SET post = $1 WHERE id = $2 AND type = 'committee' AND deleted_at IS NULL RETURNING *", [post, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Committee application not found' });
    res.json(rows[0]);
  } catch (e) {
    fail(res, e);
  }
});

// The admin list also says which applications became a team member and whether that member is on the public
// Team page yet, so the Applications page can offer its own "Share to public" button.
router.get('/', authMiddleware, async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM registrations WHERE deleted_at IS NULL ORDER BY created_at DESC');
    const { rows: links } = await pool.query('SELECT id, registration_id, is_draft FROM members WHERE registration_id IS NOT NULL AND deleted_at IS NULL ORDER BY id');
    const byRegistration = new Map(links.map((m) => [m.registration_id, m]));
    res.json(rows.map((r) => {
      const m = byRegistration.get(r.id);
      return { ...r, member_id: m ? m.id : null, member_public: m ? !m.is_draft : null };
    }));
  } catch (e) {
    fail(res, e);
  }
});

router.patch('/:id/status', authMiddleware, async (req, res) => {
  if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  try {
    const { rows } = await pool.query('UPDATE registrations SET status = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING *', [req.body.status, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    // the applicant hears about every decision by email
    if (req.body.status === 'rejected') mail.sendMail({ to: rows[0].email, ...mail.templates.applicationRejected(rows[0]) });
    if (req.body.status === 'approved') {
      const { cardCode } = require('./card');
      const key = `r${rows[0].id}`;
      mail.sendMail({ to: rows[0].email, ...mail.templates.applicationApproved({ ...rows[0], card_path: `/card/${key}?c=${cardCode(key)}` }) });
    }
    res.json(rows[0]);
  } catch (e) {
    fail(res, e);
  }
});

// Promote a committee applicant to the public Team page for a given session
router.post('/:id/select', authMiddleware, async (req, res) => {
  const session = clean(req.body.session, 50);
  const requested = clean(req.body.position, 100);
  if (!session || !requested) return res.status(400).json({ error: 'Session and position are required' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query("SELECT * FROM registrations WHERE id = $1 AND type IN ('committee', 'ambassador') AND deleted_at IS NULL FOR UPDATE", [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Committee or ambassador application not found' }); }
    const r = rows[0];
    const position = r.type === 'ambassador'
      ? (requested && requested !== 'Department Ambassador' ? requested : (r.department ? `Department Ambassador- ${r.department}` : 'Department Ambassador'))
      : requested;
    const conflict = r.type === 'ambassador' ? null : await leadershipConflict(client, session, position);
    if (conflict) { await client.query('ROLLBACK'); return res.status(409).json({ error: conflict }); }
    const order = r.type === 'ambassador' ? 50 : positionRank(position);
    const dup = await client.query('SELECT 1 FROM members WHERE name = $1 AND committee_session = $2 AND position = $3 AND deleted_at IS NULL', [r.full_name, session, position]);
    if (dup.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Already selected for this session and post' }); }
    const member = await client.query(
      `INSERT INTO members (name, position, department, batch, committee_session, image_url, display_order, registration_id, student_id, is_draft)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE) RETURNING *`,
      [r.full_name, position, r.department, r.batch && /^\d+$/.test(r.batch) ? ordinal(Number(r.batch)) : (r.batch || null), session, r.photo_url, order, r.id, r.student_id || null]
    );
    const updated = await client.query("UPDATE registrations SET status = 'approved' WHERE id = $1 RETURNING *", [r.id]);
    await client.query('COMMIT');
    const { cardCode } = require('./card');
    const cardPath = `/card/${member.rows[0].id}?c=${cardCode(String(member.rows[0].id))}`;
    mail.sendMail({ to: r.email, ...mail.templates.applicationSelected({ ...r, card_path: cardPath }, position, session) });
    // not on the public Team page yet: the admin presses "Share to public" after checking the new committee
    res.json({ registration: updated.rows[0], member: member.rows[0], shared: false });
    // the team picture lives in this committee's own Cloudinary folder; until the copy is ready the application photo link works
    cloneImage(r.photo_url, 'committees', session).then(async (next) => {
      if (next && next !== r.photo_url) {
        await pool.query('UPDATE members SET image_url = $1 WHERE id = $2', [next, member.rows[0].id]);
        require('../utils/dataVersion').bump();
      }
    }).catch(() => {});
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    fail(res, e);
  } finally {
    client.release();
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    await pool.query('UPDATE registrations SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    res.json({ success: true, trashed: true });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = router;
