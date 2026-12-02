export function clean(s, max = 100) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function normalizeEmail(s) {
  return clean(s, 120).toLowerCase();
}

export function isEmail(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

// מספר טלפון ישראלי: נייד או קווי, עם או בלי +972 ומקפים
export function normalizePhone(s) {
  let d = String(s ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+972')) d = '0' + d.slice(4);
  else if (d.startsWith('972')) d = '0' + d.slice(3);
  d = d.replace(/\D/g, '');
  return d;
}

export function isPhone(d) {
  return /^0(5\d{8}|7\d{8}|[23489]\d{7})$/.test(d);
}

export function formatPhone(d) {
  if (/^0[57]\d{8}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3)}`;
  if (/^0\d{8}$/.test(d)) return `${d.slice(0, 2)}-${d.slice(2)}`;
  return d;
}

// הגנת ספאם: שדה מלכודת שאנשים לא רואים, וזמן מילוי מינימלי
export function looksLikeBot(body) {
  if (clean(body?.website)) return true;
  const started = Number(body?.t);
  if (!Number.isFinite(started)) return true;
  const elapsed = Date.now() - started;
  return elapsed < 2500 || elapsed > 1000 * 60 * 60 * 24;
}

export function clientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  return (Array.isArray(xf) ? xf[0] : String(xf || '')).split(',')[0].trim() || req.socket?.remoteAddress || '';
}

export function israelTime(d = new Date()) {
  return d.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
}

export function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}
