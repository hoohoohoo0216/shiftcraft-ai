require('dotenv').config();

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { Store, PLAN_RANK, PLAN_LABELS } = require('./lib/store');
const { Mailer } = require('./lib/mailer');
const { buildOpenApiSpec } = require('./lib/openapi');
const {
  ISSUE_CATEGORIES,
  SEVERITY_LABEL,
  classifyIssue,
  answerCustomerQuestion,
  computeIssueAnalytics,
  generateImprovementReport,
} = require('./lib/issue-agent');

const app = express();
const PORT = Number(process.env.PORT || 8080);

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'shiftcraft2026';
const AGENT_API_KEY = process.env.AGENT_API_KEY || 'sc_agent_demo_key_change_me';
const INBOUND_WEBHOOK_SECRET = process.env.INBOUND_WEBHOOK_SECRET || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(24).toString('hex');

const store = new Store();
const mailer = new Mailer();

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Allow ShiftCraft AI client web app (shiftcraftai.com / localhost) to call public AI Support Bot endpoints
app.use('/api/public', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.CLIENT_ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Simple HMAC-signed stateless session token (works cleanly across Cloud Run instances if SESSION_SECRET is set)
function createSessionToken() {
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: Date.now() + 7 * 86400000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig !== expected) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.role === 'admin' && data.exp > Date.now();
  } catch {
    return false;
  }
}

function authMiddleware(req, res, next) {
  const apiKey = req.header('x-api-key');
  if (apiKey && apiKey === AGENT_API_KEY) {
    req.actor = {
      type: 'ai-agent',
      name: req.header('x-agent-name') || 'AI-Agent',
    };
    return next();
  }

  const authHeader = req.header('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (verifySessionToken(token)) {
      req.actor = { type: 'admin', name: 'Admin Console' };
      return next();
    }
  }

  return res.status(401).json({ error: '未授權：請先登入管理後台，或提供有效的 X-API-Key' });
}

// Public endpoints
app.get('/api/v1/health', (req, res) => {
  res.json({ ok: true, service: 'shiftcraft-admin-portal', ...store.getStatus() });
});

app.get('/api/v1/openapi.json', (req, res) => {
  const proto = req.header('x-forwarded-proto') || req.protocol;
  const baseUrl = `${proto}://${req.get('host')}`;
  res.json(buildOpenApiSpec(baseUrl));
});

app.post('/api/auth/login', (req, res) => {
  const { password } = req.body || {};
  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: '管理員密碼不正確' });
  }
  const token = createSessionToken();
  res.json({
    token,
    using_default_password: !process.env.ADMIN_PASSWORD,
    status: store.getStatus(),
  });
});

