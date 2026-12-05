import { courseOf, isClosedFor } from './_lib/config.js';
import { redis } from './_lib/redis.js';

// מצב ההרשמה בלבד - בלי שמות ובלי מספרים מדויקים, כדי לשמור על דיסקרטיות
// open | last | full | closed. ?c=rech לרכסים. מקומות שמורים לממתינות נספרים כתפוסים
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const c = courseOf(new URL(req.url, 'http://x').searchParams.get('c'));
  if (isClosedFor(c)) return res.status(200).json({ state: 'closed' });
  try {
    const count = (Number(await redis('HLEN', c.keys.registrations)) || 0) + (Number(await redis('GET', c.keys.held)) || 0);
    let state = 'open';
    if (count >= c.maxSeats) state = 'full';
    else if (count >= c.lastSeatsFrom) state = 'last';
    return res.status(200).json({ state });
  } catch (err) {
    console.error('status error:', err?.message || err);
    return res.status(200).json({ state: 'open' });
  }
}
