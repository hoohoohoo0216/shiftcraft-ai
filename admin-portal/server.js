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
const {
  REPLY_STYLE_LABELS,
  evaluateAiSmell,
  generateTaiwaneseThreadsReply,
  patrolThreads,
  publishThreadsReply,
  analyzeEngineeringTask,
  createGitHubIssueForTask,
  getIntegrationsStatus,
} = require('./lib/ops-agents');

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

async function maybeAutoHandoffToEngineer({
  threadId,
  customerEmail,
  customerName,
  subject,
  bodyText,
  issueCategory,
  severity,
  channel,
}) {
  try {
    const supportCfg = await store.getAgentConfig('support');
    if (!supportCfg || !supportCfg.enabled) return null;
    const p = supportCfg.persona_config || {};
    const shouldHandoff =
      (p.auto_handoff_bug && issueCategory === 'BUG') ||
      (p.auto_handoff_high_severity && severity === 'HIGH');
    if (!shouldHandoff) return null;

    // Avoid duplicate engineering task for the same support thread
    const existing = await store.listAgentTasks({ agent_key: 'engineer', limit: 60 });
    if (existing.some((t) => t.source_ref === threadId && !['COMPLETED', 'REJECTED'].includes(t.status))) {
      return null;
    }

    const task = await store.createAgentTask({
      agent_key: 'engineer',
      task_type: 'ENGINEERING_FIX',
      title: `排查客戶回報異常：${subject.replace(/^\[AI 客服\]\s*/, '').slice(0, 60)}`,
      description: `由客服 Agent 自動轉派（來源：${channel} / 客戶：${customerName} <${customerEmail}>）：\n${bodyText}`,
      priority: severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
      status: 'QUEUED',
      source_type: 'SUPPORT_THREAD',
      source_ref: threadId,
      handoff_from: 'support',
      input_payload: {
        thread_id: threadId,
        customer_email: customerEmail,
        company_name: customerName,
        issue_category: issueCategory,
        severity,
      },
      created_by: 'ai-agent:Support-Agent',
    });

    await store.addAuditLog({
      actor_type: 'ai-agent',
      actor_name: 'Support-Agent',
      action: 'agent.handoff',
      target: task.id,
      summary: `客服 Agent 偵測高優先系統異常，已自動轉派工程任務給工程師 Agent：${task.title}`,
      payload: { task_id: task.id, thread_id: threadId, from: 'support', to: 'engineer' },
    });
    return task;
  } catch (err) {
    console.warn('[Auto Handoff] Skipped:', err.message);
    return null;
  }
}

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

    const supportCfg = await store.getAgentConfig('support');
    const aiRes = await answerCustomerQuestion({
      question: message,
      history: existingThread.messages || [],
      account,
      agentConfig: supportCfg,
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

    const handedOffTask = await maybeAutoHandoffToEngineer({
      threadId,
      customerEmail,
      customerName,
      subject,
      bodyText: message,
      issueCategory: aiRes.issue_category,
      severity: aiRes.severity,
      channel: 'AI_CHAT',
    });

    res.status(201).json({
      thread_id: threadId,
      reply: aiRes.reply,
      issue_category: aiRes.issue_category,
      issue_category_label: ISSUE_CATEGORIES[aiRes.issue_category] || aiRes.issue_category,
      severity: aiRes.severity,
      needs_human: aiRes.needs_human,
      used_gemini: aiRes.used_gemini,
      engineer_task_id: handedOffTask?.id || null,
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

    const handedOffTask = await maybeAutoHandoffToEngineer({
      threadId: saved.thread_id,
      customerEmail,
      customerName,
      subject,
      bodyText: text,
      issueCategory: cls.issue_category,
      severity: cls.severity,
      channel: 'EMAIL',
    });

    res.status(201).json({ ok: true, message: saved, engineer_task_id: handedOffTask?.id || null });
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

// ==================== AI OPERATIONS TEAM (MARKETING / SUPPORT / ENGINEER AGENTS) ====================
app.get('/api/v1/agents', async (req, res) => {
  try {
    const [configs, tasks, leads, threads] = await Promise.all([
      store.listAgentConfigs(),
      store.listAgentTasks({ limit: 200 }),
      store.listMarketingLeads({ limit: 200 }),
      store.listEmailThreads({}),
    ]);

    const openTickets = threads.filter((t) => t.status === 'OPEN' || t.status === 'PENDING').length;

    const agents = configs.map((cfg) => {
      const myTasks = tasks.filter((t) => t.agent_key === cfg.agent_key);
      const metrics = {
        queued: myTasks.filter((t) => t.status === 'QUEUED').length,
        awaiting_approval: myTasks.filter((t) => t.status === 'AWAITING_APPROVAL').length,
        in_progress: myTasks.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'APPROVED').length,
        completed: myTasks.filter((t) => t.status === 'COMPLETED').length,
      };
      if (cfg.agent_key === 'marketing') {
        metrics.pending_leads = leads.filter((l) => l.status === 'PENDING_REVIEW').length;
        metrics.posted_leads = leads.filter((l) => l.status === 'POSTED' || l.status === 'REPLIED_BACK').length;
      }
      if (cfg.agent_key === 'support') {
        metrics.open_tickets = openTickets;
      }
      return { ...cfg, metrics };
    });

    res.json({
      agents,
      integrations: getIntegrationsStatus(),
      reply_styles: REPLY_STYLE_LABELS,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/v1/agents/:agentKey', async (req, res) => {
  try {
    const updated = await store.updateAgentConfig(req.params.agentKey, req.body || {});
    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'agent.config.update',
      target: updated.agent_key,
      summary: `更新「${updated.display_name}」設定（${updated.enabled ? '啟用' : '暫停'} / 模式：${updated.autonomy_mode}）`,
      payload: { enabled: updated.enabled, autonomy_mode: updated.autonomy_mode },
    });
    res.json({ agent: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/v1/agents/:agentKey/examples', async (req, res) => {
  try {
    const result = await store.addTrainingExample(req.params.agentKey, req.body || {});
    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'agent.training.add',
      target: req.params.agentKey,
      summary: `新增「${req.params.agentKey}」訓練範例（${result.example.type === 'GOOD' ? '正面示範' : 'NG 雷區'}）`,
      payload: { example_id: result.example.id, type: result.example.type },
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.delete('/api/v1/agents/:agentKey/examples/:exampleId', async (req, res) => {
  try {
    const updated = await store.deleteTrainingExample(req.params.agentKey, req.params.exampleId);
    res.json({ agent: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Marketing Agent: Live Taiwanese Tone Test Sandbox
app.post('/api/v1/agents/marketing/test-tone', async (req, res) => {
  try {
    const { post_text, author_handle, reply_style, custom_hint } = req.body || {};
    if (!String(post_text || '').trim()) {
      return res.status(400).json({ error: '請輸入要測試的 Threads 餐飲貼文內容' });
    }
    const marketingCfg = await store.getAgentConfig('marketing');
    const result = await generateTaiwaneseThreadsReply({
      postText: post_text,
      authorHandle: author_handle || '@test_restaurant_boss',
      replyStyle: reply_style,
      customHint: custom_hint || '',
      agentConfig: marketingCfg,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Marketing Agent: Threads Patrol & Leads Queue
app.get('/api/v1/agents/marketing/leads', async (req, res) => {
  try {
    const leads = await store.listMarketingLeads({
      status: req.query.status || '',
      q: req.query.q || '',
      limit: Number(req.query.limit || 100),
    });
    res.json({ leads, integrations: getIntegrationsStatus() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/agents/marketing/patrol', async (req, res) => {
  try {
    const marketingCfg = await store.getAgentConfig('marketing');
    const existingLeads = await store.listMarketingLeads({ limit: 300 });
    const existingIds = new Set(existingLeads.map((l) => l.external_post_id).filter(Boolean));

    const body = req.body || {};
    const keywords = Array.isArray(body.keywords)
      ? body.keywords
      : typeof body.keywords === 'string' && body.keywords.trim()
      ? body.keywords.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean)
      : undefined;
    const limit = Math.min(8, Math.max(1, Number(body.limit || 3)));

    const patrolRes = await patrolThreads({
      agentConfig: marketingCfg,
      keywords,
      limit,
      existingExternalIds: existingIds,
    });

    const savedLeads = [];
    for (const lead of patrolRes.leads) {
      const saved = await store.createMarketingLead(lead);
      savedLeads.push(saved);
    }

    const task = await store.createAgentTask({
      agent_key: 'marketing',
      task_type: 'THREADS_PATROL',
      title: `Threads 餐飲痛點海巡完成（發現 ${savedLeads.length} 篇貼文）`,
      description: `模式：${patrolRes.source_mode === 'THREADS_LIVE_API' ? 'Threads 即時 API' : '模擬海巡示範'} · 關鍵字：${patrolRes.keywords_used.slice(0, 6).join('、')}`,
      priority: 'MEDIUM',
      status: savedLeads.length ? 'AWAITING_APPROVAL' : 'COMPLETED',
      source_type: 'MANUAL',
      input_payload: { keywords: patrolRes.keywords_used, limit },
      output_payload: {
        source_mode: patrolRes.source_mode,
        discovered_count: savedLeads.length,
        lead_ids: savedLeads.map((l) => l.id),
        api_error: patrolRes.api_error,
      },
      created_by: req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin',
    });

    await store.addAuditLog({
      actor_type: 'ai-agent',
      actor_name: 'Marketing-Agent',
      action: 'marketing.threads.patrol',
      target: task.id,
      summary: `行銷 Agent 完成 Threads 海巡（${patrolRes.source_mode}），挖掘 ${savedLeads.length} 篇餐飲痛點貼文並產出台灣口吻草稿`,
      payload: { source_mode: patrolRes.source_mode, count: savedLeads.length },
    });

    res.status(201).json({
      source_mode: patrolRes.source_mode,
      api_error: patrolRes.api_error,
      leads: savedLeads,
      task,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Marketing Agent: Manual paste or external crawler ingest of a Threads post
app.post('/api/v1/agents/marketing/ingest', async (req, res) => {
  try {
    const body = req.body || {};
    const postText = String(body.post_text || '').trim();
    if (!postText) return res.status(400).json({ error: '請貼入 Threads 貼文內容' });

    const marketingCfg = await store.getAgentConfig('marketing');
    const analysis = await generateTaiwaneseThreadsReply({
      postText,
      authorHandle: body.author_handle || '@threads_owner',
      replyStyle: body.reply_style,
      customHint: body.custom_hint || '',
      agentConfig: marketingCfg,
    });

    const saved = await store.createMarketingLead({
      platform: 'THREADS',
      external_post_id: body.external_post_id || `th-manual-${Date.now().toString(36)}`,
      post_url: body.post_url || '',
      author_handle: body.author_handle || '@threads_owner',
      author_name: body.author_name || body.author_handle || 'Threads 餐飲貼文',
      post_text: postText,
      matched_keywords: analysis.matched_keywords,
      detected_pain_point: analysis.detected_pain_point,
      pain_summary: analysis.pain_summary,
      relevance_score: analysis.relevance_score,
      reply_style: analysis.reply_style,
      draft_reply: analysis.draft_reply,
      human_likeness_score: analysis.human_likeness_score,
      ai_smell_warnings: analysis.ai_smell_warnings,
      status: 'PENDING_REVIEW',
      notes: body.notes || '',
    });

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'marketing.threads.ingest',
      target: saved.id,
      summary: `匯入 Threads 貼文（${saved.author_handle}），偵測痛點「${saved.detected_pain_point}」並完成台灣口吻草稿`,
      payload: { lead_id: saved.id, pain_point: saved.detected_pain_point, human_score: saved.human_likeness_score },
    });

    res.status(201).json({ lead: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/agents/marketing/leads/:id/regenerate', async (req, res) => {
  try {
    const lead = await store.getMarketingLead(req.params.id);
    if (!lead) return res.status(404).json({ error: '找不到此 Threads 貼文紀錄' });

    const marketingCfg = await store.getAgentConfig('marketing');
    const analysis = await generateTaiwaneseThreadsReply({
      postText: lead.post_text,
      authorHandle: lead.author_handle,
      replyStyle: req.body?.reply_style || lead.reply_style,
      customHint: req.body?.custom_hint || '',
      agentConfig: marketingCfg,
    });

    const updated = await store.updateMarketingLead(lead.id, {
      reply_style: analysis.reply_style,
      draft_reply: analysis.draft_reply,
      human_likeness_score: analysis.human_likeness_score,
      ai_smell_warnings: analysis.ai_smell_warnings,
      detected_pain_point: analysis.detected_pain_point,
      pain_summary: analysis.pain_summary,
      relevance_score: analysis.relevance_score,
    });
    res.json({ lead: updated, used_gemini: analysis.used_gemini });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/v1/agents/marketing/leads/:id', async (req, res) => {
  try {
    const lead = await store.getMarketingLead(req.params.id);
    if (!lead) return res.status(404).json({ error: '找不到此 Threads 貼文紀錄' });

    const body = req.body || {};
    const patch = { ...body };

    if (body.draft_reply !== undefined) {
      const marketingCfg = await store.getAgentConfig('marketing');
      const smell = evaluateAiSmell(
        body.draft_reply,
        marketingCfg?.persona_config?.banned_ai_phrases
      );
      patch.human_likeness_score = smell.human_likeness_score;
      patch.ai_smell_warnings = smell.ai_smell_warnings;
    }

    const updated = await store.updateMarketingLead(lead.id, patch);

    // Optional: save老板的修改結果直接加入訓練範例，讓行銷 Agent 越學越像真人！
    let savedExample = null;
    if (body.save_as_training_example && updated.draft_reply) {
      const exRes = await store.addTrainingExample('marketing', {
        type: 'GOOD',
        post_text: updated.post_text,
        reply_text: updated.draft_reply,
        note: body.training_note || `來自 Threads 海巡審核微調（痛點：${updated.detected_pain_point}）`,
      });
      savedExample = exRes.example;
    }

    res.json({ lead: updated, saved_example: savedExample });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/v1/agents/marketing/leads/:id/publish', async (req, res) => {
  try {
    const lead = await store.getMarketingLead(req.params.id);
    if (!lead) return res.status(404).json({ error: '找不到此 Threads 貼文紀錄' });

    const replyText = String(req.body?.draft_reply || lead.draft_reply || '').trim();
    if (!replyText) return res.status(400).json({ error: '回覆內容不可為空' });

    const pubRes = await publishThreadsReply({
      externalPostId: lead.external_post_id,
      replyText,
    });

    const marketingCfg = await store.getAgentConfig('marketing');
    const smell = evaluateAiSmell(replyText, marketingCfg?.persona_config?.banned_ai_phrases);

    const updated = await store.updateMarketingLead(lead.id, {
      draft_reply: replyText,
      human_likeness_score: smell.human_likeness_score,
      ai_smell_warnings: smell.ai_smell_warnings,
      status: 'POSTED',
      published_reply_id: pubRes.published_reply_id || '',
      posted_at: new Date().toISOString(),
    });

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'marketing.threads.publish',
      target: updated.author_handle,
      summary: `已${pubRes.live_published ? '透過 Threads API 發布' : '核准並標記發布'}對 ${updated.author_handle} 的台灣口吻留言`,
      payload: { lead_id: updated.id, mode: pubRes.mode, live_published: pubRes.live_published },
    });

    res.json({ lead: updated, publish: pubRes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== UNIFIED AGENT TASKS & HANDOFF ====================
app.get('/api/v1/agent-tasks', async (req, res) => {
  try {
    const tasks = await store.listAgentTasks({
      agent_key: req.query.agent_key || '',
      status: req.query.status || '',
      priority: req.query.priority || '',
      limit: Number(req.query.limit || 100),
    });
    res.json({ tasks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/agent-tasks', async (req, res) => {
  try {
    const body = req.body || {};
    const task = await store.createAgentTask({
      ...body,
      created_by: req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin',
    });

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'agent.task.create',
      target: task.id,
      summary: `指派任務給 [${task.agent_key}] Agent：${task.title}`,
      payload: { agent_key: task.agent_key, task_type: task.task_type, priority: task.priority },
    });

    res.status(201).json({ task });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.patch('/api/v1/agent-tasks/:id', async (req, res) => {
  try {
    const updated = await store.updateAgentTask(req.params.id, req.body || {});
    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'agent.task.update',
      target: updated.id,
      summary: `更新 [${updated.agent_key}] 任務狀態為 ${updated.status}：${updated.title}`,
      payload: { status: updated.status, priority: updated.priority },
    });
    res.json({ task: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/v1/agent-tasks/:id/run', async (req, res) => {
  try {
    const task = await store.getAgentTask(req.params.id);
    if (!task) return res.status(404).json({ error: '找不到此任務' });

    const agentCfg = await store.getAgentConfig(task.agent_key);
    let updated = task;
    let extra = {};

    if (task.agent_key === 'engineer') {
      let relatedThread = null;
      let relatedReport = null;
      const threadId = task.input_payload?.thread_id || (task.source_type === 'SUPPORT_THREAD' ? task.source_ref : '');
      if (threadId) {
        relatedThread = await store.getEmailThread(threadId);
      }
      if (task.source_type === 'IMPROVEMENT_REPORT' && task.source_ref) {
        const reports = await store.listImprovementReports({ limit: 30 });
        relatedReport = reports.find((r) => r.id === task.source_ref) || null;
      }

      const analysis = await analyzeEngineeringTask({
        task,
        agentConfig: agentCfg,
        relatedThread,
        relatedReport,
      });

      const nextStatus = agentCfg?.autonomy_mode === 'AUTO' ? 'IN_PROGRESS' : 'AWAITING_APPROVAL';
      updated = await store.updateAgentTask(task.id, {
        status: nextStatus,
        output_payload: { ...(task.output_payload || {}), ...analysis },
      });
      extra.analysis = analysis;

      await store.addAuditLog({
        actor_type: 'ai-agent',
        actor_name: 'Engineer-Agent',
        action: 'engineer.task.analyze',
        target: task.id,
        summary: `工程師 Agent 已完成技術診斷與修改方案：${task.title}`,
        payload: { affected_files: (analysis.affected_files || []).map((f) => f.path), used_gemini: analysis.used_gemini },
      });
    } else if (task.agent_key === 'support') {
      const allMsgs = await store.listAllMessages({ limit: 1000 });
      const draft = await generateImprovementReport(allMsgs, {
        periodLabel: task.input_payload?.period_label || '全部期間（含 AI 客服 + Email）',
        generatedBy: 'Support-Agent',
      });
      const savedReport = await store.saveImprovementReport(draft);
      updated = await store.updateAgentTask(task.id, {
        status: 'COMPLETED',
        output_payload: {
          report_id: savedReport.id,
          report_title: savedReport.title,
          total_issues: savedReport.total_issues,
          unresolved_count: savedReport.unresolved_count,
          pain_points_count: (savedReport.pain_points || []).length,
        },
      });
      extra.report = savedReport;

      await store.addAuditLog({
        actor_type: 'ai-agent',
        actor_name: 'Support-Agent',
        action: 'support.task.run',
        target: task.id,
        summary: `客服 Agent 已執行任務並產出《${savedReport.title}》`,
        payload: { report_id: savedReport.id },
      });
    } else if (task.agent_key === 'marketing') {
      const existingLeads = await store.listMarketingLeads({ limit: 300 });
      const existingIds = new Set(existingLeads.map((l) => l.external_post_id).filter(Boolean));
      const patrolRes = await patrolThreads({
        agentConfig: agentCfg,
        keywords: task.input_payload?.keywords,
        limit: Number(task.input_payload?.limit || 3),
        existingExternalIds: existingIds,
      });
      const savedLeads = [];
      for (const l of patrolRes.leads) {
        savedLeads.push(await store.createMarketingLead(l));
      }
      updated = await store.updateAgentTask(task.id, {
        status: 'AWAITING_APPROVAL',
        output_payload: {
          source_mode: patrolRes.source_mode,
          discovered_count: savedLeads.length,
          lead_ids: savedLeads.map((l) => l.id),
          summary: `已完成 Threads 海巡，新增 ${savedLeads.length} 篇餐飲痛點貼文草稿待審核。`,
        },
      });
      extra.leads = savedLeads;

      await store.addAuditLog({
        actor_type: 'ai-agent',
        actor_name: 'Marketing-Agent',
        action: 'marketing.task.run',
        target: task.id,
        summary: `行銷 Agent 執行 Threads 海巡任務，新增 ${savedLeads.length} 篇待審核留言`,
        payload: { count: savedLeads.length },
      });
    }

    res.json({ task: updated, ...extra });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/agent-tasks/:id/handoff', async (req, res) => {
  try {
    const sourceTask = await store.getAgentTask(req.params.id);
    if (!sourceTask) return res.status(404).json({ error: '找不到來源任務' });

    const toAgent = String(req.body?.to_agent || 'engineer').toLowerCase();
    const note = String(req.body?.note || '').trim();
    const newTask = await store.createAgentTask({
      agent_key: toAgent,
      task_type: toAgent === 'engineer' ? 'ENGINEERING_FIX' : 'CUSTOM',
      title: req.body?.title || `[轉派自 ${sourceTask.agent_key}] ${sourceTask.title}`,
      description: `${note ? `${note}\n\n` : ''}${sourceTask.description}`,
      priority: req.body?.priority || sourceTask.priority,
      status: 'QUEUED',
      source_type: 'AGENT_HANDOFF',
      source_ref: sourceTask.id,
      handoff_from: sourceTask.agent_key,
      input_payload: {
        ...(sourceTask.input_payload || {}),
        handoff_from_task_id: sourceTask.id,
        handoff_note: note,
      },
      created_by: req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin',
    });

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'agent.handoff',
      target: newTask.id,
      summary: `將任務從 [${sourceTask.agent_key}] 轉派給 [${toAgent}]：${newTask.title}`,
      payload: { from_task_id: sourceTask.id, to_task_id: newTask.id, to_agent: toAgent },
    });

    res.status(201).json({ task: newTask });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/v1/agent-tasks/:id/github-issue', async (req, res) => {
  try {
    let task = await store.getAgentTask(req.params.id);
    if (!task) return res.status(404).json({ error: '找不到此工程任務' });

    const engCfg = await store.getAgentConfig('engineer');
    // Auto-analyze first if not analyzed yet
    if (!task.output_payload?.root_cause) {
      const analysis = await analyzeEngineeringTask({ task, agentConfig: engCfg });
      task = await store.updateAgentTask(task.id, {
        output_payload: { ...(task.output_payload || {}), ...analysis },
      });
    }

    const ghRes = await createGitHubIssueForTask({ task, agentConfig: engCfg });
    const updated = await store.updateAgentTask(task.id, {
      status: ghRes.created_live ? 'IN_PROGRESS' : task.status,
      output_payload: {
        ...(task.output_payload || {}),
        github_issue_url: ghRes.github_issue_url,
        github_issue_number: ghRes.github_issue_number || null,
        github_issue_live: ghRes.created_live,
      },
    });

    await store.addAuditLog({
      actor_type: 'ai-agent',
      actor_name: 'Engineer-Agent',
      action: 'engineer.github_issue',
      target: updated.id,
      summary: `${ghRes.created_live ? `已建立 GitHub Issue #${ghRes.github_issue_number}` : '已產生 GitHub Issue 預填連結'}：${updated.title}`,
      payload: { github_issue_url: ghRes.github_issue_url, created_live: ghRes.created_live },
    });

    res.json({ task: updated, github: ghRes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Support Agent: AI Draft reply for Inbox email/chat thread
app.post('/api/v1/emails/threads/:threadId/ai-draft', async (req, res) => {
  try {
    const data = await store.getEmailThread(req.params.threadId);
    const msgs = data.messages || [];
    if (!msgs.length) return res.status(404).json({ error: '找不到此對話串' });

    const lastInbound = [...msgs].reverse().find((m) => m.direction === 'INBOUND') || msgs[msgs.length - 1];
    const supportCfg = await store.getAgentConfig('support');
    const aiRes = await answerCustomerQuestion({
      question: lastInbound.body_text || lastInbound.subject,
      history: msgs.slice(0, -1),
      account: data.account,
      agentConfig: supportCfg,
    });
    res.json(aiRes);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Support Agent -> Engineer Agent direct handoff from a Support Thread
app.post('/api/v1/emails/threads/:threadId/handoff-engineer', async (req, res) => {
  try {
    const data = await store.getEmailThread(req.params.threadId);
    const msgs = data.messages || [];
    if (!msgs.length) return res.status(404).json({ error: '找不到此客戶問題檔案' });

    const first = msgs[0];
    const latestInbound = [...msgs].reverse().find((m) => m.direction === 'INBOUND') || first;
    const note = String(req.body?.note || '').trim();

    let task = await store.createAgentTask({
      agent_key: 'engineer',
      task_type: first.issue_category === 'FEATURE_REQUEST' ? 'ENGINEERING_FEATURE' : 'ENGINEERING_FIX',
      title: req.body?.title || `處理客戶問題：${first.subject.replace(/^\[AI 客服\]\s*/, '')}`,
      description: `${note ? `客服補充：${note}\n\n` : ''}客戶：${first.customer_name || first.customer_email}（${first.customer_email}）\n問題內容：\n${latestInbound.body_text}`,
      priority: req.body?.priority || (first.severity === 'HIGH' ? 'HIGH' : 'MEDIUM'),
      status: 'QUEUED',
      source_type: 'SUPPORT_THREAD',
      source_ref: req.params.threadId,
      handoff_from: 'support',
      input_payload: {
        thread_id: req.params.threadId,
        customer_email: first.customer_email,
        company_name: first.customer_name,
        issue_category: first.issue_category,
      },
      created_by: req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin',
    });

    if (req.body?.auto_analyze !== false) {
      const engCfg = await store.getAgentConfig('engineer');
      const analysis = await analyzeEngineeringTask({
        task,
        agentConfig: engCfg,
        relatedThread: data,
      });
      task = await store.updateAgentTask(task.id, {
        status: 'AWAITING_APPROVAL',
        output_payload: analysis,
      });
    }

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'support.handoff_engineer',
      target: task.id,
      summary: `已將客戶「${first.customer_name || first.customer_email}」問題轉派給工程師 Agent：${task.title}`,
      payload: { thread_id: req.params.threadId, task_id: task.id },
    });

    res.status(201).json({ task });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Support Improvement Report -> Engineer Agent direct handoff
app.post('/api/v1/agent/reports/:reportId/handoff-engineer', async (req, res) => {
  try {
    const reports = await store.listImprovementReports({ limit: 50 });
    const report = reports.find((r) => r.id === req.params.reportId);
    if (!report) return res.status(404).json({ error: '找不到此系統改善報告' });

    const painIdx = req.body?.pain_point_index;
    const painPoint =
      painIdx !== undefined && Array.isArray(report.pain_points)
        ? report.pain_points[Number(painIdx)]
        : null;

    const title = painPoint
      ? `[${painPoint.priority}] 系統改善：${painPoint.label}`
      : `依改善報告進行系統優化：${report.title}`;
    const description = painPoint
      ? `來源報告：《${report.title}》\n影響品牌：${(painPoint.affected_brands || []).join('、') || '多個品牌'}（共 ${painPoint.count} 筆回饋）\n可能根因：${painPoint.root_cause}\n建議修改方向：${painPoint.recommended_fix}`
      : `來源報告：《${report.title}》\n累計分析 ${report.total_issues} 筆問題，未結案 ${report.unresolved_count} 筆。`;

    let task = await store.createAgentTask({
      agent_key: 'engineer',
      task_type: painPoint?.category === 'BUG' ? 'ENGINEERING_FIX' : 'ENGINEERING_FEATURE',
      title,
      description,
      priority: String(painPoint?.priority || '').startsWith('P0') ? 'HIGH' : 'MEDIUM',
      status: 'QUEUED',
      source_type: 'IMPROVEMENT_REPORT',
      source_ref: report.id,
      handoff_from: 'support',
      input_payload: {
        report_id: report.id,
        pain_point: painPoint,
      },
      created_by: req.actor.type === 'ai-agent' ? `ai-agent:${req.actor.name}` : 'admin',
    });

    if (req.body?.auto_analyze !== false) {
      const engCfg = await store.getAgentConfig('engineer');
      const analysis = await analyzeEngineeringTask({
        task,
        agentConfig: engCfg,
        relatedReport: report,
      });
      task = await store.updateAgentTask(task.id, {
        status: 'AWAITING_APPROVAL',
        output_payload: analysis,
      });
    }

    await store.addAuditLog({
      actor_type: req.actor.type,
      actor_name: req.actor.name,
      action: 'report.handoff_engineer',
      target: task.id,
      summary: `已從《${report.title}》派工給工程師 Agent：${task.title}`,
      payload: { report_id: report.id, task_id: task.id },
    });

    res.status(201).json({ task });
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
