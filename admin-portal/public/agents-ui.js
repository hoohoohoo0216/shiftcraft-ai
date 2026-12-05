// ==================== AI OPERATIONS TEAM COMMAND CENTER UI ====================

const AGENT_META = {
  marketing: { icon: '📣', shortName: '行銷 Agent', tagClass: 'badge-warn' },
  support: { icon: '🎧', shortName: '客服 Agent', tagClass: 'badge-info' },
  engineer: { icon: '🛠️', shortName: '工程師 Agent', tagClass: 'badge-ok' },
};

const AUTONOMY_LABEL = {
  SUPERVISED: ['人工審核後執行', 'badge-warn'],
  AUTO: ['自動執行', 'badge-ok'],
  MANUAL: ['僅手動觸發', 'badge-neutral'],
};

const TASK_STATUS_BADGE = {
  QUEUED: ['排隊中', 'badge-neutral'],
  RUNNING: ['執行中', 'badge-info'],
  AWAITING_APPROVAL: ['待老闆審核', 'badge-warn'],
  APPROVED: ['已核准', 'badge-info'],
  IN_PROGRESS: ['進行中', 'badge-info'],
  COMPLETED: ['已完成', 'badge-ok'],
  REJECTED: ['已駁回', 'badge-danger'],
  FAILED: ['失敗', 'badge-danger'],
};

const LEAD_STATUS_BADGE = {
  PENDING_REVIEW: ['待審核', 'badge-warn'],
  APPROVED: ['已核准', 'badge-info'],
  POSTED: ['已發布', 'badge-ok'],
  REPLIED_BACK: ['對方已回（潛客）', 'badge-ok'],
  SKIPPED: ['已略過', 'badge-neutral'],
};

const PRIORITY_BADGE = {
  HIGH: ['高優先', 'badge-danger'],
  MEDIUM: ['中優先', 'badge-warn'],
  LOW: ['一般', 'badge-neutral'],
};

const agentsUiState = {
  subtab: 'tasks', // tasks | threads | engineer | training
  agents: [],
  integrations: {},
  replyStyles: {},
  tasks: [],
  taskFilters: { agent_key: '', status: '' },
  leads: [],
  leadFilters: { status: '', q: '' },
  trainingAgentKey: 'marketing',
  toneTestResult: null,
};

function updateAgentsBadge(count) {
  const badge = document.getElementById('nav-agents-badge');
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

const AGENT_TABLES_SQL = `-- ShiftCraft AI 營運團隊（行銷 / 客服 / 工程師 Agent）資料表建置 SQL
create table if not exists public.shiftcraft_agent_configs (
  agent_key text primary key,
  display_name text not null,
  role_title text not null default '',
  enabled boolean not null default true,
  autonomy_mode text not null default 'SUPERVISED',
  system_prompt text not null default '',
  persona_config jsonb not null default '{}'::jsonb,
  training_examples jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.shiftcraft_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  agent_key text not null,
  task_type text not null default 'CUSTOM',
  title text not null,
  description text not null default '',
  priority text not null default 'MEDIUM',
  status text not null default 'QUEUED',
  source_type text not null default 'MANUAL',
  source_ref text not null default '',
  handoff_from text not null default '',
  input_payload jsonb not null default '{}'::jsonb,
  output_payload jsonb not null default '{}'::jsonb,
  human_feedback text not null default '',
  created_by text not null default 'admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_sc_agent_tasks_agent on public.shiftcraft_agent_tasks (agent_key, status, created_at desc);
create index if not exists idx_sc_agent_tasks_created on public.shiftcraft_agent_tasks (created_at desc);

create table if not exists public.shiftcraft_marketing_leads (
  id uuid primary key default gen_random_uuid(),
  platform text not null default 'THREADS',
  external_post_id text not null default '',
  post_url text not null default '',
  author_handle text not null default '',
  author_name text not null default '',
  post_text text not null,
  matched_keywords jsonb not null default '[]'::jsonb,
  detected_pain_point text not null default '',
  pain_summary text not null default '',
  relevance_score integer not null default 75,
  reply_style text not null default 'SOFT_EMPATHY',
  draft_reply text not null default '',
  human_likeness_score integer not null default 88,
  ai_smell_warnings jsonb not null default '[]'::jsonb,
  status text not null default 'PENDING_REVIEW',
  published_reply_id text not null default '',
  posted_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_sc_mkt_leads_status on public.shiftcraft_marketing_leads (status, created_at desc);

alter table public.shiftcraft_agent_configs enable row level security;
alter table public.shiftcraft_agent_tasks enable row level security;
alter table public.shiftcraft_marketing_leads enable row level security;
grant usage on schema public to service_role;
grant all on table public.shiftcraft_agent_configs to service_role;
grant all on table public.shiftcraft_agent_tasks to service_role;
grant all on table public.shiftcraft_marketing_leads to service_role;`;

async function loadAgentsHub(forcedSubtab) {
  if (forcedSubtab) agentsUiState.subtab = forcedSubtab;

  let agentsRes, tasksRes, leadsRes;
  try {
    [agentsRes, tasksRes, leadsRes] = await Promise.all([
      api('/api/v1/agents'),
      api('/api/v1/agent-tasks?limit=100'),
      api('/api/v1/agents/marketing/leads?limit=100'),
    ]);
  } catch (err) {
    const msg = String(err.message || '');
    if (/shiftcraft_agent|shiftcraft_marketing|does not exist|Could not find the table|PGRST205|42P01/i.test(msg)) {
      document.getElementById('topbar-actions').innerHTML = `
        <button class="btn btn-primary" id="btn-retry-agents">🔄 已執行 SQL，重新載入</button>
      `;
      document.getElementById('btn-retry-agents').onclick = () => loadAgentsHub();
      document.getElementById('content-container').innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">⚡ 初次啟用 AI 營運團隊：請在 Supabase 執行建表 SQL（僅需一次）</h2>
            <div class="toolbar-group">
              <button class="btn btn-sm btn-primary" id="btn-copy-agent-sql">📋 一鍵複製 SQL</button>
              <a class="btn btn-sm" href="https://supabase.com/dashboard/project/cgbivmurzkvyjreoqpds/sql/new" target="_blank" rel="noopener">開啟 Supabase SQL Editor ↗</a>
            </div>
          </div>
          <div class="panel-body">
            <div class="cell-sub" style="margin-bottom:12px;line-height:1.7;">
              後端已更新完成，但你的 Supabase 資料庫尚未建立 3 張 AI Agent 專用表（<code>shiftcraft_agent_configs</code>、<code>shiftcraft_agent_tasks</code>、<code>shiftcraft_marketing_leads</code>）。<br/>
              請點右上角「一鍵複製 SQL」→ 貼到 Supabase SQL Editor 點 <strong>Run</strong> → 再點「重新載入」，三位 AI Agent 就會立刻就緒！
            </div>
            <pre class="code-block" style="max-height:360px;overflow-y:auto;">${esc(AGENT_TABLES_SQL)}</pre>
          </div>
        </div>
      `;
      document.getElementById('btn-copy-agent-sql').onclick = async () => {
        try {
          await navigator.clipboard.writeText(AGENT_TABLES_SQL);
          showToast('已複製建表 SQL！請至 Supabase SQL Editor 貼上並點 Run');
        } catch {
          showToast('請手動選取下方 SQL 複製');
        }
      };
      return;
    }
    throw err;
  }

  agentsUiState.agents = agentsRes.agents || [];
  agentsUiState.integrations = agentsRes.integrations || {};
  agentsUiState.replyStyles = agentsRes.reply_styles || {
    SOFT_EMPATHY: '溫和共鳴（先聊痛點、自然帶過）',
    PEER_SHARE: '餐飲同行分享（過來人經驗＋低調提工具）',
    DIRECT_INTRO: '順勢介紹班匠（清楚講亮點＋可試用）',
  };
  agentsUiState.tasks = tasksRes.tasks || [];
  agentsUiState.leads = leadsRes.leads || [];

  const pendingApprovals =
    agentsUiState.tasks.filter((t) => t.status === 'AWAITING_APPROVAL' || t.status === 'QUEUED').length +
    agentsUiState.leads.filter((l) => l.status === 'PENDING_REVIEW').length;
  updateAgentsBadge(pendingApprovals);

  document.getElementById('topbar-actions').innerHTML = `
    <button class="btn" id="btn-top-patrol">🔍 立即 Threads 海巡</button>
    <button class="btn btn-primary" id="btn-top-new-task">+ 指派 Agent 任務</button>
  `;
  document.getElementById('btn-top-patrol').onclick = () => triggerThreadsPatrol();
  document.getElementById('btn-top-new-task').onclick = () => openAssignTaskModal();

  renderAgentsHub();
}

function renderAgentsHub() {
  const container = document.getElementById('content-container');
  const pendingLeadsCount = agentsUiState.leads.filter((l) => l.status === 'PENDING_REVIEW').length;
  const openEngCount = agentsUiState.tasks.filter(
    (t) => t.agent_key === 'engineer' && !['COMPLETED', 'REJECTED'].includes(t.status)
  ).length;
  const openTasksCount = agentsUiState.tasks.filter(
    (t) => !['COMPLETED', 'REJECTED'].includes(t.status)
  ).length;

  container.innerHTML = `
    <!-- Top 3 Agent Command Cards -->
    <div class="agent-cards-grid">
      ${agentsUiState.agents.map((a) => renderAgentCommandCard(a)).join('')}
    </div>

    <!-- Subtabs -->
    <div class="subtabs" role="tablist">
      <button class="subtab-btn ${agentsUiState.subtab === 'tasks' ? 'active' : ''}" data-subtab="tasks">
        📋 任務指揮看板 ${openTasksCount ? `<span class="badge badge-info">${openTasksCount}</span>` : ''}
      </button>
      <button class="subtab-btn ${agentsUiState.subtab === 'threads' ? 'active' : ''}" data-subtab="threads">
        🧵 Threads 海巡推銷 ${pendingLeadsCount ? `<span class="badge badge-warn">${pendingLeadsCount} 待審</span>` : ''}
      </button>
      <button class="subtab-btn ${agentsUiState.subtab === 'engineer' ? 'active' : ''}" data-subtab="engineer">
        🛠️ 工程修改任務單 ${openEngCount ? `<span class="badge badge-danger">${openEngCount}</span>` : ''}
      </button>
      <button class="subtab-btn ${agentsUiState.subtab === 'training' ? 'active' : ''}" data-subtab="training">
        🎯 人設與台灣口吻訓練
      </button>
    </div>

    <div id="agents-subtab-body"></div>
  `;

  bindAgentCardEvents(container);

  container.querySelectorAll('[data-subtab]').forEach((btn) => {
    btn.onclick = () => {
      agentsUiState.subtab = btn.dataset.subtab;
      renderAgentsHub();
    };
  });

  const body = document.getElementById('agents-subtab-body');
  if (agentsUiState.subtab === 'tasks') renderTasksSubtab(body);
  if (agentsUiState.subtab === 'threads') renderThreadsSubtab(body);
  if (agentsUiState.subtab === 'engineer') renderEngineerSubtab(body);
  if (agentsUiState.subtab === 'training') renderTrainingSubtab(body);
}

function renderAgentCommandCard(a) {
  const meta = AGENT_META[a.agent_key] || { icon: '🤖', shortName: a.agent_key };
  const m = a.metrics || {};

  let metricCells = '';
  let quickActions = '';
  if (a.agent_key === 'marketing') {
    metricCells = `
      <div class="agent-metric"><div class="agent-metric-val">${m.pending_leads || 0}</div><div class="agent-metric-lbl">待審留言</div></div>
      <div class="agent-metric"><div class="agent-metric-val">${m.posted_leads || 0}</div><div class="agent-metric-lbl">已發布</div></div>
      <div class="agent-metric"><div class="agent-metric-val">${(a.training_examples || []).length}</div><div class="agent-metric-lbl">口吻範例</div></div>
    `;
    quickActions = `
      <button class="btn btn-sm btn-primary" data-quick-patrol>🔍 立即海巡</button>
      <button class="btn btn-sm" data-goto-subtab="threads">審核佇列</button>
      <button class="btn btn-sm" data-train-agent="marketing">訓練口吻</button>
    `;
  } else if (a.agent_key === 'support') {
    metricCells = `
      <div class="agent-metric"><div class="agent-metric-val">${m.open_tickets || 0}</div><div class="agent-metric-lbl">待處理客訴</div></div>
      <div class="agent-metric"><div class="agent-metric-val">${m.queued || 0}</div><div class="agent-metric-lbl">排隊任務</div></div>
      <div class="agent-metric"><div class="agent-metric-val">${m.completed || 0}</div><div class="agent-metric-lbl">已完成</div></div>
    `;
    quickActions = `
      <button class="btn btn-sm btn-primary" data-quick-report>📊 生成改善報告</button>
      <button class="btn btn-sm" data-goto-tab="inbox">客服檔案</button>
      <button class="btn btn-sm" data-train-agent="support">設定規則</button>
    `;
  } else {
    metricCells = `
      <div class="agent-metric"><div class="agent-metric-val">${m.queued || 0}</div><div class="agent-metric-lbl">待診斷</div></div>
      <div class="agent-metric"><div class="agent-metric-val">${(m.awaiting_approval || 0) + (m.in_progress || 0)}</div><div class="agent-metric-lbl">處理中</div></div>
      <div class="agent-metric"><div class="agent-metric-val">${m.completed || 0}</div><div class="agent-metric-lbl">已修復</div></div>
    `;
    quickActions = `
      <button class="btn btn-sm btn-primary" data-goto-subtab="engineer">查看工程單</button>
      <button class="btn btn-sm" data-new-eng-task>+ 交辦修改</button>
      <button class="btn btn-sm" data-train-agent="engineer">設定 Repo</button>
    `;
  }

  return `
    <div class="agent-card ${a.enabled ? '' : 'paused'}">
      <div class="agent-card-top">
        <div style="display:flex;gap:10px;align-items:flex-start;min-width:0;">
          <div class="agent-avatar ${esc(a.agent_key)}">${meta.icon}</div>
          <div style="min-width:0;">
            <div style="font-weight:700;font-size:14.5px;line-height:1.3;">${esc(a.display_name)}</div>
            <div class="cell-sub" style="margin-top:3px;">${esc(a.role_title)}</div>
          </div>
        </div>
        <label class="switch-label" title="啟用或暫停此 Agent">
          <input type="checkbox" class="switch-input" data-toggle-agent="${esc(a.agent_key)}" ${a.enabled ? 'checked' : ''} />
        </label>
      </div>
      <div class="toolbar-group">
        ${badgeHtml(AUTONOMY_LABEL, a.autonomy_mode)}
        <span class="badge ${a.enabled ? 'badge-ok' : 'badge-neutral'}">${a.enabled ? '運作中' : '已暫停'}</span>
      </div>
      <div class="agent-metrics-row">${metricCells}</div>
      <div class="toolbar-group">${quickActions}</div>
    </div>
  `;
}

function bindAgentCardEvents(container) {
  container.querySelectorAll('[data-toggle-agent]').forEach((input) => {
    input.onchange = async () => {
      const key = input.dataset.toggleAgent;
      try {
        await api(`/api/v1/agents/${encodeURIComponent(key)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: input.checked }),
        });
        showToast(`${AGENT_META[key]?.shortName || key} 已${input.checked ? '啟用' : '暫停'}`);
        await loadAgentsHub();
      } catch (err) {
        showToast(err.message);
      }
    };
  });

  container.querySelectorAll('[data-goto-subtab]').forEach((btn) => {
    btn.onclick = () => {
      agentsUiState.subtab = btn.dataset.gotoSubtab;
      renderAgentsHub();
    };
  });

  container.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.onclick = () => switchTab(btn.dataset.gotoTab);
  });

  container.querySelectorAll('[data-train-agent]').forEach((btn) => {
    btn.onclick = () => {
      agentsUiState.trainingAgentKey = btn.dataset.trainAgent;
      agentsUiState.subtab = 'training';
      renderAgentsHub();
    };
  });

  const patrolBtn = container.querySelector('[data-quick-patrol]');
  if (patrolBtn) patrolBtn.onclick = () => triggerThreadsPatrol();

  const repBtn = container.querySelector('[data-quick-report]');
  if (repBtn) {
    repBtn.onclick = async () => {
      repBtn.disabled = true;
      repBtn.textContent = '產出中…';
      try {
        const res = await api('/api/v1/agent/improvement-report', {
          method: 'POST',
          body: JSON.stringify({ period_label: '全部期間（含 AI 客服 + Email）' }),
        });
        state.activeReportId = res.report.id;
        showToast(`客服 Agent 已產出《${res.report.title}》`);
        switchTab('tracker');
      } catch (err) {
        showToast(err.message);
        repBtn.disabled = false;
        repBtn.textContent = '📊 生成改善報告';
      }
    };
  }

  const newEngBtn = container.querySelector('[data-new-eng-task]');
  if (newEngBtn) newEngBtn.onclick = () => openAssignTaskModal('engineer');
}

