// רץ אוטומטית ב-Vercel בזמן הבנייה: מכניס את כתובת האתר המלאה לתגיות התצוגה המקדימה בוואטסאפ.
// אם משנים את כתובת האתר ב-Vercel, הפריסה הבאה תעדכן את התגיות לבד.
import fs from 'node:fs';

const file = new URL('../public/index.html', import.meta.url);
try {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
  const site = host ? `https://${host.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : '';
  const html = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, html.replaceAll('__SITE_URL__', site));
  console.log('site url for previews:', site || '(relative)');
} catch (err) {
  console.warn('site-url: skipped -', err.message); // לעולם לא מפיל את הבנייה
}
