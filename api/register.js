import { config, KEYS, isClosed } from './_lib/config.js';
import { registerAtomic, rateLimited } from './_lib/redis.js';
import { layout, fancyLayout, detailsTable, esc, sendSafely } from './_lib/mail.js';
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

    const record = {
      name, phone: formatPhone(phone), email, notes,
      registeredAt: new Date().toISOString(),
      registeredAtIsrael: israelTime(),
    };

    const { status, position } = await registerAtomic(
      KEYS.registrations, KEYS.waitlist, email, JSON.stringify(record), config.maxSeats,
    );

    if (status === 'DUP') return res.status(200).json({ ok: false, code: 'DUPLICATE' });
    if (status === 'DUP_WAIT') return res.status(200).json({ ok: false, code: 'DUPLICATE_WAITLIST' });

    const rows = [
      ['שם', record.name],
      ['טלפון', record.phone],
      ['מייל', record.email],
      ...(notes ? [['הערות', notes]] : []),
      ['תאריך', record.registeredAtIsrael],
    ];

    if (status === 'OK') {
      await Promise.all([
        sendSafely({
          to: config.adminEmail,
          replyTo: email,
          subject: `נרשמה משתתפת חדשה לקורס (${position}/${config.maxSeats}) - ${name}`,
          html: layout('נרשמה משתתפת חדשה לקורס', `
            <p>שלום וברכה,</p>
            <p>${esc(name)} נרשמה ל${esc(config.courseName)}. אלו הפרטים שמילאה:</p>
            ${detailsTable(rows)}
            <p style="font-size:18px;"><b>נרשמו עד כה: ${position} מתוך ${config.maxSeats}</b></p>
            <p>יש לחזור אליה טלפונית להסדרת התשלום.</p>`),
        }),
        sendSafely({
          to: email,
          replyTo: config.noReply,
          subject: `נרשמת בהצלחה ל${config.courseName}`,
          html: fancyLayout({
            preheader: 'מקומך בקורס שמור! כל הפרטים בפנים.',
            kicker: 'ההרשמה התקבלה',
            title: 'נרשמת בהצלחה לקורס!',
            greeting: `שלום ${name},`,
            paragraphs: [
              `איזה כיף שהצטרפת ל<b>${esc(config.courseName)}</b>. מקומך בקבוצה שמור.`,
              'מחכה לנו דרך משותפת של 15 מפגשים, להוביל בנחת, כי זה בטבע שלך!',
            ],
            facts: [
              ['פתיחה', "יום שלישי, ה' בטבת (15/12), בשעה 21:00"],
              ['מקום', "מרכז צעירים, רח' מורדי הגטאות 24, קרית אתא"],
              ['מפגשים', '15 מפגשים שבועיים, כל מפגש עד שעה וחצי, עם כיבוד קל'],
              ['מחיר', '880 ש״ח, מחיר מסובסד בסבסוד עיריית קרית אתא'],
            ],
            next: 'בימים הקרובים נתקשר אלייך כדי להסדיר את התשלום ולענות על כל שאלה.',
            button: { text: 'לפרטי הקורס באתר', path: '/' },
          }),
        }),
      ]);
      return res.status(200).json({ ok: true, code: 'OK' });
    }

    // הקורס מלא - נכנסה לרשימת המתנה
    await Promise.all([
      sendSafely({
        to: config.adminEmail,
        replyTo: email,
        subject: `הצטרפה לרשימת ההמתנה (מקום ${position}) - ${name}`,
        html: layout('הצטרפות לרשימת ההמתנה', `
          <p>שלום וברכה,</p>
          <p>הקורס מלא, ו${esc(name)} הצטרפה לרשימת ההמתנה במקום <b>${position}</b>.</p>
          ${detailsTable(rows)}`),
      }),
      sendSafely({
        to: email,
        replyTo: config.noReply,
        subject: `נרשמת לרשימת ההמתנה ל${config.courseName}`,
        html: fancyLayout({
          preheader: 'צירפנו אותך לרשימת ההמתנה.',
          kicker: 'רשימת המתנה',
          title: 'נרשמת לרשימת ההמתנה',
          greeting: `שלום ${name},`,
          paragraphs: [
            `תודה על ההתעניינות ב<b>${esc(config.courseName)}</b>.`,
            'כל המקומות בקבוצה כבר תפוסים, ולכן צירפנו אותך לרשימת ההמתנה.',
          ],
          next: 'אם יתפנה מקום, ניצור איתך קשר מיד, לפי סדר ההרשמה.',
        }),
      }),
    ]);
    return res.status(200).json({ ok: true, code: 'WAITLIST' });
  } catch (err) {
    console.error('register error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
