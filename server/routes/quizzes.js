const express = require('express');
const pool = require('../config/db');
const { authMiddleware } = require('../middleware/auth');
const { playerEmail } = require('../utils/playerToken');
const { fail } = require('../utils/http');

/**
 * Weekly quiz. An approved member proves their e-mail with the 6-digit code, plays each quiz once,
 * and every right answer becomes leaderboard points. The right answers never leave the server
 * until the quiz has closed.
 */
const router = express.Router();
const GRACE_MS = 15000; // a slow phone network must not throw away an answer sheet sent at the last second

const list = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);
const stateOf = (q, now = Date.now()) => (now < new Date(q.opens_at).getTime() ? 'soon' : now < new Date(q.closes_at).getTime() ? 'open' : 'closed');
const summary = (q) => ({ id: q.id, title: q.title, description: q.description, opens_at: q.opens_at, closes_at: q.closes_at, minutes: q.minutes, points_each: q.points_each, count: list(q.questions).length, state: stateOf(q) });
const hidden = (questions) => list(questions).map(({ q, options }) => ({ q, options }));
const deadline = (quiz, attempt) => Math.min(new Date(attempt.started_at).getTime() + quiz.minutes * 60000, new Date(quiz.closes_at).getTime());

/** Checks what the admin typed. Returns { error } or { data }. */
function clean(body) {
  const title = String(body?.title || '').trim().slice(0, 120);
  if (!title) return { error: 'Give the quiz a title.' };
  const opens = new Date(body?.opens_at || '');
  const closes = new Date(body?.closes_at || '');
  if (Number.isNaN(opens.getTime()) || Number.isNaN(closes.getTime())) return { error: 'Set when the quiz opens and closes.' };
  if (closes <= opens) return { error: 'The quiz has to close after it opens.' };
  const minutes = Math.round(Number(body?.minutes));
  if (!(minutes >= 1 && minutes <= 120)) return { error: 'Time limit: 1 to 120 minutes.' };
  const pointsEach = Math.round(Number(body?.points_each));
  if (!(pointsEach >= 1 && pointsEach <= 10)) return { error: 'Points per right answer: 1 to 10.' };
  const raw = Array.isArray(body?.questions) ? body.questions : [];
  if (raw.length < 1 || raw.length > 30) return { error: 'A quiz needs 1 to 30 questions.' };
  const questions = [];
  for (const [i, item] of raw.entries()) {
    const q = String(item?.q || '').trim().slice(0, 500);
    const options = (Array.isArray(item?.options) ? item.options : []).map((o) => String(o || '').trim().slice(0, 200));
    const answer = Number(item?.answer);
    if (!q) return { error: `Question ${i + 1} is empty.` };
    if (options.length < 2 || options.length > 6 || options.some((o) => !o)) return { error: `Question ${i + 1} needs 2 to 6 choices, none of them empty.` };
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: `Mark the right answer of question ${i + 1}.` };
    questions.push({ q, options, answer });
  }
  return { data: { title, description: String(body?.description || '').trim().slice(0, 500), opens, closes, minutes, pointsEach, published: body?.published === true, questions } };
}

const one = async (id) => (await pool.query('SELECT * FROM quizzes WHERE id = $1 AND deleted_at IS NULL', [Number(id) || 0])).rows[0];
const attemptOf = async (quizId, email) => (await pool.query('SELECT * FROM quiz_attempts WHERE quiz_id = $1 AND email = $2', [quizId, email])).rows[0];

/** The approved member behind the token, or null after answering the request. */
async function player(req, res) {
  const email = playerEmail(req.body?.player);
  if (!email) { res.status(401).json({ error: 'Please confirm your e-mail again.' }); return null; }
  const r = (await pool.query("SELECT full_name FROM registrations WHERE LOWER(email) = $1 AND status = 'approved' AND deleted_at IS NULL ORDER BY id DESC LIMIT 1", [email])).rows[0];
  if (!r) { res.status(403).json({ error: 'Only approved members can play. Your application may still be waiting.' }); return null; }
  return { email, name: r.full_name };
}
const published = async (req, res) => {
  const quiz = await one(req.params.id);
  if (!quiz || !quiz.published) { res.status(404).json({ error: 'Quiz not found' }); return null; }
  return quiz;
};
const result = (quiz, a) => ({ done: true, score: a.score, total: a.total, points: a.score * quiz.points_each, closes_at: quiz.closes_at });

/* ---------- public ---------- */
router.get('/', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM quizzes WHERE published = TRUE AND deleted_at IS NULL ORDER BY opens_at DESC LIMIT 20');
    res.set('Cache-Control', 'no-store').json(rows.map(summary));
  } catch (e) { fail(res, e); }
});

router.post('/:id/start', async (req, res) => {
  try {
    const quiz = await published(req, res); if (!quiz) return;
    const who = await player(req, res); if (!who) return;
    let a = await attemptOf(quiz.id, who.email);
    if (a?.finished_at) return res.json(result(quiz, a));
    const state = stateOf(quiz);
    if (state !== 'open') return res.status(409).json({ error: state === 'soon' ? 'This quiz has not opened yet.' : 'This quiz has closed.' });
    if (!a) {
      // the unique key makes a double tap harmless: both requests read the same row back
      await pool.query('INSERT INTO quiz_attempts (quiz_id, email, name, total, started_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (quiz_id, email) DO NOTHING', [quiz.id, who.email, who.name, list(quiz.questions).length, new Date()]);
      a = await attemptOf(quiz.id, who.email);
    }
    res.set('Cache-Control', 'no-store').json({ done: false, seconds_left: Math.max(0, Math.round((deadline(quiz, a) - Date.now()) / 1000)), questions: hidden(quiz.questions) });
  } catch (e) { fail(res, e); }
});

