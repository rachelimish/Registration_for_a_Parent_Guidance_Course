import { randomBytes } from 'node:crypto';
import { KEYS, COURSES, courseOf } from './config.js';
export { courseOf };
import { redis } from './redis.js';

// כל הפעולות על המקומות בקורס רצות כסקריפט אחד ב-Redis (אטומי),
// כך ששתי פעולות באותה שנייה לא יכולות "לחטוף" אותו מקום פעמיים.

const LUA_HELPERS = `
local function digits(s) return (string.gsub(s or '', '%D', '')) end
local function phoneOwner(key, ph)
  local vals = redis.call('HVALS', key)
  for _, v in ipairs(vals) do
    local ok, r = pcall(cjson.decode, v)
    if ok and digits(r.phone) == ph then return r.email or true end
  end
  return false
end
-- הממתינה הבאה לפי סדר ההרשמה, שעוד לא נשלחה אלייך
local function nextCand()
  local all = redis.call('HGETALL', KEYS[2])
  local best, bestT = nil, nil
  for i = 1, #all, 2 do
    local e = all[i]
    if redis.call('HEXISTS', KEYS[4], e) == 0 then
      local ok, r = pcall(cjson.decode, all[i + 1])
      local t = (ok and r.registeredAt) or ''
      if best == nil or t < bestT then best, bestT = e, t end
    end
  end
  return best
end
local function releaseHeld()
  local h = tonumber(redis.call('GET', KEYS[3]) or '0')
  if h > 0 then redis.call('DECR', KEYS[3]) end
end
`;

// KEYS: 1 registrations, 2 waitlist, 3 held, 4 offered, 5 tokens
const K = (c) => [c.keys.registrations, c.keys.waitlist, c.keys.held, c.keys.offered, KEYS.tokens];
// הקוד האישי מצביע על הקורס ועל המייל (בקרית אתא - מייל בלבד, כמו קודם)
export const tokenValue = (c, email) => (c.id === 'ka' ? email : `${c.id}|${email}`);

// ARGV: email, json, maxSeats, phoneDigits, token, tokenValue
const REGISTER = LUA_HELPERS + `
local email = ARGV[1]
if redis.call('HEXISTS', KEYS[1], email) == 1 then return 'DUP:' end
if redis.call('HEXISTS', KEYS[2], email) == 1 then return 'DUP_WAIT:' end
if phoneOwner(KEYS[1], ARGV[4]) then return 'DUP:' end
if phoneOwner(KEYS[2], ARGV[4]) then return 'DUP_WAIT:' end
redis.call('HSET', KEYS[5], ARGV[5], ARGV[6])
local n = redis.call('HLEN', KEYS[1])
local held = tonumber(redis.call('GET', KEYS[3]) or '0')
if n + held < tonumber(ARGV[3]) then
  redis.call('HSET', KEYS[1], email, ARGV[2])
  return 'OK:' .. (n + 1)
end
redis.call('HSET', KEYS[2], email, ARGV[2])
return 'WAIT:' .. redis.call('HLEN', KEYS[2])
`;

// ARGV: email, token, maxSeats
const CANCEL = LUA_HELPERS + `
local email = ARGV[1]
if redis.call('HEXISTS', KEYS[1], email) == 1 then
  redis.call('HDEL', KEYS[1], email)
  redis.call('HDEL', KEYS[5], ARGV[2])
  -- נוספו מעבר למכסה? אם הקורס עדיין מלא אחרי המחיקה - לא התפנה מקום
  local held0 = tonumber(redis.call('GET', KEYS[3]) or '0')
  if ARGV[3] and redis.call('HLEN', KEYS[1]) + held0 >= tonumber(ARGV[3]) then return 'REGFULL:' end
  local c = nextCand()
  if c then
    redis.call('INCR', KEYS[3])
    redis.call('HSET', KEYS[4], c, '1')
    return 'REG:' .. c
  end
  return 'REG:'
end
if redis.call('HEXISTS', KEYS[2], email) == 1 then
  redis.call('HDEL', KEYS[2], email)
  redis.call('HDEL', KEYS[5], ARGV[2])
  if redis.call('HEXISTS', KEYS[4], email) == 1 then
    redis.call('HDEL', KEYS[4], email)
    local c = nextCand()
    if c then redis.call('HSET', KEYS[4], c, '1'); return 'WAITOFF:' .. c end
    releaseHeld()
    return 'WAITOFF:'
  end
  return 'WAIT:'
end
return 'NONE:'
`;

