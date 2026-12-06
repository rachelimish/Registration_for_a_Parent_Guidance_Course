import { config } from './config.js';

let transporter;

async function getTransporter() {
  if (transporter) return transporter;
  const nodemailer = (await import('nodemailer')).default;
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: config.gmailUser, pass: config.gmailAppPassword },
  });
  return transporter;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ---------- עיצוב המיילים: אותם צבעים כמו באתר ----------
const C = { teal900: '#20414a', teal700: '#3f6670', teal100: '#e3eeee', gold: '#e3a83a', goldDeep: '#b9811a', goldSoft: '#fbefd2', cream: '#f5eedb', paper: '#fffdf8', ink: '#22363b', muted: '#5b6d72' };
const FONT = "'Assistant','Segoe UI',Arial,Helvetica,sans-serif";

function signature() {
  if (!config.siteUrl) return '';
  return `<tr><td style="padding:18px 0 0;"><a href="${config.siteUrl}" target="_blank"><img src="${config.siteUrl}/assets/email-signature.gif" width="600" alt="חנה שרה מישקובסקי - יועצת ומנחת הורים מוסמכת - להוביל בנחת, זה בטבע שלך! - ${esc(config.contactEmail)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:16px;"></a></td></tr>`;
}

function shell(inner, { preheader = '', footer = '', sig = true } = {}) {
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:${C.cream};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cream};"><tr><td align="center" style="padding:26px 12px 34px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;direction:rtl;text-align:right;font-family:${FONT};color:${C.ink};">
${inner}
${sig ? signature() : ''}
<tr><td style="padding:18px 20px 0;text-align:center;font-size:13px;line-height:1.6;color:${C.muted};font-family:${FONT};">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

// מייל מעוצב לנרשמות ולפונות (באנר, כותרת, כרטיס פרטים, "מה הלאה")
export function fancyLayout({ preheader, kicker, title, greeting, paragraphs = [], facts = [], factsTitle = 'פרטי הקורס', next, button, buttonNote }) {
  const banner = config.siteUrl
    ? `<tr><td style="border-radius:20px 20px 0 0;overflow:hidden;"><a href="${config.siteUrl}" target="_blank"><img src="${config.siteUrl}/og-image.jpg" width="600" alt="קורס הנחיית הורים - להוביל בנחת, זה בטבע שלך!" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:20px 20px 0 0;"></a></td></tr>`
    : `<tr><td style="background:${C.teal900};border-radius:20px 20px 0 0;padding:28px 30px;color:#fff;font-size:24px;font-weight:bold;">קורס הנחיית הורים</td></tr>`;
  const factRows = facts.map(([k, v]) => `<tr>
      <td width="34" valign="top" style="padding:9px 0;"><div style="width:26px;height:26px;border-radius:13px;background:${C.goldSoft};color:${C.goldDeep};font-size:15px;line-height:26px;text-align:center;font-weight:bold;">&#10003;</div></td>
      <td style="padding:9px 0;font-size:16px;line-height:1.5;color:${C.ink};"><b style="color:${C.teal900};">${esc(k)}</b><br><span style="color:${C.muted};">${esc(v)}</span></td></tr>`).join('');
  const inner = `${banner}
<tr><td style="height:5px;background:${C.gold};line-height:5px;font-size:0;">&nbsp;</td></tr>
<tr><td style="background:${C.paper};padding:34px 34px 10px;">
  <div style="font-size:14px;font-weight:bold;color:${C.goldDeep};letter-spacing:.5px;">${esc(kicker)}</div>
  <h1 style="margin:6px 0 18px;font-size:30px;line-height:1.2;color:${C.teal900};font-family:${FONT};">${esc(title)}</h1>
  <p style="margin:0 0 12px;font-size:17px;line-height:1.7;">${esc(greeting)}</p>
  ${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:17px;line-height:1.7;">${p}</p>`).join('')}
</td></tr>
${facts.length ? `<tr><td style="background:${C.paper};padding:6px 34px 8px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cream};border-radius:16px;"><tr><td style="padding:16px 20px 12px;">
    <div style="font-size:15px;font-weight:bold;color:${C.goldDeep};margin-bottom:4px;">${esc(factsTitle)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${factRows}</table>
  </td></tr></table></td></tr>` : ''}
${next ? `<tr><td style="background:${C.paper};padding:14px 34px 8px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.teal900};border-radius:16px;"><tr><td style="padding:18px 22px;color:#ffffff;font-size:16px;line-height:1.65;">
    <b style="color:#f3c98d;font-size:17px;">מה הלאה?</b><br>${next}
  </td></tr></table></td></tr>` : ''}
${button && config.siteUrl ? `<tr><td align="center" style="background:${C.paper};padding:18px 34px 4px;">
  <a href="${config.siteUrl}${button.path || ''}" target="_blank" style="display:inline-block;background:${C.gold};color:#2d2004;text-decoration:none;font-weight:bold;font-size:16px;padding:13px 30px;border-radius:999px;">${esc(button.text)}</a>${buttonNote ? `<div style="margin-top:10px;font-size:14px;line-height:1.6;color:${C.muted};">${buttonNote}</div>` : ''}</td></tr>` : ''}
