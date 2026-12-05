import { config, canCancelNow, linksExpired } from './_lib/config.js';
import { emailForToken, getRecord, waitlistPosition, maskPhone, maskEmail, firstName } from './_lib/store.js';

// "מי אני": לפי הקוד האישי (מהדפדפן או מהקישור במייל) - מחזיר רק פרטים מוסתרים חלקית
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const t = new URL(req.url, 'http://x').searchParams.get('t') || '';
  try {
    if (linksExpired()) return res.status(200).json({ state: 'none' });
    const email = await emailForToken(t);
    const found = email && await getRecord(email);
    if (!found) return res.status(200).json({ state: 'none' });
    const r = found.rec;
    return res.status(200).json({
      state: found.kind,
      name: firstName(r.name),
      phone: maskPhone(r.phone),
      email: maskEmail(r.email),
      position: found.kind === 'waitlist' ? await waitlistPosition(email) : undefined,
      canCancel: canCancelNow(),
      contact: config.contactEmail,
    });
  } catch (err) {
    console.error('me error:', err?.message || err);
    return res.status(200).json({ state: 'error' });
  }
}
