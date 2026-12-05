import { config, KEYS } from './_lib/config.js';
import { redis, rateLimited } from './_lib/redis.js';
import { layout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import { findByPhone, listRecords, digits } from './_lib/store.js';
import {
  clean, normalizePhone, isPhone, formatPhone, looksLikeBot, clientIp, israelTime, readBody,
} from './_lib/validate.js';

// "השאירי פרטים ונחזור אלייך" - לא תופס מקום בקורס
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD' });

  const body = readBody(req);
  if (looksLikeBot(body)) return res.status(200).json({ ok: true, code: 'OK' });

  const name = clean(body.name, 80);
  const phone = normalizePhone(body.phone);

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await rateLimited(clientIp(req))) return res.status(429).json({ ok: false, code: 'RATE' });

    // כבר רשומה לקורס או ממתינה? לא צריך שיחה חוזרת, ולא נשלח מייל
    const reg = await findByPhone(phone);
    if (reg) return res.status(200).json({ ok: true, code: reg.kind === 'registered' ? 'REGISTERED' : 'WAITLISTED' });

    // כבר השאירה פרטים עם אותו מספר? מאשרים לה, אבל בלי מייל נוסף אלייך
    const before = (await listRecords(KEYS.callbacks)).some((c) => digits(c.phone) === phone);
    if (before) return res.status(200).json({ ok: true, code: 'ALREADY' });

    const record = {
      name, phone: formatPhone(phone),
      requestedAt: new Date().toISOString(),
      requestedAtIsrael: israelTime(),
    };
    await redis('LPUSH', KEYS.callbacks, JSON.stringify(record));

    await sendSafely({
      to: config.adminEmail,
      subject: `מישהי ביקשה שיחה חוזרת - ${name}`,
      html: layout('בקשה לשיחה חוזרת', `
        <p>שלום וברכה,</p>
        <p>${esc(name)} השאירה פרטים באתר ומבקשת שיחזרו אליה בנוגע ל${esc(config.courseName)}:</p>
        ${detailsTable([['שם', record.name], ['טלפון', record.phone], ['תאריך', record.requestedAtIsrael]])}
        <p><a href="tel:${esc(phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג</a></p>`),
    });

    return res.status(200).json({ ok: true, code: 'OK' });
  } catch (err) {
    console.error('callback error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
