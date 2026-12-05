// מחיקה חד-פעמית של כל נתוני הבדיקה (רצה ב-Vercel בזמן הבנייה). קודם נשלח סיכום למנהלת, ואז מחיקה.
// מוגנת: רצה פעם אחת בלבד, ולעולם לא מפילה את הבנייה.
import { config, KEYS } from '../api/_lib/config.js';
import { redis } from '../api/_lib/redis.js';
import { layout, esc, sendSafely } from '../api/_lib/mail.js';
import { hashRecords, listRecords } from '../api/_lib/store.js';

try {
  if (!config.redisUrl) throw new Error('no redis env');
  const first = await redis('SET', 'cleanup:all-test-data-2026-12-05-c', new Date().toISOString(), 'NX');
  if (first !== 'OK') {
    console.log('cleanup: already done, skipping');
  } else {
    const reg = await hashRecords(KEYS.registrations);
    const wait = await hashRecords(KEYS.waitlist);
    const cbs = await listRecords(KEYS.callbacks);
    const cons = await listRecords(KEYS.consultations);
    const li = (rows) => rows.length ? `<ul>${rows.map((r) => `<li>${esc(r.name)} · ${esc(r.phone)}${r.email ? ' · ' + esc(r.email) : ''}</li>`).join('')}</ul>` : '<p>אין.</p>';
    await sendSafely({
      to: config.adminEmail,
      subject: 'נתוני הבדיקה נמחקו מהאתר',
      html: layout('נתוני הבדיקה נמחקו', `
        <p>שלום וברכה,</p><p>לפי בקשתך נמחקו מהאתר כל הפרטים הבאים (לשמירה, למקרה שהייתה ביניהם פנייה אמיתית):</p>
        <h3>נרשמות (${reg.length})</h3>${li(reg)}
        <h3>רשימת המתנה (${wait.length})</h3>${li(wait)}
        <h3>שיחה חוזרת (${cbs.length})</h3>${li(cbs)}
        <h3>ייעוץ פרטני (${cons.length})</h3>${li(cons)}
        <p>מעכשיו האתר נקי ומוכן לנרשמות אמיתיות.</p>`),
    });
    const admin = [];
    let cursor = '0';
    do {
      const [next, keys] = await redis('SCAN', cursor, 'MATCH', KEYS.adminPrefix + '*', 'COUNT', 200);
      cursor = String(next); admin.push(...keys);
    } while (cursor !== '0');
    const n = await redis('DEL', KEYS.registrations, KEYS.waitlist, KEYS.callbacks, KEYS.consultations, KEYS.tokens, KEYS.held, KEYS.offered, ...admin);
    console.log(`cleanup: deleted ${n} keys (reg ${reg.length}, wait ${wait.length}, cb ${cbs.length}, consult ${cons.length})`);
  }
} catch (err) {
  console.warn('cleanup: skipped -', err.message);
}
