import { config, KEYS, COURSES } from './_lib/config.js';
import { redis } from './_lib/redis.js';
import { layout, esc, sendSafely } from './_lib/mail.js';
import { hashRecords, listRecords } from './_lib/store.js';

// רץ פעם ביום (Vercel Cron). לכל קורס בנפרד: חודש אחרי סופו נשלח אלייך סיכום מלא,
// ורק אחרי שהמייל יצא - נמחקים הפרטים של אותו קורס (בקרית אתא גם בקשות הייעוץ הפרטני).
function table(title, rows, cols) {
  if (!rows.length) return `<h3 style="color:#20414a;margin:22px 0 6px;">${esc(title)}</h3><p>אין.</p>`;
  return `<h3 style="color:#20414a;margin:22px 0 6px;">${esc(title)} (${rows.length})</h3>
  <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px;">
    <tr>${cols.map(([h]) => `<th style="text-align:right;padding:8px;background:#20414a;color:#fff;">${esc(h)}</th>`).join('')}</tr>
    ${rows.map((r, i) => `<tr style="background:${i % 2 ? '#fffdf8' : '#f5eedb'}">${cols.map(([, f]) => `<td style="padding:8px;border-bottom:1px solid #efe7d2;">${esc(f(r) ?? '')}</td>`).join('')}</tr>`).join('')}
  </table>`;
}

async function purgeCourse(c) {
  const flag = `${KEYS.purged}:${c.id}`;
  if (!c.purgeAt || Date.now() < Date.parse(c.purgeAt)) return { course: c.id, done: false, reason: 'not yet' };
  if (await redis('GET', flag)) return { course: c.id, done: false, reason: 'already purged' };

  const reg = await hashRecords(c.keys.registrations);
  const wait = await hashRecords(c.keys.waitlist);
  const allCbs = await listRecords(KEYS.callbacks);
  const mine = (r) => (r.city || 'קרית אתא') === c.city;
  const cbs = allCbs.filter(mine);
  const cons = c.id === 'ka' ? await listRecords(KEYS.consultations) : [];
  const base = [['שם', (r) => r.name], ['טלפון', (r) => r.phone], ['מייל', (r) => r.email]];

  const sent = await sendSafely({
    to: config.adminEmail,
    subject: `סיכום ${c.title} - כל הפרטים לפני מחיקה`,
    html: layout(`סיכום ${c.title}`, `
      <p>שלום וברכה,</p>
      <p>עבר חודש מסיום הקורס ב${esc(c.city)}. כפי שסיכמנו, לפני שהפרטים נמחקים מהאתר, הנה כל הרשימות במקום אחד. כדאי לשמור את המייל הזה.</p>
      ${table('נרשמות לקורס', reg, [...base, ['תאריך הרשמה', (r) => r.registeredAtIsrael]])}
      ${table('רשימת המתנה', wait, [...base, ['תאריך', (r) => r.registeredAtIsrael]])}
      ${table('בקשות לשיחה חוזרת', cbs, [['שם', (r) => r.name], ['טלפון', (r) => r.phone], ['תאריך', (r) => r.requestedAtIsrael]])}
      ${c.id === 'ka' ? table('בקשות לייעוץ פרטני', cons, [...base, ['תאריך', (r) => r.requestedAtIsrael]]) : ''}
      <p style="margin-top:20px;">מעכשיו הפרטים האלה נמחקו מהאתר.</p>`),
  });
  if (!sent) return { course: c.id, done: false, reason: 'mail failed - nothing deleted' };

  // קודים אישיים של הקורס הזה
  const tokens = await redis('HGETALL', KEYS.tokens) || [];
  const dead = [];
  for (let i = 0; i < tokens.length; i += 2) {
    const v = tokens[i + 1];
    const isRech = v.startsWith('rech|');
    if ((c.id === 'rech') === isRech) dead.push(tokens[i]);
  }
  if (dead.length) await redis('HDEL', KEYS.tokens, ...dead);
  // שיחות חוזרות: נשארות רק של הקורס השני
  const keep = allCbs.filter((r) => !mine(r));
  await redis('DEL', KEYS.callbacks);
  for (const r of keep.reverse()) await redis('LPUSH', KEYS.callbacks, JSON.stringify(r));
  await redis('DEL', c.keys.registrations, c.keys.waitlist, c.keys.held, c.keys.offered, ...(c.id === 'ka' ? [KEYS.consultations] : []));
  // סימוני "חזרנו" / "טופל" של הקורס הזה
  const marks = await redis('HKEYS', KEYS.handled) || [];
  const goneMarks = marks.filter((id) => id.startsWith(`cb|${c.city}|`) || (c.id === 'ka' && id.startsWith('cs|')));
  if (goneMarks.length) await redis('HDEL', KEYS.handled, ...goneMarks);
  await redis('SET', flag, new Date().toISOString());
  return { course: c.id, done: true, counts: { reg: reg.length, wait: wait.length, cbs: cbs.length, cons: cons.length } };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  if (!config.adminEmail) return res.status(500).json({ ok: false, reason: 'no admin email - nothing deleted' });
  try {
    const results = [];
    for (const c of Object.values(COURSES)) results.push(await purgeCourse(c));
    return res.status(200).json({ ok: true, results });
  } catch (err) {
    console.error('cron error:', err?.message || err);
    return res.status(500).json({ ok: false });
  }
}
