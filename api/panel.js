import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { config, KEYS, COURSES, courseOf, isClosedFor } from './_lib/config.js';
import { redis, rateLimited } from './_lib/redis.js';
import { esc } from './_lib/mail.js';
import { hashRecords, listRecords, digits, cbId, csId, rgId, recKey, handledMap, getRecord, findByPhone, cancelAtomic, manualAddAtomic, editAtomic, promoteAtomic, newToken } from './_lib/store.js';
import { buildXlsx } from './_lib/xlsx.js';
import { fancyLayout, layout, sendSafely } from './_lib/mail.js';
import { afterCancel, sendRegisteredConfirmation, sendWaitlistConfirmation } from './_lib/flows.js';
import { israelTime, readBody, clean, normalizeEmail, isEmail, normalizePhone, isPhone, formatPhone } from './_lib/validate.js';

// דף הניהול: נכנסים רק עם הקישור הסודי (ADMIN_PANEL_KEY) וגם הסיסמה (ADMIN_PANEL_PASSWORD).
// קוד שגוי או חסר = הדף פשוט "לא קיים" (404). אחרי סיסמה נכונה הדפדפן זוכר אותך 30 יום.
// החלפת הקוד או הסיסמה ב-Vercel מנתקת מיד כל כניסה קודמת.

const COOKIE = 'lb_panel';
const DAYS = 30;

const same = (a, b) => {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
};
const sign = (exp) => createHmac('sha256', config.panelKey).update(`${config.panelPassword}|${exp}`).digest('base64url');

function cookieOk(req) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return same(sig, sign(exp));
}

