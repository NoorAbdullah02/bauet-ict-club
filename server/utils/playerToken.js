// Proof that somebody opened the code we e-mailed to them: lets a member take a quiz without a password.
const crypto = require('crypto');
const { JWT_SECRET } = require('../middleware/auth');

const HOURS = 3;
const sign = (body) => crypto.createHmac('sha256', JWT_SECRET).update(`player:${body}`).digest('base64url');

const playerToken = (email) => {
  const body = Buffer.from(JSON.stringify({ e: email, x: Date.now() + HOURS * 3600e3 })).toString('base64url');
  return `${body}.${sign(body)}`;
};
/** The e-mail address inside a good, unexpired token; otherwise null. */
const playerEmail = (token) => {
  try {
    const [body, sig] = String(token || '').split('.');
    const want = sign(body);
    if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
    const { e, x } = JSON.parse(Buffer.from(body, 'base64url').toString());
    return x > Date.now() ? e : null;
  } catch { return null; }
};
module.exports = { playerToken, playerEmail };
