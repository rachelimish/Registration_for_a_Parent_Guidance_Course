import { config, KEYS } from './_lib/config.js';
import { redis, rateLimited } from './_lib/redis.js';
import { layout, fancyLayout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import {
  clean, normalizeEmail, isEmail, normalizePhone, isPhone, formatPhone, looksLikeBot, clientIp, israelTime, readBody,
} from './_lib/validate.js';

// "השאירי פרטים ונחזור אלייך" - לא תופס מקום בקורס
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD' });

  const body = readBody(req);
  if (looksLikeBot(body)) return res.status(200).json({ ok: true, code: 'OK' });

  const name = clean(body.name, 80);
  const phone = normalizePhone(body.phone);
  const email = normalizeEmail(body.email);

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (!isEmail(email)) errors.email = 'כתובת המייל אינה תקינה';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await rateLimited(clientIp(req))) return res.status(429).json({ ok: false, code: 'RATE' });

    const record = {
      name, phone: formatPhone(phone), email,
      requestedAt: new Date().toISOString(),
      requestedAtIsrael: israelTime(),
    };
    await redis('LPUSH', KEYS.callbacks, JSON.stringify(record));

    await Promise.all([sendSafely({
      to: config.adminEmail,
      replyTo: email,
      subject: `מישהי ביקשה שיחה חוזרת - ${name}`,
      html: layout('בקשה לשיחה חוזרת', `
        <p>שלום וברכה,</p>
        <p>${esc(name)} השאירה פרטים באתר ומבקשת שיחזרו אליה בנוגע ל${esc(config.courseName)}:</p>
        ${detailsTable([['שם', record.name], ['טלפון', record.phone], ['מייל', email], ['תאריך', record.requestedAtIsrael]])}
        <p><a href="tel:${esc(phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג</a></p>`),
    }), sendSafely({
      to: email,
      replyTo: config.noReply,
      subject: `קיבלנו את פנייתך בנוגע ל${config.courseName}`,
      html: fancyLayout({
        preheader: 'קיבלנו את הפרטים שלך, ונחזור אלייך טלפונית בהקדם.',
        kicker: 'הפרטים התקבלו',
        title: 'תודה שפנית אלינו!',
        greeting: `שלום ${name},`,
        paragraphs: [`קיבלנו את הפרטים שהשארת באתר <b>${esc(config.courseName)}</b>.`, 'השארת פרטים אינה שומרת מקום בקורס. אם תרצי להבטיח את מקומך, אפשר להירשם באתר בכל עת.'],
        factsTitle: 'הפרטים שמסרת',
        facts: [['שם', record.name], ['טלפון', record.phone]],
        next: 'נחזור אלייך טלפונית בהקדם כדי לענות על כל שאלה.',
        button: { text: 'להרשמה לקורס באתר', path: '/#signup' },
      }),
    })]);

    return res.status(200).json({ ok: true, code: 'OK' });
  } catch (err) {
    console.error('callback error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