function keyFrom(req, body) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname.match(/\/panel\/([^/?#]+)/);
  return String(body?.k || url.searchParams.get('k') || (p ? decodeURIComponent(p[1]) : '') || '');
}

const enabled = () => config.panelKey.length >= 20 && config.panelPassword.length >= 6;

function headers(res, type = 'text/html; charset=utf-8') {
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
}
function notFound(res) {
  headers(res, 'text/plain; charset=utf-8');
  res.statusCode = 404;
  res.end('Not found');
}
function json(res, code, obj) {
  headers(res, 'application/json; charset=utf-8');
  res.statusCode = code;
  res.end(JSON.stringify(obj));
}
function ipOf(req) {
  const xf = req.headers['x-forwarded-for'];
  return (Array.isArray(xf) ? xf[0] : String(xf || '')).split(',')[0].trim() || req.socket?.remoteAddress || '';
}


// ---------- עיצוב ----------
const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#f5eedb;font-family:Assistant,'Segoe UI',Arial,sans-serif;color:#22363b;font-size:16px;line-height:1.5}
a{color:inherit}
.top{position:relative;overflow:hidden;background:radial-gradient(120% 160% at 100% 0,#2c5560 0,#20414a 55%,#1a363e 100%);color:#fff;padding:18px 20px 18px}
.top::after{content:"";position:absolute;inset:auto -40px -60px auto;width:260px;height:260px;border-radius:50%;border:2px solid rgba(227,168,58,.18);pointer-events:none}
.top__in{position:relative;z-index:1;max-width:1100px;margin:0 auto;display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.top__logo{flex:none;width:72px;height:72px;border-radius:50%;padding:3px;background:#fffdf8;box-shadow:0 0 0 3px #e3a83a,0 8px 22px rgba(0,0,0,.3)}
.top__logo img{display:block;width:100%;height:100%;border-radius:50%}
.top h1{margin:0;font-family:'Secular One',Assistant,sans-serif;font-weight:400;font-size:28px;line-height:1.15;flex:1}
.top h1 .brand{display:block;font-family:Assistant,sans-serif;font-weight:800;font-size:15px;color:#f3c98d;letter-spacing:.3px}
.top small{display:block;font-family:Assistant,sans-serif;font-size:14px;color:#cfe0e0;margin-top:2px}
@media(max-width:520px){.top__logo{width:58px;height:58px}.top h1{font-size:24px}}
.tb{font:inherit;font-weight:700;font-size:15px;border:0;border-radius:999px;padding:9px 18px;cursor:pointer;background:rgba(255,255,255,.12);color:#fff}
.tb:hover{background:rgba(255,255,255,.22)}
a.tb{text-decoration:none;display:inline-block}
.t-manual{background:#e8e4f6;color:#4a3d8a}.t-gray{background:#efebe1;color:#6b6b6b}
.del{font:inherit;font-size:15px;line-height:1;border:0;background:transparent;cursor:pointer;opacity:.45;padding:6px;margin-inline-start:4px;vertical-align:middle;border-radius:8px}
.del:hover{opacity:1;background:#fbe9e7}
.rm{font:inherit;font-size:15px;line-height:1;border:0;background:transparent;cursor:pointer;opacity:.45;padding:6px;margin-inline-start:4px;vertical-align:middle;border-radius:8px}
.rm:hover{opacity:1;background:#fbe9e7}
.act{white-space:nowrap}
.phead{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.phead h2{margin-bottom:10px}
.tools{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.tool{font:inherit;font-weight:700;font-size:15px;border:2px solid #d9c98f;background:#fffdf8;color:#20414a;border-radius:999px;padding:7px 16px;cursor:pointer;text-decoration:none}
.tool:hover{border-color:#3f6670}
.ed,.up{font:inherit;border:0;background:transparent;cursor:pointer;border-radius:8px;vertical-align:middle}
.ed{font-size:14px;opacity:.55;padding:6px}.ed:hover{opacity:1;background:#e3eeee}
.up{font-size:14px;font-weight:800;color:#3f6670;border:2px solid #3f6670;border-radius:999px;padding:5px 12px;background:#fff}.up:hover{background:#e3eeee}
.pay{font:inherit;font-weight:700;font-size:14px;border:2px solid #d9c98f;background:#fffdf8;color:#94620c;border-radius:999px;padding:5px 12px;cursor:pointer;margin-inline-end:6px;white-space:nowrap}
.pay:hover{border-color:#b9811a}
.pay.on{background:#e6f4ea;border-color:#bfe0cb;color:#24613d}
.row .note.mine{background:#efeaf8;color:#3e3470;white-space:pre-wrap}
.row .note.ref{background:#fdf0d4;color:#6b4a0e}
.mbox select{width:100%;font:inherit;padding:10px 12px;border-radius:12px;border:2px solid #d9c98f;background:#fff}
.addbtn{font:inherit;font-weight:800;border:0;border-radius:999px;padding:9px 20px;background:#e3a83a;color:#20414a;cursor:pointer;box-shadow:0 4px 12px rgba(185,129,26,.25)}
.addbtn:hover{background:#ebb754}
.modal{position:fixed;inset:0;background:rgba(20,40,46,.5);display:none;align-items:center;justify-content:center;padding:16px;z-index:50}
.modal.on{display:flex}
.mbox{background:#fffdf8;border-radius:20px;max-width:460px;width:100%;max-height:92vh;overflow:auto;box-shadow:0 20px 50px rgba(0,0,0,.25)}
.mbox h3{margin:0;background:#20414a;color:#fff;padding:16px 22px;font-family:'Secular One',Assistant,sans-serif;font-weight:400;font-size:22px;border-radius:20px 20px 0 0}
.mbox .in{padding:18px 22px 22px}
.mbox label{display:block;font-weight:700;margin:10px 0 4px}
.mbox input[type=text],.mbox input[type=tel],.mbox input[type=email],.mbox textarea{width:100%;font:inherit;padding:10px 12px;border-radius:12px;border:2px solid #d9c98f;background:#fff}
.mbox input:focus,.mbox textarea:focus{outline:none;border-color:#3f6670}
.mbox .ck{display:flex;gap:8px;align-items:center;font-weight:600;margin-top:12px;cursor:pointer}
.mbox .ck input{width:18px;height:18px;accent-color:#3f6670}
.mbox .seg{display:flex;gap:8px;margin-top:4px}
.mbox .seg label{flex:1;margin:0;text-align:center;border:2px solid #d9c98f;border-radius:999px;padding:8px;cursor:pointer;font-weight:700}
.mbox .seg input{display:none}
.mbox .seg label:has(input:checked){background:#20414a;border-color:#20414a;color:#fff}
.mbox .hint{font-size:14px;color:#5b6d72;margin-top:4px}
.mbox .warn{background:#fbefd2;border-radius:12px;padding:10px 14px;margin-top:12px;font-size:15px}
.mbox .err{color:#a33;font-weight:700;margin-top:10px;min-height:1.2em}
.mbox .btns{display:flex;gap:10px;margin-top:16px}
.mbox .btns button{flex:1;font:inherit;font-weight:800;border:0;border-radius:999px;padding:11px;cursor:pointer}
.b-ok{background:#3f6670;color:#fff}.b-no{background:#efe6d2;color:#20414a}.b-red{background:#b3412f;color:#fff}
.mbox button:disabled{opacity:.6;cursor:wait}
.bar{height:5px;background:#e3a83a}
.wrap{max-width:1100px;margin:0 auto;padding:22px 16px 60px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.stat{background:#fffdf8;border-radius:18px;padding:16px 18px;box-shadow:0 6px 18px rgba(31,63,68,.08);border:0;text-align:right;font:inherit;color:inherit;cursor:pointer}
.stat:hover{box-shadow:0 8px 24px rgba(31,63,68,.15)}
.stat b{display:block;font-family:'Secular One',Assistant,sans-serif;font-weight:400;font-size:38px;line-height:1.1;color:#20414a}
.stat b small{font-size:20px;color:#5b6d72}
.stat span{font-weight:700;color:#3f6670}
.stat em{display:block;font-style:normal;font-size:14px;color:#5b6d72;margin-top:2px}
.stat.alert b{color:#b9811a}
.regst{display:inline-block;margin:0 0 10px;padding:5px 12px;border-radius:99px;background:#e4f3e6;color:#2f6b3a;font-weight:700;font-size:14px}
.regst--off{background:#f6e7e2;color:#9a4a32}
.tabs{display:flex;gap:8px;margin:26px 0 14px;flex-wrap:wrap}
.tab{font:inherit;font-weight:700;border:2px solid #d9c98f;background:transparent;color:#20414a;border-radius:999px;padding:8px 18px;cursor:pointer}
.tab.on{background:#20414a;border-color:#20414a;color:#fff}
.tab i{font-style:normal;display:inline-block;min-width:24px;margin-inline-start:6px;padding:0 7px;border-radius:99px;background:#e3a83a;color:#fff;font-size:13px}
.pane{display:none}.pane.on{display:block}
h2{font-family:'Secular One',Assistant,sans-serif;font-weight:400;font-size:24px;color:#20414a;margin:22px 0 10px}
h2 small{font-family:Assistant,sans-serif;font-size:15px;color:#5b6d72;font-weight:600;margin-inline-start:8px}
.list{display:grid;gap:10px}
.row{background:#fffdf8;border-radius:16px;padding:14px 16px;box-shadow:0 4px 14px rgba(31,63,68,.07);display:grid;grid-template-columns:34px 1.3fr 1fr 1.4fr auto;gap:6px 14px;align-items:center}
.row .n{width:30px;height:30px;border-radius:50%;background:#e3eeee;color:#20414a;display:grid;place-items:center;font-weight:800;font-size:14px}
.row .nm{font-weight:800;font-size:17px;color:#20414a}
.row .sub{font-size:14px;color:#5b6d72}
.row a{text-decoration:none;font-weight:700;color:#3f6670}
.row a:hover{text-decoration:underline}
.row .ltr{direction:ltr;unicode-bidi:embed}
.row .act{grid-column:5;grid-row:1;text-align:center}
.row .note{grid-column:2/-1;font-size:15px;background:#f8f2e2;border-radius:10px;padding:6px 10px}
.tag{display:inline-block;font-size:13px;font-weight:700;border-radius:99px;padding:2px 10px;margin-inline-start:6px;vertical-align:1px}
.t-ka{background:#e3eeee;color:#20414a}.t-rech{background:#efe2f3;color:#6a3480}
.t-gold{background:#fbefd2;color:#94620c}.t-green{background:#dcefe3;color:#24613d}
.mk{font:inherit;font-weight:700;font-size:15px;border:2px solid #3f6670;background:#fff;color:#3f6670;border-radius:999px;padding:7px 16px;cursor:pointer;white-space:nowrap}
.mk:hover{background:#e3eeee}
.toreg{font:inherit;font-weight:700;font-size:14px;border:0;border-radius:999px;padding:7px 14px;background:#e3a83a;color:#20414a;cursor:pointer;white-space:nowrap}.toreg:hover{background:#d99a24}
.done .mk{background:#e6f4ea;border-color:#bfe0cb;color:#24613d;font-size:14px;padding:5px 16px}
.done .mk:hover{background:#d6ecdd}
.when{font-size:13px;color:#4f7a5d;font-weight:600;margin-top:3px}
.empty{background:#fffdf8;border-radius:16px;padding:18px;color:#5b6d72;text-align:center}
.sep{margin:18px 0 8px;font-weight:800;color:#5b6d72;font-size:15px}
.search{width:100%;max-width:340px;font:inherit;padding:10px 16px;border-radius:999px;border:2px solid #d9c98f;background:#fffdf8;margin-bottom:4px}
.search:focus{outline:none;border-color:#3f6670}
@media(max-width:820px){
 .stats{grid-template-columns:1fr 1fr}
 .row{grid-template-columns:30px 1fr auto}
 .row .c3,.row .c4{grid-column:2/-1}
 .row .note{grid-column:1/-1}
 .row .act{grid-row:auto;grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-start;text-align:right;padding-top:6px;border-top:1px dashed #efe7d2}
 .row .act .when{flex-basis:100%;margin:0}
 .row .act .pay{margin:0}
}
.login{min-height:100vh;display:grid;place-items:center;padding:20px}
.card{background:#fffdf8;border-radius:22px;box-shadow:0 14px 40px rgba(31,63,68,.14);max-width:420px;width:100%;overflow:hidden}
.card .hd{background:#20414a;color:#fff;padding:24px 26px 20px;font-family:'Secular One',Assistant,sans-serif;font-size:24px;text-align:center}
.card .hd img{display:block;width:84px;height:84px;margin:0 auto 10px;border-radius:50%;padding:3px;background:#fffdf8;box-shadow:0 0 0 3px #e3a83a}
.card form{padding:22px 26px 26px}
.card label{display:block;font-weight:700;margin-bottom:6px}
.card input{width:100%;font:inherit;font-size:18px;padding:12px 14px;border-radius:12px;border:2px solid #d9c98f;background:#fff}
.card input:focus{outline:none;border-color:#3f6670}
.card button{margin-top:16px;width:100%;font:inherit;font-weight:800;font-size:18px;border:0;border-radius:999px;padding:12px;background:#3f6670;color:#fff;cursor:pointer}
.card .err{color:#a33;font-weight:700;margin-top:12px;min-height:1.5em}
`;

function shell(title, body) {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<link rel="icon" href="data:image/png;base64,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">
<link href="https://fonts.googleapis.com/css2?family=Assistant:wght@400;600;700;800&family=Secular+One&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>${body}</body></html>`;
}

function loginPage(k) {
  return shell('כניסה ללוח הניהול', `<div class="login"><div class="card"><div class="hd"><img src="/assets/panel-ducks.png" alt="">לוח הניהול</div>
<form id="f"><label for="p">סיסמה</label><input id="p" type="password" autocomplete="current-password" autofocus required>
<button>כניסה</button><div class="err" id="e" role="alert"></div></form></div></div>
<script>
document.getElementById('f').onsubmit = async function (ev) {
  ev.preventDefault();
  const e = document.getElementById('e'); const b = this.querySelector('button');
  b.disabled = true; e.textContent = '';
  try {
    const r = await fetch('/api/panel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ action: 'login', k: ${JSON.stringify(k)}, password: document.getElementById('p').value }) });
    const d = await r.json().catch(() => ({}));
    if (d.ok) return location.reload();
    e.textContent = d.code === 'RATE' ? 'יותר מדי ניסיונות. נסי שוב בעוד כמה דקות.' : 'הסיסמה לא נכונה.';
  } catch (x) { e.textContent = 'משהו השתבש. נסי שוב.'; }
  b.disabled = false;
};
</script>`);
}

const PAY = { cash: 'מזומן', check: 'צ׳ק' };
const tel = (p) => `<a class="ltr" href="tel:${esc(digits(p))}">${esc(p)}</a>`;
const mail = (m) => (m ? `<a class="ltr" href="mailto:${esc(m)}">${esc(m)}</a>` : '');
const tagCity = (city) => `<span class="tag ${city === 'רכסים' ? 't-rech' : 't-ka'}">${esc(city)}</span>`;
const hay = (...xs) => esc(xs.filter(Boolean).join(' ').toLowerCase());

function courseRows(list, { offered = {}, waiting = false, idOf, handled = {}, c } = {}) {
  if (!list.length) return `<div class="empty">${waiting ? 'אין ממתינות כרגע' : 'עוד אין נרשמות'}</div>`;
  const del = '<button class="del" title="מחיקה" aria-label="מחיקה">🗑</button><button class="ed" title="עריכת פרטים והערות" aria-label="עריכה">✏️</button>';
  const act = (r) => {
    if (!idOf) return `<div class="act"><button class="up" title="העברה לקורס">⬆ לקורס</button>${del}</div>`;
    const h = handled[idOf(r)];
    const pay = `<button class="pay${r.paid ? ' on' : ''}" data-pay="${r.paid?.method || ''}">${r.paid ? `✓ שולם · ${PAY[r.paid.method] || ''}` : '💳 תשלום'}</button>`;
    return `<div class="act">${pay}<button class="mk" data-label="חזרנו אליה" data-done="טופל" title="${h ? 'לחיצה מבטלת את הסימון' : ''}">${h ? '✓ טופל' : 'חזרנו אליה'}</button>${del}<div class="when" data-p="חזרנו: ">${h ? `חזרנו: ${esc(h.atIsrael || '')}` : ''}</div>${r.paid ? `<div class="when">שולם: ${esc(r.paid.atIsrael || '')}</div>` : ''}</div>`;
  };
  return `<div class="list">${list.map((r, i) => `
  <div class="row${idOf && handled[idOf(r)] ? ' done' : ''}"${idOf ? ` data-id="${esc(idOf(r))}"` : ''} data-s="${hay(r.name, r.phone, digits(r.phone), r.email)}" data-key="${esc(recKey(r))}" data-course="${c.id}" data-name="${esc(r.name)}" data-mail="${r.email ? 1 : ''}" data-kind="${waiting ? 'wait' : 'reg'}" data-rec="${esc(JSON.stringify({ name: r.name, phone: r.phone, email: r.email || '', notes: r.notes || '', adminNote: r.adminNote || '', resident: !!r.resident }))}">
    <span class="n">${i + 1}</span>
    <div><div class="nm">${esc(r.name)}${r.manual ? '<span class="tag t-manual">נוספה ידנית</span>' : ''}${!r.email ? '<span class="tag t-gray">אין מייל</span>' : ''}${waiting && offered[recKey(r)] ? '<span class="tag t-gold">פרטיה נשלחו אלייך, ממתין להחלטה</span>' : ''}</div><div class="sub">${esc(r.registeredAtIsrael || '')}</div></div>
    <div class="c3">${tel(r.phone)}</div>
    <div class="c4">${mail(r.email)}</div>
    ${act(r)}
    ${r.referred ? `<div class="note ref">🎁 <b>המליצה על:</b> ${esc(r.referred)}</div>` : ''}
    ${r.notes ? `<div class="note"><b>הערה שלה:</b> ${esc(r.notes)}</div>` : ''}
    ${r.adminNote ? `<div class="note mine">📝 ${esc(r.adminNote)}</div>` : ''}
  </div>`).join('')}</div>`;
}

function markable(list, idOf, handled, render, { label, whenPrefix, emptyText }) {
  if (!list.length) return `<div class="empty">${emptyText}</div>`;
  const open = list.filter((r) => !handled[idOf(r)]);
  const closed = list.filter((r) => handled[idOf(r)]);
  const one = (r) => {
    const id = idOf(r); const h = handled[id];
    return `<div class="row${h ? ' done' : ''}" data-id="${esc(id)}" data-name="${esc(r.name)}" data-s="${hay(r.name, r.phone, digits(r.phone), r.email)}">${render(r)}
      <div class="act"><button class="mk" data-label="${esc(label)}" data-done="טופל" title="${h ? 'לחיצה מבטלת את הסימון' : ''}">${h ? '✓ טופל' : esc(label)}</button><button class="rm" title="מחיקה מהרשימה" aria-label="מחיקה מהרשימה">🗑</button>
      <div class="when" data-p="${esc(whenPrefix)}">${h ? `${esc(whenPrefix)}${esc(h.atIsrael || '')}` : ''}</div></div></div>`;
  };
  return `<div class="list">${open.map(one).join('') || '<div class="empty">אין פניות שמחכות. הכל טופל ✓</div>'}</div>
  ${closed.length ? `<div class="sep">טופלו (${closed.length})</div><div class="list">${closed.map(one).join('')}</div>` : ''}`;
}

async function dashboard(k) {
  const ka = COURSES.ka, rech = COURSES.rech;
  const load = async (c) => {
    const [reg, wait, held, offeredArr] = await Promise.all([
      hashRecords(c.keys.registrations), hashRecords(c.keys.waitlist),
      redis('GET', c.keys.held), redis('HKEYS', c.keys.offered),
    ]);
    const offered = Object.fromEntries((offeredArr || []).map((e) => [e, 1]));
    return { c, reg, wait, held: Number(held || 0), offered };
  };
  const [A, B, cbsRaw, consRaw, handled] = await Promise.all([
    load(ka), load(rech), listRecords(KEYS.callbacks), listRecords(KEYS.consultations), handledMap(),
  ]);

  // מי מהפונות כבר נרשמה בינתיים (לפי טלפון)
  const byPhone = {};
  for (const X of [A, B]) {
    for (const r of X.reg) byPhone[digits(r.phone)] = `נרשמה ל${X.c.city}`;
    for (const r of X.wait) byPhone[digits(r.phone)] ||= `ברשימת המתנה ב${X.c.city}`;
  }
  const newest = (a, b) => ((a.requestedAt || '') < (b.requestedAt || '') ? 1 : -1);
  const cbs = [...cbsRaw].sort(newest);
  const cons = [...consRaw].sort(newest);
  for (const X of [A, B]) X.regOpen = X.reg.filter((r) => !handled[rgId(X.c, r)]).length;
  const cbOpen = cbs.filter((r) => !handled[cbId(r)]).length;
  const csOpen = cons.filter((r) => !handled[csId(r)]).length;

  const regLine = (c) => {
    if (isClosedFor(c)) return '<div class="regst regst--off">ההרשמה באתר נסגרה</div>';
    const d = new Date(c.deadline).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    return `<div class="regst">● ההרשמה באתר פתוחה, עד ${esc(d)}</div>`;
  };
  const coursePane = (X, id) => `<div class="pane" id="${id}">
    ${regLine(X.c)}
    <div class="phead"><h2>נרשמות <small>${X.reg.length} מתוך ${X.c.maxSeats}${X.held ? ` · ${X.held} מקומות שמורים לממתינות` : ''}${X.reg.length ? ` · ${X.regOpen} עוד לא חזרנו אליהן · ${X.reg.filter((r) => r.paid).length} שילמו` : ''}</small></h2>
    <div class="tools"><button class="addbtn" data-add="${X.c.id}">+ הוספת נרשמת</button><a class="tool" href="/api/panel?k=${encodeURIComponent(k)}&amp;export=${X.c.id}">⬇ הורדה לאקסל</a><button class="tool" data-bc="${X.c.id}">✉ מייל לקבוצה</button></div></div>
    ${courseRows(X.reg, { idOf: (r) => rgId(X.c, r), handled, c: X.c })}
    <h2>רשימת המתנה <small>${X.wait.length ? `${X.wait.length}, לפי סדר ההצטרפות` : ''}</small></h2>
    ${courseRows(X.wait, { offered: X.offered, waiting: true, c: X.c })}
  </div>`;

  const cbPane = `<div class="pane" id="cb"><h2>השאירו פרטים לשיחה חוזרת <small>${cbOpen} מחכות</small></h2>
    ${markable(cbs, cbId, handled, (r) => `
      <span class="n">☎</span>
      <div><div class="nm">${esc(r.name)}${tagCity(r.city || 'קרית אתא')}${byPhone[digits(r.phone)] ? `<span class="tag t-green">${esc(byPhone[digits(r.phone)])}</span>` : ''}</div><div class="sub">${esc(r.requestedAtIsrael || '')}</div></div>
      <div class="c3">${tel(r.phone)}</div><div class="c4">${byPhone[digits(r.phone)] ? '' : `<button class="toreg" data-cb="${esc(cbId(r))}" data-course="${(r.city || 'קרית אתא') === 'רכסים' ? 'rech' : 'ka'}" data-name="${esc(r.name)}" data-phone="${esc(r.phone)}">+ לרשום לקורס</button>`}${handled[cbId(r)]?.registered ? '<div class="when">נרשמה דרך הניהול</div>' : ''}</div>`, { label: 'חזרנו אליה', whenPrefix: 'חזרנו: ', emptyText: 'עוד אין פניות' })}
  </div>`;

  const csPane = `<div class="pane" id="cs"><h2>בקשות לייעוץ פרטני <small>${csOpen} מחכות</small></h2>
    ${markable(cons, csId, handled, (r) => `
      <span class="n">✦</span>
      <div><div class="nm">${esc(r.name)}</div><div class="sub">${esc(r.requestedAtIsrael || '')}</div></div>
      <div class="c3">${tel(r.phone)}</div><div class="c4">${mail(r.email)}</div>
      <div class="note">ימים: ${esc((r.days || []).join(', ') || 'לא צוין')} · שעות: ${esc((r.times || []).join(', ') || 'לא צוין')}${r.notes ? `<br>${esc(r.notes)}` : ''}</div>`, { label: 'טופל', whenPrefix: 'טופל: ', emptyText: 'עוד אין בקשות' })}
  </div>`;

  const stat = (tab, num, of, label, sub, alert) => `<button class="stat${alert ? ' alert' : ''}" data-go="${tab}"><b>${num}${of ? `<small> / ${of}</small>` : ''}</b><span>${label}</span><em>${sub}</em></button>`;

  return shell('לוח הניהול - להוביל בנחת', `
<div class="top"><div class="top__in"><span class="top__logo"><img src="/assets/panel-ducks.png" alt=""></span><h1><span class="brand">להוביל בנחת · חנה שרה מישקובסקי</span>לוח הניהול<small>עודכן: ${esc(israelTime())}</small></h1>
<a class="tb" href="/" target="_blank" rel="noopener">לאתר ↗</a><button class="tb" onclick="location.reload()">↻ רענון</button><button class="tb" id="out">יציאה</button></div></div><div class="bar"></div>
<div class="wrap">
  <div class="stats">
    ${stat('ka', A.reg.length, A.c.maxSeats, 'נרשמות בקרית אתא', [A.regOpen ? `${A.regOpen} עוד לא חזרנו אליהן` : '', A.wait.length ? `${A.wait.length} בהמתנה` : ''].filter(Boolean).join(' · ') || 'חזרנו לכולן ✓')}
    ${stat('rech', B.reg.length, B.c.maxSeats, 'נרשמות ברכסים', [B.regOpen ? `${B.regOpen} עוד לא חזרנו אליהן` : '', B.wait.length ? `${B.wait.length} בהמתנה` : ''].filter(Boolean).join(' · ') || 'חזרנו לכולן ✓')}
    ${stat('cb', cbOpen, '', 'מחכות לשיחה חוזרת', `${cbs.length} פניות בסך הכל`, cbOpen > 0)}
    ${stat('cs', csOpen, '', 'מחכות לייעוץ פרטני', `${cons.length} בקשות בסך הכל`, csOpen > 0)}
  </div>
  <div class="tabs">
    <button class="tab" data-go="ka">קרית אתא</button>
    <button class="tab" data-go="rech">רכסים</button>
    <button class="tab" data-go="cb">שיחות חוזרות${cbOpen ? `<i>${cbOpen}</i>` : ''}</button>
    <button class="tab" data-go="cs">ייעוץ פרטני${csOpen ? `<i>${csOpen}</i>` : ''}</button>
  </div>
  <input class="search" id="q" type="search" placeholder="חיפוש לפי שם, טלפון או מייל" aria-label="חיפוש">
  ${coursePane(A, 'ka')}${coursePane(B, 'rech')}${cbPane}${csPane}
</div>
<div class="modal" id="addM" role="dialog" aria-modal="true"><div class="mbox"><h3 id="addT">הוספת נרשמת</h3><form class="in" id="addF" novalidate>
  <label for="a_name">שם מלא</label><input type="text" id="a_name" required maxlength="80">
  <label for="a_phone">טלפון</label><input type="tel" id="a_phone" required dir="ltr" style="text-align:right">
  <label for="a_email">מייל <span style="font-weight:400;color:#5b6d72">(לא חובה)</span></label><input type="email" id="a_email" dir="ltr" style="text-align:right">
  <label>להוסיף ל</label>
  <div class="seg"><label><input type="radio" name="a_t" value="reg" checked>קורס</label><label><input type="radio" name="a_t" value="wait">רשימת המתנה</label></div>
  <label class="ck" id="a_resW"><input type="checkbox" id="a_res" checked>תושבת קרית אתא</label>
  <label for="a_notes">הערות <span style="font-weight:400;color:#5b6d72">(לא חובה)</span></label><textarea id="a_notes" rows="2" maxlength="500"></textarea>
  <label class="ck"><input type="checkbox" id="a_send" checked>לשלוח לה מייל אישור</label>
  <div class="hint" id="a_sendH">המייל יישלח רק אם הוזנה כתובת מייל.</div>
  <div class="warn" id="a_full" hidden></div>
  <div class="err" id="a_err" role="alert"></div>
  <div class="btns"><button type="submit" class="b-ok" id="a_go">הוספה</button><button type="button" class="b-no" data-close>ביטול</button></div>
</form></div></div>
<div class="modal" id="edM" role="dialog" aria-modal="true"><div class="mbox"><h3>עריכת פרטים</h3><form class="in" id="edF" novalidate>
  <label for="e_name">שם מלא</label><input type="text" id="e_name" maxlength="80">
  <label for="e_phone">טלפון</label><input type="tel" id="e_phone" dir="ltr" style="text-align:right">
  <label for="e_email">מייל <span style="font-weight:400;color:#5b6d72">(לא חובה)</span></label><input type="email" id="e_email" dir="ltr" style="text-align:right">
  <label class="ck" id="e_resW"><input type="checkbox" id="e_res">תושבת קרית אתא</label>
  <label for="e_notes">הערה שלה <span style="font-weight:400;color:#5b6d72">(מה שכתבה בהרשמה)</span></label><textarea id="e_notes" rows="2" maxlength="500"></textarea>
  <label for="e_admin">📝 הערות שלי <span style="font-weight:400;color:#5b6d72">(רק את רואה)</span></label><textarea id="e_admin" rows="3" maxlength="1000" placeholder="למשל: תשלום בשני חלקים"></textarea>
  <div class="err" id="e_err" role="alert"></div>
  <div class="btns"><button type="submit" class="b-ok" id="e_go">שמירה</button><button type="button" class="b-no" data-close>ביטול</button></div>
</form></div></div>
<div class="modal" id="payM" role="dialog" aria-modal="true"><div class="mbox"><h3>תשלום</h3><div class="in">
  <p id="p_q" style="font-size:18px;margin:0 0 6px"></p>
  <div class="seg"><label><input type="radio" name="p_m" value="">לא שולם</label><label><input type="radio" name="p_m" value="cash">מזומן</label><label><input type="radio" name="p_m" value="check">צ׳ק</label></div>
  <div class="err" id="p_err" role="alert"></div>
  <div class="btns"><button class="b-ok" id="p_go">שמירה</button><button class="b-no" data-close>ביטול</button></div>
</div></div></div>
<div class="modal" id="upM" role="dialog" aria-modal="true"><div class="mbox"><h3>העברה לקורס</h3><div class="in">
  <p id="u_q" style="font-size:18px;margin:0"></p>
  <div class="warn" id="u_full" hidden></div>
  <label class="ck" id="u_sendW"><input type="checkbox" id="u_send" checked>לשלוח לה מייל שהתפנה לה מקום</label>
  <div class="err" id="u_err" role="alert"></div>
  <div class="btns"><button class="b-ok" id="u_go">כן, להעביר לקורס</button><button class="b-no" data-close>ביטול</button></div>
</div></div></div>
<div class="modal" id="bcM" role="dialog" aria-modal="true"><div class="mbox"><h3 id="b_t">מייל לקבוצה</h3><form class="in" id="bcF" novalidate>
  <label>למי לשלוח</label>
  <div class="seg"><label><input type="radio" name="b_to" value="reg" checked>נרשמות</label><label><input type="radio" name="b_to" value="wait">ממתינות</label><label><input type="radio" name="b_to" value="both">כולן</label></div>
  <div class="hint" id="b_cnt"></div>
  <label for="b_subj">נושא</label><input type="text" id="b_subj" maxlength="120" placeholder="למשל: תזכורת למפגש הראשון">
  <label for="b_msg">ההודעה</label><textarea id="b_msg" rows="7" maxlength="4000" placeholder="כל אחת תקבל את ההודעה בנפרד, עם &quot;שלום&quot; ושמה בראש המייל, וחתימה שלך בסוף."></textarea>
  <div class="warn" id="b_conf" hidden></div>
  <div class="err" id="b_err" role="alert"></div>
  <div class="btns"><button type="submit" class="b-ok" id="b_go">המשך</button><button type="button" class="b-no" data-close>ביטול</button></div>
</form></div></div>
<div class="modal" id="rmM" role="dialog" aria-modal="true"><div class="mbox"><h3>מחיקה מהרשימה</h3><div class="in">
  <p id="r_q" style="font-size:18px;margin:0"></p>
  <div class="hint">היא לא תקבל על זה הודעה. אי אפשר לבטל מחיקה.</div>
  <div class="err" id="r_err" role="alert"></div>
  <div class="btns"><button class="b-red" id="r_go">כן, למחוק</button><button class="b-no" data-close>ביטול</button></div>
</div></div></div>
<div class="modal" id="delM" role="dialog" aria-modal="true"><div class="mbox"><h3>מחיקה</h3><div class="in">
  <p id="d_q" style="font-size:18px;margin:0"></p>
  <div class="warn" id="d_info"></div>
  <label class="ck" id="d_sendW"><input type="checkbox" id="d_send" checked>לשלוח לה מייל שההרשמה בוטלה</label>
  <div class="hint">אי אפשר לבטל מחיקה.</div>
  <div class="err" id="d_err" role="alert"></div>
  <div class="btns"><button class="b-red" id="d_go">כן, למחוק</button><button class="b-no" data-close>ביטול</button></div>
</div></div></div>
<script>
const K = ${JSON.stringify(k)};
function go(t) {
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === t));
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.go === t));
  cur = t;
  try { sessionStorage.setItem('panelTab', t); } catch (e) {}
}
document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-go]'); if (b) go(b.dataset.go); });
let cur = 'ka';
// אחרי כל סימון: מעדכנים את המספרים למעלה, בלשוניות ובכותרות - בלי לרענן את הדף
async function refreshCounts() {
  try {
    const r = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    for (const sel of ['.stats', '.tabs']) {
      const a = document.querySelector(sel), b = doc.querySelector(sel);
      if (a && b) a.innerHTML = b.innerHTML;
    }
    document.querySelectorAll('.pane').forEach((p) => {
      const np = doc.getElementById(p.id); if (!np) return;
      const mine = p.querySelectorAll('h2 small'), fresh = np.querySelectorAll('h2 small');
      mine.forEach((el, i) => { if (fresh[i]) el.innerHTML = fresh[i].innerHTML; });
    });
    go(cur);
  } catch (e) {}
}
let start = 'ka'; try { start = sessionStorage.getItem('panelTab') || 'ka'; } catch (e) {}
go(start);
document.getElementById('q').oninput = function () {
  const v = this.value.trim().toLowerCase(); const d = v.replace(/\\D/g, '');
  document.querySelectorAll('.row').forEach((r) => {
    const s = r.dataset.s || '';
    r.style.display = !v || s.includes(v) || (d.length > 2 && s.includes(d)) ? '' : 'none';
  });
};
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('.mk'); if (!b) return;
  const row = b.closest('.row'); const done = !row.classList.contains('done');
  b.disabled = true;
  try {
    const r = await fetch('/api/panel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ action: 'mark', k: K, id: row.dataset.id, done }) });
    const d = await r.json();
    if (!d.ok) throw 0;
    row.classList.toggle('done', done);
    b.textContent = done ? '✓ ' + b.dataset.done : b.dataset.label;
    b.title = done ? 'לחיצה מבטלת את הסימון' : '';
    const w = row.querySelector('.when'); w.textContent = done ? (w.dataset.p || '') + (d.atIsrael || '') : '';
    refreshCounts();
  } catch (e) { alert('לא נשמר. ייתכן שצריך להיכנס מחדש - נסי לרענן את הדף.'); }
  b.disabled = false;
});
// ---------- הוספה ומחיקה ----------
const $ = (id) => document.getElementById(id);
const post = (o) => fetch('/api/panel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ k: K, ...o }) }).then((r) => r.json());
const CITY = { ka: 'קרית אתא', rech: 'רכסים' };
document.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => b.closest('.modal').classList.remove('on'));
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('on'); }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.modal.on').forEach((m) => m.classList.remove('on')); });
let addCourse = 'ka', force = false, fromCb = '';
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('.toreg'); if (!t) return;
  addCourse = t.dataset.course; force = false; fromCb = t.dataset.cb;
  $('addF').reset(); $('a_full').hidden = true; $('a_err').textContent = ''; $('a_go').textContent = 'רישום לקורס';
  $('addT').textContent = 'רישום מפנייה - ' + CITY[addCourse];
  $('a_resW').style.display = addCourse === 'ka' ? '' : 'none';
  $('a_name').value = t.dataset.name || ''; $('a_phone').value = t.dataset.phone || '';
  $('addM').classList.add('on'); setTimeout(() => $('a_email').focus(), 50);
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('.addbtn'); if (!b) return;
  addCourse = b.dataset.add; force = false; fromCb = '';
  $('addF').reset(); $('a_full').hidden = true; $('a_err').textContent = ''; $('a_go').textContent = 'הוספה';
  $('addT').textContent = 'הוספת נרשמת - ' + CITY[addCourse];
  $('a_resW').style.display = addCourse === 'ka' ? '' : 'none';
  $('addM').classList.add('on'); setTimeout(() => $('a_name').focus(), 50);
});
$('addF').onsubmit = async (ev) => {
  ev.preventDefault();
  const go = $('a_go'); go.disabled = true; $('a_err').textContent = '';
  try {
    const d = await post({ action: 'add', course: addCourse, force,
      name: $('a_name').value, phone: $('a_phone').value, email: $('a_email').value, notes: $('a_notes').value,
      target: document.querySelector('input[name=a_t]:checked').value, resident: $('a_res').checked, sendMail: $('a_send').checked, cbId: fromCb });
    if (d.ok) { $('addM').classList.remove('on'); location.reload(); return; }
    if (d.code === 'FULL') {
      force = true; $('a_full').hidden = false;
      $('a_full').innerHTML = '<b>הקורס מלא</b> (' + d.count + ' מתוך ' + d.max + '). להוסיף אותה בכל זאת, מעבר למכסה?';
      go.textContent = 'כן, להוסיף מעבר למכסה';
    } else $('a_err').textContent = d.message || 'משהו השתבש. נסי שוב.';
  } catch (e) { $('a_err').textContent = 'משהו השתבש. נסי שוב.'; }
  go.disabled = false;
};
let delRow = null;
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('.del'); if (!b) return;
  delRow = b.closest('.row'); const reg = delRow.dataset.kind === 'reg';
  $('d_q').innerHTML = 'למחוק את <b></b> ' + (reg ? 'מהקורס' : 'מרשימת ההמתנה') + ' ב' + CITY[delRow.dataset.course] + '?';
  $('d_q').querySelector('b').textContent = delRow.dataset.name;
  $('d_info').textContent = reg
    ? 'המקום שלה יתפנה. אם יש רשימת המתנה, המקום יישמר לממתינה הראשונה ופרטיה יישלחו אלייך במייל, כמו בביטול רגיל.'
    : 'היא תוסר מרשימת ההמתנה. אם פרטיה נשלחו אלייך לגבי מקום פנוי, המקום יעבור לממתינה הבאה.';
  const hasMail = !!delRow.dataset.mail;
  $('d_sendW').style.display = hasMail ? '' : 'none'; $('d_send').checked = true;
  $('d_err').textContent = '';
  $('delM').classList.add('on');
});
$('d_go').onclick = async function () {
  this.disabled = true; $('d_err').textContent = '';
  try {
    const d = await post({ action: 'delete', course: delRow.dataset.course, key: delRow.dataset.key, sendMail: $('d_send').checked });
    if (d.ok) { location.reload(); return; }
    $('d_err').textContent = d.message || 'לא נמחק. נסי לרענן את הדף.';
  } catch (e) { $('d_err').textContent = 'משהו השתבש. נסי שוב.'; }
  this.disabled = false;
};
// ---------- עריכה ----------
let edRow = null;
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('.ed'); if (!b) return;
  edRow = b.closest('.row'); const r = JSON.parse(edRow.dataset.rec || '{}');
  $('e_name').value = r.name || ''; $('e_phone').value = r.phone || ''; $('e_email').value = r.email || '';
  $('e_notes').value = r.notes || ''; $('e_admin').value = r.adminNote || ''; $('e_res').checked = !!r.resident;
  $('e_resW').style.display = edRow.dataset.course === 'ka' ? '' : 'none'; $('e_err').textContent = '';
  $('edM').classList.add('on'); setTimeout(() => $('e_admin').focus(), 50);
});
$('edF').onsubmit = async (ev) => {
  ev.preventDefault(); const go = $('e_go'); go.disabled = true; $('e_err').textContent = '';
  try {
    const d = await post({ action: 'edit', course: edRow.dataset.course, kind: edRow.dataset.kind, key: edRow.dataset.key,
      name: $('e_name').value, phone: $('e_phone').value, email: $('e_email').value, notes: $('e_notes').value, adminNote: $('e_admin').value, resident: $('e_res').checked });
    if (d.ok) { location.reload(); return; }
    $('e_err').textContent = d.message || 'לא נשמר. נסי שוב.';
  } catch (e) { $('e_err').textContent = 'משהו השתבש. נסי שוב.'; }
  go.disabled = false;
};
// ---------- מחיקת פנייה (שיחה חוזרת / ייעוץ) ----------
let rmRow = null;
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('.rm'); if (!b) return;
  rmRow = b.closest('.row'); const cs = rmRow.dataset.id.startsWith('cs|');
  $('r_q').innerHTML = 'למחוק את ' + (cs ? 'בקשת הייעוץ' : 'הפנייה לשיחה חוזרת') + ' של <b></b> מהרשימה?';
  $('r_q').querySelector('b').textContent = rmRow.dataset.name;
  $('r_err').textContent = ''; $('rmM').classList.add('on');
});
$('r_go').onclick = async function () {
  this.disabled = true; $('r_err').textContent = '';
  try {
    const d = await post({ action: 'removeRequest', id: rmRow.dataset.id });
    if (d.ok) { location.reload(); return; }
    $('r_err').textContent = d.message || 'לא נמחק. נסי לרענן את הדף.';
  } catch (e) { $('r_err').textContent = 'משהו השתבש. נסי שוב.'; }
  this.disabled = false;
};
// ---------- תשלום ----------
let payRow = null;
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('.pay'); if (!b) return;
  payRow = b.closest('.row');
  $('p_q').innerHTML = 'האם <b></b> שילמה, ובאיזה אופן?'; $('p_q').querySelector('b').textContent = payRow.dataset.name;
  const cur = b.dataset.pay || '';
  document.querySelectorAll('input[name=p_m]').forEach((r) => { r.checked = r.value === cur; });
  $('p_err').textContent = ''; $('payM').classList.add('on');
});
$('p_go').onclick = async function () {
  this.disabled = true; $('p_err').textContent = '';
  try {
    const d = await post({ action: 'pay', course: payRow.dataset.course, key: payRow.dataset.key, method: (document.querySelector('input[name=p_m]:checked') || {}).value || '' });
    if (d.ok) { location.reload(); return; }
    $('p_err').textContent = d.message || 'לא נשמר. נסי לרענן את הדף.';
  } catch (e) { $('p_err').textContent = 'משהו השתבש. נסי שוב.'; }
  this.disabled = false;
};
// ---------- העברה מרשימת ההמתנה לקורס ----------
let upRow = null, upForce = false;
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('.up'); if (!b) return;
  upRow = b.closest('.row'); upForce = false;
  $('u_q').innerHTML = 'להעביר את <b></b> מרשימת ההמתנה לקורס ב' + CITY[upRow.dataset.course] + '?';
  $('u_q').querySelector('b').textContent = upRow.dataset.name;
  $('u_full').hidden = true; $('u_go').textContent = 'כן, להעביר לקורס'; $('u_err').textContent = '';
  $('u_sendW').style.display = upRow.dataset.mail ? '' : 'none'; $('u_send').checked = true;
  $('upM').classList.add('on');
});
$('u_go').onclick = async function () {
  this.disabled = true; $('u_err').textContent = '';
  try {
    const d = await post({ action: 'promote', course: upRow.dataset.course, key: upRow.dataset.key, force: upForce, sendMail: $('u_send').checked });
    if (d.ok) { location.reload(); return; }
    if (d.code === 'FULL') {
      upForce = true; $('u_full').hidden = false;
      $('u_full').innerHTML = '<b>הקורס מלא</b> (' + d.count + ' מתוך ' + d.max + '). להעביר אותה בכל זאת, מעבר למכסה?';
      this.textContent = 'כן, להעביר מעבר למכסה';
    } else $('u_err').textContent = d.message || 'לא הועברה. נסי לרענן את הדף.';
  } catch (e) { $('u_err').textContent = 'משהו השתבש. נסי שוב.'; }
  this.disabled = false;
};
// ---------- מייל לקבוצה ----------
let bcCourse = 'ka', bcReady = false;
const bcCount = () => {
  const to = document.querySelector('input[name=b_to]:checked').value;
  const rows = [...document.querySelectorAll('#' + bcCourse + ' .row')].filter((r) => to === 'both' || r.dataset.kind === to);
  const withMail = rows.filter((r) => r.dataset.mail).length;
  return { total: rows.length, withMail };
};
const showCount = () => {
  const c = bcCount(); bcReady = false; $('b_conf').hidden = true; $('b_go').textContent = 'המשך';
  $('b_cnt').textContent = c.withMail + ' יקבלו את המייל' + (c.total > c.withMail ? ' (' + (c.total - c.withMail) + ' בלי כתובת מייל לא יקבלו)' : '');
};
document.querySelectorAll('input[name=b_to]').forEach((r) => r.onchange = showCount);
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-bc]'); if (!b) return;
  bcCourse = b.dataset.bc; $('bcF').reset(); $('b_err').textContent = '';
  $('b_t').textContent = 'מייל לקבוצה - ' + CITY[bcCourse]; showCount();
  $('bcM').classList.add('on'); setTimeout(() => $('b_subj').focus(), 50);
});
$('b_subj').oninput = $('b_msg').oninput = () => { if (bcReady) showCount(); };
$('bcF').onsubmit = async (ev) => {
  ev.preventDefault(); $('b_err').textContent = '';
  const subj = $('b_subj').value.trim(), msg = $('b_msg').value.trim(), c = bcCount();
  if (subj.length < 2) { $('b_err').textContent = 'נא לכתוב נושא'; return; }
  if (msg.length < 2) { $('b_err').textContent = 'נא לכתוב את ההודעה'; return; }
  if (!c.withMail) { $('b_err').textContent = 'אין למי לשלוח: לאף אחת ברשימה הזו אין כתובת מייל.'; return; }
  if (!bcReady) {
    bcReady = true; $('b_conf').hidden = false;
    $('b_conf').innerHTML = 'לשלוח את ההודעה ל-<b>' + c.withMail + '</b> נשים? עותק יישלח גם אלייך.';
    $('b_go').textContent = 'כן, לשלוח'; return;
  }
  const go = $('b_go'); go.disabled = true; go.textContent = 'שולחת...';
  try {
    const d = await post({ action: 'broadcast', course: bcCourse, to: document.querySelector('input[name=b_to]:checked').value, subject: subj, message: msg });
    if (d.ok) {
      $('b_conf').innerHTML = '✓ נשלח ל-<b>' + d.sent + '</b> נשים' + (d.failed ? ' · ' + d.failed + ' לא נשלחו (פרטים במייל אלייך)' : '') + '.';
      go.hidden = true; return;
    }
    $('b_err').textContent = d.message || 'לא נשלח. נסי שוב.';
  } catch (e) { $('b_err').textContent = 'משהו השתבש. בדקי במייל שלך אם ההודעה יצאה לפני שתשלחי שוב.'; }
  go.disabled = false; go.textContent = 'כן, לשלוח';
};
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { const g = $('b_go'); g.hidden = false; g.disabled = false; }));
document.getElementById('out').onclick = async () => {
  await fetch('/api/panel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ action: 'logout', k: K }) });
  location.reload();
};
</script>`);
}

// ---------- הוספה ידנית ----------
async function manualAdd(b) {
  const c = courseOf(b.course);
  const name = clean(b.name, 80);
  const phone = normalizePhone(b.phone);
  const email = normalizeEmail(b.email || '');
  const notes = clean(b.notes, 500);
  if (name.length < 2) return { ok: false, message: 'נא למלא שם' };
  if (!isPhone(phone)) return { ok: false, message: 'מספר הטלפון אינו תקין' };
  if (email && !isEmail(email)) return { ok: false, message: 'כתובת המייל אינה תקינה (אפשר גם להשאיר ריק)' };
  const other = c.id === 'ka' ? COURSES.rech : COURSES.ka;
  const otherRec = (email && await getRecord(other, email)) || await findByPhone(other, phone);
  if (otherRec?.kind === 'registered') return { ok: false, message: `${otherRec.rec.name} כבר רשומה לקורס ב${other.city}. צריך למחוק אותה משם קודם.` };

  const key = email || `nomail:${phone}`;
  const token = newToken();
  const record = {
    name, phone: formatPhone(phone), email, notes, token, manual: true,
    ...(c.id === 'ka' && b.resident === true ? { resident: true } : {}),
    registeredAt: new Date().toISOString(),
    registeredAtIsrael: israelTime(),
  };
  const target = b.target === 'wait' ? 'wait' : 'reg';
  const { status, position } = await manualAddAtomic(c, key, record, phone, token, target, b.force === true);
  if (status === 'DUP') return { ok: false, message: 'כבר רשומה לקורס הזה (לפי הטלפון או המייל).' };
  if (status === 'DUP_WAIT') return { ok: false, message: 'כבר נמצאת ברשימת ההמתנה של הקורס הזה (לפי הטלפון או המייל).' };
  if (status === 'FULL') return { ok: false, code: 'FULL', count: position, max: c.maxSeats };
  if (email && b.sendMail === true) {
    if (status === 'OK') await sendRegisteredConfirmation(c, record);
    else await sendWaitlistConfirmation(c, record);
  }
  // נרשמה מתוך פנייה לשיחה חוזרת: הפנייה מסומנת כטופלה ונשארת ברשימה
  const cb = String(b.cbId || '');
  if (/^cb\|/.test(cb) && cb.length <= 200) {
    const v = { at: new Date().toISOString(), atIsrael: israelTime() };
    await redis('HSET', KEYS.handled, cb, JSON.stringify({ ...v, registered: true }));
    if (status === 'OK') await redis('HSET', KEYS.handled, rgId(c, record), JSON.stringify(v));
  }
  return { ok: true, status, position };
}

// ---------- מחיקה (כמו ביטול רגיל, כולל הטיפול במקום שהתפנה) ----------
async function adminDelete(b) {
  const c = courseOf(b.course);
  const key = String(b.key || '').slice(0, 200);
  const found = key && await getRecord(c, key);
  if (!found) return { ok: false, message: 'לא נמצאה. אולי כבר נמחקה - נסי לרענן את הדף.' };
  const { status, next } = await cancelAtomic(c, key, found.rec.token || '');
  if (status === 'NONE') return { ok: false, message: 'לא נמצאה. נסי לרענן את הדף.' };
  await afterCancel(c, found.rec, key, status, next, { byAdmin: true, notifyUser: b.sendMail === true });
  return { ok: true };
}

// ---------- מחיקת פנייה לשיחה חוזרת / בקשת ייעוץ ----------
async function removeRequest(b) {
  const id = String(b.id || '').slice(0, 200);
  const isCs = id.startsWith('cs|');
  if (!isCs && !id.startsWith('cb|')) return { ok: false };
  const key = isCs ? KEYS.consultations : KEYS.callbacks;
  const raws = await redis('LRANGE', key, 0, -1) || [];
  const raw = raws.find((x) => { try { const r = JSON.parse(x); return (isCs ? csId(r) : cbId(r)) === id; } catch { return false; } });
  if (!raw) return { ok: false, message: 'לא נמצאה. אולי כבר נמחקה - נסי לרענן את הדף.' };
  await redis('LREM', key, 1, raw);
  await redis('HDEL', KEYS.handled, id);
  return { ok: true };
}

// ---------- סימון תשלום (מזומן / צ'ק) ----------
const SET_IF_EXISTS = "if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]) return 1 end return 0";
async function setPaid(b) {
  const c = courseOf(b.course);
  const key = String(b.key || '').slice(0, 200);
  const found = key && await getRecord(c, key);
  if (!found || found.kind !== 'registered') return { ok: false, message: 'לא נמצאה ברשימת הנרשמות. נסי לרענן את הדף.' };
  const rec = { ...found.rec };
  if (PAY[b.method]) rec.paid = { method: b.method, at: new Date().toISOString(), atIsrael: israelTime() };
  else delete rec.paid;
  const ok = await redis('EVAL', SET_IF_EXISTS, 1, c.keys.registrations, key, JSON.stringify(rec));
  return Number(ok) ? { ok: true } : { ok: false, message: 'לא נשמר. נסי לרענן את הדף.' };
}

// ---------- עריכת פרטים והערות ----------
async function adminEdit(b) {
  const c = courseOf(b.course);
  const kind = b.kind === 'wait' ? 'wait' : 'reg';
  const oldKey = String(b.key || '').slice(0, 200);
  const found = oldKey && await getRecord(c, oldKey);
  if (!found || (found.kind === 'registered') !== (kind === 'reg')) return { ok: false, message: 'לא נמצאה. אולי השתנה משהו - נסי לרענן את הדף.' };
  const name = clean(b.name, 80);
  const phone = normalizePhone(b.phone);
  const email = normalizeEmail(b.email || '');
  if (name.length < 2) return { ok: false, message: 'נא למלא שם' };
  if (!isPhone(phone)) return { ok: false, message: 'מספר הטלפון אינו תקין' };
  if (email && !isEmail(email)) return { ok: false, message: 'כתובת המייל אינה תקינה (אפשר גם להשאיר ריק)' };
  const r = found.rec;
  if (kind === 'reg' && (digits(r.phone) !== phone || (r.email || '') !== email)) {
    const other = c.id === 'ka' ? COURSES.rech : COURSES.ka;
    const o = (email && await getRecord(other, email)) || await findByPhone(other, phone);
    if (o?.kind === 'registered') return { ok: false, message: `הטלפון או המייל האלה שייכים ל${o.rec.name}, שרשומה לקורס ב${other.city}.` };
  }
  const rec = { ...r, name, phone: formatPhone(phone), email, notes: clean(b.notes, 500), adminNote: String(b.adminNote ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000) };
  if (c.id === 'ka') { if (b.resident === true) rec.resident = true; else delete rec.resident; }
  if (!rec.adminNote) delete rec.adminNote;
  const newKey = email || `nomail:${phone}`;
  const { status, info } = await editAtomic(c, kind, oldKey, newKey, rec, phone);
  if (status === 'GONE') return { ok: false, message: 'לא נמצאה. נסי לרענן את הדף.' };
  if (status === 'DUP') return { ok: false, message: 'המייל הזה כבר שייך לנרשמת או לממתינה אחרת בקורס.' };
  if (status === 'DUP_PHONE') return { ok: false, message: `הטלפון הזה כבר שייך ל${info || 'מישהי אחרת'} בקורס הזה.` };
  if (newKey !== oldKey && kind === 'reg') {
    const oldId = rgId(c, { email: oldKey }), mark = await redis('HGET', KEYS.handled, oldId);
    if (mark) { await redis('HSET', KEYS.handled, rgId(c, { email: newKey }), mark); await redis('HDEL', KEYS.handled, oldId); }
  }
  return { ok: true };
}

// ---------- העברה מרשימת ההמתנה לקורס ----------
async function adminPromote(b) {
  const c = courseOf(b.course);
  const key = String(b.key || '').slice(0, 200);
  const found = key && await getRecord(c, key);
  if (!found || found.kind !== 'waitlist') return { ok: false, message: 'היא כבר לא ברשימת ההמתנה. נסי לרענן את הדף.' };
  const other = c.id === 'ka' ? COURSES.rech : COURSES.ka;
  const o = (found.rec.email && await getRecord(other, found.rec.email)) || await findByPhone(other, digits(found.rec.phone));
  if (o?.kind === 'registered') return { ok: false, message: `${found.rec.name} רשומה לקורס ב${other.city}. צריך למחוק אותה משם קודם.` };
  const { status, position } = await promoteAtomic(c, key, b.force === true);
  if (status === 'GONE') return { ok: false, message: 'היא כבר לא ברשימת ההמתנה. נסי לרענן את הדף.' };
  if (status === 'FULL') return { ok: false, code: 'FULL', count: position, max: c.maxSeats };
  if (found.rec.email && b.sendMail === true) await sendRegisteredConfirmation(c, found.rec, { fromWaitlist: true });
  return { ok: true, position };
}

// ---------- מייל לכל הקבוצה ----------
const paras = (t) => String(t).split(/\n\s*\n/).map((p) => esc(p.trim()).replace(/\n/g, '<br>')).filter(Boolean);
async function broadcast(b) {
  const c = courseOf(b.course);
  const subject = clean(b.subject, 120);
  const message = String(b.message || '').replace(/\r/g, '').slice(0, 4000).trim();
  if (subject.length < 2 || message.length < 2) return { ok: false, message: 'נא למלא נושא והודעה' };
  if (await rateLimited('all', 10, 3600, 'panel-broadcast')) return { ok: false, message: 'נשלחו הרבה הודעות בשעה האחרונה. נסי שוב מאוחר יותר.' };
  const to = ['reg', 'wait', 'both'].includes(b.to) ? b.to : 'reg';
  const list = [
    ...(to !== 'wait' ? await hashRecords(c.keys.registrations) : []),
    ...(to !== 'reg' ? await hashRecords(c.keys.waitlist) : []),
  ];
  const targets = list.filter((r) => r.email);
  if (!targets.length) return { ok: false, message: 'אין למי לשלוח: לאף אחת ברשימה אין כתובת מייל.' };
  const body = paras(message);
  const sent = [], failed = [];
  for (const r of targets) {
    const ok = await sendSafely({
      to: r.email,
      replyTo: config.contactEmail,
      subject,
      html: fancyLayout({ preheader: subject, kicker: c.title, title: subject, greeting: `שלום ${r.name},`, paragraphs: body }),
    });
    (ok ? sent : failed).push(r);
  }
  const who = { reg: 'הנרשמות', wait: 'הממתינות', both: 'הנרשמות והממתינות' }[to];
  await sendSafely({
    to: config.adminEmail,
    subject: `[${c.city}] עותק: ${subject}`,
    html: layout(`נשלחה הודעה ל${who} - ${c.city}`, `
      <p>שלום וברכה,</p>
      <p>ההודעה הזו נשלחה מלוח הניהול ל-<b>${sent.length}</b> נשים (${esc(who)} ב${esc(c.city)}), ${esc(israelTime())}.</p>
      <div style="background:#f5eedb;border-radius:14px;padding:14px 18px;margin:12px 0;"><b>${esc(subject)}</b><br><br>${body.join('<br><br>')}</div>
      <p><b>נשלח אל:</b> ${sent.map((r) => esc(r.name)).join(', ') || '-'}</p>
      ${failed.length ? `<p style="color:#a33;"><b>לא נשלח אל:</b> ${failed.map((r) => esc(`${r.name} (${r.email})`)).join(', ')}</p>` : ''}
      ${list.length > targets.length ? `<p style="color:#5b6d72;">בלי כתובת מייל (לא קיבלו): ${list.filter((r) => !r.email).map((r) => esc(`${r.name} ${r.phone}`)).join(', ')}</p>` : ''}`),
  });
  return { ok: true, sent: sent.length, failed: failed.length };
}

// ---------- הורדה לאקסל ----------
async function exportXlsx(c) {
  const [reg, wait, handled, offeredArr] = await Promise.all([
    hashRecords(c.keys.registrations), hashRecords(c.keys.waitlist), handledMap(), redis('HKEYS', c.keys.offered),
  ]);
  const offered = new Set(offeredArr || []);
  const now = israelTime();
  const base = [{ h: '#', w: 5, style: 'center' }, { h: 'שם', w: 22 }, { h: 'טלפון', w: 15, style: 'center' }, { h: 'מייל', w: 28 }, { h: 'תאריך הרשמה', w: 17, style: 'center' }];
  const extra = c.id === 'ka' ? [{ h: 'תושבת קרית אתא', w: 12, style: 'center' }] : [];
  const regCols = [...base, { h: 'חזרנו אליה', w: 17, style: 'ok' }, { h: 'שולם?', w: 9, style: 'paid', list: ['כן', 'לא'] }, { h: 'אופן תשלום', w: 12, style: 'center', list: ['מזומן', 'צ׳ק'] }, { h: 'תאריך סימון התשלום', w: 17, style: 'center' }, ...extra, { h: 'המליצה על (חברה מביאה חברה)', w: 26 }, { h: 'הערה שלה', w: 28 }, { h: 'הערות שלי', w: 30 }, { h: 'אופן הרשמה', w: 13, style: 'center' }];
  const waitCols = [...base, { h: 'סטטוס', w: 22, style: 'gold' }, ...extra, { h: 'המליצה על (חברה מביאה חברה)', w: 26 }, { h: 'הערה שלה', w: 28 }, { h: 'הערות שלי', w: 30 }, { h: 'אופן הרשמה', w: 13, style: 'center' }];
  const common = (r, i) => [String(i + 1), r.name, r.phone, r.email || '', r.registeredAtIsrael || ''];
  const tail = (r) => [...(c.id === 'ka' ? [r.resident ? 'כן' : ''] : []), r.referred || '', r.notes || '', r.adminNote || '', r.manual ? 'ידנית' : 'באתר'];
  const called = reg.filter((r) => handled[rgId(c, r)]).length;
  return buildXlsx([
    { name: 'נרשמות', title: `${c.title} · נרשמות`, subtitle: `${reg.length} נרשמות מתוך ${c.maxSeats} · חזרנו ל-${called} · שילמו ${reg.filter((r) => r.paid).length} · הופק ב-${now}`,
      columns: regCols, rows: reg.map((r, i) => [...common(r, i), handled[rgId(c, r)]?.atIsrael || '', r.paid ? 'כן' : 'לא', r.paid ? PAY[r.paid.method] || '' : '', r.paid?.atIsrael || '', ...tail(r)]), empty: 'עוד אין נרשמות' },
    { name: 'רשימת המתנה', title: `${c.title} · רשימת המתנה`, subtitle: `${wait.length} ממתינות, לפי סדר ההצטרפות · הופק ב-${now}`,
      columns: waitCols, rows: wait.map((r, i) => [...common(r, i), offered.has(recKey(r)) ? 'פרטיה נשלחו אלייך' : '', ...tail(r)]), empty: 'אין ממתינות' },
  ]);
}

export default async function handler(req, res) {
  try {
    if (!enabled()) return notFound(res);
    const body = req.method === 'POST' ? readBody(req) : {};
    const k = keyFrom(req, body);
    if (!k || !same(k, config.panelKey)) return notFound(res);

    if (req.method === 'GET') {
      const exp = new URL(req.url, 'http://x').searchParams.get('export');
      if (exp) {
        if (!cookieOk(req)) return notFound(res);
        const c = courseOf(exp);
        const buf = await exportXlsx(c);
        const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
        const fname = `נרשמות-${c.city.replace(/\s+/g, '-')}-${date}.xlsx`;
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="course-${c.id}-${date}.xlsx"; filename*=UTF-8''${encodeURIComponent(fname)}`);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 200;
        return res.end(buf);
      }
      headers(res);
      res.statusCode = 200;
      return res.end(cookieOk(req) ? await dashboard(k) : loginPage(k));
    }
    if (req.method !== 'POST') return notFound(res);

    if (body.action === 'login') {
      if (await rateLimited(ipOf(req), 8, 900, 'panel-login') || await rateLimited('all', 40, 3600, 'panel-login')) return json(res, 429, { ok: false, code: 'RATE' });
      if (!same(String(body.password || ''), config.panelPassword)) return json(res, 401, { ok: false, code: 'BAD' });
      const exp = Date.now() + DAYS * 864e5;
      res.setHeader('Set-Cookie', `${COOKIE}=${exp}.${sign(exp)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`);
      return json(res, 200, { ok: true });
    }
    if (body.action === 'logout') {
      res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
      return json(res, 200, { ok: true });
    }
    if (!cookieOk(req)) return json(res, 401, { ok: false, code: 'LOGIN' });

    if (body.action === 'add') return json(res, 200, await manualAdd(body));
    if (body.action === 'delete') return json(res, 200, await adminDelete(body));
    if (body.action === 'removeRequest') return json(res, 200, await removeRequest(body));
    if (body.action === 'pay') return json(res, 200, await setPaid(body));
    if (body.action === 'edit') return json(res, 200, await adminEdit(body));
    if (body.action === 'promote') return json(res, 200, await adminPromote(body));
    if (body.action === 'broadcast') return json(res, 200, await broadcast(body));
    if (body.action === 'mark') {
      const id = String(body.id || '');
      if (!/^(cb|cs|rg)\|/.test(id) || id.length > 200) return json(res, 400, { ok: false });
      if (body.done) {
        const v = { at: new Date().toISOString(), atIsrael: israelTime() };
        await redis('HSET', KEYS.handled, id, JSON.stringify(v));
        return json(res, 200, { ok: true, atIsrael: v.atIsrael });
      }
      await redis('HDEL', KEYS.handled, id);
      return json(res, 200, { ok: true });
    }
    return json(res, 400, { ok: false });
  } catch (err) {
    console.error('panel error:', err?.message || err);
    return json(res, 500, { ok: false, code: 'SERVER' });
  }
}
