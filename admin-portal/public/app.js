const TOKEN_KEY = 'sc_admin_token';

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  tab: 'overview',
  status: null,
  overview: null,
  accounts: [],
  accountFilters: { q: '', status: '', plan: '' },
  subscriptions: [],
  threads: [],
  threadFilters: { q: '', status: '', channel: '', issue_category: '', customer_email: '' },
  activeThreadId: null,
  activeThreadDetail: null,
  trackerSummary: null,
  trackerReports: [],
  activeReportId: null,
  templates: [],
  auditLogs: [],
};

const PLAN_LABEL = {
  STARTER: '基本版',
  PRO: '進階版',
  ENTERPRISE: '企業頂級版',
};

const CHANNEL_BADGE = {
  EMAIL: ['Email', 'badge-neutral'],
  AI_CHAT: ['AI 客服', 'badge-info'],
  AUTO_MAIL: ['系統信', 'badge-neutral'],
};

const ISSUE_CAT_LABEL = {
  SCHEDULING: '排班規則',
  ATTENDANCE_LINE: 'LINE 打卡',
  PAYROLL: '薪資報表',
  BILLING: '方案帳務',
  ACCOUNT: '帳號多店',
  BUG: '系統異常',
  FEATURE_REQUEST: '功能建議',
  OTHER: '一般詢問',
};

const SEVERITY_BADGE = {
  HIGH: ['高優先', 'badge-danger'],
  MEDIUM: ['中優先', 'badge-warn'],
  LOW: ['一般', 'badge-neutral'],
};

const STATUS_BADGE = {
  ACTIVE: ['正式付費', 'badge-ok'],
  TRIAL: ['1個月試用', 'badge-warn'],
  SUSPENDED: ['已停權', 'badge-danger'],
  OPEN: ['待處理', 'badge-danger'],
  PENDING: ['等待回覆', 'badge-warn'],
  RESOLVED: ['已結案', 'badge-ok'],
  SENT: ['已寄出', 'badge-neutral'],
};

const EVENT_LABEL = {
  TRIAL_STARTED: ['開始試用', 'badge-neutral'],
  FIRST_SUBSCRIPTION: ['初次訂閱', 'badge-ok'],
  PLAN_UPGRADE: ['方案升級', 'badge-info'],
  PLAN_RENEWAL: ['續約', 'badge-ok'],
  PLAN_DOWNGRADE: ['方案調降', 'badge-warn'],
  SUSPENDED: ['停權', 'badge-danger'],
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-TW', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function badgeHtml(map, key) {
  const [label, cls] = map[key] || [key || '—', 'badge-neutral'];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function showToast(msg) {
  const root = document.getElementById('toast-root');
  root.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    root.innerHTML = '';
  }, 3600);
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const resp = await fetch(path, { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (resp.status === 401 && path !== '/api/auth/login') {
    logout();
    throw new Error('登入逾時，請重新登入');
  }
  if (!resp.ok) {
    throw new Error(data.error || `請求失敗 (${resp.status})`);
  }
  return data;
}

function logout() {
  state.token = '';
  localStorage.removeItem(TOKEN_KEY);
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
}

async function initApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  try {
    state.status = await api('/api/v1/status');
    renderEnvPill();
    const qs = new URLSearchParams(window.location.search);
    const qTab = qs.get('tab');
    const qSub = qs.get('subtab');
    if (qTab) state.tab = qTab;
    if (qSub && typeof agentsUiState !== 'undefined') agentsUiState.subtab = qSub;
    if (qTab || qSub) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    await switchTab(state.tab);
  } catch (err) {
    showToast(err.message);
  }
}

function renderEnvPill() {
  const dot = document.getElementById('env-dot');
  const txt = document.getElementById('env-text');
  if (!state.status) return;
  const isLive = state.status.mode === 'supabase';
  dot.className = isLive ? 'status-dot' : 'status-dot sim';
  txt.textContent = `${isLive ? 'Supabase 連線中' : '模擬測試模式'} · 信件:${state.status.email_provider}`;
}

async function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });

  const titles = {
    overview: '總覽',
    agents: 'AI 營運團隊指揮中心（行銷 / 客服 / 工程師）',
    accounts: '客戶帳號管理',
    subscriptions: '訂閱與升級紀錄',
    inbox: '客服與問題檔案（Email + AI 客服）',
    tracker: '問題追蹤 AI Agent & 改善報告',
    automation: '自動信件與 AI Agent API',
  };
  document.getElementById('page-title').textContent = titles[tab] || '管理系統';

  const container = document.getElementById('content-container');
  container.innerHTML = `<div class="empty-state">載入資料中…</div>`;

  try {
    if (tab === 'overview') await loadOverview();
    if (tab === 'agents') await loadAgentsHub();
    if (tab === 'accounts') await loadAccounts();
    if (tab === 'subscriptions') await loadSubscriptions();
    if (tab === 'inbox') await loadInbox();
    if (tab === 'tracker') await loadTracker();
    if (tab === 'automation') await loadAutomation();
  } catch (err) {
    console.error('[switchTab error]', err);
    container.innerHTML = `
      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">無法載入此頁面資料</h2></div>
        <div class="panel-body">
          <div style="color:var(--danger-text);font-weight:600;margin-bottom:8px;">錯誤訊息：${esc(err.message)}</div>
          <div class="cell-sub" style="line-height:1.7;">
            常見原因：<br/>
            1. 尚未在 Supabase SQL Editor 執行最新 <code>admin-portal/supabase-admin-schema.sql</code> 建立管理系統與 AI Agent 資料表。<br/>
            2. Cloud Run 的 <code>SUPABASE_SERVICE_ROLE_KEY</code> 貼成了 <code>anon / publishable</code> key（請確認使用 <code>service_role</code> 或 <code>sb_secret_...</code>）。
          </div>
        </div>
      </div>
    `;
    showToast(err.message);
  }
}