// ARGV: action (approve|skip), email, maxSeats
const ADMIN = LUA_HELPERS + `
local email = ARGV[2]
if redis.call('HEXISTS', KEYS[2], email) == 0 then
  redis.call('HDEL', KEYS[4], email)
  if redis.call('HEXISTS', KEYS[1], email) == 1 then return 'ALREADY:' end
  return 'GONE:'
end
if ARGV[1] == 'approve' then
  local j = redis.call('HGET', KEYS[2], email)
  redis.call('HDEL', KEYS[2], email)
  redis.call('HDEL', KEYS[4], email)
  redis.call('HSET', KEYS[1], email, j)
  releaseHeld()
  return 'OK:' .. redis.call('HLEN', KEYS[1])
end
redis.call('HDEL', KEYS[2], email)
redis.call('HDEL', KEYS[4], email)
local c = nextCand()
if c then redis.call('HSET', KEYS[4], c, '1'); return 'NEXT:' .. c end
releaseHeld()
return 'OPEN:'
`;

const split = (out) => {
  const s = String(out);
  const i = s.indexOf(':');
  return [s.slice(0, i), s.slice(i + 1)];
};

export const newToken = () => randomBytes(24).toString('base64url');
export const digits = (s) => String(s ?? '').replace(/\D/g, '');

// הוספה ידנית מלוח הניהול. ARGV: key, json, maxSeats, phoneDigits, token, tokenValue, target (reg|wait), force (1|0)
const MANUAL_ADD = LUA_HELPERS + `
local key = ARGV[1]
if redis.call('HEXISTS', KEYS[1], key) == 1 or phoneOwner(KEYS[1], ARGV[4]) then return 'DUP:' end
if redis.call('HEXISTS', KEYS[2], key) == 1 or phoneOwner(KEYS[2], ARGV[4]) then return 'DUP_WAIT:' end
if ARGV[7] == 'wait' then
  redis.call('HSET', KEYS[5], ARGV[5], ARGV[6])
  redis.call('HSET', KEYS[2], key, ARGV[2])
  return 'WAIT:' .. redis.call('HLEN', KEYS[2])
end
local n = redis.call('HLEN', KEYS[1])
local held = tonumber(redis.call('GET', KEYS[3]) or '0')
if n + held >= tonumber(ARGV[3]) and ARGV[8] ~= '1' then return 'FULL:' .. n end
redis.call('HSET', KEYS[5], ARGV[5], ARGV[6])
redis.call('HSET', KEYS[1], key, ARGV[2])
return 'OK:' .. (n + 1)
`;

// עריכת פרטים מלוח הניהול (כולל שינוי מייל = שינוי מפתח). ARGV: kind, oldKey, newKey, json, phoneDigits, token, newTokenValue
const EDIT = LUA_HELPERS + `
local hk = KEYS[2]
if ARGV[1] == 'reg' then hk = KEYS[1] end
local old, new = ARGV[2], ARGV[3]
if redis.call('HEXISTS', hk, old) == 0 then return 'GONE:' end
if new ~= old and (redis.call('HEXISTS', KEYS[1], new) == 1 or redis.call('HEXISTS', KEYS[2], new) == 1) then return 'DUP:' end
for _, key in ipairs({KEYS[1], KEYS[2]}) do
  local all = redis.call('HGETALL', key)
  for i = 1, #all, 2 do
    if not (key == hk and all[i] == old) then
      local ok, r = pcall(cjson.decode, all[i + 1])
      if ok and digits(r.phone) == ARGV[5] then return 'DUP_PHONE:' .. (r.name or '') end
    end
  end
end
redis.call('HDEL', hk, old)
redis.call('HSET', hk, new, ARGV[4])
if ARGV[6] ~= '' then redis.call('HSET', KEYS[5], ARGV[6], ARGV[7]) end
if new ~= old and redis.call('HEXISTS', KEYS[4], old) == 1 then
  redis.call('HDEL', KEYS[4], old)
  redis.call('HSET', KEYS[4], new, '1')
end
return 'OK:'
`;

