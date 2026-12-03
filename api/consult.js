import { config, KEYS } from './_lib/config.js';
import { redis, rateLimited } from './_lib/redis.js';
import { layout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import {
  clean, normalizeEmail, isEmail, normalizePhone, isPhone, formatPhone,
  looksLikeBot, clientIp, israelTime, readBody,
} from './_lib/validate.js';

// בקשה לייעוץ פרטני - לא קשורה למקומות בקורס
const MODES = { frontal: 'פגישה פרונטלית', zoom: 'זום', phone: 'שיחת טלפון' };
const TIMES = ['בוקר', 'צהריים', 'ערב'];
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];

const pick = (list, allowed) =>
  (Array.isArray(list) ? list : []).map(String).filter((v) => allowed.includes(v));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD' });

  const body = readBody(req);
  if (looksLikeBot(body)) return res.status(200).json({ ok: true, code: 'OK' });

  const name = clean(body.name, 80);
  const phone = normalizePhone(body.phone);
  const email = normalizeEmail(body.email);
  const mode = MODES[body.mode] ? body.mode : '';
  const times = pick(body.times, TIMES);
  const days = pick(body.days, DAYS);
  const notes = clean(body.notes, 600);

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (email && !isEmail(email)) errors.email = 'כתובת המייל אינה תקינה';
  if (!mode) errors.mode = 'נא לבחור איך תעדיפי להיפגש';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await rateLimited(clientIp(req))) return res.status(429).json({ ok: false, code: 'RATE' });

    const record = {
      name, phone: formatPhone(phone), email, mode: MODES[mode],
      times, days, notes,
      requestedAt: new Date().toISOString(),
      requestedAtIsrael: israelTime(),
    };
    await redis('LPUSH', KEYS.consultations, JSON.stringify(record));

    const rows = [
      ['שם', record.name],
      ['טלפון', record.phone],
      ...(email ? [['מייל', email]] : []),
      ['אופן הפגישה', record.mode],
      ['שעות נוחות', times.length ? times.join(', ') : 'לא צוין'],
      ['ימים נוחים', days.length ? days.join(', ') : 'לא צוין'],
      ...(notes ? [['הערות', notes]] : []),
      ['תאריך הבקשה', record.requestedAtIsrael],
    ];

    await Promise.all([
      sendSafely({
        to: config.adminEmail,
        replyTo: email || undefined,
        subject: `בקשה חדשה לייעוץ פרטני (${record.mode}) - ${name}`,
        html: layout('בקשה חדשה לייעוץ פרטני', `
          <p>שלום וברכה,</p>
          <p>${esc(name)} מבקשת לתאם ייעוץ פרטני. אלו הפרטים שמילאה:</p>
          ${detailsTable(rows)}
          <p><a href="tel:${esc(phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג</a></p>`),
      }),
      email && sendSafely({
        to: email,
        subject: 'קיבלנו את בקשתך לייעוץ פרטני',
        html: layout('הבקשה התקבלה!', `
          <p>שלום ${esc(name)},</p>
          <p>תודה שפנית לייעוץ הורי פרטני. קיבלנו את הפרטים, ונחזור אלייך בהקדם כדי לתאם יחד את המועד הנוח לך.</p>
          ${detailsTable(rows.slice(0, -1))}
          <p>בברכה,<br>חנה שרה מישקובסקי</p>`),
      }),
    ]);

    return res.status(200).json({ ok: true, code: 'OK' });
  } catch (err) {
    console.error('consult error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
