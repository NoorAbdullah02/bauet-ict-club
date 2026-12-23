// The public address is typed by hand into the host's settings, where a second setting pasted into the same box
// once broke every e-mail link and the Telegram webhook. Keep only a clean web address.
const cleanAddress = (value) => {
  const first = String(value || '').trim().split(/\s+/)[0] || '';
  try {
    const u = new URL(first);
    return /^https?:$/.test(u.protocol) ? first.replace(/\/+$/, '') : '';
  } catch { return ''; }
};

/** Telegram calls the server itself, so the host's own address (always working) comes before a custom domain. */
const webhookBase = (env) => cleanAddress(env.RENDER_EXTERNAL_URL) || cleanAddress(env.PUBLIC_URL) || 'https://bauet-ict-club.onrender.com';

module.exports = { cleanAddress, webhookBase };
