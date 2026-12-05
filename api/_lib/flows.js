import { config, KEYS, COURSES } from './config.js';
import { redis } from './redis.js';
import { layout, fancyLayout, detailsTable, actionButton, esc, sendSafely } from './mail.js';
import { createAdminPair, getRecord } from './store.js';

// כתובת העמוד של הקורס, עם הקוד האישי
export const manageButton = (c, token) => (token
  ? { text: 'לניהול ההרשמה שלי', path: `${c.page}?m=${encodeURIComponent(token)}#signup` }
  : { text: 'לפרטי הקורס באתר', path: c.page });
const cancelNote = (c) => `דרך הכפתור אפשר לראות את פרטי ההרשמה, ובמידת הצורך לבטל אותה${c.cancelUntilText ? ` עד ${c.cancelUntilText}` : ''}.`;

// תגית הקורס בראש המיילים אלייך
export const courseTag = (c) => `<div style="display:inline-block;background:${c.id === 'rech' ? '#7a3e8f' : '#3f6670'};color:#fff;border-radius:999px;padding:4px 14px;font-weight:bold;font-size:14px;margin-bottom:10px;">${esc(c.title)}</div>`;
export const subjPrefix = (c) => `[${c.city}] `;

export function rowsOf(c, rec) {
  return [
    ['קורס', c.title],
    ['שם', rec.name],
    ['טלפון', rec.phone],
    ['מייל', rec.email],
    ...(rec.resident ? [['תושבת קרית אתא', 'כן (אישרה בטופס)']] : []),
    ...(rec.notes ? [['הערות', rec.notes]] : []),
    ['תאריך', rec.registeredAtIsrael || ''],
  ];
}

// מייל אישור לנרשמת (גם אחרי אישור ממתינה)
export function sendRegisteredConfirmation(c, rec, { fromWaitlist = false, otherWaitCity = '', otherRegCity = '', otherPage = '' } = {}) {
  return sendSafely({
    to: rec.email,
    replyTo: config.noReply,
    subject: fromWaitlist ? `התפנה מקום - את רשומה ל${c.title}!` : `נרשמת בהצלחה ל${c.title}`,
    html: fancyLayout({
      preheader: `מקומך ב${c.title} שמור! כל הפרטים בפנים.`,
      kicker: fromWaitlist ? `התפנה מקום בשבילך · ${c.city}` : `ההרשמה התקבלה · ${c.city}`,
      title: fromWaitlist ? 'יש לך מקום בקורס!' : 'נרשמת בהצלחה לקורס!',
      greeting: `שלום ${rec.name},`,
      paragraphs: [
        fromWaitlist
          ? `שמחים לבשר שהתפנה מקום ב<b>${esc(c.title)}</b>, ומקומך בקבוצה שמור.`
          : `שמחים שהצטרפת ל<b>${esc(c.title)}</b>. מקומך בקבוצה שמור.`,
        'מחכה לנו דרך משותפת של 15 מפגשים, להוביל בנחת, כי זה בטבע שלך!',
        ...(otherWaitCity ? [`<span style="display:block;background:#fbefd2;border-radius:12px;padding:12px 16px;"><b>תזכורת חשובה:</b> את רשומה גם ברשימת ההמתנה לקורס ב${esc(otherWaitCity)}. אם יתפנה לך מקום שם ותחליטי לעבור, נא לבטל את ההרשמה כאן, כדי לפנות את המקום לאחרות.</span>`] : []),
        ...(otherRegCity ? [`<span style="display:block;background:#fbefd2;border-radius:12px;padding:12px 16px;"><b>תזכורת חשובה:</b> את רשומה גם לקורס ב${esc(otherRegCity)}. אם את עוברת לקבוצה הזו, נא לבטל את ההרשמה ב${esc(otherRegCity)} דרך הכפתור "לניהול ההרשמה שלי" שבמייל האישור משם, כדי לפנות את המקום לאחרות.</span>`] : []),
      ],
      factsTitle: `פרטי הקורס ב${c.city}`,
      facts: c.facts,
      next: 'בימים הקרובים נתקשר אלייך כדי להסדיר את התשלום ולענות על כל שאלה.',
      button: manageButton(c, rec.token),
      buttonNote: cancelNote(c),
    }),
  });
}

export function sendWaitlistConfirmation(c, rec) {
  return sendSafely({
    to: rec.email,
    replyTo: config.noReply,
    subject: `נרשמת לרשימת ההמתנה ל${c.title}`,
    html: fancyLayout({
      preheader: 'צירפנו אותך לרשימת ההמתנה.',
      kicker: `רשימת המתנה · ${c.city}`,
      title: 'נרשמת לרשימת ההמתנה',
      greeting: `שלום ${rec.name},`,
      paragraphs: [
        `תודה על ההתעניינות ב<b>${esc(c.title)}</b>.`,
        'כל המקומות בקבוצה כבר תפוסים, ולכן צירפנו אותך לרשימת ההמתנה.',
      ],
      next: 'אם יתפנה מקום, ניצור איתך קשר לפי סדר ההרשמה.',
      button: manageButton(c, rec.token),
      buttonNote: 'דרך הכפתור אפשר לראות את מקומך ברשימה, ובמידת הצורך לצאת ממנה.',
    }),
  });
}

// חלק במייל אלייך: פרטי הממתינה הבאה + כפתורי "אשרי" / "הבאה בתור"
export async function offerBlockHtml(c, email) {
  const found = await getRecord(c, email);
  if (!found || found.kind !== 'waitlist') return '';
  const r = found.rec;
  const other = c.id === 'ka' ? COURSES.rech : COURSES.ka;
  const elsewhere = await getRecord(other, email);
  const { approve, skip } = await createAdminPair(c, email);
  const base = `${config.siteUrl}/api/admin?t=`;
  return `
    <div style="margin:18px 0 6px;padding:16px 18px;background:#fbefd2;border-radius:14px;">
      <b style="font-size:18px;color:#20414a;">הממתינה הבאה בתור (${esc(c.city)}):</b>
      ${detailsTable(rowsOf(c, r))}
      ${elsewhere?.kind === 'registered' ? `<p style="margin:6px 0;color:#7a3e8f;"><b>שימי לב:</b> היא רשומה כרגע לקורס ב${esc(other.city)}. אם היא עוברת לכאן - כדאי להזכיר לה לבטל שם.</p>` : ''}
      <p style="margin:6px 0;"><a href="tel:${esc(r.phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג אליה</a></p>
      <p style="margin:10px 0 4px;">אחרי שדיברת איתה, בחרי:</p>
      ${actionButton(base + approve, `אשרי את ${r.name} לקורס`, '#3f6670')}
      ${actionButton(base + skip, 'היא לא מעוניינת - הבאה בתור', '#b9811a')}
      <p style="margin:8px 0 0;font-size:13px;color:#5b6d72;">כל כפתור פותח דף אישור קצר, ועובד פעם אחת בלבד. המקום שמור לממתינות עד שתחליטי.</p>
    </div>`;
}

export async function seatOpenedHtml(c) {
  return `<p style="margin-top:14px;"><b>אין ממתינות נוספות</b>, ולכן המקום ב${esc(c.city)} נפתח שוב להרשמה באתר.</p>`;
}

export { KEYS, redis, layout };
