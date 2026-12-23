// One place for the Telegram Bot API: the token, every chat that should hear from the club, and sending.
//  - TELEGRAM_BOT_TOKEN        the bot from @BotFather
//  - TELEGRAM_CHAT_ID          the main admin chat or group (commands and instant approvals work here)
//  - TELEGRAM_ADMIN_CHAT_IDS   more chats/groups, comma or space separated
//  - admins.telegram_chat_id   an admin's own chat, linked once with /link <code> (Admin → Settings)
//  - TELEGRAM_API_BASE         only for tests; defaults to https://api.telegram.org
const pool = require('../config/db');

const base = () => String(process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
const token = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const configured = () => !!token();
/** Proof that a webhook update really comes from Telegram. Made from the bot token when none is set, so it is never open. */
const webhookSecret = () => String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim()
  || require('crypto').createHmac('sha256', token()).update('telegram-webhook').digest('hex');
const url = (method) => `${base()}/bot${token()}/${method}`;

const split = (v) => String(v || '').split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

/** The chats named in the environment, the main one first. */
const envChatIds = () => [...new Set([
  ...split(process.env.TELEGRAM_CHAT_ID),
  ...split(process.env.TELEGRAM_ADMIN_CHAT_IDS),
])];
const mainChatId = () => envChatIds()[0] || '';

/** Admin accounts that linked their own Telegram chat. */
async function linkedChats() {
  try {
    const { rows } = await pool.query("SELECT id, username, telegram_chat_id FROM admins WHERE telegram_chat_id IS NOT NULL AND telegram_chat_id <> '' ORDER BY id");
    return rows.map((r) => ({ ...r, telegram_chat_id: String(r.telegram_chat_id) }));
  } catch { return []; }
}

/** Every chat that should get admin alerts and club news: the environment's chats plus every linked admin. */
async function recipients() {
  const linked = await linkedChats();
  return [...new Set([...envChatIds(), ...linked.map((r) => r.telegram_chat_id)])];
}

/** May this chat talk to the bot? The configured chats and every linked admin may. */
async function isAllowed(chatId) {
  const id = String(chatId || '').trim();
  if (!id) return false;
  if (envChatIds().includes(id)) return true;
  return (await linkedChats()).some((r) => r.telegram_chat_id === id);
}

/** One Bot API call. Never throws: Telegram being down must not break a request. */
async function call(method, body = {}, timeout = 6000) {
  if (!configured()) return { ok: false, status: 0, body: { description: 'TELEGRAM_BOT_TOKEN is not set' } };
  try {
    const res = await fetch(url(method), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeout),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) console.warn(`Telegram ${method} HTTP ${res.status}:`, json?.description || '');
    return { ok: res.ok && json?.ok !== false, status: res.status, body: json };
  } catch (e) {
    console.warn(`Telegram ${method} failed:`, e.message);
    return { ok: false, status: 0, body: { description: e.message } };
  }
}

/** Sends one HTML message to one chat. */
async function sendMessage(chatId, text, inlineKeyboard = null, extra = {}) {
  const payload = { chat_id: String(chatId), text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra };
  if (inlineKeyboard?.length) payload.reply_markup = { inline_keyboard: inlineKeyboard };
  return call('sendMessage', payload);
}

/** The same message to every recipient (or to a list you pass). Returns how many Telegram accepted. */
async function sendAll(text, inlineKeyboard = null, list = null) {
  if (!configured()) return { sent: 0, total: 0 };
  const chats = list || await recipients();
  let sent = 0;
  for (const chatId of chats) {
    const r = await sendMessage(chatId, text, inlineKeyboard);
    if (r.ok) sent += 1;
  }
  return { sent, total: chats.length };
}

module.exports = {
  base, token, webhookSecret, configured, url, call, sendMessage, sendAll,
  envChatIds, mainChatId, linkedChats, recipients, isAllowed,
};
