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

// מעטפת עיצובית אחידה לכל המיילים (מימין לשמאל)
export function layout(title, bodyHtml) {
  return `<!doctype html><html dir="rtl" lang="he"><body style="margin:0;background:#f3efe4;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;direction:rtl;text-align:right;">
<tr><td style="background:#3f6670;color:#ffffff;padding:22px 26px;font-size:20px;font-weight:bold;">${esc(title)}</td></tr>
<tr><td style="padding:24px 26px;color:#26363b;font-size:16px;line-height:1.7;">${bodyHtml}</td></tr>
<tr><td style="padding:14px 26px;background:#f7f4ec;color:#6b7b80;font-size:13px;">חנה שרה מישקובסקי · יועצת ומנחת הורים מוסמכת</td></tr>
</table></td></tr></table></body></html>`;
}

export function detailsTable(rows) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:12px 0;">${rows
    .map(([k, v]) => `<tr><td style="padding:8px 10px;background:#f3efe4;border-bottom:2px solid #fff;width:110px;font-weight:bold;">${esc(k)}</td><td style="padding:8px 10px;border-bottom:1px solid #eee;">${esc(v)}</td></tr>`)
    .join('')}</table>`;
}

export async function sendMail({ to, subject, html, replyTo }) {
  if (!to) return;
  if (config.mailDryRun) {
    console.log(`[MAIL DRY RUN] to=${to} subject=${subject}`);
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
