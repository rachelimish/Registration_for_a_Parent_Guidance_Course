// כל ההגדרות של הקורס במקום אחד.
// אפשר לשנות כל ערך גם דרך Environment Variables ב-Vercel, בלי לגעת בקוד.

const env = process.env;

export const config = {
  courseName: 'קורס הנחיית הורים',

  // מספר המקומות בקורס
  maxSeats: Number(env.MAX_SEATS || 15),

  // מאיזה מספר נרשמות מופיע "נותרו מקומות אחרונים" (10 = כשנשארו 5 מקומות או פחות)
  lastSeatsFrom: Number(env.LAST_SEATS_FROM || 10),

  // תאריך ושעת סגירת ההרשמה (שעון ישראל). אחרי המועד הטפסים נסגרים.
  deadline: env.REG_DEADLINE || '2026-12-15T21:00:00+02:00',

  // עד מתי אפשר לבטל דרך האתר (עד סוף 14/12). אחרי זה - רק דרך המייל
  cancelUntil: env.CANCEL_UNTIL || '2026-12-15T00:00:00+02:00',

  // סוף הקורס (המפגש ה-15). הקישורים האישיים במיילים פגים אחריו
  courseEnd: env.COURSE_END || '2027-03-24T00:00:00+02:00',

  // חודש אחרי סוף הקורס: נשלח אלייך סיכום מלא, ואז כל הפרטים נמחקים
  purgeAt: env.PURGE_AT || '2027-04-23T08:00:00+03:00',

  // בקשה לייעוץ פרטני: אפשר לשלוח בקשה חדשה רק אחרי מספר הימים הזה
  consultCooldownDays: Number(env.CONSULT_COOLDOWN_DAYS || 10),

  // כתובת האתר (לתמונות במיילים). ב-Vercel מתמלאת לבד.
  siteUrl: env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : ''),

  // כתובת ליצירת קשר שמופיעה בתחתית המיילים
  contactEmail: env.CONTACT_EMAIL || 'lehovil.benachat@gmail.com',

  // למיילים האוטומטיים לנרשמות: כתובת "אין להשיב"
  noReply: env.NO_REPLY_EMAIL || 'no-reply@noreply.invalid',

  // לאן יגיעו ההודעות על נרשמות ועל בקשות לשיחה
  adminEmail: env.ADMIN_EMAIL || env.GMAIL_USER,

  // שליחת מיילים דרך EmailJS (מומלץ): מתחבר לג'ימייל בלי סיסמה לאפליקציה, ושולח לכל כתובת
  emailjs: {
    serviceId: env.EMAILJS_SERVICE_ID,
    templateId: env.EMAILJS_TEMPLATE_ID,
    publicKey: env.EMAILJS_PUBLIC_KEY,
    privateKey: env.EMAILJS_PRIVATE_KEY,
  },

  // שליחת מיילים דרך Resend: מספיק מפתח אחד, בלי אימות דו-שלבי.
  // בלי דומיין משלך, Resend שולח רק לכתובת שאיתה נרשמת לשירות - לכן ADMIN_EMAIL חייב להיות אותה כתובת.
  resendApiKey: env.RESEND_API_KEY,
  resendFrom: env.RESEND_FROM || 'onboarding@resend.dev',

  // חשבון הג'ימייל ששולח את המיילים
  gmailUser: env.GMAIL_USER,
  gmailAppPassword: env.GMAIL_APP_PASSWORD,
  senderName: env.SENDER_NAME || 'חנה שרה מישקובסקי - הנחיית הורים',

  // חיבור ל-Redis (Upstash). השמות הראשונים נוצרים אוטומטית כשמחברים דרך Vercel.
  redisUrl: env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL,
  redisToken: env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN,

  // דף הניהול שלך: קוד סודי בקישור + סיסמה. בלי שניהם הדף לא קיים.
  panelKey: env.ADMIN_PANEL_KEY || '',
  panelPassword: env.ADMIN_PANEL_PASSWORD || '',

  // סיכום בוקר יומי: לאיזה מייל (ברירת מחדל: ADMIN_EMAIL). DAILY_SUMMARY=off מכבה אותו.
  summaryEmail: env.SUMMARY_EMAIL || env.ADMIN_EMAIL || env.GMAIL_USER,
  dailySummary: env.DAILY_SUMMARY !== 'off',

  // לבדיקות בלבד: מדפיס מיילים ללוג במקום לשלוח
  mailDryRun: env.MAIL_DRY_RUN === '1',
};

