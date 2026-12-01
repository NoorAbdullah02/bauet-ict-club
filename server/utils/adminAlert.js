/**
 * Instant notifications for the club's admins.
 * Telegram: every chat named in TELEGRAM_CHAT_ID / TELEGRAM_ADMIN_CHAT_IDS plus every admin who linked
 * their own chat with /link <code> in the bot. A Discord webhook is optional.
 * Everything is fire-and-forget: a slow or missing service never blocks the request that triggered it.
 */
const telegram = require('./telegram');

const baseSiteUrl = () => {
  const u = process.env.PUBLIC_URL || 'https://bauet-ict-club.onrender.com';
  return u.replace(/\/+$/, '');
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** The HTML Telegram message and its buttons for one alert. */
function buildTelegram({ title, description, fields = [], actionUrl, buttons = [], callbackButtons = [] }) {
  const formattedFields = fields
    .filter(([k, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => {
      const key = esc(k);
      const isCode = /trx|id|code|transaction/i.test(k);
      const isPhone = /phone|contact/i.test(k) && /^\+?[\d\s-]{7,}$/.test(String(v).trim());
      const isEmail = /email/i.test(k) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim());
      const cleanVal = esc(v);
      let val;
      if (isCode) val = `<code>${cleanVal}</code>`;
      else if (isEmail) val = `<a href="mailto:${cleanVal}">${cleanVal}</a>`;
      else if (isPhone) val = `<a href="tel:${String(v).replace(/\s+/g, '')}">${cleanVal}</a>`;
      else val = cleanVal;
      return `• <b>${key}:</b> ${val}`;
    })
    .join('\n');

  const text = `<b>${esc(title)}</b>\n\n${description || ''}\n\n${formattedFields}`.trim();

  const keyboard = [];
  if (callbackButtons?.length) keyboard.push(callbackButtons.map((b) => ({ text: b.text, callback_data: b.callback_data })));
  const actionRow = [];
  if (actionUrl) actionRow.push({ text: '🔗 View in Admin', url: actionUrl });
  buttons.forEach(([label, url]) => {
    if (url && /^(https?:\/\/|tg:\/\/)/.test(url)) actionRow.push({ text: label, url });
  });
  if (actionRow.length) keyboard.push(actionRow);
  return { text, keyboard };
}

async function sendDiscord({ title, description, fields = [], actionUrl }) {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!webhookUrl) return false;

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title: title || 'BAUET ICT Club Alert',
            url: actionUrl,
            description,
            color: 0x00e5ff,
            fields: fields.map(([name, value]) => ({ name, value: String(value || '-'), inline: true })),
            footer: { text: 'BAUET ICT Club Automation' },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
      signal: AbortSignal.timeout(6000),
    });
    return res.ok;
  } catch (err) {
    console.warn('Discord alert skipped:', err.message);
    return false;
  }
}

/** Sends one alert to every admin chat (and the Discord webhook when one is configured). */
async function notifyAdmin({ title, description, fields = [], path, buttons = [], callbackButtons = [] }) {
  const actionUrl = path ? `${baseSiteUrl()}${path.startsWith('/') ? '' : '/'}${path}` : `${baseSiteUrl()}/admin`;
  const { text, keyboard } = buildTelegram({ title, description, fields, actionUrl, buttons, callbackButtons });

  const jobs = [sendDiscord({ title, description, fields, actionUrl })];
  if (telegram.configured()) jobs.push(telegram.sendAll(text, keyboard));
  Promise.allSettled(jobs).catch(() => {});
}

// ---- club news: a new (or corrected) event, notice, job, contest or project ----
const NEWS = {
  event: ['📅', 'New event'], notice: ['📢', 'New notice'], job: ['💼', 'New opening'],
  contest: ['🏆', 'New contest'], project: ['🚀', 'New project'],
};
const NEWS_UPDATED = {
  event: 'Event updated', notice: 'Notice updated', job: 'Opening updated',
  contest: 'Contest updated', project: 'Project updated',
};

/**
 * Posts club news to every admin chat, so the group stays in step with the website.
 * Turn it off with TELEGRAM_NEWS=false. `item.updated` marks an edit instead of a new item.
 */
async function notifyTelegramNews(kind, item = {}) {
  if (!telegram.configured()) return 0;
  if ((process.env.TELEGRAM_NEWS || '').toLowerCase() === 'false') return 0;
  const [emoji, label] = NEWS[kind] || ['📣', 'Club news'];
  const heading = item.updated ? (NEWS_UPDATED[kind] || `${label} (updated)`) : label;
  const lines = [`${emoji} <b>${esc(heading)}: ${esc(item.title || '')}</b>`];
  if (item.when) lines.push(esc(item.when));
  if (item.summary) lines.push(esc(String(item.summary).slice(0, 500)));
  const path = item.path || '/';
  lines.push(`<a href="${baseSiteUrl()}${path.startsWith('/') ? '' : '/'}${path}">Open on the website</a>`);
  try {
    const { sent } = await telegram.sendAll(lines.join('\n\n'));
    return sent;
  } catch (e) {
    console.warn('Telegram news skipped:', e.message);
    return 0;
  }
}

module.exports = {
  notifyAdmin,
  notifyTelegramNews,
  esc,
};
