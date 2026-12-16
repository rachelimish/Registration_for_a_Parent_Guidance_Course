import { config, KEYS, COURSES, courseOf, isClosedFor } from './_lib/config.js';
import { tooMany } from './_lib/redis.js';
import { layout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import { registerAtomic, newToken, digits, listRecords, getRecord, findByPhone } from './_lib/store.js';
import { sendRegisteredConfirmation, sendWaitlistConfirmation, rowsOf, courseTag, subjPrefix } from './_lib/flows.js';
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

  const c = courseOf(body.course);
  if (isClosedFor(c)) return res.status(200).json({ ok: false, code: 'CLOSED' });

  const name = clean(body.name, 80);
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const notes = clean(body.notes, 500);
  // חברה מביאה חברה: על מי המליצה (לא חובה)
  const referred = clean(body.referred, 160);

  const errors = {};
  if (name.length < 2) errors.name = 'נא למלא שם מלא';
  if (!isPhone(phone)) errors.phone = 'מספר הטלפון אינו תקין';
  if (!isEmail(email)) errors.email = 'כתובת המייל אינה תקינה';
  if (c.id === 'ka' && body.resident !== true) errors.resident = 'ההרשמה לקבוצה בקרית אתא מיועדת לתושבות העיר בלבד';
  if (body.consent !== true) errors.consent = 'יש לאשר את השימוש בפרטים';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, code: 'INVALID', errors });

  try {
    if (await tooMany(req, 'register', { phone: phone })) return res.status(429).json({ ok: false, code: 'RATE' });

    // אי אפשר להירשם לשני הקורסים: מי שרשומה בקורס השני - צריכה לבטל שם קודם.
    // מי שרק ממתינה בקורס השני - כן יכולה להירשם כאן (ותקבל תזכורת לפנות מקום אם יתפנה לה שם)
    const other = c.id === 'ka' ? COURSES.rech : COURSES.ka;
    const otherRec = (await getRecord(other, email)) || (await findByPhone(other, phone));
    if (otherRec?.kind === 'registered') {
      return res.status(200).json({ ok: false, code: 'OTHER_COURSE', city: other.city, page: other.page });
    }
    const waitingElsewhere = otherRec?.kind === 'waitlist';

    const token = newToken();
    const record = {
      name, phone: formatPhone(phone), email, notes, token,
      ...(referred ? { referred } : {}),
      ...(c.id === 'ka' ? { resident: true } : {}),
      registeredAt: new Date().toISOString(),
      registeredAtIsrael: israelTime(),
    };

    const { status, position } = await registerAtomic(c, email, record, phone, token);

    if (status === 'DUP') return res.status(200).json({ ok: false, code: 'DUPLICATE' });
    if (status === 'DUP_WAIT') return res.status(200).json({ ok: false, code: 'DUPLICATE_WAITLIST' });

    // השאירה קודם פרטים לשיחה חוזרת? (לפי מספר הטלפון)
    const earlier = (await listRecords(KEYS.callbacks)).filter((cb) => digits(cb.phone) === phone && (cb.city || 'קרית אתא') === c.city);
    const cbNote = earlier.length
      ? `<p style="background:#fbefd2;border-radius:12px;padding:12px 16px;"><b>שימי לב:</b> ${esc(name)} השאירה קודם פרטים לשיחה חוזרת (בתאריך ${esc(earlier[earlier.length - 1].requestedAtIsrael || '')}). ${status === 'OK' ? 'אין צורך לחזור אליה בנוגע לקורס, רק להסדרת התשלום.' : 'עכשיו היא ברשימת ההמתנה.'}</p>`
      : '';

    if (status === 'OK') {
      await Promise.all([
        sendSafely({
          to: config.adminEmail,
          replyTo: email,
          subject: `${subjPrefix(c)}נרשמה משתתפת חדשה - ${name} - מקום ${position} מתוך ${c.maxSeats}`,
          html: layout(`נרשמה משתתפת חדשה - ${c.city}`, `
            ${courseTag(c)}
            <p>שלום וברכה,</p>
            <p>${esc(name)} נרשמה ל<b>${esc(c.title)}</b>. אלו הפרטים שמילאה:</p>
            ${detailsTable(rowsOf(c, record))}
            ${cbNote}
            ${waitingElsewhere ? `<p style="background:#fbefd2;border-radius:12px;padding:12px 16px;"><b>שימי לב:</b> ${esc(name)} נמצאת גם ברשימת ההמתנה של הקורס ב${esc(other.city)}.</p>` : ''}
            <p style="font-size:18px;"><b>נרשמו עד כה ב${esc(c.city)}: ${position} מתוך ${c.maxSeats}</b></p>
            <p>יש לחזור אליה טלפונית להסדרת התשלום.</p>`),
        }),
        sendRegisteredConfirmation(c, record, { otherWaitCity: waitingElsewhere ? other.city : '' }),
      ]);
      return res.status(200).json({ ok: true, code: 'OK', token });
    }

    // הקורס מלא (או שהמקומות שמורים לממתינות) - נכנסה לרשימת המתנה
    await Promise.all([
      sendSafely({
        to: config.adminEmail,
        replyTo: email,
        subject: `${subjPrefix(c)}הצטרפה לרשימת ההמתנה - ${name} - מקום ${position}`,
        html: layout(`הצטרפות לרשימת ההמתנה - ${c.city}`, `
          ${courseTag(c)}
          <p>שלום וברכה,</p>
          <p>הקורס ב${esc(c.city)} מלא, ו${esc(name)} הצטרפה לרשימת ההמתנה במקום <b>${position}</b>.</p>
          ${detailsTable(rowsOf(c, record))}
          ${cbNote}`),
      }),
      sendWaitlistConfirmation(c, record),
    ]);
    return res.status(200).json({ ok: true, code: 'WAITLIST', token });
  } catch (err) {
    console.error('register error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
