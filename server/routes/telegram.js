const express = require('express');
const pool = require('../config/db');
const { authMiddleware } = require('../middleware/auth');
const { sendBackupToTelegram } = require('../utils/backupTelegram');
const telegram = require('../utils/telegram');

const router = express.Router();

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const baseSiteUrl = () => {
  const u = process.env.PUBLIC_URL || 'https://bauet-ict-club.onrender.com';
  return u.replace(/\/+$/, '');
};

async function replyTelegram(chatId, text, inlineKeyboard = null) {
  return telegram.sendMessage(chatId, text, inlineKeyboard);
}

async function answerCallbackQuery(callbackQueryId, text) {
  const r = await telegram.call('answerCallbackQuery', { callback_query_id: callbackQueryId, text }, 4000);
  return r.ok;
}

let statusCache = { at: 0, value: null };

/**
 * Admin-only connection check for the Settings page: is the bot token, the chat id and the live webhook in place?
 * The token and chat id never leave the server — only whether each is set, plus Telegram's own webhook health.
 */
router.get('/status', authMiddleware, async (_req, res) => {
  if (!telegram.configured()) {
    return res.json({ configured: false, chatIdSet: telegram.envChatIds().length > 0, chats: telegram.envChatIds().length, linked: [], recipients: 0, webhook: { set: false }, ok: false });
  }
  if (statusCache.value && Date.now() - statusCache.at < 60_000) return res.json(statusCache.value);

  let webhook = { set: false };
  try {
    const r = await telegram.call('getWebhookInfo', {});
    if (r.ok) {
      const info = r.body.result || {};
      webhook = {
        set: !!info.url,
        // the webhook path is a bearer secret, so only the host is reported
        host: info.url ? (() => { try { return new URL(info.url).host; } catch { return ''; } })() : '',
        pending: Number(info.pending_update_count || 0),
        lastError: info.last_error_message ? String(info.last_error_message).slice(0, 200) : null,
        lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
      };
    } else {
      webhook = { set: false, error: r.status === 401 ? 'Telegram rejected the bot token' : (r.body?.description || 'Telegram did not answer') };
    }
  } catch {
    webhook = { set: false, error: 'Telegram did not answer' };
  }

  const linked = await telegram.linkedChats();
  const chats = telegram.envChatIds().length;
  const value = {
    configured: true,
    chatIdSet: chats + linked.length > 0,
    chats,
    linked: linked.map((a) => a.username),
    recipients: chats + linked.length,
    bot: process.env.TELEGRAM_BOT_USERNAME || null,
    webhook,
    ok: chats + linked.length > 0 && webhook.set && !webhook.lastError,
  };
  statusCache = { at: Date.now(), value };
  res.json(value);
});

/**
 * Admin: a one-time code to link this admin's own Telegram chat, so every admin — not only the main
 * group — gets the alerts. Send `/link CODE` to the bot from that chat. Valid for 15 minutes, single use.
 */
router.post('/link-code', authMiddleware, async (req, res) => {
  if (!telegram.configured()) return res.status(409).json({ error: 'Add TELEGRAM_BOT_TOKEN to the server .env first.' });
  const code = String(require('crypto').randomInt(100000, 1000000));
  const minutes = 15;
  const expires = new Date(Date.now() + minutes * 60 * 1000);
  try {
    await pool.query('UPDATE admins SET telegram_link_code = $1, telegram_link_expires = $2 WHERE id = $3', [code, expires, req.user.id]);
    const me = (await pool.query('SELECT telegram_chat_id FROM admins WHERE id = $1', [req.user.id])).rows[0];
    res.json({
      code,
      minutes,
      expires_at: expires.toISOString(),
      bot: process.env.TELEGRAM_BOT_USERNAME || null,
      linked: !!me?.telegram_chat_id,
    });
  } catch (e) {
    res.status(500).json({ error: 'Could not create a link code' });
  }
});

/** Admin: stop sending this admin's own chat the alerts (the main chat keeps its alerts). */
router.post('/unlink', authMiddleware, async (req, res) => {
  try {
    await pool.query('UPDATE admins SET telegram_chat_id = NULL, telegram_link_code = NULL, telegram_link_expires = NULL WHERE id = $1', [req.user.id]);
    statusCache.at = 0;
    res.json({ ok: true, linked: false });
  } catch (e) {
    res.status(500).json({ error: 'Could not unlink this chat' });
  }
});