router.post('/:id/submit', async (req, res) => {
  try {
    const quiz = await published(req, res); if (!quiz) return;
    const who = await player(req, res); if (!who) return;
    const a = await attemptOf(quiz.id, who.email);
    if (!a) return res.status(409).json({ error: 'Start the quiz first.' });
    if (a.finished_at) return res.json(result(quiz, a));
    const late = Date.now() > deadline(quiz, a) + GRACE_MS;
    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const chosen = list(quiz.questions).map((_, i) => (Number.isInteger(answers[i]) ? answers[i] : null));
    const score = late ? 0 : list(quiz.questions).filter((q, i) => chosen[i] === q.answer).length;
    // only the request that closes the sheet may give points
    const saved = (await pool.query('UPDATE quiz_attempts SET answers = $1, score = $2, finished_at = $3 WHERE id = $4 AND finished_at IS NULL RETURNING *', [JSON.stringify(chosen), score, new Date(), a.id])).rows[0];
    if (!saved) return res.json(result(quiz, await attemptOf(quiz.id, who.email)));
    if (score > 0) await pool.query("INSERT INTO point_awards (email, name, points, reason, source) VALUES ($1,$2,$3,$4,'quiz')", [who.email, who.name, score * quiz.points_each, `Quiz: ${quiz.title}`.slice(0, 120)]);
    res.json({ ...result(quiz, saved), late });
  } catch (e) { fail(res, e); }
});

/** After the quiz closes a player may see which answers were right. */
router.post('/:id/review', async (req, res) => {
  try {
    const quiz = await published(req, res); if (!quiz) return;
    const who = await player(req, res); if (!who) return;
    if (stateOf(quiz) !== 'closed') return res.status(409).json({ error: 'The answers open after the quiz closes.' });
    const a = await attemptOf(quiz.id, who.email);
    res.set('Cache-Control', 'no-store').json({ ...(a?.finished_at ? result(quiz, a) : { done: false }), questions: list(quiz.questions), chosen: a?.answers ? list(a.answers) : [] });
  } catch (e) { fail(res, e); }
});

/* ---------- admin ---------- */
router.get('/admin', authMiddleware, async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM quizzes WHERE deleted_at IS NULL ORDER BY opens_at DESC');
    const counts = (await pool.query('SELECT quiz_id, COUNT(*)::int AS n FROM quiz_attempts GROUP BY quiz_id')).rows;
    res.json(rows.map((q) => ({ ...summary(q), published: q.published, questions: list(q.questions), players: counts.find((c) => c.quiz_id === q.id)?.n || 0 })));
  } catch (e) { fail(res, e); }
});

router.get('/:id/results', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT name, email, score, total, started_at, finished_at FROM quiz_attempts WHERE quiz_id = $1', [Number(req.params.id) || 0]);
    const seconds = (r) => (r.finished_at ? Math.round((new Date(r.finished_at) - new Date(r.started_at)) / 1000) : null);
    res.json(rows.map((r) => ({ ...r, seconds: seconds(r) })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.seconds ?? 1e9) - (b.seconds ?? 1e9)));
  } catch (e) { fail(res, e); }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const { data: d, error } = clean(req.body);
    if (error) return res.status(400).json({ error });
    const { rows } = await pool.query('INSERT INTO quizzes (title, description, opens_at, closes_at, minutes, points_each, published, questions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [d.title, d.description, d.opens, d.closes, d.minutes, d.pointsEach, d.published, JSON.stringify(d.questions)]);
    res.status(201).json(rows[0]);
  } catch (e) { fail(res, e); }
});

router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const quiz = await one(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Not found' });
    const { data: d, error } = clean(req.body);
    if (error) return res.status(400).json({ error });
    const played = (await pool.query('SELECT COUNT(*)::int AS n FROM quiz_attempts WHERE quiz_id = $1', [quiz.id])).rows[0].n > 0;
    const same = (qs) => JSON.stringify(list(qs).map((x) => [x.q, x.options, x.answer]));
    if (played && (same(quiz.questions) !== same(d.questions) || quiz.points_each !== d.pointsEach)) return res.status(409).json({ error: 'People have already played, so the questions and points cannot change. The title and dates still can.' });
    await pool.query('UPDATE quizzes SET title = $1, description = $2, opens_at = $3, closes_at = $4, minutes = $5, points_each = $6, published = $7, questions = $8 WHERE id = $9', [d.title, d.description, d.opens, d.closes, d.minutes, d.pointsEach, d.published, JSON.stringify(d.questions), quiz.id]);
    res.json({ id: quiz.id });
  } catch (e) { fail(res, e); }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const { rowCount } = await pool.query('UPDATE quizzes SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL', [Number(req.params.id) || 0]);
    if (!rowCount) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true });
  } catch (e) { fail(res, e); }
});

module.exports = router;
