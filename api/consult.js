import { config, KEYS } from './_lib/config.js';
import { redis, tooMany } from './_lib/redis.js';
import { layout, fancyLayout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import { listRecords, digits } from './_lib/store.js';
import {
  clean, normalizeEmail, isEmail, normalizePhone, isPhone, formatPhone,
  looksLikeBot, clientIp, israelTime, readBody,
} from './_lib/validate.js';

// בקשה לייעוץ פרטני - לא קשורה למקומות בקורס. הייעוץ מתקיים בפגישה פרונטלית בלבד.
const MODES = { frontal: 'פגישה פרונטלית' };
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
  const mode = 'frontal';
  const times = pick(body.times, TIMES);
  const days = pick(body.days, DAYS);
  const notes = clean(body.notes, 600);

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (!isEmail(email)) errors.email = 'כתובת המייל אינה תקינה';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await tooMany(req, 'consult', { phone: phone })) return res.status(429).json({ ok: false, code: 'RATE' });

    // בקשה אחת בכל ${config.consultCooldownDays} ימים (לפי טלפון או מייל)
    const mine = (await listRecords(KEYS.consultations))
      .filter((c) => digits(c.phone) === phone || (c.email && c.email === email))
      .sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1));
    const last = mine[0];
    if (last) {
      const nextAt = Date.parse(last.requestedAt) + config.consultCooldownDays * 864e5;
      if (Date.now() < nextAt) {
        const d = (ms) => { const [dd, mm] = new Date(ms).toLocaleDateString('en-GB', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' }).split('/'); return `${dd}/${mm}`; };
        return res.status(200).json({ ok: true, code: 'RECENT', since: d(Date.parse(last.requestedAt)), nextDate: d(nextAt), nextAt });
      }
    }
    const prevNote = last ? `<p style="background:#fbefd2;border-radius:12px;padding:10px 14px;"><b>פונה חוזרת</b> - בקשה קודמת: ${esc(last.requestedAtIsrael || '')}</p>` : '';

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
      ['מייל', email],
      ['אופן הפגישה', record.mode],
      ['שעות נוחות', times.length ? times.join(', ') : 'לא צוין'],
      ['ימים נוחים', days.length ? days.join(', ') : 'לא צוין'],
      ...(notes ? [['הערות', notes]] : []),
      ['תאריך הבקשה', record.requestedAtIsrael],
    ];

    await Promise.all([
      sendSafely({
        to: config.adminEmail,
        replyTo: email,
        subject: `${last ? 'בקשה חוזרת' : 'בקשה חדשה'} לייעוץ פרטני - ${name}`,
        html: layout('בקשה חדשה לייעוץ פרטני', `
          <p>שלום וברכה,</p>
          <p>${esc(name)} מבקשת לתאם ייעוץ פרטני. אלו הפרטים שמילאה:</p>
          ${detailsTable(rows)}
          ${prevNote}
          <p><a href="tel:${esc(phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג</a></p>`),
      }),
      sendSafely({
        to: email,
        replyTo: config.noReply,
        subject: 'קיבלנו את בקשתך לייעוץ פרטני',
        html: fancyLayout({
          preheader: 'קיבלנו את בקשתך, ונחזור אלייך לתיאום.',
          kicker: 'ייעוץ הורי פרטני',
          title: 'הבקשה התקבלה!',
          greeting: `שלום ${name},`,
          paragraphs: ['תודה שפנית לייעוץ הורי פרטני. הייעוץ מתקיים בפגישה פרונטלית, אחד על אחד, למיקוד שורש הבעיה ולפתרונה בעז"ה.'],
          factsTitle: 'הפרטים שמסרת',
          facts: [['ימים נוחים', days.length ? days.join(', ') : 'לא צוין'], ['שעות נוחות', times.length ? times.join(', ') : 'לא צוין']],
          next: 'נחזור אלייך בהקדם כדי לתאם יחד את הזמן הנוח לך.',
        }),
      }),
    ]);

    return res.status(200).json({ ok: true, code: 'OK', nextAt: Date.now() + config.consultCooldownDays * 864e5 });
  } catch (err) {
    console.error('consult error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