router.post('/webhook', async (req, res) => {
  // only Telegram knows the secret we registered, so nobody else can post a fake command or approval
  if (!telegram.configured() || req.get('x-telegram-bot-api-secret-token') !== telegram.webhookSecret()) return res.status(401).json({ error: 'Unauthorized' });
  res.status(200).json({ ok: true }); // Telegram expects quick 200 OK

  const update = req.body || {};

  // Handle Button Callback Queries (e.g. approve)
  if (update.callback_query) {
    const cb = update.callback_query;
    const fromChatId = String(cb.message?.chat?.id || '');
    if (!(await telegram.isAllowed(fromChatId))) {
      await answerCallbackQuery(cb.id, 'This chat is not allowed to use this bot yet.');
      return;
    }

    const data = String(cb.data || '');

    // Approving changes a real person's status and sends them mail, so ask once before doing it.
    if (data.startsWith('ask:')) {
      const regId = Number(data.split(':')[1]);
      if (regId) {
        try {
          const { rows } = await pool.query(
            "SELECT full_name, student_id, type FROM registrations WHERE id = $1 AND status = 'pending' AND deleted_at IS NULL",
            [regId]
          );
          if (!rows.length) {
            await answerCallbackQuery(cb.id, 'That application is no longer pending.');
          } else {
            const r = rows[0];
            await answerCallbackQuery(cb.id, 'Confirm below');
            await replyTelegram(
              fromChatId,
              `Approve <b>${esc(r.full_name)}</b> (<code>${esc(r.student_id)}</code>, ${esc(r.type)})?\n\nThis sends them an approval email and a member card. It cannot be undone from here.`,
              [[{ text: '✅ Yes, approve', callback_data: `appr:${regId}` }, { text: '↩ Cancel', callback_data: 'none' }]]
            );
          }
        } catch (err) {
          await answerCallbackQuery(cb.id, 'Could not check that application.');
        }
      }
      return;
    }

    if (data === 'none') {
      await answerCallbackQuery(cb.id, 'Nothing changed.');
      return;
    }

    if (data.startsWith('appr:')) {
      const regId = Number(data.split(':')[1]);
      if (regId) {
        try {
          const { rows } = await pool.query(
            "UPDATE registrations SET status = 'approved', updated_at = NOW() WHERE id = $1 AND status <> 'approved' AND deleted_at IS NULL RETURNING *",
            [regId]
          );
          if (rows.length) {
            const reg = rows[0];
            require('../utils/dataVersion').bump();
            try {
              const mail = require('../utils/mailer');
              const { cardCode } = require('./card');
              const key = `r${reg.id}`;
              mail.sendMail({ to: reg.email, ...mail.templates.applicationApproved({ ...reg, card_path: `/card/${key}?c=${cardCode(key)}` }) });
            } catch (mErr) {
              console.warn('Telegram approve email delivery failed:', mErr.message);
            }
            await answerCallbackQuery(cb.id, `Approved ${reg.full_name}!`);
            await replyTelegram(
              fromChatId,
              `✅ <b>Application Approved</b>\n• <b>Name:</b> ${esc(reg.full_name)}\n• <b>Student ID:</b> <code>${esc(reg.student_id)}</code>\n• <b>Type:</b> ${esc(reg.type)}\n• <b>Email sent:</b> ${esc(reg.email)}`
            );
          } else {
            const existing = (await pool.query('SELECT full_name, status FROM registrations WHERE id = $1 AND deleted_at IS NULL', [regId])).rows[0];
            if (existing?.status === 'approved') {
              await answerCallbackQuery(cb.id, `${existing.full_name} was already approved.`);
            } else {
              await answerCallbackQuery(cb.id, 'Application not found or already deleted.');
            }
          }
        } catch (err) {
          await answerCallbackQuery(cb.id, 'Database update failed.');
        }
      }
    }
    return;
  }

  // Handle Text Messages
  const msg = update.message;
  if (!msg || !msg.text) return;

  const chatId = String(msg.chat.id);
  const rawText = msg.text.trim();

  // /link <code>: any chat may try a one-time code from Admin → Settings, so every admin gets the alerts
  const link = /^\/link(?:@\w+)?\s+(\d{6})$/i.exec(rawText);
  if (link) {
    try {
      const { rows } = await pool.query(
        'SELECT id, username FROM admins WHERE telegram_link_code = $1 AND telegram_link_expires > NOW()',
        [link[1]]
      );
      if (!rows.length) {
        await replyTelegram(chatId, '❌ That code is wrong or has expired. Get a fresh one in Admin → Settings → Telegram.');
        return;
      }
      const admin = rows[0];
      await pool.query('UPDATE admins SET telegram_chat_id = NULL WHERE telegram_chat_id = $1 AND id <> $2', [chatId, admin.id]);
      await pool.query('UPDATE admins SET telegram_chat_id = $1, telegram_link_code = NULL, telegram_link_expires = NULL WHERE id = $2', [chatId, admin.id]);
      statusCache.at = 0;
      await replyTelegram(chatId, `✅ <b>Linked</b>\n\nThis chat now gets every club alert and news item as <b>${esc(admin.username)}</b>. Send /help for the commands.`);
    } catch (e) {
      await replyTelegram(chatId, '⚠️ Could not link this chat. Please try again in a moment.');
    }
    return;
  }

  // every other command needs a linked chat: the environment's chats or an admin's own chat
  if (!(await telegram.isAllowed(chatId))) {
    await replyTelegram(chatId, `🔒 This chat is not linked yet.\n\nAdmins: open <b>Admin → Settings → Telegram</b>, press “Get link code”, then send <code>/link YOUR_CODE</code> here.\n\nThis chat's id is <code>${esc(chatId)}</code> — the main admin can also add it to <code>TELEGRAM_ADMIN_CHAT_IDS</code>.`);
    return;
  }
  const rawCmd = rawText.split(/\s+/)[0].toLowerCase();
  const cmdBase = rawCmd.split('@')[0];
  const command = cmdBase.startsWith('/') ? cmdBase : (['start', 'help', 'stats', 'pending', 'find', 'events', 'quiz', 'leaderboard', 'backup'].includes(cmdBase) ? `/${cmdBase}` : rawCmd);
  const query = rawText.slice(rawCmd.length).trim();

  // /start or /help
  if (command === '/start' || command === '/help') {
    const helpMsg = `🤖 <b>BAUET ICT Club Admin Bot</b>

<b>Available commands:</b>
📊 <b>/stats</b> — Live statistics on members, events, & views
⏳ <b>/pending</b> — Review pending membership applications
🔍 <b>/find</b> <i>&lt;id or name&gt;</i> — Search member card or application
📅 <b>/events</b> — Upcoming club events summary
🧠 <b>/quiz</b> — Recent quizzes and how many played
🏆 <b>/leaderboard</b> — Top five members by points
💾 <b>/backup</b> — Instant database backup sent to this chat
🔗 <b>/link</b> <i>&lt;code&gt;</i> — Get this chat every alert (code from Admin → Settings → Telegram)
🔕 <b>/unlink</b> — Stop the alerts in this chat
❓ <b>/help</b> — Show this command guide

<i>New events, notices, jobs, contests and projects — and corrections to them — are posted here automatically.</i>`;
    await replyTelegram(chatId, helpMsg);
    return;
  }

  // /link without a code: point at the Settings page instead of failing silently
  if (command === '/link') {
    await replyTelegram(chatId, 'Send <code>/link YOUR_CODE</code>. Get the code in <b>Admin → Settings → Telegram</b> → “Get link code”. It is valid for 15 minutes and works once.');
    return;
  }

  // /unlink: this chat stops getting alerts (the main TELEGRAM_CHAT_ID chat always keeps them)
  if (command === '/unlink') {
    try {
      await pool.query('UPDATE admins SET telegram_chat_id = NULL, telegram_link_code = NULL, telegram_link_expires = NULL WHERE telegram_chat_id = $1', [chatId]);
      statusCache.at = 0;
      await replyTelegram(chatId, '🔕 This chat will not get club alerts any more. You can link it again with a fresh code.');
    } catch {
      await replyTelegram(chatId, '⚠️ Could not unlink this chat. Please try again in a moment.');
    }
    return;
  }

  // /stats
  if (command === '/stats') {
    try {
      const [membersCount, pendingCount, eventsCount, signupsCount, todayViews] = await Promise.all([
        pool.query("SELECT COUNT(*) AS c FROM members WHERE deleted_at IS NULL"),
        pool.query("SELECT COUNT(*) AS c FROM registrations WHERE status = 'pending' AND deleted_at IS NULL"),
        pool.query("SELECT COUNT(*) AS c FROM events WHERE deleted_at IS NULL AND date >= CURRENT_DATE"),
        pool.query("SELECT COUNT(*) AS c FROM event_registrations WHERE deleted_at IS NULL"),
        pool.query("SELECT COUNT(*) AS c FROM page_views WHERE day = CURRENT_DATE AND NOT COALESCE(is_bot, FALSE)"),
      ]);

      const statsMsg = `📊 <b>BAUET ICT Club — Live Pulse</b>

👥 <b>Active Members:</b> ${membersCount.rows[0]?.c || 0}
⏳ <b>Pending Applications:</b> ${pendingCount.rows[0]?.c || 0}
📅 <b>Upcoming Events:</b> ${eventsCount.rows[0]?.c || 0}
🎟️ <b>Total Event Sign-ups:</b> ${signupsCount.rows[0]?.c || 0}
🌐 <b>Page views today:</b> ${todayViews.rows[0]?.c || 0}`;

      const buttons = [[{ text: '🔗 Open Admin Console', url: `${baseSiteUrl()}/admin` }]];
      await replyTelegram(chatId, statsMsg, buttons);
    } catch (err) {
      await replyTelegram(chatId, `⚠️ Could not query stats: ${esc(err.message)}`);
    }
    return;
  }

  // /pending
  if (command === '/pending') {
    try {
      const { rows } = await pool.query(
        "SELECT id, full_name, student_id, type, post, department FROM registrations WHERE status = 'pending' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 6"
      );

      if (!rows.length) {
        await replyTelegram(chatId, '✅ <b>All caught up!</b> No pending applications right now.');
        return;
      }

      await replyTelegram(chatId, `⏳ <b>Pending Applications (${rows.length} showing):</b>`);

      for (const r of rows) {
        const itemMsg = `• <b>${esc(r.full_name)}</b> (<code>${esc(r.student_id)}</code>)\n  Role: ${esc(r.type)}${r.post ? ` · ${esc(r.post)}` : ''} | Dept: ${esc(r.department)}`;
        const inlineKeyboard = [
          [
            { text: '✅ Approve', callback_data: `ask:${r.id}` },
            { text: '🔗 View in Admin', url: `${baseSiteUrl()}/admin/applications` },
          ],
        ];
        await replyTelegram(chatId, itemMsg, inlineKeyboard);
      }
    } catch (err) {
      await replyTelegram(chatId, `⚠️ Could not fetch pending applications: ${esc(err.message)}`);
    }
    return;
  }

  // /find <term>
  if (command === '/find') {
    if (!query) {
      await replyTelegram(chatId, 'Usage: <code>/find 21020123</code> or <code>/find Tanvir</code>');
      return;
    }

    try {
      const p = `%${query.toLowerCase()}%`;
      const [members, regs, tickets] = await Promise.all([
        pool.query(
          "SELECT id, name, position, student_id, department FROM members WHERE deleted_at IS NULL AND (LOWER(name) LIKE $1 OR LOWER(COALESCE(student_id, '')) LIKE $1) LIMIT 3",
          [p]
        ),
        pool.query(
          "SELECT id, full_name, student_id, type, status, post FROM registrations WHERE deleted_at IS NULL AND (LOWER(full_name) LIKE $1 OR LOWER(COALESCE(student_id, '')) LIKE $1) LIMIT 3",
          [p]
        ),
        pool.query(
          "SELECT id, full_name, student_id, ticket, pay_status FROM event_registrations WHERE deleted_at IS NULL AND (LOWER(full_name) LIKE $1 OR LOWER(COALESCE(student_id, '')) LIKE $1 OR LOWER(COALESCE(ticket, '')) LIKE $1) LIMIT 3",
          [p]
        ),
      ]);

      if (!members.rows.length && !regs.rows.length && !tickets.rows.length) {
        await replyTelegram(chatId, `🔍 No records found for "<b>${esc(query)}</b>".`);
        return;
      }

      let resText = `🔍 <b>Search results for "${esc(query)}":</b>\n`;

      if (members.rows.length) {
        resText += `\n<b>Club Members:</b>\n`;
        members.rows.forEach((m) => {
          resText += `• ${esc(m.name)} (${esc(m.position)}) · <code>${esc(m.student_id || '-')}</code>\n  Card: ${baseSiteUrl()}/card/${m.id}\n`;
        });
      }

      if (regs.rows.length) {
        resText += `\n<b>Applications:</b>\n`;
        regs.rows.forEach((r) => {
          resText += `• ${esc(r.full_name)} · <code>${esc(r.student_id)}</code> [${esc(String(r.status || '').toUpperCase())}]\n  Type: ${esc(r.type)}${r.post ? ` (${esc(r.post)})` : ''}\n`;
        });
      }

      if (tickets.rows.length) {
        resText += `\n<b>Event Tickets:</b>\n`;
        tickets.rows.forEach((t) => {
          resText += `• ${esc(t.full_name)} · Ticket: <code>${esc(t.ticket)}</code> [Pay: ${esc(t.pay_status)}]\n`;
        });
      }

      await replyTelegram(chatId, resText);
    } catch (err) {
      await replyTelegram(chatId, `⚠️ Search failed: ${esc(err.message)}`);
    }
    return;
  }

  // /events
  if (command === '/events') {
    try {
      const { rows } = await pool.query(
        "SELECT id, title, date, location FROM events WHERE deleted_at IS NULL AND date >= CURRENT_DATE ORDER BY date ASC LIMIT 5"
      );

      if (!rows.length) {
        await replyTelegram(chatId, '📅 No upcoming events scheduled right now.');
        return;
      }

      let evText = `📅 <b>Upcoming Club Events:</b>\n\n`;
      rows.forEach((e) => {
        const d = new Date(e.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        evText += `• <b>${esc(e.title)}</b>\n  Date: ${esc(d)} ${e.location ? `· ${esc(e.location)}` : ''}\n  Link: ${baseSiteUrl()}/events/${e.id}\n\n`;
      });

      await replyTelegram(chatId, evText.trim());
    } catch (err) {
      await replyTelegram(chatId, `⚠️ Could not fetch events: ${esc(err.message)}`);
    }
    return;
  }

  // /quiz
  if (command === '/quiz') {
    try {
      const { rows } = await pool.query('SELECT id, title, opens_at, closes_at, published FROM quizzes WHERE deleted_at IS NULL ORDER BY opens_at DESC LIMIT 5');
      const counts = (await pool.query('SELECT quiz_id, COUNT(*)::int AS n FROM quiz_attempts GROUP BY quiz_id')).rows;
      const now = new Date();
      const lines = rows.map((q) => {
        const state = !q.published ? 'draft' : now < new Date(q.opens_at) ? 'scheduled' : now < new Date(q.closes_at) ? 'live now' : 'closed';
        return `• <b>${esc(q.title)}</b> — ${state}, ${counts.find((c) => c.quiz_id === q.id)?.n || 0} played`;
      });
      await replyTelegram(chatId, lines.length ? `🧠 <b>Quizzes</b>\n\n${lines.join('\n')}` : '🧠 No quiz yet. Make one in the admin panel.', [[{ text: '✍️ Manage quizzes', url: `${baseSiteUrl()}/admin/quizzes` }]]);
    } catch (err) {
      await replyTelegram(chatId, `⚠️ Could not fetch quizzes: ${esc(err.message)}`);
    }
    return;
  }

  // /leaderboard
  if (command === '/leaderboard') {
    try {
      const top = (await require('./points').table()).slice(0, 5);
      const lines = top.map((p) => `${['🥇', '🥈', '🥉'][p.rank - 1] || `${p.rank}.`} ${esc(p.name || p.email)} — <b>${p.points}</b>`);
      await replyTelegram(chatId, lines.length ? `🏆 <b>Top members</b>\n\n${lines.join('\n')}` : '🏆 Nobody has points yet.');
    } catch (err) {
      await replyTelegram(chatId, `⚠️ Could not fetch the leaderboard: ${esc(err.message)}`);
    }
    return;
  }

  // /backup
  if (command === '/backup') {
    await replyTelegram(chatId, '⏳ Generating fresh database backup, please wait a moment...');
    const who = esc(msg.from?.username || msg.from?.first_name || 'Admin');
    const result = await sendBackupToTelegram({
      caption: `📦 <b>Manual Database Backup</b>\nRequested via Telegram by ${msg.from?.username ? '@' : ''}${who}`,
    });
    if (!result.ok) {
      await replyTelegram(chatId, `❌ Backup failed: ${esc(result.error)}`);
    }
    return;
  }

  // any other command or plain message gets pointed at the guide instead of silence
  if (command.startsWith('/')) {
    await replyTelegram(chatId, `🤔 I do not know <code>${esc(command)}</code>. Send /help to see everything I can do.`);
  } else {
    await replyTelegram(chatId, `👋 Send /help to see available commands (or tap the menu button below).`);
  }
});

module.exports = router;
