import { config, KEYS, isClosed } from './_lib/config.js';
import { rateLimited } from './_lib/redis.js';
import { layout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import { registerAtomic, newToken, digits, listRecords } from './_lib/store.js';
import { sendRegisteredConfirmation, sendWaitlistConfirmation, rowsOf } from './_lib/flows.js';
import {
  clean, normalizeEmail, isEmail, normalizePhone, isPhone, formatPhone,
  looksLikeBot, clientIp, israelTime, readBody,
} from './_lib/validate.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD' });

  const body = readBody(req);

  // בוט: מחזירים "הצלחה" בלי לשמור כלום, כדי לא לחשוף את המנגנון
  if (looksLikeBot(body)) return res.status(200).json({ ok: true, code: 'OK' });

  if (isClosed()) return res.status(200).json({ ok: false, code: 'CLOSED' });

  const name = clean(body.name, 80);
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const notes = clean(body.notes, 500);

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם מלא';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (!isEmail(email)) errors.email = 'כתובת המייל אינה תקינה';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await rateLimited(clientIp(req))) return res.status(429).json({ ok: false, code: 'RATE' });

    const token = newToken();
    const record = {
      name, phone: formatPhone(phone), email, notes, token,
      registeredAt: new Date().toISOString(),
      registeredAtIsrael: israelTime(),
    };

    const { status, position } = await registerAtomic(email, record, phone, token);

    if (status === 'DUP') return res.status(200).json({ ok: false, code: 'DUPLICATE' });
    if (status === 'DUP_WAIT') return res.status(200).json({ ok: false, code: 'DUPLICATE_WAITLIST' });

    // השאירה קודם פרטים לשיחה חוזרת? (לפי מספר הטלפון)
    const earlier = (await listRecords(KEYS.callbacks)).filter((c) => digits(c.phone) === phone && (c.city || 'קרית אתא') === 'קרית אתא');
    const cbNote = earlier.length
      ? `<p style="background:#fbefd2;border-radius:12px;padding:12px 16px;"><b>שימי לב:</b> ${esc(name)} השאירה קודם פרטים לשיחה חוזרת (בתאריך ${esc(earlier[earlier.length - 1].requestedAtIsrael || '')}). ${status === 'OK' ? 'אין צורך לחזור אליה בנוגע לקורס, רק להסדרת התשלום.' : 'עכשיו היא ברשימת ההמתנה.'}</p>`
      : '';

    if (status === 'OK') {
      await Promise.all([
        sendSafely({
          to: config.adminEmail,
          replyTo: email,
          subject: `נרשמה משתתפת חדשה לקורס (${position}/${config.maxSeats}) - ${name}`,
          html: layout('נרשמה משתתפת חדשה לקורס', `
            <p>שלום וברכה,</p>
            <p>${esc(name)} נרשמה ל${esc(config.courseName)}. אלו הפרטים שמילאה:</p>
            ${detailsTable(rowsOf(record))}
            ${cbNote}
            <p style="font-size:18px;"><b>נרשמו עד כה: ${position} מתוך ${config.maxSeats}</b></p>
            <p>יש לחזור אליה טלפונית להסדרת התשלום.</p>`),
        }),
        sendRegisteredConfirmation(record),
      ]);
      return res.status(200).json({ ok: true, code: 'OK', token });
    }

    // הקורס מלא (או שהמקומות שמורים לממתינות) - נכנסה לרשימת המתנה
    await Promise.all([
      sendSafely({
        to: config.adminEmail,
        replyTo: email,
        subject: `הצטרפה לרשימת ההמתנה (מקום ${position}) - ${name}`,
        html: layout('הצטרפות לרשימת ההמתנה', `
          <p>שלום וברכה,</p>
          <p>הקורס מלא, ו${esc(name)} הצטרפה לרשימת ההמתנה במקום <b>${position}</b>.</p>
          ${detailsTable(rowsOf(record))}
          ${cbNote}`),
      }),
      sendWaitlistConfirmation(record),
    ]);
    return res.status(200).json({ ok: true, code: 'WAITLIST', token });
  } catch (err) {
    console.error('register error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
