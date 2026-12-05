// רץ אוטומטית ב-Vercel בזמן הבנייה: מכניס את כתובת האתר המלאה לתגיות התצוגה המקדימה בוואטסאפ.
// אם משנים את כתובת האתר ב-Vercel, הפריסה הבאה תעדכן את התגיות לבד.
import fs from 'node:fs';

const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
const site = host ? `https://${host.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : '';
for (const page of ['index.html', 'consult.html', 'rechasim.html']) {
  try {
    const file = new URL(`../public/${page}`, import.meta.url);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('__SITE_URL__', site));
    console.log(`${page}: site url for previews =`, site || '(relative)');
  } catch (err) {
    console.warn(`site-url: skipped ${page} -`, err.message); // לעולם לא מפיל את הבנייה
  }
}
