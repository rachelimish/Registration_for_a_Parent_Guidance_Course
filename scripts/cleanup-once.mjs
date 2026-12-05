// מחיקה חד-פעמית של רישומי בדיקה (רצה ב-Vercel בזמן הבנייה). מוגנת: רצה פעם אחת בלבד, ולעולם לא מפילה את הבנייה.
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TEST_EMAILS = ['r0548554002@gmail.com', 'm0548450042@gmail.com'];

async function redis(...cmd) {
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd.map(String)) });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

try {
  if (!url || !token) throw new Error('no redis env');
  // סימון שהניקוי כבר בוצע - כדי שלא ירוץ שוב בפריסות הבאות
  const first = await redis('SET', 'cleanup:test-data-2026-12-05', new Date().toISOString(), 'NX');
  if (first !== 'OK') {
    console.log('cleanup: already done, skipping');
  } else {
    const r = await redis('HDEL', 'course:registrations', ...TEST_EMAILS);
    const w = await redis('HDEL', 'course:waitlist', ...TEST_EMAILS);
    const c = await redis('DEL', 'course:consultations');
    console.log(`cleanup: removed ${r} registrations, ${w} waitlist, consultations key deleted: ${c}`);
  }
} catch (err) {
  console.warn('cleanup: skipped -', err.message);
}