// ==================== CLIENT AI SUPPORT BOT (AUTO-ARCHIVED PER CUSTOMER) ====================
app.post('/api/public/chat', async (req, res) => {
  try {
    const body = req.body || {};
    const message = String(body.message || '').trim();
    if (!message) return res.status(400).json({ error: '請輸入問題內容' });

    const customerEmail = String(body.customer_email || 'guest@shiftcraftai.com').trim().toLowerCase();
    const account = customerEmail.includes('@') ? await store.getAccount(customerEmail) : null;
    const customerName = body.company_name || account?.company_name || customerEmail.split('@')[0];
    const brandId = body.brand_id || account?.brand_id || '';
    const threadId = body.thread_id || `thr-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const existingThread = body.thread_id ? await store.getEmailThread(body.thread_id) : { messages: [] };
    const subject =
      existingThread.messages[0]?.subject ||
      `[AI 客服] ${message.replace(/\s+/g, ' ').slice(0, 46)}`;

    const aiRes = await answerCustomerQuestion({
      question: message,
      history: existingThread.messages || [],
      account,
    });

    const threadStatus = aiRes.needs_human ? 'OPEN' : 'RESOLVED';
    const aiResolved = !aiRes.needs_human;

    // 1. Archive customer's question under their unified issue record
    await store.saveEmailMessage({
      thread_id: threadId,
      customer_email: customerEmail,
      customer_name: customerName,
      brand_id: brandId,
      channel: 'AI_CHAT',
      direction: 'INBOUND',
      category: 'SUPPORT',
      issue_category: aiRes.issue_category,
      severity: aiRes.severity,
      ai_resolved: aiResolved,
      subject,
      body_text: message,
      status: threadStatus,
      provider: 'AI_WIDGET',
      sent_by: 'customer',
    });

    // 2. Archive AI Support Bot's answer in the same thread
    await store.saveEmailMessage({
      thread_id: threadId,
      customer_email: customerEmail,
      customer_name: customerName,
      brand_id: brandId,
      channel: 'AI_CHAT',
      direction: 'OUTBOUND',
      category: 'SUPPORT',
      issue_category: aiRes.issue_category,
      severity: aiRes.severity,
      ai_resolved: aiResolved,
      subject,
      body_text: aiRes.reply,
      status: threadStatus,
      provider: 'AI_WIDGET',
      sent_by: aiRes.used_gemini ? 'ai-support-bot:gemini' : 'ai-support-bot',
    });

    await store.updateThreadStatus(threadId, threadStatus);

    await store.addAuditLog({
      actor_type: 'ai-agent',
      actor_name: 'AI-Support-Bot',
      action: 'ai_chat.archive',
      target: customerEmail,
      summary: `已歸檔「${customerName}」AI 客服提問（${ISSUE_CATEGORIES[aiRes.issue_category] || aiRes.issue_category}）`,
      payload: {
        thread_id: threadId,
        issue_category: aiRes.issue_category,
        severity: aiRes.severity,
        needs_human: aiRes.needs_human,
      },
    });

    res.status(201).json({
      thread_id: threadId,
      reply: aiRes.reply,
      issue_category: aiRes.issue_category,
      issue_category_label: ISSUE_CATEGORIES[aiRes.issue_category] || aiRes.issue_category,
      severity: aiRes.severity,
      needs_human: aiRes.needs_human,
      used_gemini: aiRes.used_gemini,
    });
  } catch (err) {
    console.error('[Public AI Chat]', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/public/chat/escalate', async (req, res) => {
  try {
    const { thread_id, customer_email, note } = req.body || {};
    if (!thread_id) return res.status(400).json({ error: 'Missing thread_id' });
    await store.updateThreadStatus(thread_id, 'OPEN');
    await store.addAuditLog({
      actor_type: 'webhook',
      actor_name: 'AI-Support-Bot',
      action: 'ai_chat.escalate',
      target: customer_email || thread_id,
      summary: `客戶於 AI 客服點選「轉接真人客服」${note ? `：${note}` : ''}`,
      payload: { thread_id },
    });
    res.json({ ok: true, thread_id, status: 'OPEN' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Inbound Email Webhook (Resend / Cloudflare Email Routing / Mailgun / Postmark)
app.post('/api/webhooks/inbound-email', async (req, res) => {
  try {
    if (INBOUND_WEBHOOK_SECRET) {
      const provided = req.header('x-webhook-secret') || req.query.secret || '';
      if (provided !== INBOUND_WEBHOOK_SECRET) {
        return res.status(401).json({ error: 'Invalid webhook secret' });
      }
    }

    const body = req.body || {};
    const rawFrom = body.from || body.sender || body.customer_email || '';
    const emailMatch = String(rawFrom).match(/<([^>]+)>/);
    const customerEmail = (emailMatch ? emailMatch[1] : String(rawFrom)).trim().toLowerCase();
    if (!customerEmail || !customerEmail.includes('@')) {
      return res.status(400).json({ error: 'Missing valid sender email (from / customer_email)' });
    }

    const subject = String(body.subject || '(無主旨)').trim();
    const text = String(body.text || body.body_text || body['stripped-text'] || '').trim();
    const account = await store.getAccount(customerEmail);
    const customerName = body.customer_name || account?.company_name || customerEmail.split('@')[0];
    const cls = classifyIssue(`${subject} ${text}`);

    // Match existing thread by thread_id or normalized subject + email
    let threadId = body.thread_id || '';
    if (!threadId) {
      const cleanSubj = subject.replace(/^(re|fwd|fw|回覆|轉寄)\s*[:：]\s*/gi, '').trim().toLowerCase();
      const threads = await store.listEmailThreads({ q: customerEmail });
      const matched = threads.find(
        (t) =>
          t.customer_email.toLowerCase() === customerEmail &&
          t.subject.replace(/^(re|fwd|fw|回覆|轉寄)\s*[:：]\s*/gi, '').trim().toLowerCase() === cleanSubj
      );
      if (matched) threadId = matched.thread_id;
    }

    const saved = await store.saveEmailMessage({
      thread_id: threadId || undefined,
      customer_email: customerEmail,
      customer_name: customerName,
      brand_id: account?.brand_id || '',
      channel: 'EMAIL',
      direction: 'INBOUND',
      category: 'SUPPORT',
      issue_category: cls.issue_category,
      severity: cls.severity,
      subject,
      body_text: text,
      status: 'OPEN',
      provider: body.provider || 'WEBHOOK',
      provider_message_id: body.message_id || '',
      sent_by: 'customer',
    });

    if (threadId) {
      await store.updateThreadStatus(threadId, 'OPEN');
    }

    await store.addAuditLog({
      actor_type: 'webhook',
      actor_name: 'Inbound Email',
      action: 'email.receive',
      target: customerEmail,
      summary: `收到客戶來信（${ISSUE_CATEGORIES[cls.issue_category] || cls.issue_category}）：${subject}`,
      payload: { thread_id: saved.thread_id, subject, issue_category: cls.issue_category },
    });

    res.status(201).json({ ok: true, message: saved });
  } catch (err) {
    console.error('[Webhook inbound-email]', err);
    res.status(500).json({ error: err.message });
  }
});

// Protected API v1 routes
app.use('/api/v1', authMiddleware);

app.get('/api/v1/status', (req, res) => {
  res.json({
    ...store.getStatus(),
    agent_api_key_hint: AGENT_API_KEY.slice(0, 8) + '••••••••' + AGENT_API_KEY.slice(-4),
    agent_api_key_full: req.actor.type === 'admin' ? AGENT_API_KEY : undefined,
    using_default_key: !process.env.AGENT_API_KEY,
    using_default_password: !process.env.ADMIN_PASSWORD,
    actor: req.actor,
  });
});

app.get('/api/v1/overview', async (req, res) => {
  try {
    const overview = await store.getOverview();
    res.json(overview);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/v1/accounts', async (req, res) => {
  try {
    const rows = await store.listAccounts({
      q: req.query.q || '',
      status: req.query.status || '',
      plan: req.query.plan || '',
    });
    res.json({ accounts: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/v1/accounts/:email', async (req, res) => {
  try {
    const email = decodeURIComponent(req.params.email);
    const account = await store.getAccount(email);
    if (!account) return res.status(404).json({ error: '找不到此客戶帳號' });
    const subscriptions = await store.listSubscriptionEvents({ email, limit: 20 });
    const threads = await store.listEmailThreads({ q: email });
    res.json({ account, subscriptions, threads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/accounts', async (req, res) => {
  try {
    const body = req.body || {};
    const { account, authCreated } = await store.createAccount(body);
    const actorTag = req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin';

    let subscriptionEvent = null;
    let autoEmails = { welcomeSent: false, guideSent: false, messages: [] };

    if (account.sub_status === 'ACTIVE') {
      if (body.send_auto_emails !== false) {
        autoEmails = await mailer.sendLifecycleEmails(store, {
          account,
          eventType: 'FIRST_SUBSCRIPTION',
          fromPlan: 'NEW',
          sentBy: actorTag,
        });
      }
      subscriptionEvent = await store.createSubscriptionEvent({
        email: account.email,
        company_name: account.company_name,
        event_type: 'FIRST_SUBSCRIPTION',
        from_plan: 'NEW',
        to_plan: account.plan_code,
        billing_cycle: account.billing_cycle,
        max_stores: account.max_stores,
        amount_twd: Number(body.amount_twd || 0),
        payment_ref: body.payment_ref || '',
        paid_until: account.paid_until,
        welcome_email_sent: autoEmails.welcomeSent,
        guide_email_sent: autoEmails.guideSent,
        actor: actorTag,
        note: body.note || '建立正式訂閱帳號',
      });
    } else {
      subscriptionEvent = await store.createSubscriptionEvent({
        email: account.email,
        company_name: account.company_name,
        event_type: 'TRIAL_STARTED',
        from_plan: '',
        to_plan: account.plan_code,
        billing_cycle: account.billing_cycle,
        max_stores: account.max_stores,
        amount_twd: 0,
        paid_until: null,
        welcome_email_sent: false,
        guide_email_sent: false,
        actor: actorTag,
        note: body.note || '建立試用帳號',
      });
    }

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'account.create',
      target: account.email,
      summary: `新增客戶帳號「${account.company_name}」（${account.plan_code} / ${account.sub_status}）${
        autoEmails.welcomeSent ? '，並已自動寄出歡迎信與使用說明信' : ''
      }`,
      payload: {
        plan_code: account.plan_code,
        sub_status: account.sub_status,
        max_stores: account.max_stores,
        welcome_sent: autoEmails.welcomeSent,
        guide_sent: autoEmails.guideSent,
      },
    });

    res.status(201).json({ account, authCreated, subscriptionEvent, autoEmails });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.patch('/api/v1/accounts/:email', async (req, res) => {
  try {
    const email = decodeURIComponent(req.params.email);
    const updated = await store.updateAccount(email, req.body || {});
    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'account.update',
      target: email,
      summary: `更新客戶「${updated.company_name}」帳號設定`,
      payload: req.body || {},
    });
    res.json({ account: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Record first subscription, plan upgrade, renewal, or downgrade (with automatic welcome + guide emails!)
app.post('/api/v1/accounts/:email/subscribe', async (req, res) => {
  try {
    const email = decodeURIComponent(req.params.email);
    const current = await store.getAccount(email);
    if (!current) return res.status(404).json({ error: '找不到此客戶帳號' });

    const body = req.body || {};
    const toPlan = String(body.plan_code || current.plan_code || 'PRO').toUpperCase();
    const billingCycle = String(body.billing_cycle || current.billing_cycle || 'MONTHLY').toUpperCase();
    const maxStores = body.max_stores !== undefined ? Math.max(1, Number(body.max_stores)) : current.max_stores;

    const now = Date.now();
    const defaultDays = billingCycle === 'YEARLY' ? 365 : 30;
    const paidUntil = body.paid_until || new Date(now + defaultDays * 86400000).toISOString();

    const prevStatus = current.sub_status;
    const prevPlan = current.plan_code;

    // Determine event type automatically unless explicitly forced
    let eventType = body.event_type;
    if (!eventType) {
      if (prevStatus !== 'ACTIVE') {
        eventType = 'FIRST_SUBSCRIPTION';
      } else if ((PLAN_RANK[toPlan] || 0) > (PLAN_RANK[prevPlan] || 0)) {
        eventType = 'PLAN_UPGRADE';
      } else if ((PLAN_RANK[toPlan] || 0) < (PLAN_RANK[prevPlan] || 0)) {
        eventType = 'PLAN_DOWNGRADE';
      } else {
        eventType = 'PLAN_RENEWAL';
      }
    }

    const updatedAccount = await store.updateAccount(email, {
      plan_code: toPlan,
      sub_status: 'ACTIVE',
      billing_cycle: billingCycle,
      max_stores: maxStores,
      paid_until: paidUntil,
      note: body.note ? `${body.note}` : current.note,
    });

    const actorTag = req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin';

    let autoEmails = { welcomeSent: false, guideSent: false, messages: [] };
    if (body.send_auto_emails !== false && (eventType === 'FIRST_SUBSCRIPTION' || eventType === 'PLAN_UPGRADE')) {
      autoEmails = await mailer.sendLifecycleEmails(store, {
        account: updatedAccount,
        eventType,
        fromPlan: prevStatus !== 'ACTIVE' ? 'TRIAL' : prevPlan,
        sentBy: actorTag,
      });
    }

    const subscriptionEvent = await store.createSubscriptionEvent({
      email: updatedAccount.email,
      company_name: updatedAccount.company_name,
      event_type: eventType,
      from_plan: prevStatus !== 'ACTIVE' ? 'TRIAL' : prevPlan,
      to_plan: toPlan,
      billing_cycle: billingCycle,
      max_stores: maxStores,
      amount_twd: Number(body.amount_twd || 0),
      payment_ref: body.payment_ref || '',
      paid_until: paidUntil,
      welcome_email_sent: autoEmails.welcomeSent,
      guide_email_sent: autoEmails.guideSent,
      actor: actorTag,
      note: body.note || '',
    });

    const actionLabel =
      eventType === 'FIRST_SUBSCRIPTION'
        ? '初次訂閱開通'
        : eventType === 'PLAN_UPGRADE'
        ? `方案升級 (${prevPlan} → ${toPlan})`
        : eventType === 'PLAN_RENEWAL'
        ? '方案續約'
        : '方案調整';

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: eventType === 'PLAN_UPGRADE' ? 'subscription.upgrade' : 'subscription.activate',
      target: email,
      summary: `${updatedAccount.company_name}：${actionLabel}（${PLAN_LABELS[toPlan] || toPlan}）${
        autoEmails.welcomeSent || autoEmails.guideSent ? '，已自動寄出歡迎信與使用說明信' : ''
      }`,
      payload: {
        event_type: eventType,
        from_plan: prevPlan,
        to_plan: toPlan,
        amount_twd: Number(body.amount_twd || 0),
        welcome_sent: autoEmails.welcomeSent,
        guide_sent: autoEmails.guideSent,
      },
    });

    res.json({ account: updatedAccount, subscriptionEvent, autoEmails });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/api/v1/subscriptions', async (req, res) => {
  try {
    const events = await store.listSubscriptionEvents({
      email: req.query.email || '',
      limit: Number(req.query.limit || 100),
    });
    res.json({ subscriptions: events });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/v1/emails/threads', async (req, res) => {
  try {
    const threads = await store.listEmailThreads({
      status: req.query.status || '',
      q: req.query.q || '',
      category: req.query.category || '',
      channel: req.query.channel || '',
      issue_category: req.query.issue_category || '',
      customer_email: req.query.customer_email || '',
    });
    res.json({ threads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/v1/emails/threads/:threadId', async (req, res) => {
  try {
    const data = await store.getEmailThread(req.params.threadId);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/v1/emails/threads/:threadId', async (req, res) => {
  try {
    const status = (req.body?.status || 'RESOLVED').toUpperCase();
    const result = await store.updateThreadStatus(req.params.threadId, status);
    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'email.status',
      target: req.params.threadId,
      summary: `更新客戶問題狀態為 ${status}`,
      payload: { status },
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/emails/send', async (req, res) => {
  try {
    const { to, subject, body_text, thread_id, mark_resolved } = req.body || {};
    if (!to || !subject || !body_text) {
      return res.status(400).json({ error: '請填寫收件人 (to)、主旨 (subject) 與信件內容 (body_text)' });
    }
    const account = await store.getAccount(to);
    const actorTag = req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin';
    const nextStatus = mark_resolved ? 'RESOLVED' : 'PENDING';

    const message = await mailer.sendAndRecord(store, {
      to,
      customerName: account?.company_name || to.split('@')[0],
      subject,
      bodyText: body_text,
      threadId: thread_id || undefined,
      category: 'SUPPORT',
      status: nextStatus,
      sentBy: actorTag,
    });

    if (thread_id) {
      await store.updateThreadStatus(thread_id, nextStatus);
    }

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'email.send',
      target: to,
      summary: `寄出客服回覆給 ${to}：${subject}`,
      payload: { thread_id: message.thread_id, subject, mark_resolved: Boolean(mark_resolved) },
    });

    res.status(201).json({ message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/emails/simulate-inbound', async (req, res) => {
  try {
    const { customer_email, subject, body_text } = req.body || {};
    const email = String(customer_email || '').trim().toLowerCase();
    if (!email || !subject || !body_text) {
      return res.status(400).json({ error: '請填寫客戶 Email、主旨與內容' });
    }
    const account = await store.getAccount(email);
    const cls = classifyIssue(`${subject} ${body_text}`);
    const saved = await store.saveEmailMessage({
      customer_email: email,
      customer_name: account?.company_name || email.split('@')[0],
      brand_id: account?.brand_id || '',
      channel: 'EMAIL',
      direction: 'INBOUND',
      category: 'SUPPORT',
      issue_category: cls.issue_category,
      severity: cls.severity,
      subject,
      body_text,
      status: 'OPEN',
      provider: 'MOCK',
      provider_message_id: `sim-in-${Date.now()}`,
      sent_by: 'customer',
    });

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'email.receive',
      target: email,
      summary: `模擬收到客戶來信（${ISSUE_CATEGORIES[cls.issue_category] || cls.issue_category}）：${subject}`,
      payload: { thread_id: saved.thread_id, issue_category: cls.issue_category },
    });

    res.status(201).json({ message: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ISSUE TRACKER AI AGENT & IMPROVEMENT REPORTS ====================
app.get('/api/v1/agent/issues/summary', async (req, res) => {
  try {
    const allMsgs = await store.listAllMessages({ limit: 1000 });
    const analytics = computeIssueAnalytics(allMsgs);
    res.json({
      ...analytics,
      categories_meta: ISSUE_CATEGORIES,
      severity_meta: SEVERITY_LABEL,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/v1/agent/reports', async (req, res) => {
  try {
    const reports = await store.listImprovementReports({ limit: Number(req.query.limit || 20) });
    res.json({ reports });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/agent/improvement-report', async (req, res) => {
  try {
    const periodLabel = String(req.body?.period_label || '全部期間');
    const allMsgs = await store.listAllMessages({ limit: 1000 });
    const generatedBy =
      req.actor.type === 'ai-agent'
        ? `ai-agent:${req.actor.name}`
        : 'Issue-Tracker-Agent';

    const draft = await generateImprovementReport(allMsgs, { periodLabel, generatedBy });
    const saved = await store.saveImprovementReport(draft);

    await store.addAuditLog({
      actor_type: 'ai-agent',
      actor_name: 'Issue-Tracker-Agent',
      action: 'report.generate',
      target: saved.id,
      summary: `已生成《${saved.title}》（分析 ${saved.total_issues} 筆客戶問題，含 ${saved.pain_points.length} 項系統改善建議）`,
      payload: { total_issues: saved.total_issues, unresolved_count: saved.unresolved_count },
    });

    res.status(201).json({ report: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/v1/templates', async (req, res) => {
  try {
    const templates = await store.listTemplates();
    res.json({ templates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/v1/templates/:key', async (req, res) => {
  try {
    const updated = await store.updateTemplate(req.params.key, req.body || {});
    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'template.update',
      target: req.params.key,
      summary: `更新自動寄信模板「${updated.name}」`,
      payload: { enabled: updated.enabled, subject: updated.subject },
    });
    res.json({ template: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/api/v1/audit-logs', async (req, res) => {
  try {
    const logs = await store.listAuditLogs({ limit: Number(req.query.limit || 60) });
    res.json({ logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve static frontend
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  const st = store.getStatus();
  console.log(`ShiftCraft AI Admin Portal listening on http://0.0.0.0:${PORT}`);
  console.log(`  Data Mode: ${st.mode.toUpperCase()} | Email Provider: ${st.email_provider}`);
});
