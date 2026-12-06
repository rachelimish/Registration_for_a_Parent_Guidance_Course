import { config, KEYS, COURSES } from './_lib/config.js';
import { redis } from './_lib/redis.js';
import { layout, esc, sendSafely, panelUrl } from './_lib/mail.js';
import { hashRecords, listRecords, cbId, csId, rgId, handledMap } from './_lib/store.js';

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
  const goneMarks = marks.filter((id) => id.startsWith(`cb|${c.city}|`) || id.startsWith(`rg|${c.id}|`) || (c.id === 'ka' && id.startsWith('cs|')));
  if (goneMarks.length) await redis('HDEL', KEYS.handled, ...goneMarks);
  await redis('SET', flag, new Date().toISOString());
  return { course: c.id, done: true, counts: { reg: reg.length, wait: wait.length, cbs: cbs.length, cons: cons.length } };
}

// ---------- סיכום בוקר יומי אלייך ----------
const DAY = 864e5;
const isNew = (iso) => iso && Date.now() - Date.parse(iso) < DAY;
const box = (inner) => `<div style="background:#f5eedb;border-radius:16px;padding:14px 18px;margin:12px 0;">${inner}</div>`;
const names = (list, field) => list.map((r) => `<li style="margin:2px 0;"><b>${esc(r.name)}</b> · <span dir="ltr">${esc(r.phone)}</span>${r[field] ? ` · <span style="color:#5b6d72;">${esc(r[field])}</span>` : ''}</li>`).join('');

async function dailySummary() {
  if (!config.dailySummary || !config.summaryEmail) return { summary: 'off' };
  // פעם אחת ביום בלבד, גם אם המשימה תופעל שוב
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  if (await redis('SET', `course:summary:${today}`, '1', 'NX', 'EX', 172800) !== 'OK') return { summary: 'already sent' };

  // אחרי שכל הקורסים הסתיימו ונמחקו, ואין פניות פתוחות - לא שולחים
  const active = Object.values(COURSES).filter((c) => !c.purgeAt || Date.now() < Date.parse(c.purgeAt));
  const [cbs, cons, handled] = await Promise.all([listRecords(KEYS.callbacks), listRecords(KEYS.consultations), handledMap()]);
  const cbOpen = cbs.filter((r) => !handled[cbId(r)]);
  const csOpen = cons.filter((r) => !handled[csId(r)]);
  if (!active.length && !cbOpen.length && !csOpen.length) return { summary: 'nothing active' };

  let html = '<p>בוקר טוב!</p><p>זה המצב באתר נכון להבוקר:</p>';
  const subj = [];
  for (const c of active) {
    const [reg, wait, held] = await Promise.all([hashRecords(c.keys.registrations), hashRecords(c.keys.waitlist), redis('GET', c.keys.held)]);
    const newReg = reg.filter((r) => isNew(r.registeredAt));
    const newWait = wait.filter((r) => isNew(r.registeredAt));
    const notCalled = reg.filter((r) => !handled[rgId(c, r)]);
    subj.push(`${c.city}: ${reg.length}`);
    html += box(`<div style="font-size:19px;font-weight:bold;color:#20414a;">${esc(c.title)}</div>
      <div style="font-size:30px;font-weight:bold;color:#20414a;margin:4px 0;">${reg.length} <span style="font-size:17px;color:#5b6d72;">נרשמות מתוך ${c.maxSeats}</span></div>
      <div>רשימת המתנה: <b>${wait.length}</b>${Number(held) ? ` · מקומות שמורים לממתינות: <b>${Number(held)}</b>` : ''}</div>
      ${newReg.length ? `<div style="margin-top:10px;font-weight:bold;color:#24613d;">נרשמו ב-24 השעות האחרונות (${newReg.length}):</div><ul style="margin:4px 0;padding-inline-start:20px;">${names(newReg, 'registeredAtIsrael')}</ul>` : '<div style="margin-top:8px;color:#5b6d72;">לא היו נרשמות חדשות ב-24 השעות האחרונות.</div>'}
      ${notCalled.length ? `<div style="margin-top:10px;font-weight:bold;color:#b9811a;">עוד לא חזרנו אליהן להסדר התשלום (${notCalled.length}):</div><ul style="margin:4px 0;padding-inline-start:20px;">${names(notCalled, 'registeredAtIsrael')}</ul>` : (reg.length ? '<div style="margin-top:8px;color:#24613d;font-weight:bold;">חזרנו לכל הנרשמות ✓</div>' : '')}
      ${newWait.length ? `<div style="margin-top:8px;font-weight:bold;color:#94620c;">הצטרפו לרשימת ההמתנה (${newWait.length}):</div><ul style="margin:4px 0;padding-inline-start:20px;">${names(newWait, 'registeredAtIsrael')}</ul>` : ''}`);
  }
  const cbLine = (r) => ({ ...r, where: `${r.city || 'קרית אתא'} · ${r.requestedAtIsrael || ''}` });
  html += box(`<div style="font-size:19px;font-weight:bold;color:#20414a;">מחכות לשיחה חוזרת: ${cbOpen.length}</div>
    ${cbOpen.length ? `<ul style="margin:6px 0;padding-inline-start:20px;">${names(cbOpen.map(cbLine), 'where')}</ul>` : '<div style="color:#5b6d72;">אין פניות שמחכות. הכל טופל ✓</div>'}`);
  html += box(`<div style="font-size:19px;font-weight:bold;color:#20414a;">מחכות לייעוץ פרטני: ${csOpen.length}</div>
    ${csOpen.length ? `<ul style="margin:6px 0;padding-inline-start:20px;">${names(csOpen, 'requestedAtIsrael')}</ul>` : '<div style="color:#5b6d72;">אין בקשות שמחכות ✓</div>'}`);
  if (!panelUrl()) html += '<p style="color:#5b6d72;font-size:14px;">(הכפתור ללוח הניהול יופיע כאן אחרי שיוגדרו הקוד והסיסמה ב-Vercel)</p>';

  const waiting = cbOpen.length + csOpen.length;
  const ok = await sendSafely({
    to: config.summaryEmail,
    subject: `סיכום בוקר: ${subj.join(' · ')}${waiting ? ` · ${waiting} פניות מחכות` : ''}`,
    html: layout('סיכום הבוקר שלך', html),
  });
  if (!ok) await redis('DEL', `course:summary:${today}`); // ננסה שוב בהפעלה הבאה
  return { summary: ok ? 'sent' : 'failed' };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  if (!config.adminEmail) return res.status(500).json({ ok: false, reason: 'no admin email - nothing deleted' });
  try {
    const results = [];
    try { results.push(await dailySummary()); } catch (e) { console.error('summary error:', e?.message || e); results.push({ summary: 'error' }); }
    for (const c of Object.values(COURSES)) results.push(await purgeCourse(c));
    return res.status(200).json({ ok: true, results });
  } catch (err) {
    console.error('cron error:', err?.message || err);
    return res.status(500).json({ ok: false });
  }
}
