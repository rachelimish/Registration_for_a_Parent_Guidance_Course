import { config } from './config.js';

// פקודה אחת ל-Redis דרך ה-REST API של Upstash (בלי ספריות חיצוניות)
export async function redis(...command) {
  if (!config.redisUrl || !config.redisToken) {
    throw new Error('Redis is not configured (KV_REST_API_URL / KV_REST_API_TOKEN)');
  }
  const res = await fetch(config.redisUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.redisToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command.map(String)),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(`Redis error: ${data.error || res.status}`);
  }
  return data.result;
}

// רישום אטומי: בודק כפילות, בודק מקום פנוי, ושומר - הכל בפעולה אחת,
// כך ששתי נרשמות שלוחצות באותה שנייה על המקום האחרון לא יעברו את המגבלה.
const REGISTER_SCRIPT = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then return 'DUP' end
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 1 then return 'DUP_WAIT' end
local n = redis.call('HLEN', KEYS[1])
if n < tonumber(ARGV[3]) then
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
  return 'OK:' .. (n + 1)
end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
return 'WAIT:' .. redis.call('HLEN', KEYS[2])
`;

export async function registerAtomic(regKey, waitKey, email, json, maxSeats) {
  const out = await redis('EVAL', REGISTER_SCRIPT, 2, regKey, waitKey, email, json, maxSeats);
  const [status, n] = String(out).split(':');
  return { status, position: n ? Number(n) : undefined };
}

// הגבלת קצב פשוטה לכל כתובת IP
export async function rateLimited(ip, limit = 8, windowSec = 3600) {
  if (!ip) return false;
  const key = `ratelimit:${ip}`;
  const count = await redis('INCR', key);
  if (Number(count) === 1) await redis('EXPIRE', key, windowSec);
  return Number(count) > limit;
}