// ==================== SUBTAB 1: UNIFIED TASKS COMMAND BOARD ====================
function renderTasksSubtab(el) {
  let rows = [...agentsUiState.tasks];
  if (agentsUiState.taskFilters.agent_key) {
    rows = rows.filter((t) => t.agent_key === agentsUiState.taskFilters.agent_key);
  }
  const st = agentsUiState.taskFilters.status;
  if (!st) {
    rows = rows.filter((t) => !['COMPLETED', 'REJECTED'].includes(t.status));
  } else if (st !== 'ALL') {
    rows = rows.filter((t) => t.status === st);
  }

  el.innerHTML = `
    <div class="toolbar">
      <div class="toolbar-group">
        <select id="task-filter-agent" class="select select-inline">
          <option value="">全部 Agent</option>
          <option value="marketing" ${agentsUiState.taskFilters.agent_key === 'marketing' ? 'selected' : ''}>📣 行銷 Agent</option>
          <option value="support" ${agentsUiState.taskFilters.agent_key === 'support' ? 'selected' : ''}>🎧 客服 Agent</option>
          <option value="engineer" ${agentsUiState.taskFilters.agent_key === 'engineer' ? 'selected' : ''}>🛠️ 工程師 Agent</option>
        </select>
        <select id="task-filter-status" class="select select-inline">
          <option value="" ${!st ? 'selected' : ''}>待處理任務（自動隱藏已完成）</option>
          <option value="AWAITING_APPROVAL" ${st === 'AWAITING_APPROVAL' ? 'selected' : ''}>待老闆審核</option>
          <option value="QUEUED" ${st === 'QUEUED' ? 'selected' : ''}>排隊中</option>
          <option value="IN_PROGRESS" ${st === 'IN_PROGRESS' ? 'selected' : ''}>進行中</option>
          <option value="COMPLETED" ${st === 'COMPLETED' ? 'selected' : ''}>已完成（歷史紀錄）</option>
          <option value="ALL" ${st === 'ALL' ? 'selected' : ''}>顯示全部（含已完成）</option>
        </select>
      </div>
      <div class="cell-sub">目前顯示 ${rows.length} 筆任務 · Threads 貼文全部審核／略過後會自動結案清除</div>
    </div>

    <div>
      ${
        rows.length
          ? rows.map((t) => renderUnifiedTaskCard(t)).join('')
          : `<div class="panel"><div class="empty-state">🎉 目前沒有待處理的 Agent 任務！所有任務都已完成，或點右上角「+ 指派 Agent 任務」派發新工作。</div></div>`
      }
    </div>
  `;

  document.getElementById('task-filter-agent').onchange = (e) => {
    agentsUiState.taskFilters.agent_key = e.target.value;
    renderTasksSubtab(el);
  };
  document.getElementById('task-filter-status').onchange = (e) => {
    agentsUiState.taskFilters.status = e.target.value;
    renderTasksSubtab(el);
  };

  bindTaskActionEvents(el);
}

function renderUnifiedTaskCard(t) {
  const meta = AGENT_META[t.agent_key] || { icon: '🤖', shortName: t.agent_key, tagClass: 'badge-neutral' };
  const fromMeta = t.handoff_from ? AGENT_META[t.handoff_from] : null;
  const out = t.output_payload || {};
  const hasOutput = Boolean(out.root_cause || out.summary || out.report_title || out.github_issue_url);

  return `
    <div class="task-card">
      <div class="toolbar" style="margin-bottom:8px;">
        <div class="toolbar-group">
          <span class="badge ${meta.tagClass}">${meta.icon} ${esc(meta.shortName)}</span>
          ${
            fromMeta
              ? `<span class="handoff-pill">${fromMeta.icon} ${esc(fromMeta.shortName)} → ${meta.icon} ${esc(meta.shortName)}</span>`
              : ''
          }
          ${badgeHtml(PRIORITY_BADGE, t.priority)}
          ${badgeHtml(TASK_STATUS_BADGE, t.status)}
        </div>
        <span class="cell-sub">${fmtDateTime(t.created_at)} · 建立者：${esc(t.created_by)}</span>
      </div>

      <div style="font-weight:700;font-size:15px;margin-bottom:4px;">${esc(t.title)}</div>
      ${t.description ? `<div class="cell-sub" style="white-space:pre-wrap;line-height:1.6;margin-bottom:10px;">${esc(t.description)}</div>` : ''}

      ${
        hasOutput
          ? `<div class="spec-box" style="margin-top:8px;margin-bottom:10px;">
              ${out.summary ? `<div><strong>執行摘要：</strong>${esc(out.summary)}</div>` : ''}
              ${out.report_title ? `<div><strong>已產出報告：</strong>${esc(out.report_title)}（分析 ${out.total_issues || 0} 筆問題）</div>` : ''}
              ${out.root_cause ? `<div><strong>🔧 技術根因研判：</strong>${esc(out.root_cause)}</div>` : ''}
              ${
                out.affected_files?.length
                  ? `<div><strong>影響檔案：</strong>${out.affected_files.map((f) => `<code>${esc(f.path)}</code>`).join('、')}</div>`
                  : ''
              }
              ${
                out.github_issue_url
                  ? `<div><strong>GitHub Issue：</strong><a href="${esc(out.github_issue_url)}" target="_blank" rel="noopener">${esc(out.github_issue_url)}</a></div>`
                  : ''
              }
            </div>`
          : ''
      }

      <div class="toolbar-group">
        ${
          !['COMPLETED', 'REJECTED'].includes(t.status) &&
          !(t.agent_key === 'marketing' && t.task_type === 'THREADS_PATROL' && t.status === 'AWAITING_APPROVAL')
            ? `<button class="btn btn-sm btn-primary" data-run-task="${esc(t.id)}">⚡ 立即執行 Agent</button>`
            : ''
        }
        ${
          t.agent_key === 'engineer'
            ? `<button class="btn btn-sm" data-open-eng-detail="${esc(t.id)}">查看完整修復方案</button>`
            : ''
        }
        ${
          t.agent_key === 'marketing' && t.task_type === 'THREADS_PATROL'
            ? `<button class="btn btn-sm ${t.status === 'AWAITING_APPROVAL' ? 'btn-primary' : ''}" data-jump-threads>🧵 前往 Threads 審核</button>`
            : ''
        }
        ${
          t.status === 'AWAITING_APPROVAL' && !(t.agent_key === 'marketing' && t.task_type === 'THREADS_PATROL')
            ? `<button class="btn btn-sm" data-set-task-status="${esc(t.id)}" data-next-status="APPROVED">✅ 核准</button>`
            : ''
        }
        ${
          t.status !== 'COMPLETED'
            ? `<button class="btn btn-sm" data-set-task-status="${esc(t.id)}" data-next-status="COMPLETED">🏁 標記完成</button>`
            : ''
        }
        <button class="btn btn-sm btn-ghost" data-handoff-task="${esc(t.id)}">🔀 轉派其他 Agent</button>
      </div>
    </div>
  `;
}

