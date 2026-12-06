import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { config, KEYS, COURSES } from './_lib/config.js';
import { redis, rateLimited } from './_lib/redis.js';
import { esc } from './_lib/mail.js';
import { hashRecords, listRecords, digits, cbId, csId, rgId, handledMap } from './_lib/store.js';
import { israelTime, readBody } from './_lib/validate.js';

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
 .row .act{grid-row:1;grid-column:3}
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
<link rel="icon" href="/assets/favicon-32.png">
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

const tel = (p) => `<a class="ltr" href="tel:${esc(digits(p))}">${esc(p)}</a>`;
const mail = (m) => (m ? `<a class="ltr" href="mailto:${esc(m)}">${esc(m)}</a>` : '');
const tagCity = (city) => `<span class="tag ${city === 'רכסים' ? 't-rech' : 't-ka'}">${esc(city)}</span>`;
const hay = (...xs) => esc(xs.filter(Boolean).join(' ').toLowerCase());

function courseRows(list, { offered = {}, waiting = false, idOf, handled = {} } = {}) {
  if (!list.length) return `<div class="empty">${waiting ? 'אין ממתינות כרגע' : 'עוד אין נרשמות'}</div>`;
  const act = (r) => {
    if (!idOf) return '<div class="act"></div>';
    const h = handled[idOf(r)];
    return `<div class="act"><button class="mk" data-label="חזרנו אליה" data-done="טופל" title="${h ? 'לחיצה מבטלת את הסימון' : ''}">${h ? '✓ טופל' : 'חזרנו אליה'}</button><div class="when" data-p="חזרנו: ">${h ? `חזרנו: ${esc(h.atIsrael || '')}` : ''}</div></div>`;
  };
  return `<div class="list">${list.map((r, i) => `
  <div class="row${idOf && handled[idOf(r)] ? ' done' : ''}"${idOf ? ` data-id="${esc(idOf(r))}"` : ''} data-s="${hay(r.name, r.phone, digits(r.phone), r.email)}">
    <span class="n">${i + 1}</span>
    <div><div class="nm">${esc(r.name)}${waiting && offered[r.email] ? '<span class="tag t-gold">פרטיה נשלחו אלייך, ממתין להחלטה</span>' : ''}</div><div class="sub">${esc(r.registeredAtIsrael || '')}</div></div>
    <div class="c3">${tel(r.phone)}</div>
    <div class="c4">${mail(r.email)}</div>
    ${act(r)}
    ${r.notes ? `<div class="note">${esc(r.notes)}</div>` : ''}
  </div>`).join('')}</div>`;
}

function markable(list, idOf, handled, render, { label, whenPrefix, emptyText }) {
  if (!list.length) return `<div class="empty">${emptyText}</div>`;
  const open = list.filter((r) => !handled[idOf(r)]);
  const closed = list.filter((r) => handled[idOf(r)]);
  const one = (r) => {
    const id = idOf(r); const h = handled[id];
    return `<div class="row${h ? ' done' : ''}" data-id="${esc(id)}" data-s="${hay(r.name, r.phone, digits(r.phone), r.email)}">${render(r)}
      <div class="act"><button class="mk" data-label="${esc(label)}" data-done="טופל" title="${h ? 'לחיצה מבטלת את הסימון' : ''}">${h ? '✓ טופל' : esc(label)}</button>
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

  const coursePane = (X, id) => `<div class="pane" id="${id}">
    <h2>נרשמות <small>${X.reg.length} מתוך ${X.c.maxSeats}${X.held ? ` · ${X.held} מקומות שמורים לממתינות` : ''}${X.reg.length ? ` · ${X.regOpen} עוד לא חזרנו אליהן` : ''}</small></h2>
    ${courseRows(X.reg, { idOf: (r) => rgId(X.c, r), handled })}
    <h2>רשימת המתנה <small>${X.wait.length ? `${X.wait.length}, לפי סדר ההצטרפות` : ''}</small></h2>
    ${courseRows(X.wait, { offered: X.offered, waiting: true })}
  </div>`;

  const cbPane = `<div class="pane" id="cb"><h2>השאירו פרטים לשיחה חוזרת <small>${cbOpen} מחכות</small></h2>
    ${markable(cbs, cbId, handled, (r) => `
      <span class="n">☎</span>
      <div><div class="nm">${esc(r.name)}${tagCity(r.city || 'קרית אתא')}${byPhone[digits(r.phone)] ? `<span class="tag t-green">${esc(byPhone[digits(r.phone)])}</span>` : ''}</div><div class="sub">${esc(r.requestedAtIsrael || '')}</div></div>
      <div class="c3">${tel(r.phone)}</div><div class="c4"></div>`, { label: 'חזרנו אליה', whenPrefix: 'חזרנו: ', emptyText: 'עוד אין פניות' })}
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
<button class="tb" onclick="location.reload()">↻ רענון</button><button class="tb" id="out">יציאה</button></div></div><div class="bar"></div>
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
document.getElementById('out').onclick = async () => {
  await fetch('/api/panel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ action: 'logout', k: K }) });
  location.reload();
};
</script>`);
}

export default async function handler(req, res) {
  try {
    if (!enabled()) return notFound(res);
    const body = req.method === 'POST' ? readBody(req) : {};
    const k = keyFrom(req, body);
    if (!k || !same(k, config.panelKey)) return notFound(res);

    if (req.method === 'GET') {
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
