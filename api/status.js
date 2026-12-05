import { config, KEYS, isClosed } from './_lib/config.js';
import { redis } from './_lib/redis.js';

// מצב ההרשמה בלבד - בלי שמות ובלי מספרים מדויקים, כדי לשמור על דיסקרטיות
// open | last | full | closed
// מקומות שמורים לממתינות (אחרי ביטול) נספרים כתפוסים
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (isClosed()) return res.status(200).json({ state: 'closed' });
  try {
    const count = (Number(await redis('HLEN', KEYS.registrations)) || 0) + (Number(await redis('GET', KEYS.held)) || 0);
    let state = 'open';
    if (count >= config.maxSeats) state = 'full';
    else if (count >= config.lastSeatsFrom) state = 'last';
    return res.status(200).json({ state });
  } catch (err) {
    console.error('status error:', err?.message || err);
    return res.status(200).json({ state: 'open' });
  }
}