function bindTaskActionEvents(container) {
  container.querySelectorAll('[data-run-task]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.runTask;
      btn.disabled = true;
      btn.textContent = 'Agent 執行中…';
      try {
        const res = await api(`/api/v1/agent-tasks/${encodeURIComponent(id)}/run`, { method: 'POST' });
        const summary = res?.task?.output_payload?.summary || res?.analysis?.root_cause || '';
        showToast(summary ? `Agent 執行完成：${summary.slice(0, 60)}` : 'Agent 已完成任務執行並產出結果！');
        await loadAgentsHub();
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = '⚡ 立即執行 Agent';
      }
    };
  });

  container.querySelectorAll('[data-set-task-status]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.setTaskStatus;
      const nextStatus = btn.dataset.nextStatus;
      try {
        await api(`/api/v1/agent-tasks/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
        showToast(`任務已更新為 ${TASK_STATUS_BADGE[nextStatus]?.[0] || nextStatus}`);
        await loadAgentsHub();
      } catch (err) {
        showToast(err.message);
      }
    };
  });

  container.querySelectorAll('[data-handoff-task]').forEach((btn) => {
    btn.onclick = () => {
      const task = agentsUiState.tasks.find((t) => t.id === btn.dataset.handoffTask);
      if (task) openHandoffModal(task);
    };
  });

  container.querySelectorAll('[data-open-eng-detail]').forEach((btn) => {
    btn.onclick = () => {
      agentsUiState.subtab = 'engineer';
      renderAgentsHub();
    };
  });

  container.querySelectorAll('[data-jump-threads]').forEach((btn) => {
    btn.onclick = () => {
      agentsUiState.subtab = 'threads';
      renderAgentsHub();
    };
  });
}

// ==================== SUBTAB 2: THREADS MARKETING PATROL ====================
function renderThreadsSubtab(el) {
  const integ = agentsUiState.integrations || {};
  let leads = agentsUiState.leads.filter((l) => l.status !== 'SKIPPED');
  if (agentsUiState.leadFilters.status) {
    leads = leads.filter((l) => l.status === agentsUiState.leadFilters.status);
  }
  if (agentsUiState.leadFilters.q) {
    const q = agentsUiState.leadFilters.q.toLowerCase();
    leads = leads.filter(
      (l) =>
        (l.post_text || '').toLowerCase().includes(q) ||
        (l.author_handle || '').toLowerCase().includes(q) ||
        (l.detected_pain_point || '').toLowerCase().includes(q)
    );
  }

  const mktCfg = agentsUiState.agents.find((a) => a.agent_key === 'marketing');
  const isAutoMode = mktCfg?.autonomy_mode === 'AUTO';
  const originalDrafts = agentsUiState.tasks
    .filter(
      (t) =>
        t.agent_key === 'marketing' &&
        t.task_type === 'THREADS_ORIGINAL_POST' &&
        ['AWAITING_APPROVAL', 'APPROVED'].includes(t.status)
    )
    .sort((a, b) => {
      const ta = new Date(a.output_payload?.scheduled_for || a.created_at).getTime();
      const tb = new Date(b.output_payload?.scheduled_for || b.created_at).getTime();
      return ta - tb;
    });
  const pendingApprovalCount = originalDrafts.filter((t) => t.status === 'AWAITING_APPROVAL').length;
  const scheduledCount = originalDrafts.filter((t) => t.status === 'APPROVED').length;
  const toTwLocalInput = (iso) => {
    if (!iso) return '';
    const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 16);
  };
  const savedKeywords = mktCfg?.persona_config?.keywords || ['試營運', '新開幕', '誠徵夥伴', '徵工讀生'];
  const currentKwText =
    agentsUiState.patrolKeywordsInput !== undefined
      ? agentsUiState.patrolKeywordsInput
      : savedKeywords.slice(0, 4).join(', ');

  const currentTimeRange =
    agentsUiState.patrolTimeRange !== undefined ? agentsUiState.patrolTimeRange : 'qdr:w';
  const currentLimit = Number(agentsUiState.patrolLimit || 10);

  el.innerHTML = `
    <div class="status-banner">
      <div style="display:flex;flex-direction:column;gap:4px;">
        <div>
          <strong>🧵 Threads 帳號連線狀態：</strong>
          ${
            integ.threads_connected
              ? `<span class="badge badge-ok">已綁定 @${esc(integ.threads_username || integ.threads_user_id || 'Threads')}</span>
                 ${integ.threads_expires_at ? `<span class="cell-sub" style="margin-left:6px;">Token 到期日：${fmtDate(integ.threads_expires_at)}（到期前 14 天自動續期）</span>` : ''}`
              : `<span class="badge badge-warn">尚未綁定 Threads 帳號</span>`
          }
          ${
            integ.gemini_connected
              ? `<span class="badge badge-ok" style="margin-left:6px;">Gemini AI 已啟用</span>`
              : `<span class="badge badge-neutral" style="margin-left:6px;">內建台灣口吻範本引擎</span>`
          }
        </div>
      </div>
      <div class="toolbar-group">
        <a class="btn btn-sm" href="https://shiftcraftai.com/calc" target="_blank" rel="noopener">🧮 免費加班費試算頁 ↗</a>
        <a class="btn btn-sm" href="https://shiftcraftai.com/intro" target="_blank" rel="noopener">🌐 班匠介紹頁 ↗</a>
        <button class="btn btn-sm ${integ.threads_connected ? '' : 'btn-primary'}" id="btn-connect-threads">
          ${integ.threads_connected ? '⚙️ 管理連線' : '🔗 綁定 Threads 帳號'}
        </button>
        ${
          integ.threads_connected
            ? `<button class="btn btn-sm" id="btn-new-threads-post">✍️ 手動發一篇</button>`
            : ''
        }
        <button class="btn btn-sm" id="btn-ingest-post">➕ 貼入貼文神回覆</button>
      </div>
    </div>

    <div class="panel" style="margin-bottom:14px;border:1px solid rgba(15,118,110,0.28);">
      <div class="panel-body" style="padding:14px 16px;display:flex;flex-direction:column;gap:10px;">
        <div class="toolbar" style="margin:0;">
          <div>
            <div style="font-weight:700;font-size:14px;">🚀 全自動 Threads 漲粉引擎：1樓衝流量 ＋ 2樓自動串文 ＋ 一週排程 ＋ 自動回「+1」（免 Meta 公司認證）</div>
            <div class="cell-sub">每週花 2 分鐘審核 7 篇草稿排進台灣餐飲黃金時段（22:00／14:30），AI 準點發 1樓+2樓 串文並自動回覆留言！</div>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-sm ${isAutoMode ? 'btn-primary' : ''}" id="btn-toggle-mkt-autonomy" title="切換初期審核模式或後期全自動模式">
              ${isAutoMode ? '🤖 目前：全自動模式（點此切回審核）' : '🛡️ 目前：初期審核模式（點此開啟全自動）'}
            </button>
          </div>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="cell-sub">一鍵產 1 篇爆款（主文零網址防限流）：</span>
          <button class="btn btn-sm" data-orig-preset="FREE_CALC_MAGNET">🧮 免費計算機+1誘餌</button>
          <button class="btn btn-sm" data-orig-preset="OWNER_DEBATE_HOOK">🔥 提問衝流量</button>
          <button class="btn btn-sm" data-orig-preset="LABOR_LAW_SAVE_GUIDE">📋 防勞檢乾貨</button>
          <button class="btn btn-sm" data-orig-preset="COMMENT_PLUS_ONE_TRIAL">🎁 留言+1導試用</button>
          <button class="btn btn-sm" data-orig-preset="FOUNDER_STORY_REAL">🛠️ 老闆創業故事</button>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 12px;background:var(--bg-subtle,#f8fafc);border-radius:10px;border:1px solid var(--border);">
          <strong style="font-size:13px;">📅 一週自動排程：</strong>
          <select id="weekly-prime-time" class="select select-inline" style="height:32px;font-size:12px;">
            <option value="22:00">每日 22:00（餐廳打烊滑脆黃金時段・推薦）</option>
            <option value="14:30">每日 14:30（下午空班休息時段）</option>
            <option value="10:30">每日 10:30（開店備料前時段）</option>
          </select>
          <button class="btn btn-primary btn-sm" id="btn-gen-weekly-plan">📅 AI 一鍵生成未來 7 天排程</button>
          ${
            pendingApprovalCount
              ? `<button class="btn btn-sm" id="btn-approve-all-orig">✅ 一鍵核准全部待審排程（${pendingApprovalCount} 篇）</button>`
              : ''
          }
          <button class="btn btn-sm" id="btn-sync-own-comments">💬 掃描留言（+1 自動回覆）</button>
          <button class="btn btn-sm" id="btn-run-autopilot-now" title="檢查到期排程並掃描回覆自家留言">⚡ 立刻執行一次巡航</button>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="orig-post-topic" class="input" style="flex:1;min-width:200px;" placeholder="想針對特定主題發文？直接輸入（如：飲料店尖峰排班、端午國定假日雙倍薪）" />
          <button class="btn btn-sm" id="btn-gen-original-posts">✨ 依自訂主題產出 3 篇草稿</button>
        </div>

        ${
          originalDrafts.length
            ? `<div style="display:flex;flex-direction:column;gap:10px;margin-top:4px;">
                <div class="toolbar" style="margin:0;">
                  <div style="font-size:12px;font-weight:700;color:var(--accent);">
                    📝 內容排程與草稿佇列（待審核 ${pendingApprovalCount} 篇 · ⏰ 已排程待自動發布 ${scheduledCount} 篇）
                  </div>
                </div>
                ${originalDrafts
                  .map((d) => {
                    const out = d.output_payload || {};
                    const score = out.human_likeness_score || 95;
                    const isScheduled = d.status === 'APPROVED';
                    const twLocalVal = toTwLocalInput(out.scheduled_for);
                    return `
                      <div class="task-card" data-orig-draft="${esc(d.id)}" style="margin:0;background:${
                        isScheduled ? '#f0fdf4' : 'var(--bg-subtle,#f8fafc)'
                      };border-color:${isScheduled ? 'rgba(22,101,52,0.28)' : 'var(--border)'};">
                        <div class="toolbar" style="margin-bottom:8px;">
                          <div class="toolbar-group">
                            ${
                              isScheduled
                                ? `<span class="badge badge-ok">⏰ 已排程自動發文</span>`
                                : `<span class="badge badge-warn">待老闆審核</span>`
                            }
                            <span style="font-weight:600;font-size:13px;">${esc(out.topic_label || d.title)}</span>
                            <span class="badge badge-info">台灣真人感 ${score}/100</span>
                          </div>
                          <div class="toolbar-group">
                            <span class="cell-sub">預定發布(台灣時間)：</span>
                            <input type="datetime-local" class="input input-inline orig-sched-input" style="height:28px;font-size:12px;padding:0 8px;" value="${esc(twLocalVal)}" />
                          </div>
                        </div>
                        <div style="font-size:12px;font-weight:600;margin-bottom:4px;color:var(--ink-2);">1 樓主文（零網址衝演算法觸及）：</div>
                        <textarea class="textarea orig-post-textarea" rows="5" style="margin-bottom:8px;">${esc(out.post_text || '')}</textarea>
                        <div style="font-size:12px;font-weight:600;margin-bottom:4px;color:var(--ink-2);">2 樓自動接話自回覆（發完 1 樓 3 秒後自動接續留言導流，留空則不發 2 樓）：</div>
                        <textarea class="textarea orig-followup-textarea" rows="2" style="margin-bottom:8px;" placeholder="例：補充一下，免費計算機跟 3 分鐘介紹放在我主頁連結裡，需要的老闆歡迎自取！">${esc(out.followup_reply || '')}</textarea>
                        <div class="toolbar" style="margin:0;">
                          <span class="cell-sub">官方 API 直接發布至 @${esc(integ.threads_username || 'shiftcrafttw')}（含 1樓＋2樓 串文）</span>
                          <div class="toolbar-group">
                            <button class="btn btn-sm btn-ghost orig-skip-btn">略過</button>
                            <button class="btn btn-sm orig-schedule-btn">${isScheduled ? '💾 更新排程內容' : '⏰ 核准並排入自動發文'}</button>
                            <button class="btn btn-sm btn-primary orig-publish-btn">🚀 立刻發上 Threads</button>
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
            : `<div class="cell-sub" style="padding:4px 0;">目前沒有排程草稿，點上方「📅 AI 一鍵生成未來 7 天排程」馬上幫你排滿整週爆款貼文！</div>`
        }
      </div>
    </div>

    <div class="panel" style="margin-bottom:14px;">
      <div class="panel-body" style="padding:12px 16px;display:flex;flex-direction:column;gap:8px;">
        <div class="toolbar" style="margin:0;">
          <div style="font-weight:600;font-size:13px;">🎯 鎖定餐飲老闆／新開幕店家帳號（已自動排除員工抱怨文）</div>
          <button class="btn btn-ghost btn-sm" id="btn-edit-default-kw">✏️ 去設定永久預設關鍵字</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="cell-sub">一鍵切換目標客群：</span>
          <button class="btn btn-sm" data-kw-preset="試營運, 新開幕, 開幕籌備, 即將開幕">🎉 新店開幕／試營運</button>
          <button class="btn btn-sm" data-kw-preset="誠徵夥伴, 徵工讀生, 徵內場, 徵外場">🧑‍🍳 店家徵人中</button>
          <button class="btn btn-sm" data-kw-preset="餐飲創業, 開店日常, 店長日常, 餐飲老闆">🏪 老闆開店日常</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="patrol-kw-input" class="input" style="flex:1;min-width:200px;" value="${esc(currentKwText)}" placeholder="例：試營運 早午餐, 新開幕 咖啡廳, 誠徵 內場 外場" />
          <select id="patrol-time-range" class="select select-inline" title="只抓取指定時間內的新貼文">
            <option value="qdr:d" ${currentTimeRange === 'qdr:d' ? 'selected' : ''}>過去 24 小時（最新）</option>
            <option value="qdr:w" ${currentTimeRange === 'qdr:w' ? 'selected' : ''}>過去 7 天（推薦）</option>
            <option value="qdr:m" ${currentTimeRange === 'qdr:m' ? 'selected' : ''}>過去 30 天</option>
            <option value="" ${currentTimeRange === '' ? 'selected' : ''}>不限時間</option>
          </select>
          <select id="patrol-limit" class="select select-inline" title="單次最多抓幾篇">
            <option value="5" ${currentLimit === 5 ? 'selected' : ''}>抓 5 篇</option>
            <option value="10" ${currentLimit === 10 ? 'selected' : ''}>抓 10 篇</option>
            <option value="20" ${currentLimit === 20 ? 'selected' : ''}>抓 20 篇</option>
          </select>
          <button class="btn btn-primary btn-sm" id="btn-patrol-with-kw">🔍 用這組關鍵字海巡</button>
          <button class="btn btn-sm" id="btn-save-default-kw" title="將目前輸入框的關鍵字存為永久預設">💾 存為預設</button>
          <button class="btn btn-sm" id="btn-open-threads-search" title="直接用第一個關鍵字開啟 Threads 搜尋頁">🔎 直接去 Threads 搜 ↗</button>
        </div>
      </div>
    </div>

    <div class="toolbar">
      <div class="toolbar-group">
        <input id="lead-search" class="input input-inline" placeholder="搜尋貼文、帳號或痛點…" value="${esc(agentsUiState.leadFilters.q)}" />
        <select id="lead-status" class="select select-inline">
          <option value="">全部狀態</option>
          <option value="PENDING_REVIEW" ${agentsUiState.leadFilters.status === 'PENDING_REVIEW' ? 'selected' : ''}>待老闆審核</option>
          <option value="POSTED" ${agentsUiState.leadFilters.status === 'POSTED' ? 'selected' : ''}>已發布</option>
          <option value="REPLIED_BACK" ${agentsUiState.leadFilters.status === 'REPLIED_BACK' ? 'selected' : ''}>對方已回（潛客）</option>
        </select>
      </div>
      <div class="cell-sub">共 ${leads.length} 篇 Threads 餐飲貼文 · 修改草稿後可點「存為訓練範例」讓 Agent 越寫越像你</div>
    </div>

    <div>
      ${
        leads.length
          ? leads.map((l) => renderLeadCard(l)).join('')
          : `<div class="panel"><div class="empty-state">目前沒有 Threads 貼文紀錄，點上方「🔍 立即執行海巡掃描」或「➕ 貼入 Threads 貼文分析」！</div></div>`
      }
    </div>
  `;

  document.getElementById('btn-connect-threads').onclick = () => openThreadsConnectModal();
  const postBtn = document.getElementById('btn-new-threads-post');
  if (postBtn) postBtn.onclick = () => openThreadsPublishPostModal();

  // Personal Full-Auto Engine handlers
  document.getElementById('btn-toggle-mkt-autonomy').onclick = async (e) => {
    const btn = e.currentTarget;
    const nextMode = isAutoMode ? 'SUPERVISED' : 'AUTO';
    btn.disabled = true;
    try {
      await api('/api/v1/agents/marketing', {
        method: 'PATCH',
        body: JSON.stringify({ autonomy_mode: nextMode }),
      });
      showToast(
        nextMode === 'AUTO'
          ? '🤖 已切換為「全自動模式」：掃描自家留言與全自動巡航將直接透過官方 API 發文與回文！'
          : '🛡️ 已切換為「初期審核模式」：所有原創貼文與留言回覆都會先產出草稿等你核准。'
      );
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
    }
  };

  el.querySelectorAll('[data-orig-preset]').forEach((btn) => {
    btn.onclick = async () => {
      const presetKey = btn.dataset.origPreset || '';
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'AI 產文中…';
      try {
        await api('/api/v1/agents/marketing/original-posts/generate', {
          method: 'POST',
          body: JSON.stringify({ count: 1, topic: presetKey }),
        });
        showToast(`✨ 已產出「${origLabel}」爆款貼文草稿！`);
        await loadAgentsHub('threads');
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    };
  });

  document.getElementById('btn-gen-weekly-plan').onclick = async (e) => {
    const btn = e.currentTarget;
    const origLabel = btn.textContent;
    const timeVal = document.getElementById('weekly-prime-time').value || '22:00';
    const [hh, mm] = timeVal.split(':').map((n) => Number(n || 0));
    btn.disabled = true;
    btn.textContent = 'AI 生成 7 天排程中（約 8 秒）…';
    try {
      const res = await api('/api/v1/agents/marketing/weekly-plan/generate', {
        method: 'POST',
        body: JSON.stringify({ hour_tw: hh, minute_tw: mm }),
      });
      showToast(`📅 已生成未來 7 天爆款排程（共 ${(res.tasks || []).length} 篇，每日台灣時間 ${timeVal}），確認後點「一鍵核准」即可自動發！`);
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  };

  const approveAllBtn = document.getElementById('btn-approve-all-orig');
  if (approveAllBtn) {
    approveAllBtn.onclick = async () => {
      approveAllBtn.disabled = true;
      approveAllBtn.textContent = '排程核准中…';
      try {
        const res = await api('/api/v1/agents/marketing/original-posts/approve-all', { method: 'POST' });
        showToast(`✅ 已核准 ${res.approved_count || 0} 篇排程貼文！時間一到 AI 將自動發布 1樓＋2樓 串文！`);
        await loadAgentsHub('threads');
      } catch (err) {
        showToast(err.message);
        approveAllBtn.disabled = false;
      }
    };
  }

  document.getElementById('btn-gen-original-posts').onclick = async (e) => {
    const btn = e.currentTarget;
    const topic = document.getElementById('orig-post-topic').value.trim();
    btn.disabled = true;
    btn.textContent = 'AI 產文中…';
    try {
      const res = await api('/api/v1/agents/marketing/original-posts/generate', {
        method: 'POST',
        body: JSON.stringify({ count: 3, topic }),
      });
      showToast(`✨ 已產出 ${(res.tasks || []).length} 篇台灣餐飲爆款貼文草稿（含 1樓＋2樓串文）！`);
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
      btn.textContent = '✨ 依自訂主題產出 3 篇草稿';
    }
  };

  document.getElementById('btn-sync-own-comments').onclick = async (e) => {
    const btn = e.currentTarget;
    const origLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '掃描留言中…';
    try {
      const res = await api('/api/v1/agents/marketing/own-comments/sync', { method: 'POST' });
      const msg = res.new_comments
        ? `💬 掃描 ${res.own_posts_checked} 篇自家貼文，找到 ${res.new_comments} 則新留言${
            res.auto_replied ? `（已全自動 API 回覆 ${res.auto_replied} 則！）` : '（已寫好草稿在下方等你一鍵 API 回覆！）'
          }`
        : `已掃描 ${res.own_posts_checked} 篇自家貼文，目前沒有尚未處理的新留言。`;
      showToast(msg);
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  };

  document.getElementById('btn-run-autopilot-now').onclick = async (e) => {
    const btn = e.currentTarget;
    const origLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '巡航執行中…';
    try {
      const res = await api('/api/v1/agents/marketing/autopilot/run', {
        method: 'POST',
        body: JSON.stringify({ publish_original_now: isAutoMode }),
      });
      const parts = [];
      if (res.token_refreshed) parts.push('已自動續期 60 天 Token');
      if (res.published_post) parts.push('已透過官方 API 發布 1 篇貼文（含 2 樓串文）');
      if (res.comments?.auto_replied) parts.push(`自動回覆 ${res.comments.auto_replied} 則留言`);
      else if (res.comments?.new_comments) parts.push(`抓到 ${res.comments.new_comments} 則新留言待審核`);
      showToast(
        parts.length
          ? `⚡ 巡航完成：${parts.join('、')}！`
          : '⚡ 巡航完成：目前沒有到期排程或新留言！'
      );
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  };

  const fromTwLocalInput = (val) => {
    if (!val) return '';
    // Treat datetime-local string as Asia/Taipei (+08:00)
    const dt = new Date(`${val}:00+08:00`);
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString();
  };

  el.querySelectorAll('[data-orig-draft]').forEach((card) => {
    const taskId = card.dataset.origDraft;
    const ta = card.querySelector('.orig-post-textarea');
    const followTa = card.querySelector('.orig-followup-textarea');
    const schedInput = card.querySelector('.orig-sched-input');
    const schedBtn = card.querySelector('.orig-schedule-btn');
    const pubBtn = card.querySelector('.orig-publish-btn');
    const skipBtn = card.querySelector('.orig-skip-btn');

    if (schedBtn) {
      schedBtn.onclick = async () => {
        schedBtn.disabled = true;
        try {
          await api(`/api/v1/agents/marketing/original-posts/${encodeURIComponent(taskId)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              post_text: ta.value,
              followup_reply: followTa ? followTa.value : '',
              scheduled_for: schedInput ? fromTwLocalInput(schedInput.value) : '',
              status: 'APPROVED',
            }),
          });
          showToast('⏰ 已儲存並排入自動發文佇列！時間到 AI 將自動發布 1樓＋2樓 串文！');
          await loadAgentsHub('threads');
        } catch (err) {
          showToast(err.message);
          schedBtn.disabled = false;
        }
      };
    }

    if (pubBtn) {
      pubBtn.onclick = async () => {
        pubBtn.disabled = true;
        pubBtn.textContent = '發布 1樓+2樓 中…';
        try {
          const res = await api(`/api/v1/agents/marketing/original-posts/${encodeURIComponent(taskId)}/publish`, {
            method: 'POST',
            body: JSON.stringify({
              post_text: ta.value,
              followup_reply: followTa ? followTa.value : '',
            }),
          });
          showToast(res?.publish?.message || '🚀 已透過官方 API 成功發布原創貼文到 Threads！');
          await loadAgentsHub('threads');
        } catch (err) {
          showToast(err.message);
          pubBtn.disabled = false;
          pubBtn.textContent = '🚀 立刻發上 Threads';
        }
      };
    }
    if (skipBtn) {
      skipBtn.onclick = async () => {
        await api(`/api/v1/agent-tasks/${encodeURIComponent(taskId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'REJECTED' }),
        });
        showToast('已略過此篇草稿');
        await loadAgentsHub('threads');
      };
    }
  });

  document.getElementById('patrol-kw-input').oninput = (e) => {
    agentsUiState.patrolKeywordsInput = e.target.value;
  };
  el.querySelectorAll('[data-kw-preset]').forEach((btn) => {
    btn.onclick = () => {
      const preset = btn.dataset.kwPreset || '';
      const input = document.getElementById('patrol-kw-input');
      input.value = preset;
      agentsUiState.patrolKeywordsInput = preset;
      showToast(`已切換關鍵字組：${preset}（按「🔍 用這組關鍵字海巡」或「💾 存為預設」）`);
    };
  });
  document.getElementById('patrol-time-range').onchange = (e) => {
    agentsUiState.patrolTimeRange = e.target.value;
  };
  document.getElementById('patrol-limit').onchange = (e) => {
    agentsUiState.patrolLimit = Number(e.target.value || 10);
  };
  const runWithControls = () => {
    const kwVal = document.getElementById('patrol-kw-input').value.trim();
    const trVal = document.getElementById('patrol-time-range').value;
    const limVal = Number(document.getElementById('patrol-limit').value || 10);
    agentsUiState.patrolKeywordsInput = kwVal;
    agentsUiState.patrolTimeRange = trVal;
    agentsUiState.patrolLimit = limVal;
    triggerThreadsPatrol(kwVal, trVal, limVal);
  };
  const runPatrolNowBtn = document.getElementById('btn-run-patrol-now');
  if (runPatrolNowBtn) runPatrolNowBtn.onclick = runWithControls;
  document.getElementById('btn-patrol-with-kw').onclick = runWithControls;
  document.getElementById('btn-save-default-kw').onclick = async () => {
    const kwVal = document.getElementById('patrol-kw-input').value.trim();
    const list = kwVal.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) return showToast('請至少輸入一個關鍵字');
    agentsUiState.patrolKeywordsInput = list.join(', ');
    await api('/api/v1/agents/marketing', {
      method: 'PATCH',
      body: JSON.stringify({ persona_config: { keywords: list } }),
    });
    showToast(`已將「${list.join('、')}」存為永久預設海巡關鍵字！`);
    await loadAgentsHub('threads');
  };
  document.getElementById('btn-open-threads-search').onclick = () => {
    const kwVal = document.getElementById('patrol-kw-input').value.trim();
    const firstKw = kwVal.split(/[,，、\n]/)[0]?.trim() || '餐飲業';
    window.open(`https://www.threads.com/search?q=${encodeURIComponent(firstKw)}&serp_type=default`, '_blank', 'noopener');
  };
  document.getElementById('btn-edit-default-kw').onclick = () => {
    agentsUiState.trainingAgentKey = 'marketing';
    agentsUiState.subtab = 'training';
    renderAgentsHub();
  };
  document.getElementById('btn-ingest-post').onclick = () => openIngestThreadsModal();

  let timer;
  document.getElementById('lead-search').oninput = (e) => {
    agentsUiState.leadFilters.q = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(() => renderThreadsSubtab(el), 220);
  };
  document.getElementById('lead-status').onchange = (e) => {
    agentsUiState.leadFilters.status = e.target.value;
    renderThreadsSubtab(el);
  };

  bindLeadCardEvents(el);
}

function renderLeadCard(l) {
  const warnings = Array.isArray(l.ai_smell_warnings) ? l.ai_smell_warnings : [];
  const humanScore = Number(l.human_likeness_score || 0);
  const styleOptions = Object.entries(agentsUiState.replyStyles || {})
    .map(
      ([k, label]) =>
        `<option value="${esc(k)}" ${l.reply_style === k ? 'selected' : ''}>${esc(label)}</option>`
    )
    .join('');

  return `
    <div class="lead-card" data-lead-card="${esc(l.id)}">
      <div class="toolbar" style="margin-bottom:6px;">
        <div class="toolbar-group">
          <strong>${esc(l.author_name || l.author_handle)}</strong>
          <span class="mono cell-sub">${esc(l.author_handle)}</span>
          ${l.notes ? `<span class="badge badge-neutral">${esc(l.notes)}</span>` : ''}
          ${l.post_url ? `<a class="btn btn-ghost btn-sm" href="${esc(l.post_url)}" target="_blank" rel="noopener">開啟原貼文 ↗</a>` : ''}
        </div>
        <div class="toolbar-group">
          <span class="badge badge-info">痛點：${esc(l.detected_pain_point || '餐飲營運')}</span>
          <span class="badge ${l.relevance_score >= 85 ? 'badge-ok' : 'badge-neutral'}">契合度 ${l.relevance_score}%</span>
          ${badgeHtml(LEAD_STATUS_BADGE, l.status)}
        </div>
      </div>

      <div class="threads-post-quote">${esc(l.post_text)}</div>

      <div class="cell-sub" style="margin-bottom:10px;">
        💡 <strong>痛點研判：</strong>${esc(l.pain_summary)}
      </div>

      ${
        warnings.length
          ? `<div class="smell-banner">⚠️ <strong>去 AI 味提醒（真人感 ${humanScore}/100）：</strong>${esc(warnings.join('；'))}</div>`
          : `<div class="smell-banner clean">✅ <strong>去 AI 味檢查通過（台灣真人感 ${humanScore}/100）</strong> — 無 AI 罐頭禁語、自然口語節奏</div>`
      }

      <div class="form-field" style="margin-bottom:10px;">
        <div class="toolbar" style="margin-bottom:4px;">
          <label class="form-label">行銷 Agent 擬定的台灣口吻留言（可直接微調）</label>
          <div class="toolbar-group">
            <select class="select select-inline lead-style-sel" style="height:30px;font-size:12px;">
              ${styleOptions}
            </select>
            <button class="btn btn-sm lead-regen-btn">🔄 重新生成</button>
          </div>
        </div>
        <textarea class="textarea lead-reply-input" rows="4">${esc(l.draft_reply)}</textarea>
      </div>

      <div class="toolbar" style="margin:0;">
        <div class="toolbar-group">
          <button class="btn btn-sm lead-save-train-btn" title="儲存修改並加入行銷 Agent 的正面範例訓練庫">⭐ 儲存並加入口吻訓練</button>
          <button class="btn btn-sm lead-copy-btn">📋 複製留言</button>
          ${
            l.status === 'POSTED'
              ? `<button class="btn btn-sm lead-replied-btn">💬 對方已回覆（標記潛客）</button>`
              : ''
          }
        </div>
        <div class="toolbar-group">
          ${
            l.status !== 'SKIPPED' && l.status !== 'POSTED'
              ? `<button class="btn btn-sm btn-ghost lead-skip-btn">略過</button>`
              : ''
          }
          ${
            l.status !== 'POSTED' && l.status !== 'REPLIED_BACK'
              ? /^\d+$/.test(String(l.external_post_id || '').trim())
                ? `<button class="btn btn-sm btn-primary lead-publish-btn" data-api-reply="1" data-post-url="${esc(l.post_url || '')}">🚀 核准並 API 自動留言</button>`
                : `<button class="btn btn-sm btn-primary lead-publish-btn" data-api-reply="0" data-post-url="${esc(l.post_url || '')}" title="Meta API 未通過官方搜尋審核前不允許自動留言他人貼文，點擊會自動複製並開啟原貼文">📋 複製留言並開啟原貼文 ↗</button>`
              : `<span class="cell-sub">處理時間：${fmtDateTime(l.posted_at || l.updated_at)}</span>`
          }
        </div>
      </div>
    </div>
  `;
}

function bindLeadCardEvents(container) {
  container.querySelectorAll('[data-lead-card]').forEach((card) => {
    const id = card.dataset.leadCard;
    const textarea = card.querySelector('.lead-reply-input');
    const styleSel = card.querySelector('.lead-style-sel');

    const regenBtn = card.querySelector('.lead-regen-btn');
    if (regenBtn) {
      regenBtn.onclick = async () => {
        regenBtn.disabled = true;
        regenBtn.textContent = '重寫中…';
        try {
          await api(`/api/v1/agents/marketing/leads/${encodeURIComponent(id)}/regenerate`, {
            method: 'POST',
            body: JSON.stringify({ reply_style: styleSel.value }),
          });
          showToast('已依新口吻風格重新生成台灣留言！');
          await loadAgentsHub('threads');
        } catch (err) {
          showToast(err.message);
          regenBtn.disabled = false;
          regenBtn.textContent = '🔄 重新生成';
        }
      };
    }

    const trainBtn = card.querySelector('.lead-save-train-btn');
    if (trainBtn) {
      trainBtn.onclick = async () => {
        try {
          await api(`/api/v1/agents/marketing/leads/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              draft_reply: textarea.value,
              reply_style: styleSel.value,
              save_as_training_example: true,
            }),
          });
          showToast('已儲存留言並收錄至「行銷 Agent 台灣口吻訓練庫」！');
          await loadAgentsHub('threads');
        } catch (err) {
          showToast(err.message);
        }
      };
    }

    const copyBtn = card.querySelector('.lead-copy-btn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(textarea.value);
          showToast('已複製台灣口吻留言，可直接貼到 Threads！');
        } catch {
          showToast('請手動選取上方留言複製');
        }
      };
    }

    const skipBtn = card.querySelector('.lead-skip-btn');
    if (skipBtn) {
      skipBtn.onclick = async () => {
        await api(`/api/v1/agents/marketing/leads/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'SKIPPED' }),
        });
        showToast('已從清單移除（之後海巡也不會再重複抓這篇）');
        await loadAgentsHub('threads');
      };
    }

    const repliedBtn = card.querySelector('.lead-replied-btn');
    if (repliedBtn) {
      repliedBtn.onclick = async () => {
        await api(`/api/v1/agents/marketing/leads/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'REPLIED_BACK' }),
        });
        showToast('太棒了！已標記為高意向潛在客戶');
        await loadAgentsHub('threads');
      };
    }

    const pubBtn = card.querySelector('.lead-publish-btn');
    if (pubBtn) {
      pubBtn.onclick = async () => {
        const isApiReply = pubBtn.dataset.apiReply === '1';
        const postUrl = pubBtn.dataset.postUrl || '';
        const origLabel = pubBtn.textContent;
        pubBtn.disabled = true;
        pubBtn.textContent = isApiReply ? '發布中…' : '處理中…';
        if (!isApiReply) {
          try {
            await navigator.clipboard.writeText(textarea.value);
          } catch {}
          if (postUrl) {
            window.open(postUrl, '_blank', 'noopener,noreferrer');
          }
        }
        try {
          const res = await api(`/api/v1/agents/marketing/leads/${encodeURIComponent(id)}/publish`, {
            method: 'POST',
            body: JSON.stringify({ draft_reply: textarea.value }),
          });
          if (!res.publish?.live_published) {
            try {
              await navigator.clipboard.writeText(textarea.value);
            } catch {}
          }
          showToast(res.publish?.message || '已完成處理！');
          await loadAgentsHub('threads');
        } catch (err) {
          showToast(err.message);
          pubBtn.disabled = false;
          pubBtn.textContent = origLabel;
        }
      };
    }
  });
}

// ==================== SUBTAB 3: ENGINEER QUEUE & FIX SPECS ====================
function renderEngineerSubtab(el) {
  const integ = agentsUiState.integrations || {};
  const engTasks = agentsUiState.tasks.filter((t) => t.agent_key === 'engineer');

  el.innerHTML = `
    <div class="status-banner">
      <div>
        <strong>🛠️ 工程師 Agent 工作台：</strong>
        <span>對應 Repo：<code class="mono">${esc(integ.github_repo || 'hoohoohoo0216/shiftcraft-ai')}</code></span>
        ${
          integ.github_connected
            ? `<span class="badge badge-ok" style="margin-left:8px;">GitHub API 已連線</span>`
            : `<span class="badge badge-neutral" style="margin-left:8px;">預填 GitHub Issue & Coding Agent 指令模式</span>`
        }
      </div>
      <div class="toolbar-group">
        <button class="btn btn-sm btn-primary" id="btn-eng-new">+ 指派系統修改任務</button>
      </div>
    </div>

    <div>
      ${
        engTasks.length
          ? engTasks.map((t) => renderEngineerTaskCard(t)).join('')
          : `<div class="panel"><div class="empty-state">目前沒有待處理的工程修改任務！當客服 Agent 收到 Bug 或你從改善報告點選「派工給工程師」，任務就會自動出現在這裡。</div></div>`
      }
    </div>
  `;

  document.getElementById('btn-eng-new').onclick = () => openAssignTaskModal('engineer');

  el.querySelectorAll('[data-eng-analyze]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.engAnalyze;
      btn.disabled = true;
      btn.textContent = 'AI 工程師診斷中…';
      try {
        await api(`/api/v1/agent-tasks/${encodeURIComponent(id)}/run`, { method: 'POST' });
        showToast('工程師 Agent 已產出技術根因、影響檔案與修復指令！');
        await loadAgentsHub('engineer');
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = '⚡ AI 技術診斷與修改方案';
      }
    };
  });

  el.querySelectorAll('[data-eng-gh]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.engGh;
      btn.disabled = true;
      btn.textContent = '處理中…';
      try {
        const res = await api(`/api/v1/agent-tasks/${encodeURIComponent(id)}/github-issue`, {
          method: 'POST',
        });
        showToast(res.github?.message || '已產生 GitHub Issue');
        if (!res.github?.created_live && res.github?.github_issue_url) {
          window.open(res.github.github_issue_url, '_blank', 'noopener');
        }
        await loadAgentsHub('engineer');
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = '🐙 建立 GitHub Issue';
      }
    };
  });

  el.querySelectorAll('[data-copy-prompt]').forEach((btn) => {
    btn.onclick = async () => {
      const task = engTasks.find((t) => t.id === btn.dataset.copyPrompt);
      const prompt = task?.output_payload?.coding_agent_prompt;
      if (!prompt) return;
      try {
        await navigator.clipboard.writeText(prompt);
        showToast('已複製 Coding Agent 修復指令（可直接貼給 Antigravity / Claude Code 執行修改）！');
      } catch {
        showToast('複製失敗，請展開下方程式碼區塊手動複製');
      }
    };
  });

  el.querySelectorAll('[data-eng-status]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.engStatus;
      const nextStatus = btn.dataset.nextStatus;
      await api(`/api/v1/agent-tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast(`工程任務狀態已更新為 ${TASK_STATUS_BADGE[nextStatus]?.[0] || nextStatus}`);
      await loadAgentsHub('engineer');
    };
  });

  el.querySelectorAll('[data-jump-thread]').forEach((btn) => {
    btn.onclick = () => {
      state.activeThreadId = btn.dataset.jumpThread;
      switchTab('inbox');
    };
  });
}

function renderEngineerTaskCard(t) {
  const out = t.output_payload || {};
  const hasSpec = Boolean(out.root_cause);
  const linkedThreadId = t.input_payload?.thread_id || (t.source_type === 'SUPPORT_THREAD' ? t.source_ref : '');

  return `
    <div class="task-card">
      <div class="toolbar" style="margin-bottom:8px;">
        <div class="toolbar-group">
          ${badgeHtml(PRIORITY_BADGE, t.priority)}
          ${badgeHtml(TASK_STATUS_BADGE, t.status)}
          ${t.handoff_from ? `<span class="handoff-pill">🎧 客服 Agent 轉派 → 🛠️ 工程師</span>` : ''}
          ${
            linkedThreadId
              ? `<button class="btn btn-ghost btn-sm" data-jump-thread="${esc(linkedThreadId)}">查看關聯客戶對話 ↗</button>`
              : ''
          }
        </div>
        <span class="cell-sub">${fmtDateTime(t.created_at)}</span>
      </div>

      <div style="font-weight:700;font-size:15.5px;margin-bottom:6px;">${esc(t.title)}</div>
      <div class="cell-sub" style="white-space:pre-wrap;line-height:1.6;margin-bottom:12px;">${esc(t.description)}</div>

      ${
        hasSpec
          ? `<div class="spec-box">
              <div>
                <div class="spec-section-title">1. 技術根因研判（預估工時：${esc(out.estimated_effort || '待評估')}）</div>
                <div>${esc(out.root_cause)}</div>
                ${out.severity_assessment ? `<div class="cell-sub" style="margin-top:4px;">${esc(out.severity_assessment)}</div>` : ''}
              </div>

              ${
                (out.affected_files || []).length
                  ? `<div>
                      <div class="spec-section-title">2. 影響程式碼檔案</div>
                      ${out.affected_files
                        .map(
                          (f) =>
                            `<div style="margin-bottom:4px;"><code class="mono">${esc(f.path)}</code>（${esc(f.area)}）— <span class="cell-sub">${esc(f.reason)}</span></div>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }

              ${
                (out.implementation_steps || []).length
                  ? `<div>
                      <div class="spec-section-title">3. 建議修改步驟</div>
                      <ol style="margin:4px 0 0 18px;padding:0;line-height:1.7;">
                        ${out.implementation_steps.map((s) => `<li>${esc(s)}</li>`).join('')}
                      </ol>
                    </div>`
                  : ''
              }

              ${
                out.code_patch_guidance
                  ? `<div>
                      <div class="spec-section-title">4. 程式修補邏輯指引</div>
                      <pre class="code-block" style="white-space:pre-wrap;">${esc(out.code_patch_guidance)}</pre>
                    </div>`
                  : ''
              }

              ${
                (out.verification_checklist || []).length
                  ? `<div>
                      <div class="spec-section-title">5. 上線前驗證清單</div>
                      <ul style="margin:4px 0 0 18px;padding:0;line-height:1.7;">
                        ${out.verification_checklist.map((c) => `<li>${esc(c)}</li>`).join('')}
                      </ul>
                    </div>`
                  : ''
              }

              ${
                out.github_issue_url
                  ? `<div><strong>GitHub Issue：</strong><a href="${esc(out.github_issue_url)}" target="_blank" rel="noopener">${esc(out.github_issue_url)}</a></div>`
                  : ''
              }
            </div>`
          : `<div class="smell-banner" style="background:var(--info-bg);color:var(--info-text);border-color:#bfdbfe;">
              尚未進行技術診斷 — 點下方「⚡ AI 技術診斷與修改方案」，工程師 Agent 會自動定位 <code>shiftcraft-ai</code> 相關程式碼並產出修補計畫與執行指令。
            </div>`
      }

      <div class="toolbar-group" style="margin-top:12px;">
        <button class="btn btn-sm btn-primary" data-eng-analyze="${esc(t.id)}">
          ${hasSpec ? '🔄 重新診斷分析' : '⚡ AI 技術診斷與修改方案'}
        </button>
        ${
          hasSpec
            ? `<button class="btn btn-sm" data-copy-prompt="${esc(t.id)}">📋 複製 Coding Agent 修復指令</button>`
            : ''
        }
        <button class="btn btn-sm" data-eng-gh="${esc(t.id)}">🐙 建立 GitHub Issue</button>
        ${
          t.status !== 'IN_PROGRESS' && t.status !== 'COMPLETED'
            ? `<button class="btn btn-sm" data-eng-status="${esc(t.id)}" data-next-status="IN_PROGRESS">標記開發中</button>`
            : ''
        }
        ${
          t.status !== 'COMPLETED'
            ? `<button class="btn btn-sm" data-eng-status="${esc(t.id)}" data-next-status="COMPLETED">✅ 標記已修復上線</button>`
            : ''
        }
      </div>
    </div>
  `;
}

// ==================== SUBTAB 4: PERSONA & TAIWANESE TONE TRAINING STUDIO ====================
function renderTrainingSubtab(el) {
  const key = agentsUiState.trainingAgentKey || 'marketing';
  const cfg = agentsUiState.agents.find((a) => a.agent_key === key) || agentsUiState.agents[0];
  if (!cfg) {
    el.innerHTML = `<div class="empty-state">尚無 Agent 設定</div>`;
    return;
  }

  const p = cfg.persona_config || {};
  const examples = Array.isArray(cfg.training_examples) ? cfg.training_examples : [];

  let roleSpecificFields = '';
  if (key === 'marketing') {
    roleSpecificFields = `
      <div class="form-field full">
        <label class="form-label">Threads 海巡關鍵字（逗號分隔）</label>
        <input id="tr-keywords" class="input" value="${esc((p.keywords || []).join(', '))}" />
      </div>
      <div class="form-field">
        <label class="form-label">預設推銷口吻強度</label>
        <select id="tr-sell-style" class="select">
          ${Object.entries(agentsUiState.replyStyles || {})
            .map(([k, lbl]) => `<option value="${esc(k)}" ${p.sell_style === k ? 'selected' : ''}>${esc(lbl)}</option>`)
            .join('')}
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">每日海巡留言上限（防封號保護）</label>
        <input id="tr-daily-limit" type="number" min="1" max="100" class="input" value="${Number(p.daily_reply_limit || 15)}" />
      </div>
      <div class="form-field full">
        <label class="form-label">去 AI 味「禁語黑名單」（逗號分隔，出現即警示扣分）</label>
        <input id="tr-banned" class="input" value="${esc((p.banned_ai_phrases || []).join(', '))}" />
      </div>
      <div class="form-field full">
        <label class="form-label">老闆口吻微調備忘</label>
        <input id="tr-tone-notes" class="input" value="${esc(p.tone_notes || '')}" placeholder="例：語尾偶爾加個「哈哈」「真的」，絕不先貼網址" />
      </div>
    `;
  } else if (key === 'support') {
    roleSpecificFields = `
      <div class="form-field full">
        <label class="form-label">最新產品知識 / 方案優惠補充（會即時套用到客戶端 AI 客服機器人！）</label>
        <textarea id="tr-kb-addendum" class="textarea" rows="4">${esc(p.knowledge_addendum || '')}</textarea>
      </div>
      <div class="form-field full">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input id="tr-auto-bug" type="checkbox" ${p.auto_handoff_bug ? 'checked' : ''} />
          客戶回報系統異常 (BUG) 時，自動建立工程任務轉派給「工程師 Agent」
        </label>
      </div>
      <div class="form-field full">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input id="tr-auto-high" type="checkbox" ${p.auto_handoff_high_severity ? 'checked' : ''} />
          高優先度客訴案件 (HIGH) 時，自動同步派工給「工程師 Agent」
        </label>
      </div>
    `;
  } else {
    roleSpecificFields = `
      <div class="form-field">
        <label class="form-label">對應 GitHub Repository (owner/repo)</label>
        <input id="tr-gh-repo" class="input mono" value="${esc(p.github_repo || 'hoohoohoo0216/shiftcraft-ai')}" />
      </div>
      <div class="form-field">
        <label class="form-label">預設分支</label>
        <input id="tr-gh-branch" class="input mono" value="${esc(p.default_branch || 'main')}" />
      </div>
      <div class="form-field full">
        <label class="form-label">程式修改規範與防呆守則</label>
        <textarea id="tr-code-guide" class="textarea" rows="3">${esc(p.coding_guidelines || '')}</textarea>
      </div>
    `;
  }

  el.innerHTML = `
    <div class="toolbar">
      <div class="toolbar-group">
        ${['marketing', 'support', 'engineer']
          .map((ak) => {
            const m = AGENT_META[ak];
            return `<button class="btn btn-sm ${key === ak ? 'btn-primary' : ''}" data-pick-train="${ak}">${m.icon} ${m.shortName}</button>`;
          })
          .join('')}
      </div>
      <div class="cell-sub">修改後即時生效於海巡草稿、客戶端 AI 客服與工程師診斷</div>
    </div>

    <div class="two-col" style="align-items:start;">
      <!-- Left: Persona & Prompt Config -->
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">${AGENT_META[key]?.icon || '🤖'} ${esc(cfg.display_name)} — 核心人設與規則</h2>
        </div>
        <div class="panel-body">
          <form id="agent-config-form" class="form-grid">
            <div class="form-field">
              <label class="form-label">顯示名稱</label>
              <input id="tr-display-name" class="input" value="${esc(cfg.display_name)}" required />
            </div>
            <div class="form-field">
              <label class="form-label">自主權限模式</label>
              <select id="tr-autonomy" class="select">
                <option value="SUPERVISED" ${cfg.autonomy_mode === 'SUPERVISED' ? 'selected' : ''}>人工審核後執行（推薦）</option>
                <option value="AUTO" ${cfg.autonomy_mode === 'AUTO' ? 'selected' : ''}>自動執行</option>
                <option value="MANUAL" ${cfg.autonomy_mode === 'MANUAL' ? 'selected' : ''}>僅手動觸發</option>
              </select>
            </div>
            <div class="form-field full">
              <label class="form-label">核心系統提示詞（System Prompt — 定義台灣口吻、原則與邊界）</label>
              <textarea id="tr-sys-prompt" class="textarea" rows="9">${esc(cfg.system_prompt)}</textarea>
            </div>
            ${roleSpecificFields}
            <div class="form-field full" style="margin-top:4px;">
              <button type="submit" class="btn btn-primary">💾 儲存 Agent 設定</button>
            </div>
          </form>
        </div>
      </div>

      <!-- Right: Tone Test Sandbox + Few-Shot Training Examples -->
      <div style="display:flex;flex-direction:column;gap:20px;">
        ${
          key === 'marketing'
            ? `<div class="panel">
                <div class="panel-header">
                  <h2 class="panel-title">🧪 台灣口吻即時測試沙盒（測到不像 AI 為止！）</h2>
                </div>
                <div class="panel-body" style="display:flex;flex-direction:column;gap:10px;">
                  <div class="form-field">
                    <label class="form-label">貼上一篇 Threads 餐飲老闆抱怨文試測</label>
                    <textarea id="sandbox-post" class="textarea" rows="3" placeholder="例：開早午餐店真的快瘋了，每個禮拜排班都排到半夜，工讀生又常臨時請假...">開早午餐店真的快瘋了，每個禮拜排班都排到半夜，工讀生臨時請假改班表又怕違反勞基法，月底算薪水更是算到崩潰</textarea>
                  </div>
                  <div class="toolbar" style="margin:0;">
                    <select id="sandbox-style" class="select select-inline">
                      ${Object.entries(agentsUiState.replyStyles || {})
                        .map(([k, lbl]) => `<option value="${esc(k)}" ${p.sell_style === k ? 'selected' : ''}>${esc(lbl)}</option>`)
                        .join('')}
                    </select>
                    <button class="btn btn-primary btn-sm" id="btn-run-sandbox">⚡ 測試台灣口吻回覆</button>
                  </div>
                  <div id="sandbox-result-box">${renderSandboxResult()}</div>
                </div>
              </div>`
            : ''
        }

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">📚 Few-Shot 範例訓練庫（共 ${examples.length} 筆）</h2>
            <button class="btn btn-sm btn-primary" id="btn-add-example">+ 新增訓練範例</button>
          </div>
          <div class="panel-body">
            <div class="cell-sub" style="margin-bottom:12px;">
              把「你覺得最像台灣真人的好回覆」加入<strong>正面示範</strong>，把「太像 AI 或業配」的加入<strong>NG 雷區</strong>，Agent 每次生成都會自動學習這些範例！
            </div>
            ${
              examples.length
                ? examples
                    .map(
                      (ex) => `
                  <div class="example-card ${ex.type === 'BAD' ? 'bad' : ''}">
                    <div class="toolbar" style="margin-bottom:6px;">
                      <span class="badge ${ex.type === 'BAD' ? 'badge-danger' : 'badge-ok'}">
                        ${ex.type === 'BAD' ? '❌ NG 雷區（不要這樣回）' : '✅ 正面示範（請學這種口吻）'}
                      </span>
                      <button class="btn btn-ghost btn-sm" data-del-ex="${esc(ex.id)}">刪除</button>
                    </div>
                    <div class="cell-sub" style="margin-bottom:5px;"><strong>原貼文／提問：</strong>${esc(ex.post_text)}</div>
                    <div style="font-size:13px;white-space:pre-wrap;margin-bottom:5px;"><strong>回覆示範：</strong>${esc(ex.reply_text)}</div>
                    ${ex.note ? `<div class="cell-sub">備註：${esc(ex.note)}</div>` : ''}
                  </div>`
                    )
                    .join('')
                : `<div class="empty-state" style="padding:20px;">尚無訓練範例，點右上角「+ 新增訓練範例」開始調教！</div>`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-pick-train]').forEach((btn) => {
    btn.onclick = () => {
      agentsUiState.trainingAgentKey = btn.dataset.pickTrain;
      renderTrainingSubtab(el);
    };
  });

  document.getElementById('agent-config-form').onsubmit = async (e) => {
    e.preventDefault();
    const personaPatch = {};
    if (key === 'marketing') {
      personaPatch.keywords = document
        .getElementById('tr-keywords')
        .value.split(/[,，、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      personaPatch.sell_style = document.getElementById('tr-sell-style').value;
      personaPatch.daily_reply_limit = Number(document.getElementById('tr-daily-limit').value || 15);
      personaPatch.banned_ai_phrases = document
        .getElementById('tr-banned')
        .value.split(/[,，、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      personaPatch.tone_notes = document.getElementById('tr-tone-notes').value;
    } else if (key === 'support') {
      personaPatch.knowledge_addendum = document.getElementById('tr-kb-addendum').value;
      personaPatch.auto_handoff_bug = document.getElementById('tr-auto-bug').checked;
      personaPatch.auto_handoff_high_severity = document.getElementById('tr-auto-high').checked;
    } else {
      personaPatch.github_repo = document.getElementById('tr-gh-repo').value.trim();
      personaPatch.default_branch = document.getElementById('tr-gh-branch').value.trim() || 'main';
      personaPatch.coding_guidelines = document.getElementById('tr-code-guide').value;
    }

    try {
      await api(`/api/v1/agents/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: document.getElementById('tr-display-name').value.trim(),
          autonomy_mode: document.getElementById('tr-autonomy').value,
          system_prompt: document.getElementById('tr-sys-prompt').value,
          persona_config: personaPatch,
        }),
      });
      showToast('已儲存 Agent 人設與規則設定！');
      await loadAgentsHub('training');
    } catch (err) {
      showToast(err.message);
    }
  };

  const sandboxBtn = document.getElementById('btn-run-sandbox');
  if (sandboxBtn) {
    sandboxBtn.onclick = async () => {
      const postText = document.getElementById('sandbox-post').value.trim();
      const style = document.getElementById('sandbox-style').value;
      if (!postText) return;
      sandboxBtn.disabled = true;
      sandboxBtn.textContent = '生成中…';
      try {
        const res = await api('/api/v1/agents/marketing/test-tone', {
          method: 'POST',
          body: JSON.stringify({ post_text: postText, reply_style: style }),
        });
        agentsUiState.toneTestResult = { ...res, post_text: postText };
        document.getElementById('sandbox-result-box').innerHTML = renderSandboxResult();
        bindSandboxSaveBtn();
      } catch (err) {
        showToast(err.message);
      } finally {
        sandboxBtn.disabled = false;
        sandboxBtn.textContent = '⚡ 測試台灣口吻回覆';
      }
    };
    bindSandboxSaveBtn();
  }

  document.getElementById('btn-add-example').onclick = () => openAddExampleModal(key);

  el.querySelectorAll('[data-del-ex]').forEach((btn) => {
    btn.onclick = async () => {
      await api(`/api/v1/agents/${encodeURIComponent(key)}/examples/${encodeURIComponent(btn.dataset.delEx)}`, {
        method: 'DELETE',
      });
      showToast('已刪除訓練範例');
      await loadAgentsHub('training');
    };
  });
}

