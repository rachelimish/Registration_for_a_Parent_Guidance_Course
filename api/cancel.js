import { config, canCancelNow, linksExpired } from './_lib/config.js';
import { tooMany } from './_lib/redis.js';
import { lookupToken, getRecord, cancelAtomic } from './_lib/store.js';
import { afterCancel } from './_lib/flows.js';
import { clean, readBody } from './_lib/validate.js';

// ביטול הרשמה / יציאה מרשימת ההמתנה - רק עם הקוד האישי
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD' });
  const body = readBody(req);
  const token = String(body.t || '');
  const reason = clean(body.reason, 400);
  try {
    if (await tooMany(req, 'cancel')) return res.status(429).json({ ok: false, code: 'RATE' });
    const tok = await lookupToken(token);
    if (!tok || linksExpired(tok.course)) return res.status(200).json({ ok: false, code: 'NOT_FOUND' });
    const { course: c, email } = tok;
    const found = await getRecord(c, email);
    if (!found) return res.status(200).json({ ok: false, code: 'NOT_FOUND' });
    if (found.kind === 'registered' && !canCancelNow(c)) return res.status(200).json({ ok: false, code: 'TOO_LATE', contact: config.contactEmail });

    const { status, next } = await cancelAtomic(c, email, token);
    if (status === 'NONE') return res.status(200).json({ ok: false, code: 'NOT_FOUND' });
    const wasRegistered = await afterCancel(c, found.rec, email, status, next, { reason });
    return res.status(200).json({ ok: true, code: wasRegistered ? 'CANCELLED' : 'LEFT_WAITLIST', contact: config.contactEmail });
  } catch (err) {
    console.error('cancel error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
