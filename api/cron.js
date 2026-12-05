import { config, KEYS } from './_lib/config.js';
import { redis } from './_lib/redis.js';
import { layout, esc, sendSafely } from './_lib/mail.js';
import { hashRecords, listRecords } from './_lib/store.js';

// רץ פעם ביום (Vercel Cron). חודש אחרי סוף הקורס: שולח אלייך סיכום מלא, ורק אחרי שהמייל יצא - מוחק את כל הפרטים.
function table(title, rows, cols) {
  if (!rows.length) return `<h3 style="color:#20414a;margin:22px 0 6px;">${esc(title)}</h3><p>אין.</p>`;
  return `<h3 style="color:#20414a;margin:22px 0 6px;">${esc(title)} (${rows.length})</h3>
  <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px;">
    <tr>${cols.map(([h]) => `<th style="text-align:right;padding:8px;background:#20414a;color:#fff;">${esc(h)}</th>`).join('')}</tr>
    ${rows.map((r, i) => `<tr style="background:${i % 2 ? '#fffdf8' : '#f5eedb'}">${cols.map(([, f]) => `<td style="padding:8px;border-bottom:1px solid #efe7d2;">${esc(f(r) ?? '')}</td>`).join('')}</tr>`).join('')}
  </table>`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  try {
    if (Date.now() < Date.parse(config.purgeAt)) return res.status(200).json({ ok: true, done: false, reason: 'not yet' });
    if (!config.adminEmail) return res.status(500).json({ ok: false, reason: 'no admin email - nothing deleted' });
    if (await redis('GET', KEYS.purged)) return res.status(200).json({ ok: true, done: false, reason: 'already purged' });

    const reg = await hashRecords(KEYS.registrations);
    const wait = await hashRecords(KEYS.waitlist);
    const cbs = await listRecords(KEYS.callbacks);
    const cons = await listRecords(KEYS.consultations);
    const base = [['שם', (r) => r.name], ['טלפון', (r) => r.phone], ['מייל', (r) => r.email]];

    const sent = await sendSafely({
      to: config.adminEmail,
      subject: `סיכום ${config.courseName} - כל הפרטים לפני מחיקה`,
      html: layout('סיכום הקורס - כל הפרטים', `
        <p>שלום וברכה,</p>
        <p>עבר חודש מסיום הקורס. כפי שסיכמנו, לפני שהפרטים נמחקים מהאתר, הנה כל הרשימות במקום אחד. כדאי לשמור את המייל הזה.</p>
        ${table('נרשמות לקורס', reg, [...base, ['תאריך הרשמה', (r) => r.registeredAtIsrael]])}
        ${table('רשימת המתנה', wait, [...base, ['תאריך', (r) => r.registeredAtIsrael]])}
        ${table('בקשות לשיחה חוזרת', cbs, [['שם', (r) => r.name], ['טלפון', (r) => r.phone], ['קבוצה', (r) => r.city || 'קרית אתא'], ['תאריך', (r) => r.requestedAtIsrael]])}
        ${table('בקשות לייעוץ פרטני', cons, [...base, ['תאריך', (r) => r.requestedAtIsrael]])}
        <p style="margin-top:20px;">מעכשיו הפרטים האלה נמחקו מהאתר.</p>`),
    });
    if (!sent) return res.status(500).json({ ok: false, reason: 'mail failed - nothing deleted' });

    const keys = [KEYS.registrations, KEYS.waitlist, KEYS.callbacks, KEYS.consultations, KEYS.tokens, KEYS.held, KEYS.offered];
    await redis('DEL', ...keys);
    await redis('SET', KEYS.purged, new Date().toISOString());
    return res.status(200).json({ ok: true, done: true, counts: { reg: reg.length, wait: wait.length, cbs: cbs.length, cons: cons.length } });
  } catch (err) {
    console.error('cron error:', err?.message || err);
    return res.status(500).json({ ok: false });
  }
}