function renderSandboxResult() {
  const r = agentsUiState.toneTestResult;
  if (!r) return '';
  const warnings = r.ai_smell_warnings || [];
  return `
    <div class="spec-box" style="margin-top:6px;">
      <div class="toolbar" style="margin:0;">
        <span class="badge badge-info">偵測痛點：${esc(r.detected_pain_point)}</span>
        <span class="badge ${warnings.length ? 'badge-warn' : 'badge-ok'}">台灣真人感 ${r.human_likeness_score}/100</span>
      </div>
      ${warnings.length ? `<div class="smell-banner" style="margin:0;">⚠️ ${esc(warnings.join('；'))}</div>` : ''}
      <div style="white-space:pre-wrap;line-height:1.65;background:#fff;padding:10px 12px;border-radius:6px;border:1px solid var(--border-subtle);">${esc(r.draft_reply)}</div>
      <div class="toolbar-group">
        <button class="btn btn-sm" id="btn-sandbox-save-good">⭐ 這個口吻很讚，收錄為正面示範</button>
      </div>
    </div>
  `;
}

function bindSandboxSaveBtn() {
  const btn = document.getElementById('btn-sandbox-save-good');
  if (!btn || !agentsUiState.toneTestResult) return;
  btn.onclick = async () => {
    const r = agentsUiState.toneTestResult;
    await api('/api/v1/agents/marketing/examples', {
      method: 'POST',
      body: JSON.stringify({
        type: 'GOOD',
        post_text: r.post_text,
        reply_text: r.draft_reply,
        note: `沙盒測試滿意口吻（痛點：${r.detected_pain_point}）`,
      }),
    });
    showToast('已收錄至行銷 Agent 正面範例庫！');
    await loadAgentsHub('training');
  };
}

