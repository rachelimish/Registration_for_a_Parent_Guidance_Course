import { config, canCancelNow, linksExpired } from './_lib/config.js';
import { tooMany, redis } from './_lib/redis.js';
import { layout, fancyLayout, detailsTable, esc, sendSafely } from './_lib/mail.js';
import { lookupToken, getRecord, cancelAtomic, rgId } from './_lib/store.js';
import { KEYS } from './_lib/config.js';
import { offerBlockHtml, seatOpenedHtml, rowsOf, courseTag, subjPrefix } from './_lib/flows.js';
import { clean, clientIp, israelTime, readBody } from './_lib/validate.js';

// ביטול הרשמה / יציאה מרשימת ההמתנה - רק עם הקוד האישי
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD' });
  const body = readBody(req);
  const token = String(body.t || '');
  const reason = clean(body.reason, 400);
  try {
    if (await tooMany(req, 'cancel')) return res.status(429).json({ ok: false, code: 'RATE' });
    const tok = await lookupToken(token);
    if (!tok || linksExpired(tok.course)) return res.status(200).json({ ok: false, code: 'NOT_FOUND' });
    const { course: c, email } = tok;
    const found = await getRecord(c, email);
    if (!found) return res.status(200).json({ ok: false, code: 'NOT_FOUND' });
    if (found.kind === 'registered' && !canCancelNow(c)) return res.status(200).json({ ok: false, code: 'TOO_LATE', contact: config.contactEmail });

    const r = found.rec;
    const { status, next } = await cancelAtomic(c, email, token);
    if (status === 'NONE') return res.status(200).json({ ok: false, code: 'NOT_FOUND' });
    const wasRegistered = status === 'REG';
    if (wasRegistered) await redis('HDEL', KEYS.handled, rgId(c, { email })).catch(() => {});

    // מה קורה עם המקום שהתפנה
    let seatHtml = '';
    if (wasRegistered) seatHtml = next ? await offerBlockHtml(c, next) : await seatOpenedHtml(c);
    else if (status === 'WAITOFF') {
      seatHtml = `<p><b>שימי לב:</b> ${esc(r.name)} הייתה הממתינה שפרטיה נשלחו אלייך לגבי מקום פנוי.</p>`
        + (next ? await offerBlockHtml(c, next) : await seatOpenedHtml(c));
    }

    const what = wasRegistered ? 'ביטלה את ההרשמה לקורס' : 'יצאה מרשימת ההמתנה';
    await Promise.all([
      sendSafely({
        to: config.adminEmail,
        replyTo: email,
        subject: `${subjPrefix(c)}${r.name} ${what}`,
        html: layout(`${wasRegistered ? 'ביטול הרשמה' : 'יציאה מרשימת ההמתנה'} - ${c.city}`, `
          ${courseTag(c)}
          <p>שלום וברכה,</p>
          <p>${esc(r.name)} ${what} (${esc(israelTime())}).</p>
          ${detailsTable(rowsOf(c, r))}
          ${reason ? `<p><b>הסיבה שכתבה:</b> ${esc(reason)}</p>` : '<p>לא צוינה סיבה.</p>'}
          ${wasRegistered ? '<p style="background:#fbefd2;border-radius:12px;padding:10px 14px;">אם כבר שילמה, יש להסדיר איתה החזר.</p>' : ''}
          ${seatHtml}`),
      }),
      sendSafely({
        to: email,
        replyTo: config.noReply,
        subject: wasRegistered ? `ההרשמה ל${c.title} בוטלה` : `יצאת מרשימת ההמתנה ל${c.title}`,
        html: fancyLayout({
          preheader: wasRegistered ? 'ההרשמה שלך בוטלה.' : 'הוסרת מרשימת ההמתנה.',
          kicker: `${wasRegistered ? 'ביטול הרשמה' : 'רשימת המתנה'} · ${c.city}`,
          title: wasRegistered ? 'ההרשמה בוטלה' : 'יצאת מרשימת ההמתנה',
          greeting: `שלום ${r.name},`,
          paragraphs: [
            wasRegistered
              ? `ביטלנו את הרשמתך ל<b>${esc(c.title)}</b>, כפי שביקשת.`
              : `הסרנו אותך מרשימת ההמתנה ל<b>${esc(c.title)}</b>, כפי שביקשת.`,
            ...(wasRegistered ? [`<b>אם כבר הסדרת תשלום</b>, נא לפנות אלינו במייל <a href="mailto:${esc(config.contactEmail)}" style="color:#3f6670;font-weight:bold;">${esc(config.contactEmail)}</a> להסדרת ההחזר.`] : []),
          ],
          next: 'התחרטת? אפשר להירשם שוב באתר בכל עת, כל עוד ההרשמה פתוחה. נשמח לראותך!',
          button: { text: 'לאתר הקורס', path: c.page },
        }),
      }),
    ]);
    return res.status(200).json({ ok: true, code: wasRegistered ? 'CANCELLED' : 'LEFT_WAITLIST', contact: config.contactEmail });
  } catch (err) {
    console.error('cancel error:', err?.message || err);
    return res.status(500).json({ ok: false, code: 'SERVER' });
  }
}
