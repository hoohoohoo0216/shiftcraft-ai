const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const {
  DEFAULT_AGENT_CONFIGS,
  createInitialAgentSeedData,
  getIntegrationsStatus,
} = require('./ops-agents');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SIM_FILE = path.join(DATA_DIR, 'sim-store.json');

const PLAN_RANK = { STARTER: 1, PRO: 2, ENTERPRISE: 3 };
const PLAN_LABELS = {
  STARTER: '基本版 (STARTER)',
  PRO: '進階版 (PRO)',
  ENTERPRISE: '企業頂級版 (ENTERPRISE)',
};

const DEFAULT_TEMPLATES = [
  {
    template_key: 'welcome_first_sub',
    name: '初次訂閱歡迎信',
    subject: '🎉 歡迎正式加入班匠 ShiftCraft AI！您的 {{plan_name}} 已開通',
    body_text:
      '親愛的 {{company_name}} 您好：\n\n感謝您正式訂閱班匠 ShiftCraft AI！\n我們已為您開通正式方案，以下是您的帳號與方案資訊：\n\n• 登入帳號：{{email}}\n• 訂閱方案：{{plan_name}}（{{billing_cycle_label}}）\n• 門市上限：{{max_stores}} 家門市\n• 有效期限：{{paid_until}}\n• 登入網址：{{login_url}}\n\n接下來您還會收到一封《快速上手使用說明信》，協助您在 10 分鐘內完成門市排班與 LINE 打卡設定。\n若有任何需要協助的地方，直接回覆這封信即可，我們的客服團隊隨時為您服務！\n\n班匠 ShiftCraft AI 團隊 敬上',
    enabled: true,
    updated_at: new Date().toISOString(),
  },
  {
    template_key: 'guide_first_sub',
    name: '初次訂閱使用說明信',
    subject: '📘 班匠 ShiftCraft AI 快速上手指南（{{company_name}} 專屬）',
    body_text:
      '{{company_name}} 您好：\n\n這是一份為您準備的《班匠 ShiftCraft AI 快速上手使用說明》，建議依照以下 4 個步驟開始使用：\n\n1️⃣ 登入雲端後台\n前往 {{login_url}}，使用帳號 {{email}} 登入。\n\n2️⃣ 建立門市與班別規則\n進入「門市設定」確認您的營業時段、工作站與人力需求（目前方案最多可管理 {{max_stores}} 家門市）。\n\n3️⃣ 匯入員工與綁定 LINE 打卡\n在「人員管理」新增員工，並讓員工掃描門市專屬 QR Code 綁定 LINE，即可直接打卡、查班表與請假。\n\n4️⃣ 一鍵 AI 排班與薪資試算\n點選「AI 智慧排班」自動避開勞基法超時與連班風險，月底一鍵匯出薪資與銀行轉帳報表。\n\n需要專人線上導覽或協助匯入舊班表？直接回覆此信告訴我們您方便的時間！\n\n班匠 ShiftCraft AI 客戶成功團隊',
    enabled: true,
    updated_at: new Date().toISOString(),
  },
  {
    template_key: 'welcome_upgrade',
    name: '方案升級歡迎信',
    subject: '🚀 感謝升級！{{company_name}} 已成功升級至 {{plan_name}}',
    body_text:
      '親愛的 {{company_name}} 您好：\n\n感謝您對班匠 ShiftCraft AI 的信任！\n您的帳號已完成方案升級，最新權益已立即生效：\n\n• 登入帳號：{{email}}\n• 原方案：{{from_plan_name}} → 新方案：{{plan_name}}\n• 門市上限：{{max_stores}} 家門市\n• 有效期限：{{paid_until}}\n• 登入網址：{{login_url}}\n\n我們同時寄出了《{{plan_name}} 進階功能使用說明信》，帶您快速啟用新方案的所有功能。\n\n班匠 ShiftCraft AI 團隊 敬上',
    enabled: true,
    updated_at: new Date().toISOString(),
  },
  {
    template_key: 'guide_upgrade',
    name: '方案升級使用說明信',
    subject: '✨ {{plan_name}} 進階功能啟用說明（{{company_name}}）',
    body_text:
      '{{company_name}} 您好：\n\n恭喜升級至 {{plan_name}}！以下是升級後立即可用的重點功能與設定方式：\n\n• 跨門市即時同步：您現在最多可管理 {{max_stores}} 家門市，並在主畫面左上角快速切換分店。\n• 進階權限與簽核流程：可在「設定 → 權限管理」指派各店店長，並啟用 LINE 即時簽核通知。\n• 進階報表與匯出：支援多門市薪資彙總、加班費預警與勞基法合規檢查。\n\n立即登入體驗：{{login_url}}\n若升級過程中有任何問題，歡迎隨時回信與我們聯繫！\n\n班匠 ShiftCraft AI 客戶成功團隊',
    enabled: true,
    updated_at: new Date().toISOString(),
  },
];