export async function editAtomic(c, kind, oldKey, newKey, record, phoneDigits) {
  const [status, info] = split(await redis('EVAL', EDIT, 5, ...K(c), kind, oldKey, newKey, JSON.stringify(record), phoneDigits, record.token || '', tokenValue(c, newKey)));
  return { status, info };
}

// העברה ידנית מרשימת ההמתנה לקורס. ARGV: key, maxSeats, force
const PROMOTE = LUA_HELPERS + `
local key = ARGV[1]
if redis.call('HEXISTS', KEYS[2], key) == 0 then return 'GONE:' end
local offered = redis.call('HEXISTS', KEYS[4], key) == 1
local n = redis.call('HLEN', KEYS[1])
local held = tonumber(redis.call('GET', KEYS[3]) or '0')
-- מי שהמקום כבר שמור לה (פרטיה נשלחו אלייך) - תמיד נכנסת למקום השמור
if not offered and n + held >= tonumber(ARGV[2]) and ARGV[3] ~= '1' then return 'FULL:' .. n end
local j = redis.call('HGET', KEYS[2], key)
redis.call('HDEL', KEYS[2], key)
redis.call('HSET', KEYS[1], key, j)
if offered then
  redis.call('HDEL', KEYS[4], key)
  releaseHeld()
end
return 'OK:' .. (n + 1)
`;

export async function promoteAtomic(c, key, force) {
  const [status, n] = split(await redis('EVAL', PROMOTE, 5, ...K(c), key, c.maxSeats, force ? '1' : '0'));
  return { status, position: n ? Number(n) : undefined };
}

export async function manualAddAtomic(c, key, record, phoneDigits, token, target, force) {
  const out = await redis('EVAL', MANUAL_ADD, 5, ...K(c), key, JSON.stringify(record), c.maxSeats, phoneDigits, token, tokenValue(c, key), target, force ? '1' : '0');
  const [status, n] = split(out);
  return { status, position: n ? Number(n) : undefined };
}

export async function registerAtomic(c, email, record, phoneDigits, token) {
  const out = await redis('EVAL', REGISTER, 5, ...K(c), email, JSON.stringify(record), c.maxSeats, phoneDigits, token, tokenValue(c, email));
  const [status, n] = split(out);
  return { status, position: n ? Number(n) : undefined };
}

export async function cancelAtomic(c, email, token) {
  const [status, next] = split(await redis('EVAL', CANCEL, 5, ...K(c), email, token, c.maxSeats));
  return { status, next: next || null };
}

export async function adminAtomic(c, action, email) {
  const [status, rest] = split(await redis('EVAL', ADMIN, 5, ...K(c), action, email, c.maxSeats));
  return { status, next: status === 'NEXT' ? rest : null, count: status === 'OK' ? Number(rest) : undefined };
}

export async function getRecord(c, email) {
  for (const [key, kind] of [[c.keys.registrations, 'registered'], [c.keys.waitlist, 'waitlist']]) {
    const j = await redis('HGET', key, email);
    if (j) { try { return { kind, rec: JSON.parse(j) }; } catch { /* ignore */ } }
  }
  return null;
}

export async function lookupToken(token) {
  if (!token || typeof token !== 'string' || token.length < 20 || token.length > 64) return null;
  const v = await redis('HGET', KEYS.tokens, token);
  if (!v) return null;
  const i = v.indexOf('|');
  return i > 0 && COURSES[v.slice(0, i)] ? { course: COURSES[v.slice(0, i)], email: v.slice(i + 1) } : { course: COURSES.ka, email: v };
}