// ==================== SHARED ACTIONS & MODALS ====================
async function triggerThreadsPatrol(customKeywords, timeRange, limit) {
  const kwToSend =
    customKeywords !== undefined
      ? customKeywords
      : agentsUiState.patrolKeywordsInput !== undefined
      ? agentsUiState.patrolKeywordsInput
      : '';
  const trToSend =
    timeRange !== undefined
      ? timeRange
      : agentsUiState.patrolTimeRange !== undefined
      ? agentsUiState.patrolTimeRange
      : 'qdr:w';
  const limToSend = Number(limit || agentsUiState.patrolLimit || 10);

  showToast(`行銷 Agent 正在海巡最新台灣 Threads 貼文（最多 ${limToSend} 篇）…`);
  try {
    const payload = { limit: limToSend, time_range: trToSend };
    if (String(kwToSend || '').trim()) payload.keywords = String(kwToSend).trim();
    const res = await api('/api/v1/agents/marketing/patrol', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const count = res.leads?.length || 0;
    const kwText = (res.keywords_used || []).slice(0, 3).join('、');
    const trText = res.time_range_label ? `・${res.time_range_label}` : '';
    if (count > 0) {
      showToast(`真實海巡完成（${kwText}${trText}）！新增 ${count} 篇新貼文與台灣口吻草稿`);
    } else if (res.notice) {
      showToast(res.notice);
    } else {
      showToast('Threads 海巡完成，目前沒有新的符合貼文');
    }
    await loadAgentsHub('threads');
  } catch (err) {
    showToast(err.message);
  }
}

function openIngestThreadsModal() {
  openModal(
    '手動貼入 Threads 餐飲貼文分析',
    `<form id="ingest-threads-form" class="form-grid">
      <div class="form-field">
        <label class="form-label">發文者 Threads 帳號</label>
        <input name="author_handle" class="input mono" placeholder="@brunch_owner_tw" />
      </div>
      <div class="form-field">
        <label class="form-label">推銷口吻風格</label>
        <select name="reply_style" class="select">
          ${Object.entries(agentsUiState.replyStyles || {})
            .map(([k, lbl]) => `<option value="${esc(k)}">${esc(lbl)}</option>`)
            .join('')}
        </select>
      </div>
      <div class="form-field full">
        <label class="form-label">Threads 貼文連結（選填，方便審核後一鍵跳過去留言）</label>
        <input name="post_url" class="input" placeholder="https://www.threads.net/@.../post/..." />
      </div>
      <div class="form-field full">
        <label class="form-label">Threads 貼文內容 *</label>
        <textarea name="post_text" class="textarea" rows="5" placeholder="把你在 Threads 看到的餐飲老闆／店長貼文直接貼在這裡…" required></textarea>
      </div>
      <div class="form-field full">
        <label class="form-label">給行銷 Agent 的額外提示（選填）</label>
        <input name="custom_hint" class="input" placeholder="例：先聊打卡問題就好，不要太早提價格" />
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">分析痛點並生成台灣口吻回覆</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('ingest-threads-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    try {
      await api('/api/v1/agents/marketing/ingest', {
        method: 'POST',
        body: JSON.stringify({
          author_handle: fd.get('author_handle'),
          post_url: fd.get('post_url'),
          post_text: fd.get('post_text'),
          reply_style: fd.get('reply_style'),
          custom_hint: fd.get('custom_hint'),
        }),
      });
      closeModal();
      showToast('已分析痛點並產出台灣口吻留言草稿！');
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
    }
  };
}

function openAssignTaskModal(defaultAgent = 'marketing') {
  openModal(
    '指派新任務給 AI Agent',
    `<form id="assign-task-form" class="form-grid">
      <div class="form-field">
        <label class="form-label">指派給哪位 Agent *</label>
        <select name="agent_key" class="select">
          <option value="marketing" ${defaultAgent === 'marketing' ? 'selected' : ''}>📣 行銷 Agent（Threads 海巡）</option>
          <option value="support" ${defaultAgent === 'support' ? 'selected' : ''}>🎧 客服 Agent（問題與報告）</option>
          <option value="engineer" ${defaultAgent === 'engineer' ? 'selected' : ''}>🛠️ 工程師 Agent（系統修改）</option>
        </select>
      </div>
      <div class="form-field">
        <label class="form-label">優先度</label>
        <select name="priority" class="select">
          <option value="HIGH">高優先 (HIGH)</option>
          <option value="MEDIUM" selected>中優先 (MEDIUM)</option>
          <option value="LOW">一般 (LOW)</option>
        </select>
      </div>
      <div class="form-field full">
        <label class="form-label">任務標題 *</label>
        <input name="title" class="input" placeholder="例：新增門市 GPS 打卡半徑地圖預覽功能 / 海巡手搖飲排班貼文" required />
      </div>
      <div class="form-field full">
        <label class="form-label">任務詳細說明與背景</label>
        <textarea name="description" class="textarea" rows="4" placeholder="補充客戶回饋、想解決的痛點或期望產出…"></textarea>
      </div>
      <div class="form-field full">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input name="run_immediately" type="checkbox" checked />
          建立後立即讓該 Agent 執行分析／產出結果
        </label>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">建立並派工</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('assign-task-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    const agentKey = fd.get('agent_key');
    const taskType =
      agentKey === 'marketing'
        ? 'THREADS_PATROL'
        : agentKey === 'support'
        ? 'IMPROVEMENT_REPORT'
        : 'ENGINEERING_FIX';
    try {
      const created = await api('/api/v1/agent-tasks', {
        method: 'POST',
        body: JSON.stringify({
          agent_key: agentKey,
          task_type: taskType,
          title: fd.get('title'),
          description: fd.get('description'),
          priority: fd.get('priority'),
        }),
      });
      if (fd.get('run_immediately') === 'on') {
        await api(`/api/v1/agent-tasks/${encodeURIComponent(created.task.id)}/run`, { method: 'POST' });
      }
      closeModal();
      showToast('已派工並完成 Agent 初步執行！');
      await loadAgentsHub(agentKey === 'engineer' ? 'engineer' : 'tasks');
    } catch (err) {
      showToast(err.message);
    }
  };
}

function openHandoffModal(task) {
  const defaultTo = task.agent_key === 'engineer' ? 'support' : 'engineer';
  openModal(
    `轉派任務給其他 Agent`,
    `<form id="handoff-form" class="form-grid">
      <div class="form-field full">
        <div class="cell-sub">來源任務：<strong>${esc(task.title)}</strong>（目前由 ${esc(AGENT_META[task.agent_key]?.shortName || task.agent_key)} 負責）</div>
      </div>
      <div class="form-field full">
        <label class="form-label">轉派給目標 Agent *</label>
        <select name="to_agent" class="select">
          <option value="engineer" ${defaultTo === 'engineer' ? 'selected' : ''}>🛠️ 工程師 Agent（系統修改與修補）</option>
          <option value="support" ${defaultTo === 'support' ? 'selected' : ''}>🎧 客服 Agent（回覆客戶與追蹤）</option>
          <option value="marketing" ${defaultTo === 'marketing' ? 'selected' : ''}>📣 行銷 Agent（Threads 內容切入）</option>
        </select>
      </div>
      <div class="form-field full">
        <label class="form-label">交接備註（選填）</label>
        <textarea name="note" class="textarea" rows="3" placeholder="說明希望接手的 Agent 優先處理什麼…"></textarea>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">確認轉派</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('handoff-form');
    const fd = new FormData(f);
    try {
      await api(`/api/v1/agent-tasks/${encodeURIComponent(task.id)}/handoff`, {
        method: 'POST',
        body: JSON.stringify({
          to_agent: fd.get('to_agent'),
          note: fd.get('note'),
        }),
      });
      closeModal();
      showToast('已完成跨 Agent 任務交接！');
      await loadAgentsHub();
    } catch (err) {
      showToast(err.message);
    }
  };
}

function openAddExampleModal(agentKey) {
  openModal(
    `新增「${AGENT_META[agentKey]?.shortName || agentKey}」訓練範例`,
    `<form id="add-ex-form" class="form-grid">
      <div class="form-field full">
        <label class="form-label">範例類型</label>
        <select name="type" class="select">
          <option value="GOOD">✅ 正面示範（這樣回最自然／最像台灣真人）</option>
          <option value="BAD">❌ NG 雷區（這樣回太像 AI 或硬推，不要這樣寫）</option>
        </select>
      </div>
      <div class="form-field full">
        <label class="form-label">原始貼文／客戶提問 *</label>
        <textarea name="post_text" class="textarea" rows="3" placeholder="例：開飲料店月底算加班費算到頭好痛…" required></textarea>
      </div>
      <div class="form-field full">
        <label class="form-label">示範回覆內容 *</label>
        <textarea name="reply_text" class="textarea" rows="4" placeholder="寫出你希望 Agent 模仿（或避開）的回覆方式…" required></textarea>
      </div>
      <div class="form-field full">
        <label class="form-label">訓練備註（選填）</label>
        <input name="note" class="input" placeholder="例：語氣夠口語、有先同理對方" />
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">加入訓練庫</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('add-ex-form');
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    try {
      await api(`/api/v1/agents/${encodeURIComponent(agentKey)}/examples`, {
        method: 'POST',
        body: JSON.stringify({
          type: fd.get('type'),
          post_text: fd.get('post_text'),
          reply_text: fd.get('reply_text'),
          note: fd.get('note'),
        }),
      });
      closeModal();
      showToast('已加入訓練範例！Agent 下次生成將立即學習');
      await loadAgentsHub('training');
    } catch (err) {
      showToast(err.message);
    }
  };
}

async function openThreadsConnectModal() {
  let info;
  try {
    info = await api('/api/v1/integrations/threads');
  } catch (err) {
    showToast(err.message);
    return;
  }

  const cb = info.callbacks || {};
  openModal(
    '🧵 綁定 Threads 帳號與 Meta API 連線',
    `<div style="display:flex;flex-direction:column;gap:16px;">
      ${
        info.threads_connected
          ? `<div class="smell-banner clean" style="margin:0;">
              <strong>✅ 目前已連線 Threads 帳號：@${esc(info.threads_username || info.threads_user_id)}</strong><br/>
              <span style="font-size:12px;">User ID: <span class="mono">${esc(info.threads_user_id)}</span> · Token: <span class="mono">${esc(info.threads_token_hint)}</span> · 到期日：${fmtDate(info.threads_expires_at)}</span>
              <div class="toolbar-group" style="margin-top:8px;">
                <button type="button" class="btn btn-sm" id="btn-th-refresh">🔄 延長 Token 60 天</button>
                <button type="button" class="btn btn-sm btn-ghost" id="btn-th-disconnect" style="color:var(--danger-text);">解除綁定</button>
              </div>
            </div>`
          : `<div class="smell-banner" style="margin:0;background:var(--info-bg);color:var(--info-text);border-color:#bfdbfe;">
              <strong>尚未綁定 Threads 帳號</strong>：只要先去 <a href="https://www.threads.net" target="_blank" rel="noopener">threads.net</a> 註冊一個公開帳號，再到 <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener">Meta for Developers</a> 建立「存取 Threads API」應用程式，任選下方「方法一」或「方法二」即可完成連線（完全不用改 Cloud Run 設定！）。
            </div>`
      }

      <div class="template-card" style="margin:0;border-color:var(--accent-border);background:var(--accent-soft);">
        <div style="font-weight:700;margin-bottom:6px;">
          🔍 Google 即時海巡搜尋引擎（Serper.dev — 免費 2,500 次，免綁卡）
          ${info.serper_connected ? `<span class="badge badge-ok" style="margin-left:6px;">已啟用</span>` : `<span class="badge badge-warn" style="margin-left:6px;">推薦填寫</span>`}
        </div>
        <div class="cell-sub" style="margin-bottom:8px;">
          到 <a href="https://serper.dev/" target="_blank" rel="noopener">serper.dev</a> 用 Google 一鍵登入免費領 API Key，貼到下方按儲存，就能 <strong>100% 穩定從 Google 搜出最新台灣 Threads 真實貼文</strong>（免等 Meta App Review）！
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="th-serper-key" type="password" class="input mono" placeholder="${info.serper_connected ? '已儲存 Serper API Key（若不更換可留空）' : '貼上 Serper API Key'}" />
          <button type="button" class="btn btn-primary btn-sm" id="btn-th-save-serper">儲存搜尋 Key</button>
        </div>
      </div>

      <div class="template-card" style="margin:0;">
        <div style="font-weight:700;margin-bottom:6px;">⚡ 方法一（最快！30 秒）：直接貼上 Meta User Token Generator 產出的 Token</div>
        <div class="cell-sub" style="margin-bottom:8px;">在 Meta 開發者後台 → 使用案例 → Threads API → <strong>設定 → User Token Generator</strong> 點「產生權杖」，複製貼到下方按驗證即可立刻連線並發文！</div>
        <div class="form-field" style="margin-bottom:8px;">
          <label class="form-label">Threads Access Token（以 TH 開頭）</label>
          <input id="th-direct-token" class="input mono" placeholder="THAA..." />
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-th-save-token">✅ 驗證並綁定此 Token</button>
      </div>

      <div class="template-card" style="margin:0;">
        <div style="font-weight:700;margin-bottom:6px;">🔗 方法二（完整 OAuth 自動換 60 天長效 Token）</div>
        <div class="cell-sub" style="margin-bottom:10px;">
          請先把下面 3 個網址複製貼到 Meta App 的「Threads API → 設定」對應欄位並按儲存，再填入 App ID 與 App Secret：
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;">
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="cell-sub" style="width:110px;flex-shrink:0;">重新導向 URI</span>
            <input class="input mono" readonly value="${esc(cb.redirect_uri || '')}" style="font-size:11.5px;padding:5px 8px;" />
            <button type="button" class="btn btn-sm" data-copy-txt="${esc(cb.redirect_uri || '')}">複製</button>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="cell-sub" style="width:110px;flex-shrink:0;">解除安裝回呼</span>
            <input class="input mono" readonly value="${esc(cb.uninstall_uri || '')}" style="font-size:11.5px;padding:5px 8px;" />
            <button type="button" class="btn btn-sm" data-copy-txt="${esc(cb.uninstall_uri || '')}">複製</button>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="cell-sub" style="width:110px;flex-shrink:0;">刪除資料回呼</span>
            <input class="input mono" readonly value="${esc(cb.delete_uri || '')}" style="font-size:11.5px;padding:5px 8px;" />
            <button type="button" class="btn btn-sm" data-copy-txt="${esc(cb.delete_uri || '')}">複製</button>
          </div>
        </div>

        <div class="form-grid" style="margin-bottom:10px;">
          <div class="form-field">
            <label class="form-label">Threads App ID</label>
            <input id="th-app-id" class="input mono" value="${esc(info.threads_app_id || '')}" placeholder="例：123456789012345" />
          </div>
          <div class="form-field">
            <label class="form-label">Threads App Secret ${info.threads_has_app_secret ? '（已儲存）' : ''}</label>
            <input id="th-app-secret" type="password" class="input mono" placeholder="${info.threads_has_app_secret ? '已儲存，若不更換可留空' : '貼上 Threads 應用程式密鑰'}" />
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="btn-th-save-app">💾 僅儲存 App 設定</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-th-oauth">🔗 儲存並前往 Threads 授權登入 ↗</button>
        </div>
      </div>
    </div>`,
    `<button class="btn" id="modal-cancel">關閉</button>`
  );

  document.getElementById('modal-cancel').onclick = closeModal;

  document.getElementById('btn-th-save-serper').onclick = async () => {
    const key = document.getElementById('th-serper-key').value.trim();
    if (!key) return showToast('請先貼上 Serper API Key');
    try {
      await api('/api/v1/integrations/threads/config', {
        method: 'POST',
        body: JSON.stringify({ serper_api_key: key }),
      });
      closeModal();
      showToast('🎉 已啟用 Serper Google 搜尋引擎！現在點「🔍 立即海巡」就能抓真實台灣 Threads 貼文');
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
    }
  };

  document.querySelectorAll('[data-copy-txt]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyTxt);
        showToast('已複製網址！');
      } catch {
        showToast('請手動選取複製');
      }
    };
  });

  const btnSaveToken = document.getElementById('btn-th-save-token');
  btnSaveToken.onclick = async () => {
    const token = document.getElementById('th-direct-token').value.trim();
    const appId = document.getElementById('th-app-id').value.trim();
    const appSecret = document.getElementById('th-app-secret').value.trim();
    if (!token) return showToast('請先貼入 Threads Access Token');
    btnSaveToken.disabled = true;
    btnSaveToken.textContent = '驗證連線中…';
    try {
      const res = await api('/api/v1/integrations/threads/config', {
        method: 'POST',
        body: JSON.stringify({ access_token: token, app_id: appId || undefined, app_secret: appSecret || undefined }),
      });
      closeModal();
      showToast(`🎉 已成功綁定 Threads 帳號 @${res.verified_profile?.username || res.verified_profile?.user_id}！`);
      await loadAgentsHub('threads');
    } catch (err) {
      showToast(err.message);
      btnSaveToken.disabled = false;
      btnSaveToken.textContent = '✅ 驗證並綁定此 Token';
    }
  };

  const saveAppOnly = async () => {
    const appId = document.getElementById('th-app-id').value.trim();
    const appSecret = document.getElementById('th-app-secret').value.trim();
    if (!appId) throw new Error('請先填入 Threads App ID');
    await api('/api/v1/integrations/threads/config', {
      method: 'POST',
      body: JSON.stringify({ app_id: appId, app_secret: appSecret || undefined }),
    });
    return appId;
  };

  document.getElementById('btn-th-save-app').onclick = async () => {
    try {
      await saveAppOnly();
      showToast('已儲存 Threads App ID / Secret');
    } catch (err) {
      showToast(err.message);
    }
  };

  document.getElementById('btn-th-oauth').onclick = async () => {
    try {
      const appId = await saveAppOnly();
      const res = await api('/api/v1/integrations/threads/oauth-url', {
        method: 'POST',
        body: JSON.stringify({ app_id: appId }),
      });
      window.location.href = res.oauth_url;
    } catch (err) {
      showToast(err.message);
    }
  };

  const refreshBtn = document.getElementById('btn-th-refresh');
  if (refreshBtn) {
    refreshBtn.onclick = async () => {
      refreshBtn.disabled = true;
      refreshBtn.textContent = '續期中…';
      try {
        const res = await api('/api/v1/integrations/threads/refresh', { method: 'POST' });
        showToast(res.message || '已延長 60 天！');
        closeModal();
        await loadAgentsHub('threads');
      } catch (err) {
        showToast(err.message);
        refreshBtn.disabled = false;
        refreshBtn.textContent = '🔄 延長 Token 60 天';
      }
    };
  }

  const discBtn = document.getElementById('btn-th-disconnect');
  if (discBtn) {
    discBtn.onclick = async () => {
      await api('/api/v1/integrations/threads/disconnect', { method: 'POST' });
      showToast('已解除 Threads 帳號綁定');
      closeModal();
      await loadAgentsHub('threads');
    };
  }
}