function updateInboxBadge(count) {
  const badge = document.getElementById('nav-inbox-badge');
  if (count > 0) {
    badge.textContent = count;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

// ==================== OVERVIEW ====================
async function loadOverview() {
  const data = await api('/api/v1/overview');
  state.overview = data;
  updateInboxBadge(data.kpi.openTickets);

  const agSum = data.agentSummary || {};
  if (typeof updateAgentsBadge === 'function') {
    updateAgentsBadge((agSum.pendingApprovalTasks || 0) + (agSum.queuedTasks || 0) + (agSum.pendingLeads || 0));
  }

  document.getElementById('topbar-actions').innerHTML = `
    <button class="btn" id="btn-quick-agents">🤖 進入 AI 營運指揮中心</button>
    <button class="btn" id="btn-quick-sub">記錄訂閱 / 升級</button>
    <button class="btn btn-primary" id="btn-quick-add">+ 新增客戶帳號</button>
  `;
  document.getElementById('btn-quick-agents').onclick = () => switchTab('agents');
  document.getElementById('btn-quick-add').onclick = () => openCreateAccountModal();
  document.getElementById('btn-quick-sub').onclick = () => openSubscribeModal();

  const k = data.kpi;
  const agList = agSum.agents || [];
  const container = document.getElementById('content-container');
  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">總品牌客戶數</div>
        <div class="kpi-value">${k.totalAccounts}</div>
        <div class="kpi-sub">停權帳號：${k.suspendedAccounts}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">正式付費中</div>
        <div class="kpi-value">${k.activeAccounts}</div>
        <div class="kpi-sub">近期登錄收款 NT$${k.recentRevenueTwd.toLocaleString()}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">1 個月試用中</div>
        <div class="kpi-value">${k.trialAccounts}</div>
        <div class="kpi-sub">可追蹤轉換正式訂閱</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">待處理客服信</div>
        <div class="kpi-value">${k.openTickets}</div>
        <div class="kpi-sub">包含未結案對話串</div>
      </div>
    </div>

    ${
      agList.length
        ? `<div class="panel" style="margin-bottom:20px;">
            <div class="panel-header">
              <h2 class="panel-title">🤖 AI 營運團隊即時狀態（行銷 · 客服 · 工程師）</h2>
              <div class="toolbar-group">
                <button class="btn btn-sm" id="ov-open-threads">🧵 Threads 待審 (${agSum.pendingLeads || 0})</button>
                <button class="btn btn-sm" id="ov-open-eng">🛠️ 工程任務 (${agSum.engineerOpenTasks || 0})</button>
                <button class="btn btn-sm btn-primary" id="ov-open-hub">管理所有 Agent 任務</button>
              </div>
            </div>
            <div class="panel-body" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;">
              ${agList
                .map((ag) => {
                  const icon = ag.agent_key === 'marketing' ? '📣' : ag.agent_key === 'support' ? '🎧' : '🛠️';
                  return `
                    <div class="template-card" style="margin:0;cursor:pointer;" data-ov-agent="${esc(ag.agent_key)}">
                      <div class="toolbar" style="margin-bottom:6px;">
                        <strong>${icon} ${esc(ag.display_name)}</strong>
                        <span class="badge ${ag.enabled ? 'badge-ok' : 'badge-neutral'}">${ag.enabled ? '運作中' : '已暫停'}</span>
                      </div>
                      <div class="cell-sub" style="margin-bottom:6px;">${esc(ag.role_title)}</div>
                      <div class="cell-sub">進行中／待審任務：<strong>${ag.active_tasks || 0}</strong> 筆</div>
                    </div>`;
                })
                .join('')}
            </div>
          </div>`
        : ''
    }

    <div class="two-col">
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">最近訂閱與方案升級</h2>
          <button class="btn btn-ghost btn-sm" id="link-all-subs">查看全部</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>客戶</th>
                <th>動作</th>
                <th>方案</th>
                <th>自動寄信</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.recentSubscriptions.length
                  ? data.recentSubscriptions
                      .map(
                        (s) => `
                  <tr>
                    <td>
                      <div class="cell-main">${esc(s.company_name || s.email)}</div>
                      <div class="cell-sub">${fmtDateTime(s.created_at)}</div>
                    </td>
                    <td>${badgeHtml(EVENT_LABEL, s.event_type)}</td>
                    <td>${esc(PLAN_LABEL[s.to_plan] || s.to_plan)}</td>
                    <td>
                      ${
                        s.welcome_email_sent || s.guide_email_sent
                          ? `<span class="badge badge-ok">歡迎信${s.welcome_email_sent ? '✓' : '—'} · 說明信${s.guide_email_sent ? '✓' : '—'}</span>`
                          : `<span class="cell-sub">—</span>`
                      }
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" class="empty-state">尚無訂閱紀錄</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">最新客服信件</h2>
          <button class="btn btn-ghost btn-sm" id="link-all-inbox">前往信箱</button>
        </div>
        <div>
          ${
            data.recentThreads.length
              ? data.recentThreads
                  .map(
                    (t) => `
                <div class="thread-item" data-open-thread="${esc(t.thread_id)}">
                  <div class="thread-top">
                    <span class="thread-sender">${esc(t.customer_name || t.customer_email)}</span>
                    ${badgeHtml(STATUS_BADGE, t.status)}
                  </div>
                  <div class="thread-subject">${esc(t.subject)}</div>
                  <div class="thread-snippet">${esc(t.last_snippet)}</div>
                </div>`
                  )
                  .join('')
              : `<div class="empty-state">尚無客服信件</div>`
          }
        </div>
      </div>
    </div>
  `;

  document.getElementById('link-all-subs').onclick = () => switchTab('subscriptions');
  document.getElementById('link-all-inbox').onclick = () => switchTab('inbox');
  const ovThreads = document.getElementById('ov-open-threads');
  if (ovThreads) {
    ovThreads.onclick = () => {
      agentsUiState.subtab = 'threads';
      switchTab('agents');
    };
  }
  const ovEng = document.getElementById('ov-open-eng');
  if (ovEng) {
    ovEng.onclick = () => {
      agentsUiState.subtab = 'engineer';
      switchTab('agents');
    };
  }
  const ovHub = document.getElementById('ov-open-hub');
  if (ovHub) {
    ovHub.onclick = () => {
      agentsUiState.subtab = 'tasks';
      switchTab('agents');
    };
  }
  container.querySelectorAll('[data-ov-agent]').forEach((card) => {
    card.onclick = () => {
      const k = card.dataset.ovAgent;
      agentsUiState.subtab = k === 'marketing' ? 'threads' : k === 'engineer' ? 'engineer' : 'tasks';
      switchTab('agents');
    };
  });
  container.querySelectorAll('[data-open-thread]').forEach((el) => {
    el.onclick = () => {
      state.activeThreadId = el.dataset.openThread;
      switchTab('inbox');
    };
  });
}

// ==================== ACCOUNTS ====================
async function loadAccounts() {
  const qs = new URLSearchParams(state.accountFilters).toString();
  const data = await api(`/api/v1/accounts?${qs}`);
  state.accounts = data.accounts || [];

  document.getElementById('topbar-actions').innerHTML = `
    <button class="btn btn-primary" id="btn-add-account">+ 新增客戶帳號</button>
  `;
  document.getElementById('btn-add-account').onclick = () => openCreateAccountModal();

  const container = document.getElementById('content-container');
  container.innerHTML = `
    <div class="toolbar">
      <div class="toolbar-group">
        <input id="acc-search" class="input input-inline" placeholder="搜尋品牌名稱、Email 或備註…" value="${esc(state.accountFilters.q)}" />
        <select id="acc-status" class="select select-inline">
          <option value="">全部狀態</option>
          <option value="ACTIVE" ${state.accountFilters.status === 'ACTIVE' ? 'selected' : ''}>正式付費</option>
          <option value="TRIAL" ${state.accountFilters.status === 'TRIAL' ? 'selected' : ''}>1個月試用</option>
          <option value="SUSPENDED" ${state.accountFilters.status === 'SUSPENDED' ? 'selected' : ''}>已停權</option>
        </select>
        <select id="acc-plan" class="select select-inline">
          <option value="">全部方案</option>
          <option value="STARTER" ${state.accountFilters.plan === 'STARTER' ? 'selected' : ''}>基本版</option>
          <option value="PRO" ${state.accountFilters.plan === 'PRO' ? 'selected' : ''}>進階版</option>
          <option value="ENTERPRISE" ${state.accountFilters.plan === 'ENTERPRISE' ? 'selected' : ''}>企業頂級版</option>
        </select>
      </div>
      <div class="cell-sub">共 ${state.accounts.length} 筆帳號</div>
    </div>

    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>品牌與帳號</th>
              <th>方案 / 門市上限</th>
              <th>訂閱狀態</th>
              <th>到期日</th>
              <th>備註</th>
              <th style="text-align:right;">操作</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.accounts.length
                ? state.accounts
                    .map(
                      (a) => `
                <tr>
                  <td>
                    <div class="cell-main">${esc(a.company_name)}</div>
                    <div class="cell-sub mono">${esc(a.email)}</div>
                  </td>
                  <td>
                    <div class="cell-main">${esc(PLAN_LABEL[a.plan_code] || a.plan_code)}</div>
                    <div class="cell-sub">${a.billing_cycle === 'YEARLY' ? '年繳' : '月繳'} · 上限 ${a.max_stores} 店</div>
                  </td>
                  <td>${badgeHtml(STATUS_BADGE, a.sub_status)}</td>
                  <td>
                    <div>${a.sub_status === 'ACTIVE' ? fmtDate(a.paid_until) : fmtDate(a.trial_ends_at)}</div>
                    <div class="cell-sub">${a.sub_status === 'ACTIVE' ? '付費到期' : '試用到期'}</div>
                  </td>
                  <td style="max-width:220px;"><span class="cell-sub">${esc(a.note || '—')}</span></td>
                  <td style="text-align:right;white-space:nowrap;">
                    <button class="btn btn-sm btn-primary" data-sub-email="${esc(a.email)}">
                      ${a.sub_status === 'ACTIVE' ? '升級 / 續約' : '開通訂閱'}
                    </button>
                    <button class="btn btn-sm" data-issues-email="${esc(a.email)}">問題檔案</button>
                    <button class="btn btn-sm" data-edit-email="${esc(a.email)}">編輯</button>
                  </td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="6" class="empty-state">找不到符合條件的客戶帳號</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  let searchTimer;
  document.getElementById('acc-search').oninput = (e) => {
    state.accountFilters.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadAccounts, 250);
  };
  document.getElementById('acc-status').onchange = (e) => {
    state.accountFilters.status = e.target.value;
    loadAccounts();
  };
  document.getElementById('acc-plan').onchange = (e) => {
    state.accountFilters.plan = e.target.value;
    loadAccounts();
  };

  container.querySelectorAll('[data-sub-email]').forEach((btn) => {
    btn.onclick = () => openSubscribeModal(btn.dataset.subEmail);
  });
  container.querySelectorAll('[data-issues-email]').forEach((btn) => {
    btn.onclick = () => {
      state.threadFilters = { q: '', status: '', channel: '', issue_category: '', customer_email: btn.dataset.issuesEmail };
      state.activeThreadId = null;
      switchTab('inbox');
    };
  });
  container.querySelectorAll('[data-edit-email]').forEach((btn) => {
    btn.onclick = () => {
      const acc = state.accounts.find((x) => x.email === btn.dataset.editEmail);
      if (acc) openEditAccountModal(acc);
    };
  });
}

// ==================== SUBSCRIPTIONS ====================
async function loadSubscriptions() {
  const data = await api('/api/v1/subscriptions?limit=100');
  state.subscriptions = data.subscriptions || [];

  document.getElementById('topbar-actions').innerHTML = `
    <button class="btn btn-primary" id="btn-record-sub">+ 記錄訂閱 / 升級方案</button>
  `;
  document.getElementById('btn-record-sub').onclick = () => openSubscribeModal();

  const container = document.getElementById('content-container');
  container.innerHTML = `
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>時間</th>
              <th>客戶品牌</th>
              <th>類型</th>
              <th>方案異動</th>
              <th>金額 (TWD)</th>
              <th>自動信件狀態</th>
              <th>執行者</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.subscriptions.length
                ? state.subscriptions
                    .map(
                      (s) => `
                <tr>
                  <td class="cell-sub">${fmtDateTime(s.created_at)}</td>
                  <td>
                    <div class="cell-main">${esc(s.company_name || s.email)}</div>
                    <div class="cell-sub mono">${esc(s.email)}</div>
                  </td>
                  <td>${badgeHtml(EVENT_LABEL, s.event_type)}</td>
                  <td>
                    <div>${s.from_plan ? `${esc(s.from_plan)} → ` : ''}<strong>${esc(s.to_plan)}</strong></div>
                    <div class="cell-sub">${s.billing_cycle === 'YEARLY' ? '年繳' : '月繳'} · ${s.max_stores} 店${s.payment_ref ? ` · ${esc(s.payment_ref)}` : ''}</div>
                  </td>
                  <td class="mono">${s.amount_twd ? `NT$${Number(s.amount_twd).toLocaleString()}` : '—'}</td>
                  <td>
                    ${
                      s.welcome_email_sent || s.guide_email_sent
                        ? `<span class="badge badge-ok">歡迎信 ${s.welcome_email_sent ? '✓' : '—'} / 說明信 ${s.guide_email_sent ? '✓' : '—'}</span>`
                        : `<span class="cell-sub">未觸發</span>`
                    }
                  </td>
                  <td>
                    ${
                      String(s.actor || '').startsWith('ai-agent')
                        ? `<span class="badge badge-info">${esc(s.actor)}</span>`
                        : `<span class="badge badge-neutral">${esc(s.actor || 'admin')}</span>`
                    }
                  </td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="7" class="empty-state">尚無訂閱紀錄</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ==================== SUPPORT INBOX ====================
async function loadInbox() {
  const qs = new URLSearchParams(state.threadFilters).toString();
  const data = await api(`/api/v1/emails/threads?${qs}`);
  state.threads = data.threads || [];

  const openCount = state.threads.filter((t) => t.status === 'OPEN' || t.status === 'PENDING').length;
  if (!state.threadFilters.status && !state.threadFilters.q) updateInboxBadge(openCount);

  if (!state.activeThreadId && state.threads.length) {
    state.activeThreadId = state.threads[0].thread_id;
  }

  document.getElementById('topbar-actions').innerHTML = `
    <button class="btn" id="btn-sim-inbound">模擬客戶來信</button>
    <button class="btn btn-primary" id="btn-compose-email">+ 撰寫客服信</button>
  `;
  document.getElementById('btn-compose-email').onclick = () => openComposeEmailModal();
  document.getElementById('btn-sim-inbound').onclick = () => openSimulateInboundModal();

  const container = document.getElementById('content-container');
  container.innerHTML = `
    ${
      state.threadFilters.customer_email
        ? `<div class="toolbar">
            <div class="toolbar-group">
              <span class="badge badge-info">篩選客戶專屬問題檔案：${esc(state.threadFilters.customer_email)}</span>
              <button class="btn btn-sm" id="btn-clear-customer-filter">顯示全部客戶</button>
            </div>
          </div>`
        : ''
    }
    <div class="inbox-layout">
      <div class="inbox-list">
        <div class="inbox-list-head">
          <input id="inbox-search" class="input" placeholder="搜尋問題主旨、內容或客戶 Email…" value="${esc(state.threadFilters.q)}" />
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select id="inbox-channel" class="select">
              <option value="">全部來源管道</option>
              <option value="AI_CHAT" ${state.threadFilters.channel === 'AI_CHAT' ? 'selected' : ''}>AI 客服機器人</option>
              <option value="EMAIL" ${state.threadFilters.channel === 'EMAIL' ? 'selected' : ''}>Email 客服信</option>
              <option value="AUTO_MAIL" ${state.threadFilters.channel === 'AUTO_MAIL' ? 'selected' : ''}>系統自動信</option>
            </select>
            <select id="inbox-status" class="select">
              <option value="">全部狀態</option>
              <option value="OPEN" ${state.threadFilters.status === 'OPEN' ? 'selected' : ''}>待處理</option>
              <option value="PENDING" ${state.threadFilters.status === 'PENDING' ? 'selected' : ''}>等待回覆</option>
              <option value="RESOLVED" ${state.threadFilters.status === 'RESOLVED' ? 'selected' : ''}>已結案</option>
            </select>
          </div>
          <select id="inbox-issue-cat" class="select">
            <option value="">全部問題分類</option>
            ${Object.entries(ISSUE_CAT_LABEL)
              .map(
                ([k, label]) =>
                  `<option value="${k}" ${state.threadFilters.issue_category === k ? 'selected' : ''}>${esc(label)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="inbox-items" id="inbox-items">
          ${
            state.threads.length
              ? state.threads
                  .map(
                    (t) => `
                <div class="thread-item ${t.thread_id === state.activeThreadId ? 'active' : ''}" data-thread="${esc(t.thread_id)}">
                  <div class="thread-top">
                    <span class="thread-sender">${esc(t.customer_name || t.customer_email)}</span>
                    <span class="thread-time">${fmtDateTime(t.last_at)}</span>
                  </div>
                  <div class="thread-top">
                    <span class="thread-subject">${esc(t.subject)}</span>
                  </div>
                  <div class="toolbar-group" style="margin:4px 0 3px;">
                    ${badgeHtml(CHANNEL_BADGE, t.channel || 'EMAIL')}
                    ${t.issue_category && t.issue_category !== 'OTHER' ? `<span class="badge badge-neutral">${esc(ISSUE_CAT_LABEL[t.issue_category] || t.issue_category)}</span>` : ''}
                    ${t.severity === 'HIGH' ? badgeHtml(SEVERITY_BADGE, 'HIGH') : ''}
                    ${badgeHtml(STATUS_BADGE, t.status)}
                  </div>
                  <div class="thread-snippet">${esc(t.last_snippet)}</div>
                </div>`
                  )
                  .join('')
              : `<div class="empty-state">目前沒有符合條件的紀錄</div>`
          }
        </div>
      </div>

      <div class="inbox-detail" id="inbox-detail">
        <div class="empty-state">請從左側選擇一筆客戶問題或信件</div>
      </div>
    </div>
  `;

  const clrBtn = document.getElementById('btn-clear-customer-filter');
  if (clrBtn) {
    clrBtn.onclick = () => {
      state.threadFilters.customer_email = '';
      state.activeThreadId = null;
      loadInbox();
    };
  }

  let timer;
  document.getElementById('inbox-search').oninput = (e) => {
    state.threadFilters.q = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(loadInbox, 250);
  };
  document.getElementById('inbox-channel').onchange = (e) => {
    state.threadFilters.channel = e.target.value;
    state.activeThreadId = null;
    loadInbox();
  };
  document.getElementById('inbox-status').onchange = (e) => {
    state.threadFilters.status = e.target.value;
    state.activeThreadId = null;
    loadInbox();
  };
  document.getElementById('inbox-issue-cat').onchange = (e) => {
    state.threadFilters.issue_category = e.target.value;
    state.activeThreadId = null;
    loadInbox();
  };

  container.querySelectorAll('[data-thread]').forEach((el) => {
    el.onclick = () => {
      state.activeThreadId = el.dataset.thread;
      container.querySelectorAll('[data-thread]').forEach((x) => x.classList.remove('active'));
      el.classList.add('active');
      renderThreadDetail(state.activeThreadId);
    };
  });

  if (state.activeThreadId) {
    await renderThreadDetail(state.activeThreadId);
  }
}

// ==================== ISSUE TRACKER AI AGENT & IMPROVEMENT REPORTS ====================
async function loadTracker() {
  const [summary, repRes] = await Promise.all([
    api('/api/v1/agent/issues/summary'),
    api('/api/v1/agent/reports?limit=20'),
  ]);
  state.trackerSummary = summary;
  state.trackerReports = repRes.reports || [];
  if (!state.activeReportId && state.trackerReports.length) {
    state.activeReportId = state.trackerReports[0].id;
  }

  document.getElementById('topbar-actions').innerHTML = `
    <button class="btn btn-primary" id="btn-gen-report">一鍵生成《系統問題改善報告》</button>
  `;
  document.getElementById('btn-gen-report').onclick = async () => {
    const btn = document.getElementById('btn-gen-report');
    btn.disabled = true;
    btn.textContent = 'AI Agent 分析中…';
    try {
      const res = await api('/api/v1/agent/improvement-report', {
        method: 'POST',
        body: JSON.stringify({ period_label: '全部期間（含 AI 客服 + Email）' }),
      });
      state.activeReportId = res.report.id;
      showToast(`已生成《${res.report.title}》`);
      await loadTracker();
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
      btn.textContent = '一鍵生成《系統問題改善報告》';
    }
  };

  const activeReport = state.trackerReports.find((r) => r.id === state.activeReportId) || state.trackerReports[0] || null;
  const highCount = (summary.priority_queue || []).filter((i) => i.severity === 'HIGH').length;

  const container = document.getElementById('content-container');
  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">累計客戶問題檔案</div>
        <div class="kpi-value">${summary.total_issues}</div>
        <div class="kpi-sub">AI 客服 ${summary.ai_chat_count} 筆 · Email ${summary.email_count} 筆</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">待追蹤未結案</div>
        <div class="kpi-value">${summary.unresolved_count}</div>
        <div class="kpi-sub">含高優先異常 ${highCount} 筆</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">AI 客服自助解決率</div>
        <div class="kpi-value">${summary.ai_resolution_rate}%</div>
        <div class="kpi-sub">已自助解決 ${summary.ai_resolved_count} 筆</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">已生成改善報告</div>
        <div class="kpi-value">${state.trackerReports.length}</div>
        <div class="kpi-sub">可下載 Markdown 供系統改進</div>
      </div>
    </div>

    <div class="two-col" style="margin-bottom:20px;align-items:start;">
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">問題分類熱點（Email + AI 客服）</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>問題分類</th><th>總數</th><th>未結案</th><th>影響品牌</th></tr>
            </thead>
            <tbody>
              ${
                (summary.top_categories || []).length
                  ? summary.top_categories
                      .map(
                        (c) => `
                  <tr>
                    <td><strong>${esc(c.label)}</strong></td>
                    <td class="mono">${c.count}</td>
                    <td>${c.unresolved > 0 ? `<span class="badge badge-danger">${c.unresolved}</span>` : `<span class="badge badge-ok">0</span>`}</td>
                    <td class="cell-sub">${esc((c.brands || []).join('、'))}</td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" class="empty-state">尚無問題資料</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">客戶專屬問題檔案總覽</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>客戶品牌</th><th>AI 客服</th><th>Email</th><th>待處理</th><th style="text-align:right;">操作</th></tr>
            </thead>
            <tbody>
              ${
                (summary.brand_heatmap || []).length
                  ? summary.brand_heatmap
                      .map(
                        (b) => `
                  <tr>
                    <td>
                      <div class="cell-main">${esc(b.company_name)}</div>
                      <div class="cell-sub mono">${esc(b.email)}</div>
                    </td>
                    <td class="mono">${b.ai_chat}</td>
                    <td class="mono">${b.email_count}</td>
                    <td>${b.open > 0 ? `<span class="badge badge-danger">${b.open}</span>` : `<span class="badge badge-ok">0</span>`}</td>
                    <td style="text-align:right;">
                      <button class="btn btn-sm" data-open-brand="${esc(b.email)}">查看檔案</button>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" class="empty-state">尚無資料</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">系統問題改善報告（Issue Tracker Agent 產出）</h2>
        <div class="toolbar-group">
          ${
            state.trackerReports.length > 1
              ? `<select id="report-selector" class="select select-inline">
                  ${state.trackerReports
                    .map(
                      (r) =>
                        `<option value="${esc(r.id)}" ${activeReport && r.id === activeReport.id ? 'selected' : ''}>${esc(r.title)} (${fmtDateTime(r.created_at)})</option>`
                    )
                    .join('')}
                </select>`
              : ''
          }
          ${
            activeReport
              ? `<button class="btn btn-sm" id="btn-copy-md">複製 Markdown</button>
                 <button class="btn btn-sm btn-primary" id="btn-dl-md">下載 .md 報告</button>`
              : ''
          }
        </div>
      </div>
      <div class="panel-body">
        ${
          activeReport
            ? `
              <div class="cell-sub" style="margin-bottom:14px;">
                <strong>${esc(activeReport.title)}</strong> · 產生時間：${fmtDateTime(activeReport.created_at)} · 執行者：${esc(activeReport.generated_by)}
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-bottom:16px;">
                ${(activeReport.pain_points || [])
                  .map(
                    (p, idx) => `
                  <div class="template-card" style="margin:0;">
                    <div class="toolbar" style="margin-bottom:6px;">
                      <strong>${esc(p.label)}</strong>
                      <span class="badge ${String(p.priority).startsWith('P0') ? 'badge-danger' : String(p.priority).startsWith('P1') ? 'badge-warn' : 'badge-info'}">${esc(p.priority)}</span>
                    </div>
                    <div class="cell-sub" style="margin-bottom:6px;">影響客戶：${esc((p.affected_brands || []).join('、'))}（${p.count} 筆）</div>
                    <div style="font-size:13px;margin-bottom:10px;"><strong>建議改進：</strong>${esc(p.recommended_fix)}</div>
                    <button class="btn btn-sm" data-report-handoff="${idx}">🛠️ 派工給工程師 Agent</button>
                  </div>`
                  )
                  .join('')}
              </div>
              <pre class="code-block" style="white-space:pre-wrap;max-height:360px;overflow-y:auto;">${esc(activeReport.markdown_report)}</pre>
            `
            : `<div class="empty-state">尚未生成改善報告，請點擊右上角「一鍵生成《系統問題改善報告》」，AI Agent 將自動分析所有客戶的 Email 與 AI 客服提問並產出可執行的系統改進建議！</div>`
        }
      </div>
    </div>
  `;

  container.querySelectorAll('[data-report-handoff]').forEach((btn) => {
    btn.onclick = async () => {
      if (!activeReport) return;
      const idx = Number(btn.dataset.reportHandoff);
      btn.disabled = true;
      btn.textContent = '轉派並診斷中…';
      try {
        await api(`/api/v1/agent/reports/${encodeURIComponent(activeReport.id)}/handoff-engineer`, {
          method: 'POST',
          body: JSON.stringify({ pain_point_index: idx, auto_analyze: true }),
        });
        showToast('已派工給工程師 Agent 並完成初步技術診斷！');
        agentsUiState.subtab = 'engineer';
        switchTab('agents');
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = '🛠️ 派工給工程師 Agent';
      }
    };
  });

  container.querySelectorAll('[data-open-brand]').forEach((btn) => {
    btn.onclick = () => {
      state.threadFilters = { q: '', status: '', channel: '', issue_category: '', customer_email: btn.dataset.openBrand };
      state.activeThreadId = null;
      switchTab('inbox');
    };
  });

  const sel = document.getElementById('report-selector');
  if (sel) {
    sel.onchange = (e) => {
      state.activeReportId = e.target.value;
      loadTracker();
    };
  }

  const copyBtn = document.getElementById('btn-copy-md');
  if (copyBtn && activeReport) {
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(activeReport.markdown_report);
        showToast('已複製 Markdown 改善報告');
      } catch {
        showToast('請手動選取下方報告複製');
      }
    };
  }

  const dlBtn = document.getElementById('btn-dl-md');
  if (dlBtn && activeReport) {
    dlBtn.onclick = () => {
      const blob = new Blob([activeReport.markdown_report], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shiftcraft-improvement-report-${new Date().toISOString().slice(0, 10)}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已下載系統問題改善報告 (.md)');
    };
  }
}

async function renderThreadDetail(threadId) {
  const detailEl = document.getElementById('inbox-detail');
  if (!detailEl) return;
  try {
    const data = await api(`/api/v1/emails/threads/${encodeURIComponent(threadId)}`);
    state.activeThreadDetail = data;
    const msgs = data.messages || [];
    if (!msgs.length) {
      detailEl.innerHTML = `<div class="empty-state">此對話串無內容</div>`;
      return;
    }
    const first = msgs[0];
    const last = msgs[msgs.length - 1];
    const acc = data.account;

    detailEl.innerHTML = `
      <div class="inbox-detail-head">
        <div>
          <div style="font-weight:700;font-size:15.5px;">${esc(first.subject)}</div>
          <div class="cell-sub">${esc(first.customer_name || '')} &lt;${esc(first.customer_email)}&gt;</div>
        </div>
        <div class="toolbar-group">
          ${badgeHtml(STATUS_BADGE, last.status)}
          <button class="btn btn-sm" id="btn-handoff-eng" title="將此客戶問題轉派給工程師 Agent 排查修改系統">🛠️ 轉派工程師</button>
          ${
            last.status !== 'RESOLVED'
              ? `<button class="btn btn-sm" id="btn-mark-resolved">標記結案</button>`
              : `<button class="btn btn-sm" id="btn-reopen">重新開啟</button>`
          }
        </div>
      </div>

      ${
        acc
          ? `<div class="customer-context-bar">
              <div>
                <strong>${esc(acc.company_name)}</strong> ·
                ${esc(PLAN_LABEL[acc.plan_code] || acc.plan_code)} ·
                上限 ${acc.max_stores} 店 ·
                ${badgeHtml(STATUS_BADGE, acc.sub_status)}
              </div>
              <button class="btn btn-sm" id="btn-ctx-sub">開通 / 升級此客戶</button>
            </div>`
          : `<div class="customer-context-bar">尚未對應至既有客戶帳號（${esc(first.customer_email)}）</div>`
      }

      <div class="messages-scroll" id="messages-scroll">
        ${msgs
          .map(
            (m) => `
          <div class="msg-bubble ${m.direction === 'OUTBOUND' ? 'outbound' : ''}">
            <div class="msg-meta">
              <span>${m.direction === 'OUTBOUND' ? `寄出 (${esc(m.sent_by)})` : `客戶來信`} · ${esc(m.category)}</span>
              <span>${fmtDateTime(m.created_at)}</span>
            </div>
            <div>${esc(m.body_text)}</div>
          </div>`
          )
          .join('')}
      </div>

      <form class="reply-box" id="reply-form">
        <textarea id="reply-text" class="textarea" rows="3" placeholder="輸入回覆內容…（或點右下角讓客服 Agent 幫你擬草稿）" required></textarea>
        <div class="toolbar" style="margin:0;">
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-secondary);cursor:pointer;">
            <input id="reply-resolve" type="checkbox" checked />
            寄出後自動標記為已結案
          </label>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="btn-ai-draft-reply">🤖 客服 Agent 擬草稿</button>
            <button type="submit" class="btn btn-primary btn-sm">寄出回覆</button>
          </div>
        </div>
      </form>
    `;

    const scroll = document.getElementById('messages-scroll');
    scroll.scrollTop = scroll.scrollHeight;

    const btnHandoffEng = document.getElementById('btn-handoff-eng');
    if (btnHandoffEng) {
      btnHandoffEng.onclick = async () => {
        btnHandoffEng.disabled = true;
        btnHandoffEng.textContent = '轉派診斷中…';
        try {
          await api(`/api/v1/emails/threads/${encodeURIComponent(threadId)}/handoff-engineer`, {
            method: 'POST',
            body: JSON.stringify({ auto_analyze: true }),
          });
          showToast('已轉派給工程師 Agent 並產出技術診斷方案！');
          agentsUiState.subtab = 'engineer';
          switchTab('agents');
        } catch (err) {
          showToast(err.message);
          btnHandoffEng.disabled = false;
          btnHandoffEng.textContent = '🛠️ 轉派工程師';
        }
      };
    }

    const btnAiDraft = document.getElementById('btn-ai-draft-reply');
    if (btnAiDraft) {
      btnAiDraft.onclick = async () => {
        btnAiDraft.disabled = true;
        btnAiDraft.textContent = '撰寫中…';
        try {
          const draft = await api(`/api/v1/emails/threads/${encodeURIComponent(threadId)}/ai-draft`, {
            method: 'POST',
          });
          document.getElementById('reply-text').value = draft.reply || '';
          showToast('客服 Agent 已擬好回覆草稿，確認後即可寄出！');
        } catch (err) {
          showToast(err.message);
        } finally {
          btnAiDraft.disabled = false;
          btnAiDraft.textContent = '🤖 客服 Agent 擬草稿';
        }
      };
    }

    const btnRes = document.getElementById('btn-mark-resolved');
    if (btnRes) {
      btnRes.onclick = async () => {
        await api(`/api/v1/emails/threads/${encodeURIComponent(threadId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'RESOLVED' }),
        });
        showToast('已標記為結案');
        await loadInbox();
      };
    }
    const btnReopen = document.getElementById('btn-reopen');
    if (btnReopen) {
      btnReopen.onclick = async () => {
        await api(`/api/v1/emails/threads/${encodeURIComponent(threadId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'OPEN' }),
        });
        showToast('已重新開啟對話');
        await loadInbox();
      };
    }
    const btnCtxSub = document.getElementById('btn-ctx-sub');
    if (btnCtxSub && acc) {
      btnCtxSub.onclick = () => openSubscribeModal(acc.email);
    }

    document.getElementById('reply-form').onsubmit = async (e) => {
      e.preventDefault();
      const bodyText = document.getElementById('reply-text').value.trim();
      const markResolved = document.getElementById('reply-resolve').checked;
      if (!bodyText) return;
      await api('/api/v1/emails/send', {
        method: 'POST',
        body: JSON.stringify({
          to: first.customer_email,
          subject: first.subject.startsWith('Re:') ? first.subject : `Re: ${first.subject}`,
          body_text: bodyText,
          thread_id: threadId,
          mark_resolved: markResolved,
        }),
      });
      showToast('已寄出客服回覆');
      await loadInbox();
    };
  } catch (err) {
    detailEl.innerHTML = `<div class="empty-state">${esc(err.message)}</div>`;
  }
}

// ==================== AUTOMATION & AI AGENT ====================
async function loadAutomation() {
  const [tplRes, logRes] = await Promise.all([
    api('/api/v1/templates'),
    api('/api/v1/audit-logs?limit=40'),
  ]);
  state.templates = tplRes.templates || [];
  state.auditLogs = logRes.logs || [];

  document.getElementById('topbar-actions').innerHTML = `
    <a class="btn" href="/api/v1/openapi.json" target="_blank" rel="noopener">開啟 OpenAPI 3.1 JSON</a>
  `;

  const origin = window.location.origin;
  const apiKey = state.status?.agent_api_key_full || state.status?.agent_api_key_hint || '';
  const curlExample = `curl -X POST "${origin}/api/v1/accounts/hr@bistro-harbor.tw/subscribe" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -H "X-Agent-Name: Support-AI-Agent" \\
  -d '{"plan_code":"PRO","billing_cycle":"YEARLY","max_stores":3,"amount_twd":12900,"send_auto_emails":true}'`;

  const container = document.getElementById('content-container');
  container.innerHTML = `
    <div class="two-col" style="align-items:start;">
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">自動寄信模板（初次訂閱 / 升級觸發）</h2>
        </div>
        <div class="panel-body">
          <div class="cell-sub" style="margin-bottom:14px;">
            可用變數：<span class="mono">{{company_name}}</span>、<span class="mono">{{email}}</span>、<span class="mono">{{plan_name}}</span>、<span class="mono">{{from_plan_name}}</span>、<span class="mono">{{billing_cycle_label}}</span>、<span class="mono">{{max_stores}}</span>、<span class="mono">{{paid_until}}</span>、<span class="mono">{{login_url}}</span>
          </div>
          ${state.templates
            .map(
              (t) => `
            <div class="template-card" data-tpl="${esc(t.template_key)}">
              <div class="toolbar" style="margin-bottom:10px;">
                <div>
                  <strong>${esc(t.name)}</strong>
                  <span class="cell-sub mono" style="margin-left:6px;">${esc(t.template_key)}</span>
                </div>
                <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;">
                  <input type="checkbox" class="tpl-enabled" ${t.enabled ? 'checked' : ''} />
                  啟用自動寄送
                </label>
              </div>
              <div class="form-field" style="margin-bottom:8px;">
                <label class="form-label">信件主旨</label>
                <input class="input tpl-subject" value="${esc(t.subject)}" />
              </div>
              <div class="form-field" style="margin-bottom:10px;">
                <label class="form-label">信件內文</label>
                <textarea class="textarea tpl-body" rows="5">${esc(t.body_text)}</textarea>
              </div>
              <button class="btn btn-sm btn-primary tpl-save">儲存模板</button>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:20px;">
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">AI Agent REST API 介面</h2>
            <button class="btn btn-sm" id="btn-copy-key">複製 API Key</button>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
            <div>
              <div class="form-label" style="margin-bottom:4px;">X-API-Key（提供給 Claude / GPT / n8n / MCP）</div>
              <input class="input mono" readonly value="${esc(apiKey)}" />
            </div>
            <div>
              <div class="form-label" style="margin-bottom:4px;">範例：讓 AI Agent 開通訂閱並自動寄出歡迎信與說明信</div>
              <pre class="code-block">${esc(curlExample)}</pre>
            </div>
            <div class="cell-sub">
              Inbound 收信 Webhook：<span class="mono">POST ${esc(origin)}/api/webhooks/inbound-email</span>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">操作稽核日誌（管理員 & AI Agent）</h2>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>時間</th>
                  <th>執行者</th>
                  <th>操作摘要</th>
                </tr>
              </thead>
              <tbody>
                ${
                  state.auditLogs.length
                    ? state.auditLogs
                        .map(
                          (l) => `
                    <tr>
                      <td class="cell-sub" style="white-space:nowrap;">${fmtDateTime(l.created_at)}</td>
                      <td>
                        <span class="badge ${l.actor_type === 'ai-agent' ? 'badge-info' : l.actor_type === 'webhook' ? 'badge-warn' : 'badge-neutral'}">
                          ${esc(l.actor_name || l.actor_type)}
                        </span>
                      </td>
                      <td>
                        <div>${esc(l.summary)}</div>
                        <div class="cell-sub mono">${esc(l.action)} · ${esc(l.target)}</div>
                      </td>
                    </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="3" class="empty-state">尚無稽核紀錄</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-copy-key').onclick = async () => {
    try {
      await navigator.clipboard.writeText(apiKey);
      showToast('已複製 AI Agent API Key');
    } catch {
      showToast('請手動複製上方 API Key');
    }
  };

  container.querySelectorAll('.template-card').forEach((card) => {
    const key = card.dataset.tpl;
    card.querySelector('.tpl-save').onclick = async () => {
      await api(`/api/v1/templates/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          enabled: card.querySelector('.tpl-enabled').checked,
          subject: card.querySelector('.tpl-subject').value,
          body_text: card.querySelector('.tpl-body').value,
        }),
      });
      showToast('已儲存自動信件模板');
    };
  });
}

