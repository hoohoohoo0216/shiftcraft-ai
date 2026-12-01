const nodemailer = require('nodemailer');
const { PLAN_LABELS } = require('./store');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textToHtml(text, subject) {
  const paragraphs = String(text || '')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.7;color:#1e293b;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-Hant">
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans TC',sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:#0f766e;padding:20px 24px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:0.08em;opacity:0.85;text-transform:uppercase;">ShiftCraft AI 班匠</div>
      <div style="font-size:18px;font-weight:600;margin-top:4px;">${escapeHtml(subject)}</div>
    </div>
    <div style="padding:24px;font-size:15px;">
      ${paragraphs}
    </div>
    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
      此信件由 班匠 ShiftCraft AI 雲端客戶管理系統寄出。如有疑問請直接回覆本信件。
    </div>
  </div>
</body>
</html>`;
}

function formatDateTW(iso) {
  if (!iso) return '尚未設定';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function renderTemplate(templateStr, vars) {
  return String(templateStr || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '';
  });
}

class Mailer {
  constructor() {
    this.provider = (process.env.EMAIL_PROVIDER || 'MOCK').toUpperCase();
    this.from = process.env.EMAIL_FROM || 'ShiftCraft AI 客服團隊 <support@shiftcraftai.com>';
    this.replyTo = process.env.EMAIL_REPLY_TO || 'support@shiftcraftai.com';
    this.loginUrl = process.env.SHIFTCRAFT_APP_URL || 'https://shiftcraftai.com';
    this._smtpTransport = null;
  }

  _getSmtpTransport() {
    if (this._smtpTransport) return this._smtpTransport;
    this._smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
    return this._smtpTransport;
  }

  async sendRaw({ to, subject, text, html }) {
    const finalHtml = html || textToHtml(text, subject);

    if (this.provider === 'RESEND' && process.env.RESEND_API_KEY) {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from,
          to: [to],
          reply_to: this.replyTo,
          subject,
          text,
          html: finalHtml,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(`Resend 發信失敗: ${data.message || resp.status}`);
      }
      return { provider: 'RESEND', messageId: data.id || '', html: finalHtml };
    }

    if (this.provider === 'SMTP' && process.env.SMTP_HOST) {
      const info = await this._getSmtpTransport().sendMail({
        from: this.from,
        to,
        replyTo: this.replyTo,
        subject,
        text,
        html: finalHtml,
      });
      return { provider: 'SMTP', messageId: info.messageId || '', html: finalHtml };
    }

    // Default MOCK simulation mode
    return {
      provider: 'MOCK',
      messageId: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      html: finalHtml,
    };
  }

  async sendAndRecord(store, { to, customerName = '', subject, bodyText, threadId, category = 'SUPPORT', status = 'SENT', sentBy = 'admin' }) {
    const result = await this.sendRaw({ to, subject, text: bodyText });
    const saved = await store.saveEmailMessage({
      thread_id: threadId,
      customer_email: to,
      customer_name: customerName,
      direction: 'OUTBOUND',
      category,
      subject,
      body_text: bodyText,
      body_html: result.html,
      status,
      provider: result.provider,
      provider_message_id: result.messageId,
      sent_by: sentBy,
    });
    return saved;
  }

  async sendLifecycleEmails(store, { account, eventType, fromPlan = '', sentBy = 'system' }) {
    const isFirstSub = eventType === 'FIRST_SUBSCRIPTION';
    const isUpgrade = eventType === 'PLAN_UPGRADE';
    if (!isFirstSub && !isUpgrade) {
      return { welcomeSent: false, guideSent: false, messages: [] };
    }

    const welcomeKey = isFirstSub ? 'welcome_first_sub' : 'welcome_upgrade';
    const guideKey = isFirstSub ? 'guide_first_sub' : 'guide_upgrade';

    const vars = {
      company_name: account.company_name || account.email,
      email: account.email,
      plan_name: PLAN_LABELS[account.plan_code] || account.plan_code,
      from_plan_name: PLAN_LABELS[fromPlan] || fromPlan || '試用方案',
      billing_cycle_label: account.billing_cycle === 'YEARLY' ? '年繳方案' : '月繳方案',
      max_stores: account.max_stores || 1,
      paid_until: formatDateTW(account.paid_until),
      login_url: this.loginUrl,
    };

    let welcomeSent = false;
    let guideSent = false;
    const messages = [];

    const welcomeTpl = await store.getTemplate(welcomeKey);
    if (welcomeTpl && welcomeTpl.enabled) {
      const subject = renderTemplate(welcomeTpl.subject, vars);
      const bodyText = renderTemplate(welcomeTpl.body_text, vars);
      const msg = await this.sendAndRecord(store, {
        to: account.email,
        customerName: account.company_name,
        subject,
        bodyText,
        category: isFirstSub ? 'WELCOME' : 'UPGRADE',
        status: 'RESOLVED',
        sentBy,
      });
      welcomeSent = true;
      messages.push(msg);
    }

    const guideTpl = await store.getTemplate(guideKey);
    if (guideTpl && guideTpl.enabled) {
      const subject = renderTemplate(guideTpl.subject, vars);
      const bodyText = renderTemplate(guideTpl.body_text, vars);
      const msg = await this.sendAndRecord(store, {
        to: account.email,
        customerName: account.company_name,
        subject,
        bodyText,
        category: 'USER_GUIDE',
        status: 'RESOLVED',
        sentBy,
      });
      guideSent = true;
      messages.push(msg);
    }

    return { welcomeSent, guideSent, messages };
  }
}

module.exports = { Mailer, renderTemplate, textToHtml };
