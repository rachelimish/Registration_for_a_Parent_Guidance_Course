import { config, KEYS, COURSES, courseOf } from './_lib/config.js';
import { redis, rateLimited } from './_lib/redis.js';
import { layout, esc, sendSafely } from './_lib/mail.js';
import { readAdminToken, consumeAdminToken, adminAtomic, getRecord } from './_lib/store.js';
import { sendRegisteredConfirmation, offerBlockHtml, seatOpenedHtml, courseTag, subjPrefix } from './_lib/flows.js';
import { clientIp, readBody } from './_lib/validate.js';

// הכפתורים במייל אלייך. פתיחת הקישור מציגה דף אישור בלבד (כדי שתוכנות סינון
// שפותחות קישורים לבד לא יבצעו כלום); הפעולה עצמה קורית רק בלחיצה על "כן".
function page(title, inner) {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5eedb;font-family:Assistant,'Segoe UI',Arial,sans-serif;color:#22363b;padding:20px;box-sizing:border-box}
.card{background:#fffdf8;border-radius:22px;box-shadow:0 14px 40px rgba(31,63,68,.14);max-width:520px;width:100%;overflow:hidden}
.top{background:#20414a;color:#fff;padding:22px 28px;font-size:22px;font-weight:700}.bar{height:5px;background:#e3a83a}
.in{padding:24px 28px 28px;font-size:18px;line-height:1.7}.in p{margin:0 0 12px}
.btns{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
button,a.b{font:inherit;font-weight:700;border:0;border-radius:999px;padding:12px 26px;cursor:pointer;text-decoration:none}
.yes{background:#3f6670;color:#fff}.no{background:#efe6d2;color:#20414a}.warn{background:#b9811a;color:#fff}
button:disabled{opacity:.6;cursor:wait}.msg{margin-top:16px;font-weight:700}</style></head>
<body><div class="card"><div class="top">${esc(title)}</div><div class="bar"></div><div class="in">${inner}</div></div></body></html>`;
}

function send(res, code, html) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(html);
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const t = new URL(req.url, 'http://x').searchParams.get('t') || '';
      const data = await readAdminToken(t);
      if (!data) return send(res, 200, page('הקישור כבר לא בתוקף', '<p>הפעולה הזאת כבר בוצעה, או שהקישור פג.</p><p>אם צריך, אפשר להמשיך לפי המייל האחרון שקיבלת.</p>'));
      const c = courseOf(data.course);
      const found = await getRecord(c, data.email);
      const name = found?.rec?.name || data.email;
      const approve = data.action === 'approve';
      const q = approve
        ? `<p style="font-size:15px;color:#b9811a;font-weight:700;margin:0 0 6px">${esc(c.title)}</p><p>לאשר את <b>${esc(name)}</b> לקורס?</p><p style="font-size:16px;color:#5b6d72">היא תעבור לרשימת הנרשמות ותקבל מייל אישור.</p>`
        : `<p style="font-size:15px;color:#b9811a;font-weight:700;margin:0 0 6px">${esc(c.title)}</p><p>לסמן ש<b>${esc(name)}</b> לא מעוניינת, ולעבור לממתינה הבאה?</p><p style="font-size:16px;color:#5b6d72">היא תוסר מרשימת ההמתנה (בלי מייל אליה), ופרטי הממתינה הבאה יישלחו אלייך.</p>`;
      return send(res, 200, page(approve ? 'אישור ממתינה לקורס' : 'מעבר לממתינה הבאה', `${q}
        <div class="btns"><button class="${approve ? 'yes' : 'warn'}" id="go">${approve ? 'כן, לאשר' : 'כן, לעבור לבאה בתור'}</button><button class="no" onclick="document.getElementById('m').textContent='לא בוצע שום שינוי. אפשר לסגור את הדף.'">ביטול</button></div>
        <div class="msg" id="m"></div>
        <script>
          document.getElementById('go').onclick = async function () {
            this.disabled = true;
            const m = document.getElementById('m');
            try {
              const r = await fetch(location.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: ${JSON.stringify(t)} }) });
              const d = await r.json();
              m.textContent = d.message || 'בוצע.';
              document.querySelector('.btns').remove();
            } catch (e) { m.textContent = 'משהו השתבש. נסי שוב.'; this.disabled = false; }
          };
        </script>`));
    }

    if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
    res.setHeader('Cache-Control', 'no-store');
    if (await rateLimited(clientIp(req), 30)) return res.status(429).json({ message: 'יותר מדי פעולות. נסי שוב מאוחר יותר.' });
    const data = await consumeAdminToken(String(readBody(req).t || ''));
    if (!data) return res.status(200).json({ message: 'הפעולה כבר בוצעה, או שהקישור פג.' });

    const c = courseOf(data.course);
    const before = await getRecord(c, data.email);
    const name = before?.rec?.name || data.email;
    const { status, next } = await adminAtomic(c, data.action, data.email);

    if (status === 'GONE') return res.status(200).json({ message: `${name} כבר לא ברשימת ההמתנה (אולי יצאה ממנה בעצמה). לא בוצע שינוי.` });
    if (status === 'ALREADY') return res.status(200).json({ message: `${name} כבר רשומה לקורס.` });

    if (status === 'OK') {
      const now = await getRecord(c, data.email);
      const other = c.id === 'ka' ? COURSES.rech : COURSES.ka;
      const elsewhere = await getRecord(other, data.email);
      const regElsewhere = elsewhere?.kind === 'registered';
      if (now?.rec) await sendRegisteredConfirmation(c, now.rec, { fromWaitlist: true, otherRegCity: regElsewhere ? other.city : '' });
      return res.status(200).json({ message: `✓ ${name} אושרה ל${c.title}, ונשלח אליה מייל אישור.${regElsewhere ? ` שימי לב: היא רשומה גם לקורס ב${other.city}. במייל שלה יש תזכורת לבטל שם אם היא עוברת.` : ''}` });
    }

    // דילוג: הוסרה מהרשימה
    if (before?.rec?.token) await redis('HDEL', KEYS.tokens, before.rec.token);
    const block = status === 'NEXT' ? await offerBlockHtml(c, next) : await seatOpenedHtml(c);
    await sendSafely({
      to: config.adminEmail,
      subject: subjPrefix(c) + (status === 'NEXT' ? 'הממתינה הבאה בתור למקום שהתפנה' : 'המקום שהתפנה נפתח שוב באתר'),
      html: layout(`${status === 'NEXT' ? 'הממתינה הבאה בתור' : 'המקום נפתח שוב באתר'} - ${c.city}`, `
        ${courseTag(c)}
        <p>שלום וברכה,</p>
        <p>${esc(name)} הוסרה מרשימת ההמתנה.</p>
        ${block}`),
    });
    return res.status(200).json({
      message: status === 'NEXT'
        ? `✓ ${name} הוסרה מהרשימה. פרטי הממתינה הבאה נשלחו אלייך במייל.`
        : `✓ ${name} הוסרה מהרשימה. אין ממתינות נוספות, והמקום נפתח שוב להרשמה באתר.`,
    });
  } catch (err) {
    console.error('admin error:', err?.message || err);
    if (req.method === 'GET') return send(res, 500, page('משהו השתבש', '<p>נסי שוב בעוד רגע.</p>'));
    return res.status(500).json({ message: 'משהו השתבש. נסי שוב בעוד רגע.' });
  }
}