// ==================== MODALS ====================
function openModal(title, bodyHtml, footerHtml) {
  const root = document.getElementById('modal-root');
  root.className = 'modal-backdrop';
  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h2 class="modal-title">${esc(title)}</h2>
        <button class="btn btn-ghost btn-sm" id="modal-close-x">✕</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      <div class="modal-foot">${footerHtml}</div>
    </div>
  `;
  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
  document.getElementById('modal-close-x').onclick = closeModal;
}

function closeModal() {
  const root = document.getElementById('modal-root');
  root.className = 'hidden';
  root.innerHTML = '';
}

function openCreateAccountModal() {
  openModal(
    '新增客戶帳號',
    `<form id="create-acc-form" class="form-grid">
      <div class="form-field full">
        <label class="form-label">品牌 / 公司名稱 *</label>
        <input name="company_name" class="input" placeholder="例：好味道早午餐" required />
      </div>
      <div class="form-field">
        <label class="form-label">登入 Email *</label>
        <input name="email" type="email" class="input" placeholder="owner@example.com" required />
      </div>
      <div class="form-field">
        <label class="form-label">初始密碼（選填）</label>
        <input name="password" type="text" class="input" placeholder="留空則由客戶自行設定" />
      </div>
      <div class="form-field">
        <label class="form-label">訂閱方案</label>
        <select name="plan_code" class="select">
          <option value="STARTER">基本版 (STARTER)</option>
          <option value="PRO" selected>進階版 (PRO)</option>
          <option value="ENTERPRISE">企業頂級版 (ENTERPRISE)</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">初始狀態</label>
        <select name="sub_status" class="select">
          <option value="TRIAL">1 個月免費試用 (TRIAL)</option>
          <option value="ACTIVE">直接開通正式付費 (ACTIVE)</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">計費週期</label>
        <select name="billing_cycle" class="select">
          <option value="MONTHLY">月繳</option>
          <option value="YEARLY">年繳</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">門市數量上限</label>
        <input name="max_stores" type="number" min="1" value="1" class="input" />
      </div>
      <div class="form-field">
        <label class="form-label">收款金額 TWD（選填）</label>
        <input name="amount_twd" type="number" min="0" value="0" class="input" />
      </div>
      <div class="form-field">
        <label class="form-label">金流單號 / 後五碼（選填）</label>
        <input name="payment_ref" class="input" placeholder="例：NEWEBPAY-..." />
      </div>
      <div class="form-field full">
        <label class="form-label">管理者備註</label>
        <input name="note" class="input" placeholder="備註資訊" />
      </div>
      <div class="form-field full">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input name="send_auto_emails" type="checkbox" checked />
          若狀態為「正式付費」，自動寄出《歡迎信》與《使用說明信》
        </label>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">建立帳號</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('create-acc-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    try {
      const res = await api('/api/v1/accounts', {
        method: 'POST',
        body: JSON.stringify({
          company_name: fd.get('company_name'),
          email: fd.get('email'),
          password: fd.get('password') || undefined,
          plan_code: fd.get('plan_code'),
          sub_status: fd.get('sub_status'),
          billing_cycle: fd.get('billing_cycle'),
          max_stores: Number(fd.get('max_stores') || 1),
          amount_twd: Number(fd.get('amount_twd') || 0),
          payment_ref: fd.get('payment_ref'),
          note: fd.get('note'),
          send_auto_emails: fd.get('send_auto_emails') === 'on',
        }),
      });
      closeModal();
      const mailMsg = res.autoEmails?.welcomeSent ? '，並已自動寄出歡迎信與使用說明信！' : '';
      showToast(`已建立客戶「${res.account.company_name}」${mailMsg}`);
      await switchTab(state.tab);
    } catch (err) {
      showToast(err.message);
    }
  };
}