function createSeedData() {
  const now = Date.now();
  const day = 86400000;
  return {
    accounts: [
      {
        email: 'owner@morningsun-cafe.tw',
        password_hash: 'SUPABASE_AUTH_MANAGED',
        brand_id: 'brand-morningsun-01',
        company_name: '晨光早午餐連鎖',
        plan_code: 'PRO',
        sub_status: 'ACTIVE',
        billing_cycle: 'YEARLY',
        max_stores: 5,
        trial_ends_at: new Date(now - 20 * day).toISOString(),
        paid_until: new Date(now + 340 * day).toISOString(),
        note: '藍新年繳已入帳 NT$12,900（3 家分店營運中）',
        created_at: new Date(now - 34 * day).toISOString(),
        last_login_at: new Date(now - 2 * 3600000).toISOString(),
      },
      {
        email: 'ops@kuro-ramen.tw',
        password_hash: 'SUPABASE_AUTH_MANAGED',
        brand_id: 'brand-kuroramen-02',
        company_name: '黑堂拉麵本舖',
        plan_code: 'STARTER',
        sub_status: 'ACTIVE',
        billing_cycle: 'MONTHLY',
        max_stores: 1,
        trial_ends_at: new Date(now - 10 * day).toISOString(),
        paid_until: new Date(now + 20 * day).toISOString(),
        note: '月繳基本方案，下個月預計展第二家店',
        created_at: new Date(now - 24 * day).toISOString(),
        last_login_at: new Date(now - 6 * 3600000).toISOString(),
      },
      {
        email: 'hr@bistro-harbor.tw',
        password_hash: 'SUPABASE_AUTH_MANAGED',
        brand_id: 'brand-harbor-03',
        company_name: '港灣餐酒館集團',
        plan_code: 'PRO',
        sub_status: 'TRIAL',
        billing_cycle: 'MONTHLY',
        max_stores: 2,
        trial_ends_at: new Date(now + 9 * day).toISOString(),
        paid_until: null,
        note: '官網自助註冊 14 天試用，詢問多店排班中',
        created_at: new Date(now - 5 * day).toISOString(),
        last_login_at: new Date(now - 1 * 3600000).toISOString(),
      },
      {
        email: 'admin@tea-craft.tw',
        password_hash: 'SUPABASE_AUTH_MANAGED',
        brand_id: 'brand-teacraft-04',
        company_name: '青韻手作茶飲',
        plan_code: 'ENTERPRISE',
        sub_status: 'ACTIVE',
        billing_cycle: 'YEARLY',
        max_stores: 15,
        trial_ends_at: new Date(now - 60 * day).toISOString(),
        paid_until: new Date(now + 305 * day).toISOString(),
        note: '企業版年約客戶，含專屬 LINE 打卡導入',
        created_at: new Date(now - 74 * day).toISOString(),
        last_login_at: new Date(now - 18 * 3600000).toISOString(),
      },
    ],
    subscription_events: [
      {
        id: crypto.randomUUID(),
        email: 'owner@morningsun-cafe.tw',
        company_name: '晨光早午餐連鎖',
        event_type: 'FIRST_SUBSCRIPTION',
        from_plan: 'TRIAL',
        to_plan: 'PRO',
        billing_cycle: 'YEARLY',
        max_stores: 5,
        amount_twd: 12900,
        payment_ref: 'NEWEBPAY-20261110-8841',
        paid_until: new Date(now + 340 * day).toISOString(),
        welcome_email_sent: true,
        guide_email_sent: true,
        actor: 'admin',
        note: '試用轉正，自動寄出歡迎信與使用說明信',
        created_at: new Date(now - 20 * day).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        email: 'admin@tea-craft.tw',
        company_name: '青韻手作茶飲',
        event_type: 'PLAN_UPGRADE',
        from_plan: 'PRO',
        to_plan: 'ENTERPRISE',
        billing_cycle: 'YEARLY',
        max_stores: 15,
        amount_twd: 36000,
        payment_ref: 'WIRE-54321',
        paid_until: new Date(now + 305 * day).toISOString(),
        welcome_email_sent: true,
        guide_email_sent: true,
        actor: 'ai-agent:ops-bot',
        note: '展店至 12 家門市，升級至企業頂級版',
        created_at: new Date(now - 12 * day).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        email: 'ops@kuro-ramen.tw',
        company_name: '黑堂拉麵本舖',
        event_type: 'FIRST_SUBSCRIPTION',
        from_plan: 'TRIAL',
        to_plan: 'STARTER',
        billing_cycle: 'MONTHLY',
        max_stores: 1,
        amount_twd: 690,
        payment_ref: 'NEWEBPAY-20261121-1029',
        paid_until: new Date(now + 20 * day).toISOString(),
        welcome_email_sent: true,
        guide_email_sent: true,
        actor: 'admin',
        note: '初次訂閱月繳基本版',
        created_at: new Date(now - 10 * day).toISOString(),
      },
    ],
    support_emails: [
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-harbor-01',
        customer_email: 'hr@bistro-harbor.tw',
        customer_name: '港灣餐酒館集團',
        brand_id: 'brand-harbor-03',
        channel: 'EMAIL',
        direction: 'INBOUND',
        category: 'SUPPORT',
        issue_category: 'ACCOUNT',
        severity: 'LOW',
        ai_resolved: false,
        subject: '請問試用期間可以測試 2 家門市同步排班嗎？',
        body_text:
          '您好，我們目前在 14 天試用期內，預計會有台北信義店與大安店兩家門市，想請問試用帳號可以直接建立第二家店嗎？如果正式訂閱 PRO 方案，我們已經建好的員工資料會保留嗎？謝謝！',
        body_html: '',
        status: 'OPEN',
        provider: 'MOCK',
        provider_message_id: 'sim-in-001',
        sent_by: 'customer',
        created_at: new Date(now - 3 * 3600000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-kuro-02',
        customer_email: 'ops@kuro-ramen.tw',
        customer_name: '黑堂拉麵本舖',
        brand_id: 'brand-kuroramen-02',
        channel: 'EMAIL',
        direction: 'INBOUND',
        category: 'SUPPORT',
        issue_category: 'BILLING',
        severity: 'MEDIUM',
        ai_resolved: false,
        subject: '想從基本版升級到進階版（下週開二店）',
        body_text:
          '客服您好，我們下週準備開第二家分店，需要升級成 PRO 進階版並把門市上限調成 3 家。請問匯款後多久會生效？',
        body_html: '',
        status: 'OPEN',
        provider: 'MOCK',
        provider_message_id: 'sim-in-002',
        sent_by: 'customer',
        created_at: new Date(now - 7 * 3600000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-ai-morning-04',
        customer_email: 'owner@morningsun-cafe.tw',
        customer_name: '晨光早午餐連鎖',
        brand_id: 'brand-morningsun-01',
        channel: 'AI_CHAT',
        direction: 'INBOUND',
        category: 'SUPPORT',
        issue_category: 'ATTENDANCE_LINE',
        severity: 'MEDIUM',
        ai_resolved: true,
        subject: '[AI 客服] 新進員工用 LINE 打卡一直顯示超出 GPS 範圍',
        body_text: '我們大安店的新進工讀生在店裡用 LINE 打卡，一直跳出「超出 GPS 打卡範圍」，請問要怎麼調整？',
        body_html: '',
        status: 'RESOLVED',
        provider: 'AI_WIDGET',
        provider_message_id: 'ai-in-004',
        sent_by: 'customer',
        created_at: new Date(now - 5 * 3600000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-ai-morning-04',
        customer_email: 'owner@morningsun-cafe.tw',
        customer_name: '晨光早午餐連鎖',
        brand_id: 'brand-morningsun-01',
        channel: 'AI_CHAT',
        direction: 'OUTBOUND',
        category: 'SUPPORT',
        issue_category: 'ATTENDANCE_LINE',
        severity: 'MEDIUM',
        ai_resolved: true,
        subject: '[AI 客服] 新進員工用 LINE 打卡一直顯示超出 GPS 範圍',
        body_text:
          '晨光早午餐連鎖 您好！建議先至「門市設定」確認大安店的 GPS 座標，並將允許打卡半徑調整為 150–200 公尺（室內訊號漂移較容易超過 50 公尺），同時請員工確認手機已開啟 LINE 精確定位權限。',
        body_html: '',
        status: 'RESOLVED',
        provider: 'AI_WIDGET',
        provider_message_id: 'ai-out-004',
        sent_by: 'ai-support-bot',
        created_at: new Date(now - 5 * 3600000 + 4000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-ai-tea-05',
        customer_email: 'admin@tea-craft.tw',
        customer_name: '青韻手作茶飲',
        brand_id: 'brand-teacraft-04',
        channel: 'AI_CHAT',
        direction: 'INBOUND',
        category: 'SUPPORT',
        issue_category: 'BUG',
        severity: 'HIGH',
        ai_resolved: false,
        subject: '[AI 客服] 月底匯出 12 家分店薪資總表時，有 2 位跨店支援員工工時重複計算',
        body_text: '今天結算薪資時發現，有兩位從總店調去二店支援的員工，在月薪資總表裡工時似乎重複計算了，麻煩協助確認是否為系統異常！',
        body_html: '',
        status: 'OPEN',
        provider: 'AI_WIDGET',
        provider_message_id: 'ai-in-005',
        sent_by: 'customer',
        created_at: new Date(now - 2 * 3600000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-ai-tea-05',
        customer_email: 'admin@tea-craft.tw',
        customer_name: '青韻手作茶飲',
        brand_id: 'brand-teacraft-04',
        channel: 'AI_CHAT',
        direction: 'OUTBOUND',
        category: 'SUPPORT',
        issue_category: 'BUG',
        severity: 'HIGH',
        ai_resolved: false,
        subject: '[AI 客服] 月底匯出 12 家分店薪資總表時，有 2 位跨店支援員工工時重複計算',
        body_text:
          '青韻手作茶飲 您好！非常抱歉造成您的困擾！我已將此跨店支援工時計算異常標記為「高優先度案件」並建檔至您的專屬問題紀錄，技術與客服團隊將立即排查並回覆您。',
        body_html: '',
        status: 'OPEN',
        provider: 'AI_WIDGET',
        provider_message_id: 'ai-out-005',
        sent_by: 'ai-support-bot',
        created_at: new Date(now - 2 * 3600000 + 3000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        thread_id: 'thr-morning-03',
        customer_email: 'owner@morningsun-cafe.tw',
        customer_name: '晨光早午餐連鎖',
        brand_id: 'brand-morningsun-01',
        channel: 'AUTO_MAIL',
        direction: 'OUTBOUND',
        category: 'WELCOME',
        issue_category: 'OTHER',
        severity: 'LOW',
        ai_resolved: false,
        subject: '🎉 歡迎正式加入班匠 ShiftCraft AI！您的 進階版 (PRO) 已開通',
        body_text:
          '親愛的 晨光早午餐連鎖 您好：\n\n感謝您正式訂閱班匠 ShiftCraft AI！\n您的進階版 (PRO) 年繳方案已正式開通（上限 5 家門市）。',
        body_html: '',
        status: 'RESOLVED',
        provider: 'MOCK',
        provider_message_id: 'sim-out-003',
        sent_by: 'system',
        created_at: new Date(now - 20 * day).toISOString(),
      },
    ],
    improvement_reports: [],
    email_templates: DEFAULT_TEMPLATES,
    audit_logs: [
      {
        id: crypto.randomUUID(),
        actor_type: 'ai-agent',
        actor_name: 'ops-bot',
        action: 'subscription.upgrade',
        target: 'admin@tea-craft.tw',
        summary: '將 青韻手作茶飲 從 PRO 升級至 ENTERPRISE（自動寄出歡迎信與使用說明信）',
        payload: { from_plan: 'PRO', to_plan: 'ENTERPRISE', max_stores: 15 },
        created_at: new Date(now - 12 * day).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        actor_type: 'admin',
        actor_name: 'Admin Console',
        action: 'subscription.activate',
        target: 'ops@kuro-ramen.tw',
        summary: '開通 黑堂拉麵本舖 STARTER 月繳方案（自動寄出歡迎信與使用說明信）',
        payload: { to_plan: 'STARTER', billing_cycle: 'MONTHLY', amount_twd: 690 },
        created_at: new Date(now - 10 * day).toISOString(),
      },
    ],
    ...createInitialAgentSeedData(),
  };
}

class Store {
  constructor() {
    this.supabaseUrl = process.env.SUPABASE_URL || '';
    this.supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
    this.hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
    this.mode = this.supabaseUrl && this.supabaseKey ? 'supabase' : 'simulation';
    this.sb = this.mode === 'supabase'
      ? createClient(this.supabaseUrl, this.supabaseKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        })
      : null;

    if (this.mode === 'simulation') {
      this._loadSim();
    }
  }

  _loadSim() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SIM_FILE)) {
      try {
        this.sim = JSON.parse(fs.readFileSync(SIM_FILE, 'utf8'));
        let dirty = false;
        if (!this.sim.email_templates || !this.sim.email_templates.length) {
          this.sim.email_templates = DEFAULT_TEMPLATES;
          dirty = true;
        }
        const agentSeeds = createInitialAgentSeedData();
        if (!Array.isArray(this.sim.agent_configs) || !this.sim.agent_configs.length) {
          this.sim.agent_configs = agentSeeds.agent_configs;
          dirty = true;
        }
        if (!Array.isArray(this.sim.agent_tasks)) {
          this.sim.agent_tasks = agentSeeds.agent_tasks;
          dirty = true;
        }
        if (!Array.isArray(this.sim.marketing_leads)) {
          this.sim.marketing_leads = agentSeeds.marketing_leads;
          dirty = true;
        }
        if (dirty) this._saveSim();
        return;
      } catch (e) {
        console.warn('[Store] Failed to parse sim-store.json, regenerating seed data:', e.message);
      }
    }
    this.sim = createSeedData();
    this._saveSim();
  }

  _saveSim() {
    if (this.mode !== 'simulation') return;
    fs.writeFileSync(SIM_FILE, JSON.stringify(this.sim, null, 2), 'utf8');
  }

  getStatus() {
    return {
      mode: this.mode,
      supabase_url: this.mode === 'supabase' ? this.supabaseUrl : null,
      has_service_role: this.hasServiceRole,
      email_provider: (process.env.EMAIL_PROVIDER || 'MOCK').toUpperCase(),
      integrations: getIntegrationsStatus(),
    };
  }

  async getOverview() {
    const accounts = await this.listAccounts({});
    const subs = await this.listSubscriptionEvents({ limit: 8 });
    const threads = await this.listEmailThreads({});
    const openTickets = threads.filter((t) => t.status === 'OPEN' || t.status === 'PENDING').length;

    let agentSummary = {
      agents: [],
      pendingApprovalTasks: 0,
      queuedTasks: 0,
      pendingLeads: 0,
      engineerOpenTasks: 0,
    };
    try {
      const [configs, tasks, leads] = await Promise.all([
        this.listAgentConfigs(),
        this.listAgentTasks({ limit: 100 }),
        this.listMarketingLeads({ limit: 100 }),
      ]);
      const activeTasks = tasks.filter((t) => !['COMPLETED', 'REJECTED'].includes(t.status));
      agentSummary = {
        agents: configs.map((c) => ({
          agent_key: c.agent_key,
          display_name: c.display_name,
          role_title: c.role_title,
          enabled: c.enabled,
          autonomy_mode: c.autonomy_mode,
          active_tasks: activeTasks.filter((t) => t.agent_key === c.agent_key).length,
        })),
        pendingApprovalTasks: tasks.filter((t) => t.status === 'AWAITING_APPROVAL').length,
        queuedTasks: tasks.filter((t) => t.status === 'QUEUED' || t.status === 'IN_PROGRESS').length,
        pendingLeads: leads.filter((l) => l.status === 'PENDING_REVIEW').length,
        engineerOpenTasks: activeTasks.filter((t) => t.agent_key === 'engineer').length,
      };
    } catch (err) {
      console.warn('[Overview] Agent summary skipped:', err.message);
    }

    const totalAccounts = accounts.length;
    const activeAccounts = accounts.filter((a) => a.sub_status === 'ACTIVE').length;
    const trialAccounts = accounts.filter((a) => a.sub_status === 'TRIAL').length;
    const suspendedAccounts = accounts.filter((a) => a.sub_status === 'SUSPENDED').length;

    const totalRevenueTwd = subs.reduce((sum, ev) => sum + (Number(ev.amount_twd) || 0), 0);

    return {
      kpi: {
        totalAccounts,
        activeAccounts,
        trialAccounts,
        suspendedAccounts,
        openTickets,
        recentRevenueTwd: totalRevenueTwd,
      },
      agentSummary,
      recentSubscriptions: subs.slice(0, 6),
      recentThreads: threads.slice(0, 5),
    };
  }

  async listAccounts({ q = '', status = '', plan = '' } = {}) {
    let rows = [];
    if (this.mode === 'supabase') {
      let query = this.sb.from('shiftcraft_accounts').select('*').order('created_at', { ascending: false });
      if (status) query = query.eq('sub_status', status.toUpperCase());
      if (plan) query = query.eq('plan_code', plan.toUpperCase());
      const { data, error } = await query;
      if (error) throw error;
      rows = data || [];
    } else {
      rows = [...this.sim.accounts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      if (status) rows = rows.filter((a) => a.sub_status === status.toUpperCase());
      if (plan) rows = rows.filter((a) => a.plan_code === plan.toUpperCase());
    }

    if (q) {
      const term = q.trim().toLowerCase();
      rows = rows.filter(
        (a) =>
          (a.email || '').toLowerCase().includes(term) ||
          (a.company_name || '').toLowerCase().includes(term) ||
          (a.brand_id || '').toLowerCase().includes(term) ||
          (a.note || '').toLowerCase().includes(term)
      );
    }
    return rows;
  }

  async getAccount(email) {
    const norm = String(email || '').trim().toLowerCase();
    if (!norm) return null;
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb.from('shiftcraft_accounts').select('*').eq('email', norm).maybeSingle();
      if (error) throw error;
      return data;
    }
    return this.sim.accounts.find((a) => a.email.toLowerCase() === norm) || null;
  }

  async createAccount(input) {
    const email = String(input.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw Object.assign(new Error('請提供有效的客戶 Email'), { status: 400 });
    }
    const existing = await this.getAccount(email);
    if (existing) {
      throw Object.assign(new Error(`帳號 ${email} 已存在`), { status: 409 });
    }

    const now = new Date();
    const trialDays = Number(input.trial_days || 30);
    const subStatus = (input.sub_status || 'TRIAL').toUpperCase();
    const planCode = (input.plan_code || 'PRO').toUpperCase();
    const billingCycle = (input.billing_cycle || 'MONTHLY').toUpperCase();
    const maxStores = Math.max(1, Number(input.max_stores || 1));
    const brandId =
      input.brand_id ||
      `brand-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    let paidUntil = input.paid_until || null;
    if (subStatus === 'ACTIVE' && !paidUntil) {
      const days = billingCycle === 'YEARLY' ? 365 : 30;
      paidUntil = new Date(now.getTime() + days * 86400000).toISOString();
    }

    const record = {
      email,
      password_hash: 'SUPABASE_AUTH_MANAGED',
      brand_id: brandId,
      company_name: String(input.company_name || email.split('@')[0]).trim(),
      plan_code: planCode,
      sub_status: subStatus,
      billing_cycle: billingCycle,
      max_stores: maxStores,
      trial_ends_at:
        input.trial_ends_at || new Date(now.getTime() + trialDays * 86400000).toISOString(),
      paid_until: paidUntil,
      note: String(input.note || '').trim(),
      created_at: now.toISOString(),
      last_login_at: now.toISOString(),
    };

    let authCreated = false;
    if (this.mode === 'supabase') {
      if (this.hasServiceRole && input.password) {
        const { data: authData, error: authErr } = await this.sb.auth.admin.createUser({
          email,
          password: input.password,
          email_confirm: true,
        });
        if (!authErr && authData?.user?.id) {
          authCreated = true;
          record.auth_user_id = authData.user.id;
        }
      }
      let { data, error } = await this.sb.from('shiftcraft_accounts').insert(record).select().single();
      if (error && String(error.message || '').includes('auth_user_id')) {
        const fallback = { ...record };
        delete fallback.auth_user_id;
        const r2 = await this.sb.from('shiftcraft_accounts').insert(fallback).select().single();
        data = r2.data;
        error = r2.error;
      }
      if (error) throw error;
      return { account: data, authCreated };
    }

    this.sim.accounts.unshift(record);
    this._saveSim();
    return { account: record, authCreated: Boolean(input.password) };
  }

  async updateAccount(email, patch) {
    const norm = String(email || '').trim().toLowerCase();
    const newEmail = patch.new_email ? String(patch.new_email).trim().toLowerCase() : '';
    const isEmailChange = Boolean(newEmail && newEmail !== norm);
    if (isEmailChange && !newEmail.includes('@')) {
      throw Object.assign(new Error('新的登入 Email 格式不正確'), { status: 400 });
    }

    const allowed = [
      'company_name',
      'plan_code',
      'sub_status',
      'billing_cycle',
      'max_stores',
      'trial_ends_at',
      'paid_until',
      'note',
    ];
    const cleanPatch = {};
    for (const k of allowed) {
      if (patch[k] !== undefined) cleanPatch[k] = patch[k];
    }
    if (cleanPatch.plan_code) cleanPatch.plan_code = String(cleanPatch.plan_code).toUpperCase();
    if (cleanPatch.sub_status) cleanPatch.sub_status = String(cleanPatch.sub_status).toUpperCase();
    if (cleanPatch.billing_cycle) cleanPatch.billing_cycle = String(cleanPatch.billing_cycle).toUpperCase();
    if (cleanPatch.max_stores !== undefined) cleanPatch.max_stores = Math.max(1, Number(cleanPatch.max_stores));
    if (isEmailChange) cleanPatch.email = newEmail;

    if (this.mode === 'supabase') {
      if (isEmailChange) {
        const dup = await this.getAccount(newEmail);
        if (dup) throw Object.assign(new Error(`新信箱 ${newEmail} 已被其他帳號使用`), { status: 409 });

        // Sync Supabase Auth login email (preserves password & user id)
        if (this.hasServiceRole) {
          const cur = await this.getAccount(norm);
          let authUserId = cur?.auth_user_id || '';
          if (!authUserId) {
            const { data: listed } = await this.sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
            const matched = (listed?.users || []).find((u) => (u.email || '').toLowerCase() === norm);
            if (matched) authUserId = matched.id;
          }
          if (authUserId) {
            const { error: authErr } = await this.sb.auth.admin.updateUserById(authUserId, {
              email: newEmail,
              email_confirm: true,
            });
            if (authErr) throw new Error(`更新 Supabase Auth 登入信箱失敗：${authErr.message}`);
          }
        }
      }

      const { data, error } = await this.sb
        .from('shiftcraft_accounts')
        .update(cleanPatch)
        .eq('email', norm)
        .select()
        .single();
      if (error) throw error;

      if (isEmailChange) {
        await this.sb
          .from('shiftcraft_support_emails')
          .update({ customer_email: newEmail })
          .eq('customer_email', norm);
      }
      return data;
    }

    const idx = this.sim.accounts.findIndex((a) => a.email.toLowerCase() === norm);
    if (idx === -1) throw Object.assign(new Error('找不到此客戶帳號'), { status: 404 });
    if (isEmailChange && this.sim.accounts.some((a) => a.email.toLowerCase() === newEmail)) {
      throw Object.assign(new Error(`新信箱 ${newEmail} 已被其他帳號使用`), { status: 409 });
    }
    this.sim.accounts[idx] = { ...this.sim.accounts[idx], ...cleanPatch };
    if (isEmailChange) {
      for (const s of this.sim.subscription_events) {
        if (s.email.toLowerCase() === norm) s.email = newEmail;
      }
      for (const m of this.sim.support_emails) {
        if (m.customer_email.toLowerCase() === norm) m.customer_email = newEmail;
      }
    }
    this._saveSim();
    return this.sim.accounts[idx];
  }

  async listSubscriptionEvents({ email = '', limit = 50 } = {}) {
    if (this.mode === 'supabase') {
      let query = this.sb
        .from('shiftcraft_subscription_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (email) query = query.eq('email', email.toLowerCase());
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    }
    let rows = [...this.sim.subscription_events].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );
    if (email) rows = rows.filter((r) => r.email.toLowerCase() === email.toLowerCase());
    return rows.slice(0, limit);
  }

  async createSubscriptionEvent(event) {
    const row = {
      id: crypto.randomUUID(),
      email: event.email.toLowerCase(),
      company_name: event.company_name || '',
      event_type: event.event_type,
      from_plan: event.from_plan || '',
      to_plan: event.to_plan,
      billing_cycle: event.billing_cycle || 'MONTHLY',
      max_stores: Number(event.max_stores || 1),
      amount_twd: Number(event.amount_twd || 0),
      payment_ref: event.payment_ref || '',
      paid_until: event.paid_until || null,
      welcome_email_sent: Boolean(event.welcome_email_sent),
      guide_email_sent: Boolean(event.guide_email_sent),
      actor: event.actor || 'admin',
      note: event.note || '',
      created_at: new Date().toISOString(),
    };

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_subscription_events')
        .insert(row)
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    this.sim.subscription_events.unshift(row);
    this._saveSim();
    return row;
  }

  async listAllMessages({ limit = 1000 } = {}) {
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_support_emails')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data || [];
    }
    return [...this.sim.support_emails]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
  }

  async listEmailThreads({ status = '', q = '', category = '', channel = '', issue_category = '', customer_email = '' } = {}) {
    const msgs = await this.listAllMessages({ limit: 800 });

    const threadMap = new Map();
    for (const m of msgs) {
      if (!threadMap.has(m.thread_id)) {
        threadMap.set(m.thread_id, {
          thread_id: m.thread_id,
          customer_email: m.customer_email,
          customer_name: m.customer_name || m.customer_email,
          brand_id: m.brand_id || '',
          channel: m.channel || 'EMAIL',
          issue_category: m.issue_category || 'OTHER',
          severity: m.severity || 'LOW',
          ai_resolved: Boolean(m.ai_resolved),
          subject: m.subject,
          category: m.category,
          status: m.status,
          last_direction: m.direction,
          last_snippet: (m.body_text || '').replace(/\s+/g, ' ').slice(0, 90),
          last_at: m.created_at,
          message_count: 1,
        });
      } else {
        const t = threadMap.get(m.thread_id);
        t.message_count += 1;
        if (!t.customer_name && m.customer_name) t.customer_name = m.customer_name;
        if (m.severity === 'HIGH') t.severity = 'HIGH';
        if (m.ai_resolved) t.ai_resolved = true;
      }
    }

    let threads = Array.from(threadMap.values()).sort(
      (a, b) => new Date(b.last_at) - new Date(a.last_at)
    );

    if (status) threads = threads.filter((t) => t.status === status.toUpperCase());
    if (category) threads = threads.filter((t) => t.category === category.toUpperCase());
    if (channel) threads = threads.filter((t) => (t.channel || 'EMAIL') === channel.toUpperCase());
    if (issue_category) threads = threads.filter((t) => (t.issue_category || 'OTHER') === issue_category.toUpperCase());
    if (customer_email) {
      const target = customer_email.trim().toLowerCase();
      threads = threads.filter((t) => t.customer_email.toLowerCase() === target);
    }
    if (q) {
      const term = q.trim().toLowerCase();
      threads = threads.filter(
        (t) =>
          t.customer_email.toLowerCase().includes(term) ||
          (t.customer_name || '').toLowerCase().includes(term) ||
          (t.subject || '').toLowerCase().includes(term) ||
          (t.last_snippet || '').toLowerCase().includes(term)
      );
    }

    return threads;
  }

  async getEmailThread(threadId) {
    let msgs = [];
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_support_emails')
        .select('*')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      msgs = data || [];
    } else {
      msgs = this.sim.support_emails
        .filter((m) => m.thread_id === threadId)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    }
    const customerEmail = msgs[0]?.customer_email || '';
    const account = customerEmail ? await this.getAccount(customerEmail) : null;
    return { thread_id: threadId, messages: msgs, account };
  }

  async saveEmailMessage(msg) {
    const row = {
      id: crypto.randomUUID(),
      thread_id: msg.thread_id || `thr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      customer_email: String(msg.customer_email || '').trim().toLowerCase(),
      customer_name: msg.customer_name || '',
      brand_id: msg.brand_id || '',
      channel: (msg.channel || (msg.category && msg.category !== 'SUPPORT' ? 'AUTO_MAIL' : 'EMAIL')).toUpperCase(),
      direction: (msg.direction || 'OUTBOUND').toUpperCase(),
      category: (msg.category || 'SUPPORT').toUpperCase(),
      issue_category: (msg.issue_category || 'OTHER').toUpperCase(),
      severity: (msg.severity || 'LOW').toUpperCase(),
      ai_resolved: Boolean(msg.ai_resolved),
      subject: msg.subject || '(無主旨)',
      body_text: msg.body_text || '',
      body_html: msg.body_html || '',
      status: (msg.status || 'OPEN').toUpperCase(),
      provider: (msg.provider || 'MOCK').toUpperCase(),
      provider_message_id: msg.provider_message_id || '',
      sent_by: msg.sent_by || 'admin',
      created_at: new Date().toISOString(),
    };

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_support_emails')
        .insert(row)
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    this.sim.support_emails.push(row);
    this._saveSim();
    return row;
  }

  async updateThreadStatus(threadId, status) {
    const normStatus = String(status || 'RESOLVED').toUpperCase();
    if (this.mode === 'supabase') {
      const { error } = await this.sb
        .from('shiftcraft_support_emails')
        .update({ status: normStatus })
        .eq('thread_id', threadId);
      if (error) throw error;
      return { thread_id: threadId, status: normStatus };
    }
    for (const m of this.sim.support_emails) {
      if (m.thread_id === threadId) m.status = normStatus;
    }
    this._saveSim();
    return { thread_id: threadId, status: normStatus };
  }

  async listImprovementReports({ limit = 20 } = {}) {
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_improvement_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data || [];
    }
    if (!Array.isArray(this.sim.improvement_reports)) this.sim.improvement_reports = [];
    return [...this.sim.improvement_reports]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
  }

  async saveImprovementReport(report) {
    const row = {
      id: crypto.randomUUID(),
      title: report.title,
      period_label: report.period_label || '全部期間',
      total_issues: Number(report.total_issues || 0),
      unresolved_count: Number(report.unresolved_count || 0),
      ai_resolved_count: Number(report.ai_resolved_count || 0),
      top_categories: report.top_categories || [],
      pain_points: report.pain_points || [],
      markdown_report: report.markdown_report || '',
      generated_by: report.generated_by || 'Issue-Tracker-Agent',
      created_at: new Date().toISOString(),
    };

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_improvement_reports')
        .insert(row)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    if (!Array.isArray(this.sim.improvement_reports)) this.sim.improvement_reports = [];
    this.sim.improvement_reports.unshift(row);
    this._saveSim();
    return row;
  }

  async listTemplates() {
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_email_templates')
        .select('*')
        .order('template_key', { ascending: true });
      if (error) throw error;
      return data && data.length ? data : DEFAULT_TEMPLATES;
    }
    return this.sim.email_templates;
  }

  async getTemplate(templateKey) {
    const all = await this.listTemplates();
    return all.find((t) => t.template_key === templateKey) || null;
  }

  async updateTemplate(templateKey, patch) {
    const clean = {
      updated_at: new Date().toISOString(),
    };
    if (patch.name !== undefined) clean.name = patch.name;
    if (patch.subject !== undefined) clean.subject = patch.subject;
    if (patch.body_text !== undefined) clean.body_text = patch.body_text;
    if (patch.enabled !== undefined) clean.enabled = Boolean(patch.enabled);

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_email_templates')
        .update(clean)
        .eq('template_key', templateKey)
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const idx = this.sim.email_templates.findIndex((t) => t.template_key === templateKey);
    if (idx === -1) throw Object.assign(new Error('找不到信件模板'), { status: 404 });
    this.sim.email_templates[idx] = { ...this.sim.email_templates[idx], ...clean };
    this._saveSim();
    return this.sim.email_templates[idx];
  }

  async listAuditLogs({ limit = 60 } = {}) {
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data || [];
    }
    return [...this.sim.audit_logs]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
  }

  async addAuditLog({ actor_type = 'admin', actor_name = 'Admin Console', action, target = '', summary = '', payload = {} }) {
    const row = {
      id: crypto.randomUUID(),
      actor_type,
      actor_name,
      action,
      target,
      summary,
      payload,
      created_at: new Date().toISOString(),
    };

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb.from('shiftcraft_audit_logs').insert(row).select().single();
      if (error) {
        console.warn('[AuditLog] Failed to write to Supabase:', error.message);
        return row;
      }
      return data;
    }
    this.sim.audit_logs.unshift(row);
    if (this.sim.audit_logs.length > 200) this.sim.audit_logs.length = 200;
    this._saveSim();
    return row;
  }

  // ==================== AI OPERATIONS AGENTS ====================
  async listAgentConfigs() {
    const order = { marketing: 1, support: 2, engineer: 3 };
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb.from('shiftcraft_agent_configs').select('*');
      if (error) throw error;
      if (!data || !data.length) {
        const defaults = Object.values(DEFAULT_AGENT_CONFIGS).map((c) => ({
          ...c,
          updated_at: new Date().toISOString(),
        }));
        const { data: seeded, error: seedErr } = await this.sb
          .from('shiftcraft_agent_configs')
          .upsert(defaults, { onConflict: 'agent_key' })
          .select();
        if (seedErr) throw seedErr;
        return (seeded || defaults).sort((a, b) => (order[a.agent_key] || 9) - (order[b.agent_key] || 9));
      }
      // Ensure all 3 default agents exist
      const existingKeys = new Set(data.map((d) => d.agent_key));
      const missing = Object.values(DEFAULT_AGENT_CONFIGS).filter((c) => !existingKeys.has(c.agent_key));
      if (missing.length) {
        await this.sb.from('shiftcraft_agent_configs').upsert(missing, { onConflict: 'agent_key' });
        data.push(...missing);
      }
      return data.sort((a, b) => (order[a.agent_key] || 9) - (order[b.agent_key] || 9));
    }

    if (!Array.isArray(this.sim.agent_configs) || !this.sim.agent_configs.length) {
      this.sim.agent_configs = JSON.parse(JSON.stringify(Object.values(DEFAULT_AGENT_CONFIGS)));
      this._saveSim();
    }
    return [...this.sim.agent_configs].sort((a, b) => (order[a.agent_key] || 9) - (order[b.agent_key] || 9));
  }

  async getAgentConfig(agentKey) {
    const key = String(agentKey || '').trim().toLowerCase();
    try {
      const all = await this.listAgentConfigs();
      return all.find((c) => c.agent_key === key) || DEFAULT_AGENT_CONFIGS[key] || null;
    } catch {
      return DEFAULT_AGENT_CONFIGS[key] || null;
    }
  }

  async updateAgentConfig(agentKey, patch) {
    const key = String(agentKey || '').trim().toLowerCase();
    const current = await this.getAgentConfig(key);
    if (!current) throw Object.assign(new Error(`找不到 Agent：${key}`), { status: 404 });

    const next = {
      agent_key: key,
      display_name: patch.display_name !== undefined ? String(patch.display_name).trim() : current.display_name,
      role_title: patch.role_title !== undefined ? String(patch.role_title).trim() : current.role_title,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      autonomy_mode:
        patch.autonomy_mode !== undefined
          ? String(patch.autonomy_mode).toUpperCase()
          : current.autonomy_mode,
      system_prompt:
        patch.system_prompt !== undefined ? String(patch.system_prompt) : current.system_prompt,
      persona_config:
        patch.persona_config !== undefined
          ? { ...(current.persona_config || {}), ...patch.persona_config }
          : current.persona_config || {},
      training_examples:
        Array.isArray(patch.training_examples) ? patch.training_examples : current.training_examples || [],
      updated_at: new Date().toISOString(),
    };

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_agent_configs')
        .upsert(next, { onConflict: 'agent_key' })
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const idx = this.sim.agent_configs.findIndex((c) => c.agent_key === key);
    if (idx === -1) this.sim.agent_configs.push(next);
    else this.sim.agent_configs[idx] = next;
    this._saveSim();
    return next;
  }

  async addTrainingExample(agentKey, example) {
    const current = await this.getAgentConfig(agentKey);
    if (!current) throw Object.assign(new Error(`找不到 Agent：${agentKey}`), { status: 404 });

    const newExample = {
      id: `ex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type: String(example.type || 'GOOD').toUpperCase() === 'BAD' ? 'BAD' : 'GOOD',
      post_text: String(example.post_text || '').trim(),
      reply_text: String(example.reply_text || '').trim(),
      note: String(example.note || '').trim(),
      created_at: new Date().toISOString(),
    };
    if (!newExample.post_text || !newExample.reply_text) {
      throw Object.assign(new Error('請填寫原始貼文／問題內容與回覆範例'), { status: 400 });
    }
    const nextExamples = [...(current.training_examples || []), newExample];
    const updated = await this.updateAgentConfig(agentKey, { training_examples: nextExamples });
    return { config: updated, example: newExample };
  }

  async deleteTrainingExample(agentKey, exampleId) {
    const current = await this.getAgentConfig(agentKey);
    if (!current) throw Object.assign(new Error(`找不到 Agent：${agentKey}`), { status: 404 });
    const nextExamples = (current.training_examples || []).filter((e) => e.id !== exampleId);
    return this.updateAgentConfig(agentKey, { training_examples: nextExamples });
  }

  // ==================== AGENT TASKS ====================
  async listAgentTasks({ agent_key = '', status = '', priority = '', limit = 100 } = {}) {
    let rows = [];
    if (this.mode === 'supabase') {
      let query = this.sb
        .from('shiftcraft_agent_tasks')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (agent_key) query = query.eq('agent_key', agent_key.toLowerCase());
      if (status) query = query.eq('status', status.toUpperCase());
      if (priority) query = query.eq('priority', priority.toUpperCase());
      const { data, error } = await query;
      if (error) throw error;
      rows = data || [];
    } else {
      if (!Array.isArray(this.sim.agent_tasks)) this.sim.agent_tasks = [];
      rows = [...this.sim.agent_tasks].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      if (agent_key) rows = rows.filter((t) => t.agent_key === agent_key.toLowerCase());
      if (status) rows = rows.filter((t) => t.status === status.toUpperCase());
      if (priority) rows = rows.filter((t) => t.priority === priority.toUpperCase());
      rows = rows.slice(0, limit);
    }
    return rows;
  }

  async getAgentTask(id) {
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_agent_tasks')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return data;
    }
    return (this.sim.agent_tasks || []).find((t) => t.id === id) || null;
  }

  async createAgentTask(input) {
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      agent_key: String(input.agent_key || 'marketing').toLowerCase(),
      task_type: String(input.task_type || 'CUSTOM').toUpperCase(),
      title: String(input.title || '').trim(),
      description: String(input.description || '').trim(),
      priority: String(input.priority || 'MEDIUM').toUpperCase(),
      status: String(input.status || 'QUEUED').toUpperCase(),
      source_type: String(input.source_type || 'MANUAL').toUpperCase(),
      source_ref: String(input.source_ref || ''),
      handoff_from: String(input.handoff_from || ''),
      input_payload: input.input_payload || {},
      output_payload: input.output_payload || {},
      human_feedback: String(input.human_feedback || ''),
      created_by: String(input.created_by || 'admin'),
      created_at: now,
      updated_at: now,
    };
    if (!row.title) {
      throw Object.assign(new Error('請填寫任務標題'), { status: 400 });
    }

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_agent_tasks')
        .insert(row)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    if (!Array.isArray(this.sim.agent_tasks)) this.sim.agent_tasks = [];
    this.sim.agent_tasks.unshift(row);
    this._saveSim();
    return row;
  }

  async updateAgentTask(id, patch) {
    const clean = { updated_at: new Date().toISOString() };
    const fields = [
      'agent_key',
      'task_type',
      'title',
      'description',
      'priority',
      'status',
      'input_payload',
      'output_payload',
      'human_feedback',
    ];
    for (const f of fields) {
      if (patch[f] !== undefined) clean[f] = patch[f];
    }
    if (clean.status) clean.status = String(clean.status).toUpperCase();
    if (clean.priority) clean.priority = String(clean.priority).toUpperCase();

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_agent_tasks')
        .update(clean)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const idx = (this.sim.agent_tasks || []).findIndex((t) => t.id === id);
    if (idx === -1) throw Object.assign(new Error('找不到此 Agent 任務'), { status: 404 });
    this.sim.agent_tasks[idx] = { ...this.sim.agent_tasks[idx], ...clean };
    this._saveSim();
    return this.sim.agent_tasks[idx];
  }

  // ==================== MARKETING LEADS (THREADS PATROL) ====================
  async listMarketingLeads({ status = '', q = '', limit = 100 } = {}) {
    let rows = [];
    if (this.mode === 'supabase') {
      let query = this.sb
        .from('shiftcraft_marketing_leads')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (status) query = query.eq('status', status.toUpperCase());
      const { data, error } = await query;
      if (error) throw error;
      rows = data || [];
    } else {
      if (!Array.isArray(this.sim.marketing_leads)) this.sim.marketing_leads = [];
      rows = [...this.sim.marketing_leads].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      if (status) rows = rows.filter((l) => l.status === status.toUpperCase());
      rows = rows.slice(0, limit);
    }

    if (q) {
      const term = q.trim().toLowerCase();
      rows = rows.filter(
        (l) =>
          (l.post_text || '').toLowerCase().includes(term) ||
          (l.author_handle || '').toLowerCase().includes(term) ||
          (l.author_name || '').toLowerCase().includes(term) ||
          (l.detected_pain_point || '').toLowerCase().includes(term) ||
          (l.draft_reply || '').toLowerCase().includes(term)
      );
    }
    return rows;
  }

  async getMarketingLead(id) {
    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_marketing_leads')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return data;
    }
    return (this.sim.marketing_leads || []).find((l) => l.id === id) || null;
  }

  async createMarketingLead(input) {
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      platform: String(input.platform || 'THREADS').toUpperCase(),
      external_post_id: String(input.external_post_id || ''),
      post_url: String(input.post_url || ''),
      author_handle: String(input.author_handle || '@threads_user'),
      author_name: String(input.author_name || input.author_handle || 'Threads 餐飲經營者'),
      post_text: String(input.post_text || '').trim(),
      matched_keywords: Array.isArray(input.matched_keywords) ? input.matched_keywords : [],
      detected_pain_point: String(input.detected_pain_point || ''),
      pain_summary: String(input.pain_summary || ''),
      relevance_score: Number(input.relevance_score || 75),
      reply_style: String(input.reply_style || 'PEER_SHARE').toUpperCase(),
      draft_reply: String(input.draft_reply || ''),
      human_likeness_score: Number(input.human_likeness_score || 88),
      ai_smell_warnings: Array.isArray(input.ai_smell_warnings) ? input.ai_smell_warnings : [],
      status: String(input.status || 'PENDING_REVIEW').toUpperCase(),
      published_reply_id: String(input.published_reply_id || ''),
      posted_at: input.posted_at || null,
      notes: String(input.notes || ''),
      created_at: now,
      updated_at: now,
    };

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_marketing_leads')
        .insert(row)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    if (!Array.isArray(this.sim.marketing_leads)) this.sim.marketing_leads = [];
    this.sim.marketing_leads.unshift(row);
    this._saveSim();
    return row;
  }

  async updateMarketingLead(id, patch) {
    const clean = { updated_at: new Date().toISOString() };
    const fields = [
      'post_url',
      'author_handle',
      'author_name',
      'detected_pain_point',
      'pain_summary',
      'relevance_score',
      'reply_style',
      'draft_reply',
      'human_likeness_score',
      'ai_smell_warnings',
      'status',
      'published_reply_id',
      'posted_at',
      'notes',
    ];
    for (const f of fields) {
      if (patch[f] !== undefined) clean[f] = patch[f];
    }
    if (clean.status) clean.status = String(clean.status).toUpperCase();

    if (this.mode === 'supabase') {
      const { data, error } = await this.sb
        .from('shiftcraft_marketing_leads')
        .update(clean)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const idx = (this.sim.marketing_leads || []).findIndex((l) => l.id === id);
    if (idx === -1) throw Object.assign(new Error('找不到此 Threads 潛在客戶紀錄'), { status: 404 });
    this.sim.marketing_leads[idx] = { ...this.sim.marketing_leads[idx], ...clean };
    this._saveSim();
    return this.sim.marketing_leads[idx];
  }
}

module.exports = { Store, PLAN_RANK, PLAN_LABELS, DEFAULT_TEMPLATES };