<tr><td style="background:${C.paper};padding:22px 34px 30px;border-radius:0 0 20px 20px;font-size:17px;line-height:1.6;">בברכה,<br><b style="color:${C.teal900};">חנה שרה מישקובסקי</b><br><span style="color:${C.muted};font-size:15px;">יועצת ומנחת הורים מוסמכת</span></td></tr>`;
  return shell(inner, {
    sig: false,
    preheader,
    footer: `זהו מייל אוטומטי, ואין להשיב עליו.<br>לשאלות אפשר לכתוב אל <a href="mailto:${esc(config.contactEmail)}" style="color:${C.teal700};font-weight:bold;">${esc(config.contactEmail)}</a>`,
  });
}

// מייל פנימי אלייך (הודעה על נרשמת / בקשה)
// קישור קבוע ללוח הניהול שלך - מופיע בכל מייל שנשלח אלייך (נכנסים עם סיסמה)
export function panelUrl() {
  return config.panelKey && config.panelPassword && config.siteUrl ? `${config.siteUrl}/panel/${encodeURIComponent(config.panelKey)}` : '';
}
function panelLink() {
  const u = panelUrl();
  if (!u) return '';
  return `<div style="margin-top:22px;padding-top:16px;border-top:1px solid #efe7d2;"><a href="${u}" target="_blank" style="display:inline-block;background:${C.teal900};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:10px 22px;border-radius:999px;">ללוח הניהול: כל הנרשמות והפניות ←</a></div>`;
}

export function layout(title, bodyHtml) {
  const inner = `<tr><td style="background:${C.teal900};border-radius:20px 20px 0 0;padding:24px 30px;color:#ffffff;font-size:22px;font-weight:bold;font-family:${FONT};">${esc(title)}</td></tr>
<tr><td style="height:5px;background:${C.gold};line-height:5px;font-size:0;">&nbsp;</td></tr>
<tr><td style="background:${C.paper};padding:26px 30px 30px;border-radius:0 0 20px 20px;font-size:16px;line-height:1.7;color:${C.ink};">${bodyHtml}${panelLink()}</td></tr>`;
  return shell(inner, { footer: 'הודעה אוטומטית מאתר ההרשמה לקורס הנחיית הורים' });
}

// כפתור למייל פנימי אלייך
export function actionButton(href, text, color = C.teal700) {
  return `<a href="${href}" target="_blank" style="display:inline-block;margin:6px 0 6px 10px;background:${color};color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 24px;border-radius:999px;">${esc(text)}</a>`;
}

export function detailsTable(rows) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:12px 0;">${rows
    .map(([k, v]) => `<tr><td style="padding:10px 12px;background:#f5eedb;border-bottom:2px solid #fffdf8;width:110px;font-weight:bold;color:#20414a;">${esc(k)}</td><td style="padding:10px 12px;border-bottom:1px solid #efe7d2;">${esc(v)}</td></tr>`)
    .join('')}</table>`;
}

// EmailJS הופך תווים מסוימים בשורת הנושא לקוד (למשל / הופך ל-&#x2F;). מחליפים אותם בתווים דומים שלא נפגעים.
const safeSubject = (s) => String(s ?? '')
  .replace(/\//g, ' מתוך ').replace(/'/g, '׳').replace(/"/g, '״').replace(/`/g, '׳')
  .replace(/&/g, 'ו').replace(/[<>=]/g, '').replace(/\s{2,}/g, ' ').trim();

export async function sendMail({ to, subject: rawSubject, html, replyTo }) {
  if (!to) return;
  const subject = safeSubject(rawSubject);
  if (config.mailDryRun) {
    console.log(`[MAIL DRY RUN] to=${to} subject=${subject}`);
    if (process.env.MAIL_DUMP_DIR) {
      const fs = await import('node:fs');
      const n = String(Date.now()) + Math.random().toString(36).slice(2, 6);
      fs.writeFileSync(`${process.env.MAIL_DUMP_DIR}/${n}.html`, `<!-- to=${to} | subject=${subject} -->\n${html}`);
    }
    return;
  }
  // שליחה דרך EmailJS: מחובר לג'ימייל בהתחברות רגילה, שולח גם לנרשמות וגם אלייך
  if (config.emailjs.serviceId && config.emailjs.templateId && config.emailjs.publicKey) {
    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: config.emailjs.serviceId,
        template_id: config.emailjs.templateId,
        user_id: config.emailjs.publicKey,
        ...(config.emailjs.privateKey ? { accessToken: config.emailjs.privateKey } : {}),
        template_params: { to_email: to, subject, html, reply_to: replyTo || '', from_name: config.senderName },
      }),
    });
    if (!res.ok) throw new Error(`EmailJS ${res.status}: ${await res.text().catch(() => '')}`);
    return;
  }
  // שליחה דרך Resend (בלי צורך באימות דו-שלבי של גוגל)
  if (config.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${config.senderName} <${config.resendFrom}>`,
        to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text().catch(() => '')}`);
    return;
  }
  // שליחה דרך ג'ימייל (סיסמה לאפליקציה)
  const t = await getTransporter();
  await t.sendMail({
    from: { name: config.senderName, address: config.gmailUser },
    to,
    subject,
    html,
    replyTo,
  });
}

// שליחה שלא מפילה את הבקשה אם המייל נכשל - הרישום כבר נשמר
export async function sendSafely(msg) {
  try {
    await sendMail(msg);
    return true;
  } catch (err) {
    console.error('Mail failed:', err?.message || err);
    return false;
  }
}