function openThreadsPublishPostModal() {
  const starters = [
    '開餐飲店最耗神的真的不是做菜，而是每個禮拜天半夜還在調下週班表🫠\n工讀生臨時請假一改整週都要重對有沒有踩到勞基法，有人也是 Excel 排班排到懷疑人生的嗎？',
    '月底算薪水真的最怕兩種事：\n1. 紙本打卡單有人忘記打下班卡\n2. 1.34 跟 1.67 加班費按計算機對到眼睛花\n台灣餐飲老闆跟店長辛苦了，你們現在都怎麼記考勤啊？',
    '最近發現蠻多餐飲小店開始改用 LINE 直接打卡＋查班表，員工不用多裝 App，外籍夥伴也能直接切英文介面看班表，省掉超多現場溝通時間👏',
  ];

  openModal(
    '✍️ 發布 Threads 新貼文（新帳號養號／建立餐飲專業感）',
    `<form id="th-new-post-form" class="form-grid">
      <div class="form-field full">
        <div class="cell-sub" style="margin-bottom:4px;">快速套用台灣餐飲口吻養號範本（點一下帶入，完全不像廣告）：</div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" data-starter="0">範本 1：週日排班崩潰</button>
          <button type="button" class="btn btn-sm" data-starter="1">範本 2：月底算薪水共鳴</button>
          <button type="button" class="btn btn-sm" data-starter="2">範本 3：LINE 打卡分享</button>
        </div>
      </div>
      <div class="form-field full">
        <label class="form-label">貼文內容（建議 400 字內）*</label>
        <textarea id="th-post-text" name="text" class="textarea" rows="6" placeholder="寫一篇自然、有共鳴的台灣餐飲現場日常貼文…" required>${esc(starters[0])}</textarea>
      </div>
    </form>`,
    `<button class="btn" id="modal-cancel">取消</button>
     <button class="btn btn-primary" id="modal-save">🚀 立即發布到 Threads</button>`
  );

  document.querySelectorAll('[data-starter]').forEach((btn) => {
    btn.onclick = () => {
      document.getElementById('th-post-text').value = starters[Number(btn.dataset.starter)] || '';
    };
  });

  document.getElementById('modal-cancel').onclick = closeModal;
  document.getElementById('modal-save').onclick = async () => {
    const f = document.getElementById('th-new-post-form');
    if (!f.reportValidity()) return;
    const text = document.getElementById('th-post-text').value.trim();
    const saveBtn = document.getElementById('modal-save');
    saveBtn.disabled = true;
    saveBtn.textContent = '發布中…';
    try {
      const res = await api('/api/v1/integrations/threads/post', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      closeModal();
      showToast(res.message || '已發布至 Threads！');
    } catch (err) {
      showToast(err.message);
      saveBtn.disabled = false;
      saveBtn.textContent = '🚀 立即發布到 Threads';
    }
  };
}

