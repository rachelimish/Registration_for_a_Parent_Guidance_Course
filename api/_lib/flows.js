import { config, KEYS } from './config.js';
import { redis } from './redis.js';
import { layout, fancyLayout, detailsTable, actionButton, esc, sendSafely } from './mail.js';
import { createAdminPair, getRecord } from './store.js';

const COURSE_FACTS = [
  ['פתיחה', "יום שלישי, ה' בטבת (15/12), בשעה 21:00"],
  ['מקום', "מרכז צעירים, רח' מורדי הגטאות 24, קרית אתא"],
  ['מפגשים', '15 מפגשים שבועיים, כל מפגש עד שעה וחצי, עם כיבוד קל'],
  ['מחיר', '880 ש״ח, מחיר מסובסד בסבסוד עיריית קרית אתא'],
];

export const manageButton = (token) => (token ? { text: 'לניהול ההרשמה שלי', path: `/?m=${encodeURIComponent(token)}#signup` } : { text: 'לפרטי הקורס באתר', path: '/' });
const CANCEL_NOTE = 'דרך הכפתור אפשר לראות את פרטי ההרשמה, ובמידת הצורך לבטל אותה עד 14/12.';

export function rowsOf(rec) {
  return [
    ['שם', rec.name],
    ['טלפון', rec.phone],
    ['מייל', rec.email],
    ...(rec.notes ? [['הערות', rec.notes]] : []),
    ['תאריך', rec.registeredAtIsrael || ''],
  ];
}

// מייל אישור לנרשמת (גם אחרי אישור ממתינה)
export function sendRegisteredConfirmation(rec, { fromWaitlist = false } = {}) {
  return sendSafely({
    to: rec.email,
    replyTo: config.noReply,
    subject: fromWaitlist ? `התפנה מקום - את רשומה ל${config.courseName}!` : `נרשמת בהצלחה ל${config.courseName}`,
    html: fancyLayout({
      preheader: 'מקומך בקורס שמור! כל הפרטים בפנים.',
      kicker: fromWaitlist ? 'התפנה מקום בשבילך' : 'ההרשמה התקבלה',
      title: fromWaitlist ? 'יש לך מקום בקורס!' : 'נרשמת בהצלחה לקורס!',
      greeting: `שלום ${rec.name},`,
      paragraphs: [
        fromWaitlist
          ? `שמחים לבשר שהתפנה מקום ב<b>${esc(config.courseName)}</b>, ומקומך בקבוצה שמור.`
          : `איזה כיף שהצטרפת ל<b>${esc(config.courseName)}</b>. מקומך בקבוצה שמור.`,
        'מחכה לנו דרך משותפת של 15 מפגשים, להוביל בנחת, כי זה בטבע שלך!',
      ],
      facts: COURSE_FACTS,
      next: 'בימים הקרובים נתקשר אלייך כדי להסדיר את התשלום ולענות על כל שאלה.',
      button: manageButton(rec.token),
      buttonNote: CANCEL_NOTE,
    }),
  });
}

export function sendWaitlistConfirmation(rec) {
  return sendSafely({
    to: rec.email,
    replyTo: config.noReply,
    subject: `נרשמת לרשימת ההמתנה ל${config.courseName}`,
    html: fancyLayout({
      preheader: 'צירפנו אותך לרשימת ההמתנה.',
      kicker: 'רשימת המתנה',
      title: 'נרשמת לרשימת ההמתנה',
      greeting: `שלום ${rec.name},`,
      paragraphs: [
        `תודה על ההתעניינות ב<b>${esc(config.courseName)}</b>.`,
        'כל המקומות בקבוצה כבר תפוסים, ולכן צירפנו אותך לרשימת ההמתנה.',
      ],
      next: 'אם יתפנה מקום, ניצור איתך קשר לפי סדר ההרשמה.',
      button: manageButton(rec.token),
      buttonNote: 'דרך הכפתור אפשר לראות את מקומך ברשימה, ובמידת הצורך לצאת ממנה.',
    }),
  });
}

// חלק במייל אלייך: פרטי הממתינה הבאה + כפתורי "אשרי" / "הבאה בתור"
export async function offerBlockHtml(email) {
  const found = await getRecord(email);
  if (!found || found.kind !== 'waitlist') return '';
  const r = found.rec;
  const { approve, skip } = await createAdminPair(email);
  const base = `${config.siteUrl}/api/admin?t=`;
  return `
    <div style="margin:18px 0 6px;padding:16px 18px;background:#fbefd2;border-radius:14px;">
      <b style="font-size:18px;color:#20414a;">הממתינה הבאה בתור:</b>
      ${detailsTable(rowsOf(r))}
      <p style="margin:6px 0;"><a href="tel:${esc(r.phone)}" style="color:#3f6670;font-weight:bold;">לחיצה לחיוג אליה</a></p>
      <p style="margin:10px 0 4px;">אחרי שדיברת איתה, בחרי:</p>
      ${actionButton(base + approve, `אשרי את ${r.name} לקורס`, '#3f6670')}
      ${actionButton(base + skip, 'היא לא מעוניינת - הבאה בתור', '#b9811a')}
      <p style="margin:8px 0 0;font-size:13px;color:#5b6d72;">כל כפתור פותח דף אישור קצר, ועובד פעם אחת בלבד. המקום שמור לממתינות עד שתחליטי.</p>
    </div>`;
}

export async function seatOpenedHtml() {
  return '<p style="margin-top:14px;"><b>אין ממתינות נוספות</b>, ולכן המקום נפתח שוב להרשמה באתר.</p>';
}

export { KEYS, redis, layout };