function toDateInputVal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function openEditAccountModal(acc) {
  openModal(
    `編輯帳號：${acc.company_name}`,
    `<form id="edit-acc-form" class="form-grid">
      <div class="form-field full">
        <label class="form-label">品牌 / 公司名稱</label>
        <input name="company_name" class="input" value="${esc(acc.company_name)}" required />
      </div>
      <div class="form-field full">
        <label class="form-label">登入 Email（變更後自動同步登入信箱，原門市與員工資料 100% 保留）</label>
        <input name="new_email" type="email" class="input mono" value="${esc(acc.email)}" required />
      </div>
      <div class="form-field">
        <label class="form-label">帳號狀態</label>
        <select name="sub_status" class="select">
          <option value="TRIAL" ${acc.sub_status === 'TRIAL' ? 'selected' : ''}>試用中 (TRIAL)</option>
          <option value="ACTIVE" ${acc.sub_status === 'ACTIVE' ? 'selected' : ''}>正式付費 (ACTIVE)</option>
          <option value="SUSPENDED" ${acc.sub_status === 'SUSPENDED' ? 'selected' : ''}>已停權 (SUSPENDED)</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">門市數量上限</label>
        <input name="max_stores" type="number" min="1" class="input" value="${acc.max_stores}" />
      </div>
      <div class="form-field">
        <label class="form-label">試用到期日</label>
        <div style="display:flex;gap:6px;">
          <input id="edit-trial-date" name="trial_ends_date" type="date" class="input" value="${toDateInputVal(acc.trial_ends_at)}" />
          <button type="button" class="btn btn-sm" id="btn-trial-30d" title="從今天起延長 30 天">+30天</button>
        </div>
      </div>
      <div class="form-field">
        <label class="form-label">正式付費到期日（選填）</label>
        <input name="paid_until_date" type="date" class="input" value="${toDateInputVal(acc.paid_until)}" />
      </div>
      <div class="form-field full">
        <label class="form-label">備註</label>
        <input name="note" class="input" value="${esc(acc.note || '')}" />
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">儲存變更</button>`
  );

  document.getElementById('btn-trial-30d').onclick = () => {
    const d = new Date(Date.now() + 30 * 86400000);
    document.getElementById('edit-trial-date').value = d.toISOString().slice(0, 10);
  };

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('edit-acc-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    const trialDate = fd.get('trial_ends_date');
    const paidDate = fd.get('paid_until_date');
    const newEmail = String(fd.get('new_email') || '').trim().toLowerCase();
    const payload = {
      company_name: fd.get('company_name'),
      sub_status: fd.get('sub_status'),
      max_stores: Number(fd.get('max_stores') || 1),
      note: fd.get('note'),
    };
    if (newEmail && newEmail !== acc.email.toLowerCase()) {
      payload.new_email = newEmail;
    }
    if (trialDate) {
      payload.trial_ends_at = `${trialDate}T23:59:59+08:00`;
    }
    if (paidDate) {
      payload.paid_until = `${paidDate}T23:59:59+08:00`;
    }
    try {
      await api(`/api/v1/accounts/${encodeURIComponent(acc.email)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      closeModal();
      showToast(payload.new_email ? `已更新登入信箱為 ${payload.new_email}（原資料完整保留）` : '已更新客戶帳號');
      await switchTab(state.tab);
    } catch (err) {
      showToast(err.message);
    }
  };
}

async function openSubscribeModal(prefillEmail = '') {
  if (!state.accounts.length) {
    const res = await api('/api/v1/accounts');
    state.accounts = res.accounts || [];
  }

  openModal(
    '開通正式訂閱 / 升級方案',
    `<form id="sub-form" class="form-grid">
      <div class="form-field full">
        <label class="form-label">選擇客戶帳號 *</label>
        <select name="email" class="select" required>
          ${state.accounts
            .map(
              (a) =>
                `<option value="${esc(a.email)}" ${a.email === prefillEmail ? 'selected' : ''}>${esc(a.company_name)} (${esc(a.email)}) — 目前 ${a.plan_code}/${a.sub_status}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">目標方案</label>
        <select name="plan_code" class="select">
          <option value="STARTER">基本版 (STARTER)</option>
          <option value="PRO" selected>進階版 (PRO)</option>
          <option value="ENTERPRISE">企業頂級版 (ENTERPRISE)</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">計費週期</label>
        <select name="billing_cycle" class="select">
          <option value="MONTHLY">月繳（自動展延 30 天）</option>
          <option value="YEARLY">年繳（自動展延 365 天）</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">門市上限</label>
        <input name="max_stores" type="number" min="1" value="3" class="input" />
      </div>
      <div class="form-field">
        <label class="form-label">實收金額 (TWD)</label>
        <input name="amount_twd" type="number" min="0" value="1290" class="input" />
      </div>
      <div class="form-field full">
        <label class="form-label">金流單號 / 轉帳後五碼</label>
        <input name="payment_ref" class="input" placeholder="例：NEWEBPAY-20261201-001" />
      </div>
      <div class="form-field full">
        <label class="form-label">備註</label>
        <input name="note" class="input" placeholder="選填：升級或入帳備註" />
      </div>
      <div class="form-field full">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input name="send_auto_emails" type="checkbox" checked />
          初次訂閱或方案升級時，自動寄出《歡迎信》與《使用說明信》
        </label>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">確認開通 / 升級</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('sub-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    const email = fd.get('email');
    try {
      const res = await api(`/api/v1/accounts/${encodeURIComponent(email)}/subscribe`, {
        method: 'POST',
        body: JSON.stringify({
          plan_code: fd.get('plan_code'),
          billing_cycle: fd.get('billing_cycle'),
          max_stores: Number(fd.get('max_stores') || 1),
          amount_twd: Number(fd.get('amount_twd') || 0),
          payment_ref: fd.get('payment_ref'),
          note: fd.get('note'),
          send_auto_emails: fd.get('send_auto_emails') === 'on',
        }),
      });
      closeModal();
      const autoMsg = res.autoEmails?.welcomeSent ? '，已自動寄出歡迎信與使用說明信！' : '';
      showToast(`訂閱更新完成（${res.subscriptionEvent.event_type}）${autoMsg}`);
      await switchTab(state.tab);
    } catch (err) {
      showToast(err.message);
    }
  };
}

function openComposeEmailModal() {
  openModal(
    '撰寫新客服信',
    `<form id="compose-form" class="form-grid">
      <div class="form-field full">
        <label class="form-label">收件人 Email *</label>
        <input name="to" type="email" class="input" placeholder="customer@example.com" required />
      </div>
      <div class="form-field full">
        <label class="form-label">信件主旨 *</label>
        <input name="subject" class="input" placeholder="例：關於您的 ShiftCraft AI 帳號設定" required />
      </div>
      <div class="form-field full">
        <label class="form-label">信件內容 *</label>
        <textarea name="body_text" class="textarea" rows="6" placeholder="輸入要寄給客戶的內容…" required></textarea>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">寄出信件</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('compose-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    try {
      const res = await api('/api/v1/emails/send', {
        method: 'POST',
        body: JSON.stringify({
          to: fd.get('to'),
          subject: fd.get('subject'),
          body_text: fd.get('body_text'),
        }),
      });
      closeModal();
      state.activeThreadId = res.message.thread_id;
      showToast('已寄出客服信');
      await loadInbox();
    } catch (err) {
      showToast(err.message);
    }
  };
}

function openSimulateInboundModal() {
  openModal(
    '模擬收到客戶來信（測試模式）',
    `<form id="sim-in-form" class="form-grid">
      <div class="form-field full">
        <label class="form-label">寄件客戶 Email *</label>
        <input name="customer_email" type="email" class="input" value="hr@bistro-harbor.tw" required />
      </div>
      <div class="form-field full">
        <label class="form-label">來信主旨 *</label>
        <input name="subject" class="input" value="請問我們已經完成匯款，何時開通正式版？" required />
      </div>
      <div class="form-field full">
        <label class="form-label">來信內容 *</label>
        <textarea name="body_text" class="textarea" rows="4" required>您好，我們剛剛已經轉帳年繳 PRO 方案 NT$12,900（後五碼 99210），麻煩幫我們開通 3 家門市權限，謝謝！</textarea>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">送入收件匣</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('sim-in-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    try {
      const res = await api('/api/v1/emails/simulate-inbound', {
        method: 'POST',
        body: JSON.stringify({
          customer_email: fd.get('customer_email'),
          subject: fd.get('subject'),
          body_text: fd.get('body_text'),
        }),
      });
      closeModal();
      state.activeThreadId = res.message.thread_id;
      showToast('已收到模擬客戶來信');
      await loadInbox();
    } catch (err) {
      showToast(err.message);
    }
  };
}

// ==================== BOOTSTRAP ====================
document.getElementById('login-form').onsubmit = async (e) => {
  e.preventDefault();
  const pw = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password: pw }),
    });
    state.token = res.token;
    localStorage.setItem(TOKEN_KEY, res.token);
    await initApp();
  } catch (err) {
    errEl.textContent = err.message;
  }
};

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.getElementById('logout-btn').onclick = logout;

if (state.token) {
  initApp();
}
