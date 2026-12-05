import { config, KEYS, COURSES, courseByCity } from './_lib/config.js';
import { redis, tooMany } from './_lib/redis.js';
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
  const city = body.city === 'rechasim' ? 'רכסים' : 'קרית אתא';
  const rech = city === 'רכסים';

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await tooMany(req, 'callback', { phone: phone })) return res.status(429).json({ ok: false, code: 'RATE' });

    // כבר רשומה לקורס או ממתינה? לא צריך שיחה חוזרת, ולא נשלח מייל
    const here = courseByCity(city);
    const other = here.id === 'ka' ? COURSES.rech : COURSES.ka;
    // רשומה לקורס השני? לא משאירים פרטים לקורס הזה
    if ((await findByPhone(other, phone))?.kind === 'registered') return res.status(200).json({ ok: true, code: 'REGISTERED_OTHER', city: other.city, page: other.page });
    const reg = await findByPhone(here, phone);
    if (reg) return res.status(200).json({ ok: true, code: reg.kind === 'registered' ? 'REGISTERED' : 'WAITLISTED' });

    // כבר השאירה פרטים עם אותו מספר? מאשרים לה, אבל בלי מייל נוסף אלייך
    const before = (await listRecords(KEYS.callbacks)).some((c) => digits(c.phone) === phone && (c.city || 'קרית אתא') === city);
    if (before) return res.status(200).json({ ok: true, code: 'ALREADY' });

    const record = {
      name, phone: formatPhone(phone), city,
      requestedAt: new Date().toISOString(),
      requestedAtIsrael: israelTime(),
    };
    await redis('LPUSH', KEYS.callbacks, JSON.stringify(record));

    await sendSafely({
      to: config.adminEmail,
      subject: `[${city}] מישהי ביקשה שיחה חוזרת - ${name}`,
      html: layout(rech ? 'בקשה לשיחה חוזרת - רכסים' : 'בקשה לשיחה חוזרת - קרית אתא', `
        <p>שלום וברכה,</p>
        <p>${esc(name)} השאירה פרטים באתר ומבקשת שיחזרו אליה בנוגע ל${esc(config.courseName)} <b>${rech ? 'ברכסים' : 'בקרית אתא'}</b>:</p>
        ${rech ? '<p style="background:#fbefd2;border-radius:12px;padding:10px 14px;"><b>שימי לב: הפנייה מעמוד רכסים.</b></p>' : ''}
        ${detailsTable([['שם', record.name], ['טלפון', record.phone], ['קבוצה', city], ['תאריך', record.requestedAtIsrael]])}
        <p><a href="tel:${esc(phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג</a></p>`),
    });

    return res.status(200).json({ ok: true, code: 'OK' });
  } catch (err) {
    console.error('callback error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
