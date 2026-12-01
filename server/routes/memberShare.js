// Sharing the team with the whole world: a person selected from the applications (or added by hand as a draft)
// is on the admin Team page straight away but stays off the public website until an admin shares them.
// The same button hides someone again without losing anything: the row, its post and its photo stay as they are.
const express = require('express');
const pool = require('../config/db');
const { authMiddleware } = require('../middleware/auth');
const { fail } = require('../utils/http');

const router = express.Router();

// POST /api/members/share  { ids: [1, 2, 3], public: true | false }
router.post('/share', authMiddleware, async (req, res) => {
  const list = Array.isArray(req.body?.ids) ? req.body.ids : String(req.body?.ids ?? '').split(',');
  const ids = [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  const makePublic = req.body?.public !== false; // sharing is what the button says; hiding asks for public: false
  if (!ids.length) return res.status(400).json({ error: 'Choose at least one person' });
  try {
    const slots = ids.map((_, i) => `$${i + 2}`).join(',');
    const { rows } = await pool.query(
      `UPDATE members SET is_draft = $1 WHERE id IN (${slots}) AND deleted_at IS NULL RETURNING *`,
      [!makePublic, ...ids]
    );
    if (!rows.length) return res.status(404).json({ error: 'Those people are not in the team any more' });
    res.json({ success: true, public: makePublic, shared: rows.length, members: rows });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = router;
