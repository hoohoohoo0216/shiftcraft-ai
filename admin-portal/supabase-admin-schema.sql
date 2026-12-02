-- ShiftCraft AI 管理系統擴充資料表腳本
-- 請在既有 ShiftCraft AI 的 Supabase 專案中：左側「SQL Editor」→「New query」→ 貼上執行即可。
-- 注意：此腳本與既有的 shiftcraft_accounts / shiftcraft_stores 完全相容，不會更動既有資料。

-- 1. 訂閱變更與收款紀錄表
create table if not exists public.shiftcraft_subscription_events (
  id uuid primary key default gen_random_uuid(),
  email text not null references public.shiftcraft_accounts(email) on delete cascade,
  company_name text not null default '',
  event_type text not null,              -- TRIAL_STARTED | FIRST_SUBSCRIPTION | PLAN_UPGRADE | PLAN_RENEWAL | PLAN_DOWNGRADE | SUSPENDED | REACTIVATED
  from_plan text default '',
  to_plan text not null,                 -- STARTER | PRO | ENTERPRISE
  billing_cycle text not null default 'MONTHLY',
  max_stores integer not null default 1,
  amount_twd integer not null default 0,
  payment_ref text default '',           -- 金流單號或轉帳後五碼
  paid_until timestamptz,
  welcome_email_sent boolean not null default false,
  guide_email_sent boolean not null default false,
  actor text not null default 'admin',   -- admin | ai-agent | system
  note text default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_sc_sub_events_email on public.shiftcraft_subscription_events (email, created_at desc);

-- 2. 客戶統一問題檔案表（整合 Email 客服信 + 客戶端 AI 客服機器人對話 + 自動歡迎信）
create table if not exists public.shiftcraft_support_emails (
  id uuid primary key default gen_random_uuid(),
  thread_id text not null,               -- 同一個對話串共用同一個 thread_id
  customer_email text not null,
  customer_name text default '',
  brand_id text default '',
  channel text not null default 'EMAIL', -- EMAIL | AI_CHAT | AUTO_MAIL
  direction text not null,               -- INBOUND (客戶來信/提問) | OUTBOUND (管理員/AI客服/系統回覆)
  category text not null default 'SUPPORT', -- SUPPORT | WELCOME | USER_GUIDE | UPGRADE
  issue_category text not null default 'OTHER', -- SCHEDULING | ATTENDANCE_LINE | PAYROLL | BILLING | ACCOUNT | BUG | FEATURE_REQUEST | OTHER
  severity text not null default 'LOW',  -- LOW | MEDIUM | HIGH
  ai_resolved boolean not null default false,
  subject text not null,
  body_text text not null default '',
  body_html text not null default '',
  status text not null default 'OPEN',   -- OPEN | PENDING | RESOLVED | SENT
  provider text not null default 'MOCK', -- MOCK | RESEND | SMTP | AI_WIDGET
  provider_message_id text default '',
  sent_by text not null default 'admin', -- customer | admin | system | ai-support-bot | ai-agent
  created_at timestamptz not null default now()
);

-- 若已建立過舊版 shiftcraft_support_emails，安全補上新欄位
alter table public.shiftcraft_support_emails add column if not exists brand_id text default '';
alter table public.shiftcraft_support_emails add column if not exists channel text not null default 'EMAIL';
alter table public.shiftcraft_support_emails add column if not exists issue_category text not null default 'OTHER';
alter table public.shiftcraft_support_emails add column if not exists severity text not null default 'LOW';
alter table public.shiftcraft_support_emails add column if not exists ai_resolved boolean not null default false;

create index if not exists idx_sc_emails_thread on public.shiftcraft_support_emails (thread_id, created_at asc);
create index if not exists idx_sc_emails_customer on public.shiftcraft_support_emails (customer_email, created_at desc);
create index if not exists idx_sc_emails_channel on public.shiftcraft_support_emails (channel, issue_category, created_at desc);

-- 3. 問題追蹤 AI Agent 系統改善報告表
create table if not exists public.shiftcraft_improvement_reports (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  period_label text not null default '全部期間',
  total_issues integer not null default 0,
  unresolved_count integer not null default 0,
  ai_resolved_count integer not null default 0,
  top_categories jsonb not null default '[]'::jsonb,
  pain_points jsonb not null default '[]'::jsonb,
  markdown_report text not null default '',
  generated_by text not null default 'issue-tracker-agent',
  created_at timestamptz not null default now()
);

create index if not exists idx_sc_reports_created on public.shiftcraft_improvement_reports (created_at desc);

-- 4. 自動寄信模板表（歡迎信、使用說明信、方案升級信）
create table if not exists public.shiftcraft_email_templates (
  template_key text primary key,         -- welcome_first_sub | guide_first_sub | welcome_upgrade | guide_upgrade
  name text not null,
  subject text not null,
  body_text text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 5. AI Agent 與管理員操作稽核日誌
create table if not exists public.shiftcraft_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_type text not null,              -- admin | ai-agent | system | webhook
  actor_name text not null default '',   -- 例如：Admin Console、Issue-Tracker-Agent、AI-Support-Bot
  action text not null,                  -- account.create | subscription.upgrade | email.send | ai_chat.receive | report.generate
  target text not null default '',       -- 目標 email 或 thread_id
  summary text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_sc_audit_created on public.shiftcraft_audit_logs (created_at desc);

-- 6. AI 營運團隊設定與訓練資料表（行銷 Agent / 客服 Agent / 工程師 Agent）
create table if not exists public.shiftcraft_agent_configs (
  agent_key text primary key,            -- marketing | support | engineer
  display_name text not null,
  role_title text not null default '',
  enabled boolean not null default true,
  autonomy_mode text not null default 'SUPERVISED', -- SUPERVISED | AUTO | MANUAL
  system_prompt text not null default '',
  persona_config jsonb not null default '{}'::jsonb,
  training_examples jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 7. AI Agent 統一任務與跨 Agent 交接單表
create table if not exists public.shiftcraft_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  agent_key text not null,               -- marketing | support | engineer
  task_type text not null default 'CUSTOM', -- THREADS_PATROL | THREADS_REPLY | SUPPORT_REPLY | IMPROVEMENT_REPORT | ENGINEERING_FIX | ENGINEERING_FEATURE | CUSTOM
  title text not null,
  description text not null default '',
  priority text not null default 'MEDIUM', -- HIGH | MEDIUM | LOW
  status text not null default 'QUEUED',   -- QUEUED | RUNNING | AWAITING_APPROVAL | APPROVED | IN_PROGRESS | COMPLETED | REJECTED | FAILED
  source_type text not null default 'MANUAL', -- MANUAL | AGENT_HANDOFF | SUPPORT_THREAD | IMPROVEMENT_REPORT | THREADS_LEAD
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

-- 8. 行銷 Agent Threads 海巡貼文與推銷回覆佇列表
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
  reply_style text not null default 'SOFT_EMPATHY', -- SOFT_EMPATHY | PEER_SHARE | DIRECT_INTRO
  draft_reply text not null default '',
  human_likeness_score integer not null default 88,
  ai_smell_warnings jsonb not null default '[]'::jsonb,
  status text not null default 'PENDING_REVIEW',    -- PENDING_REVIEW | APPROVED | POSTED | SKIPPED | REPLIED_BACK
  published_reply_id text not null default '',
  posted_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sc_mkt_leads_status on public.shiftcraft_marketing_leads (status, created_at desc);

-- RLS 保護（僅允許透過後端 Service Role Key 存取）並明確授予 service_role 完整權限
alter table public.shiftcraft_subscription_events enable row level security;
alter table public.shiftcraft_support_emails enable row level security;
alter table public.shiftcraft_improvement_reports enable row level security;
alter table public.shiftcraft_email_templates enable row level security;
alter table public.shiftcraft_audit_logs enable row level security;
alter table public.shiftcraft_agent_configs enable row level security;
alter table public.shiftcraft_agent_tasks enable row level security;
alter table public.shiftcraft_marketing_leads enable row level security;

grant usage on schema public to service_role;
grant all on table public.shiftcraft_accounts to service_role;
grant all on table public.shiftcraft_subscription_events to service_role;
grant all on table public.shiftcraft_support_emails to service_role;
grant all on table public.shiftcraft_improvement_reports to service_role;
grant all on table public.shiftcraft_email_templates to service_role;
grant all on table public.shiftcraft_audit_logs to service_role;
grant all on table public.shiftcraft_agent_configs to service_role;
grant all on table public.shiftcraft_agent_tasks to service_role;
grant all on table public.shiftcraft_marketing_leads to service_role;

-- 預設自動寄信模板（若尚未建立）
insert into public.shiftcraft_email_templates (template_key, name, subject, body_text, enabled)
values
  (
    'welcome_first_sub',
    '初次訂閱歡迎信',
    '🎉 歡迎正式加入班匠 ShiftCraft AI！您的 {{plan_name}} 已開通',
    E'親愛的 {{company_name}} 您好：\n\n感謝您正式訂閱班匠 ShiftCraft AI！\n我們已為您開通正式方案，以下是您的帳號與方案資訊：\n\n• 登入帳號：{{email}}\n• 訂閱方案：{{plan_name}}（{{billing_cycle_label}}）\n• 門市上限：{{max_stores}} 家門市\n• 有效期限：{{paid_until}}\n• 登入網址：{{login_url}}\n\n接下來您還會收到一封《快速上手使用說明信》，協助您在 10 分鐘內完成門市排班與 LINE 打卡設定。\n若有任何需要協助的地方，直接回覆這封信或在系統右下角詢問 AI 客服即可！\n\n班匠 ShiftCraft AI 團隊 敬上',
    true
  ),
  (
    'guide_first_sub',
    '初次訂閱使用說明信',
    '📘 班匠 ShiftCraft AI 快速上手指南（{{company_name}} 專屬）',
    E'{{company_name}} 您好：\n\n這是一份為您準備的《班匠 ShiftCraft AI 快速上手使用說明》，建議依照以下 4 個步驟開始使用：\n\n1️⃣ 登入雲端後台\n前往 {{login_url}}，使用帳號 {{email}} 登入。\n\n2️⃣ 建立門市與班別規則\n進入「門市設定」確認您的營業時段、工作站與人力需求（目前方案最多可管理 {{max_stores}} 家門市）。\n\n3️⃣ 匯入員工與綁定 LINE 打卡\n在「人員管理」新增員工，並讓員工掃描門市專屬 QR Code 綁定 LINE，即可直接打卡、查班表與請假。\n\n4️⃣ 一鍵 AI 排班與薪資試算\n點選「AI 智慧排班」自動避開勞基法超時與連班風險，月底一鍵匯出薪資與銀行轉帳報表。\n\n系統右下角隨時有「AI 客服機器人」可即時解答操作問題，或直接回覆此信聯繫專人！\n\n班匠 ShiftCraft AI 客戶成功團隊',
    true
  ),
  (
    'welcome_upgrade',
    '方案升級歡迎信',
    '🚀 感謝升級！{{company_name}} 已成功升級至 {{plan_name}}',
    E'親愛的 {{company_name}} 您好：\n\n感謝您對班匠 ShiftCraft AI 的信任！\n您的帳號已完成方案升級，最新權益已立即生效：\n\n• 登入帳號：{{email}}\n• 原方案：{{from_plan_name}} → 新方案：{{plan_name}}\n• 門市上限：{{max_stores}} 家門市\n• 有效期限：{{paid_until}}\n• 登入網址：{{login_url}}\n\n我們同時寄出了《{{plan_name}} 進階功能使用說明信》，帶您快速啟用新方案的所有功能。\n\n班匠 ShiftCraft AI 團隊 敬上',
    true
  ),
  (
    'guide_upgrade',
    '方案升級使用說明信',
    '✨ {{plan_name}} 進階功能啟用說明（{{company_name}}）',
    E'{{company_name}} 您好：\n\n恭喜升級至 {{plan_name}}！以下是升級後立即可用的重點功能與設定方式：\n\n• 跨門市即時同步：您現在最多可管理 {{max_stores}} 家門市，並在主畫面左上角快速切換分店。\n• 進階權限與簽核流程：可在「設定 → 權限管理」指派各店店長，並啟用 LINE 即時簽核通知。\n• 進階報表與匯出：支援多門市薪資彙總、加班費預警與勞基法合規檢查。\n\n立即登入體驗：{{login_url}}\n若升級過程中有任何問題，歡迎隨時回信或在系統右下角詢問 AI 客服！\n\n班匠 ShiftCraft AI 客戶成功團隊',
    true
  )
on conflict (template_key) do nothing;