export async function waitlistPosition(c, email) {
  const all = await redis('HGETALL', c.keys.waitlist) || [];
  const list = [];
  for (let i = 0; i < all.length; i += 2) {
    try { list.push([all[i], JSON.parse(all[i + 1]).registeredAt || '']); } catch { list.push([all[i], '']); }
  }
  list.sort((a, b) => (a[1] < b[1] ? -1 : 1));
  return list.findIndex(([e]) => e === email) + 1;
}

// מחפש לפי טלפון בנרשמות ובממתינות
export async function findByPhone(c, phoneDigits) {
  for (const [key, kind] of [[c.keys.registrations, 'registered'], [c.keys.waitlist, 'waitlist']]) {
    const vals = await redis('HVALS', key) || [];
    for (const v of vals) {
      try { const r = JSON.parse(v); if (digits(r.phone) === phoneDigits) return { kind, rec: r }; } catch { /* ignore */ }
    }
  }
  return null;
}

export async function listRecords(key) {
  const vals = await redis('LRANGE', key, 0, -1) || [];
  return vals.map((v) => { try { return JSON.parse(v); } catch { return null; } }).filter(Boolean);
}

export async function hashRecords(key) {
  const vals = await redis('HVALS', key) || [];
  return vals.map((v) => { try { return JSON.parse(v); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => ((a.registeredAt || '') < (b.registeredAt || '') ? -1 : 1));
}

// כפתורי פעולה חד-פעמיים במייל אלייך (אישור ממתינה / הבאה בתור)
export async function createAdminPair(c, email) {
  const approve = newToken(), skip = newToken();
  const ttl = 60 * 60 * 24 * 120;
  await redis('SET', KEYS.adminPrefix + approve, JSON.stringify({ action: 'approve', course: c.id, email, sibling: skip }), 'EX', ttl);
  await redis('SET', KEYS.adminPrefix + skip, JSON.stringify({ action: 'skip', course: c.id, email, sibling: approve }), 'EX', ttl);
  return { approve, skip };
}

export async function readAdminToken(t) {
  if (!t || typeof t !== 'string' || t.length < 20 || t.length > 64) return null;
  const j = await redis('GET', KEYS.adminPrefix + t);
  try { return j ? JSON.parse(j) : null; } catch { return null; }
}

export async function consumeAdminToken(t) {
  const j = await redis('GETDEL', KEYS.adminPrefix + t);
  if (!j) return null;
  const data = JSON.parse(j);
  if (data.sibling) await redis('DEL', KEYS.adminPrefix + data.sibling);
  return data;
}

export function maskPhone(p) {
  const d = digits(p);
  return d.length >= 7 ? `${d.slice(0, 3)}-•••-${d.slice(-4)}` : '•••';
}
export function maskEmail(e) {
  const [u, dom] = String(e || '').split('@');
  if (!dom) return '•••';
  return `${u.slice(0, 2)}•••@${dom}`;
}
export const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

// מזהים לסימוני "חזרנו אליה" / "טופל" בדף הניהול
export const cbId = (r) => `cb|${r.city || 'קרית אתא'}|${r.requestedAt}|${digits(r.phone)}`;
// המפתח של רשומה: המייל, ולמי שנוספה ידנית בלי מייל - לפי הטלפון
export const recKey = (r) => r.email || `nomail:${digits(r.phone)}`;
export const rgId = (c, r) => `rg|${c.id}|${recKey(r)}`;
export const csId = (r) => `cs|${r.requestedAt}|${digits(r.phone)}`;
export async function handledMap() {
  const arr = await redis('HGETALL', KEYS.handled) || [];
  const out = {};
  for (let i = 0; i < arr.length; i += 2) { try { out[arr[i]] = JSON.parse(arr[i + 1]); } catch { out[arr[i]] = {}; } }
  return out;
}