// שמות המפתחות ב-Redis - כך יופיעו במסך הנתונים של Upstash
export const KEYS = {
  registrations: 'course:registrations', // נרשמות (Hash: מייל -> פרטים)
  waitlist: 'course:waitlist',           // רשימת המתנה (Hash: מייל -> פרטים)
  callbacks: 'course:callbacks',         // בקשות לשיחה חוזרת (List)
  consultations: 'course:consultations', // בקשות לייעוץ פרטני (List)
  tokens: 'course:tokens',               // קישורים אישיים (Hash: קוד -> מייל)
  held: 'course:held',                   // מקומות שמורים לממתינות אחרי ביטול
  offered: 'course:offered',             // ממתינות שפרטיהן נשלחו אלייך וממתינות להחלטה
  adminPrefix: 'course:admin:',          // כפתורי הפעולה במיילים אלייך (חד-פעמיים)
  purged: 'course:purged',               // סימון שהמחיקה בסוף הקורס בוצעה
  handled: 'course:handled',             // סימוני "חזרנו אליה" / "טופל" מדף הניהול
};

const past = (iso, now) => { const t = Date.parse(iso); return Number.isFinite(t) && now >= t; };

// ---------- שני הקורסים: לכל אחד מקומות, רשימת המתנה ותאריכים משלו ----------
// ka = קרית אתא (המפתחות המקוריים נשמרו), rech = רכסים
export const COURSES = {
  ka: {
    id: 'ka',
    city: 'קרית אתא',
    title: 'קורס הנחיית הורים - קרית אתא',
    page: '/',
    maxSeats: config.maxSeats,
    lastSeatsFrom: config.lastSeatsFrom,
    deadline: config.deadline,
    cancelUntil: config.cancelUntil,
    cancelUntilText: '14/12',
    courseEnd: config.courseEnd,
    purgeAt: config.purgeAt,
    facts: [
      ['פתיחה', "יום שלישי, ה' בטבת (15/12), בשעה 21:00"],
      ['מקום', "מרכז צעירים, רח' מורדי הגטאות 24, קרית אתא"],
      ['מפגשים', '15 מפגשים שבועיים, כל מפגש עד שעה וחצי, עם כיבוד קל'],
      ['מחיר', '880 ש״ח, מחיר מסובסד בסבסוד עיריית קרית אתא'],
    ],
    keys: { registrations: 'course:registrations', waitlist: 'course:waitlist', held: 'course:held', offered: 'course:offered' },
  },
  rech: {
    id: 'rech',
    city: 'רכסים',
    title: 'קורס הנחיית הורים - רכסים',
    page: '/rechasim.html',
    maxSeats: Number(env.RECH_MAX_SEATS || 10),
    lastSeatsFrom: Number(env.RECH_LAST_SEATS_FROM || 0),
    // פתיחה: יום שני ד' בטבת 14/12/2026 · ההרשמה עד תחילת המפגש הראשון · ביטול עד 13/12 (יום לפני)
    // 15 מפגשים -> המפגש האחרון 22/3/2027 · מחיקת הנתונים חודש אחרי (22/4/2027)
    deadline: env.RECH_DEADLINE || '2026-12-14T21:00:00+02:00',
    cancelUntil: env.RECH_CANCEL_UNTIL || '2026-12-14T00:00:00+02:00',
    cancelUntilText: env.RECH_CANCEL_UNTIL_TEXT || '13/12',
    courseEnd: env.RECH_COURSE_END || '2027-03-23T00:00:00+02:00',
    purgeAt: env.RECH_PURGE_AT || '2027-04-22T08:00:00+03:00',
    facts: [
      ['פתיחה', "יום שני, ד' בטבת (14/12), בשעה 21:00"],
      ['מקום', 'מתנ"ס רכסים'],
      ['מפגשים', '15 מפגשים שבועיים, כל מפגש עד שעה וחצי, עם כיבוד קל'],
      ['מחיר', '880 ש״ח, מחיר מסובסד'],
    ],
    keys: { registrations: 'rech:registrations', waitlist: 'rech:waitlist', held: 'rech:held', offered: 'rech:offered' },
  },
};
export const courseOf = (id) => COURSES[id === 'rech' ? 'rech' : 'ka'];
export const courseByCity = (city) => (city === 'רכסים' ? COURSES.rech : COURSES.ka);

export const isClosedFor = (c, now = Date.now()) => past(c.deadline, now);
export const canCancelNow = (c = COURSES.ka, now = Date.now()) => !past(c.cancelUntil, now);
export const linksExpired = (c = COURSES.ka, now = Date.now()) => past(c.courseEnd, now);

export function isClosed(now = Date.now()) {
  const t = Date.parse(config.deadline);
  return Number.isFinite(t) && now >= t;
}
