const ISSUE_CATEGORIES = {
  SCHEDULING: '排班與班表規則',
  ATTENDANCE_LINE: 'LINE 打卡與簽核',
  PAYROLL: '薪資計算與匯出',
  BILLING: '訂閱方案與帳務',
  ACCOUNT: '帳號與多店權限',
  BUG: '系統異常 / Bug',
  FEATURE_REQUEST: '功能建議與需求',
  OTHER: '一般操作詢問',
};

const SEVERITY_LABEL = {
  HIGH: '高優先',
  MEDIUM: '中優先',
  LOW: '一般',
};

function classifyIssue(text) {
  const s = String(text || '').toLowerCase();
  if (/當機|閃退|錯誤|bug|無法登入|失敗|打不開|白畫面|壞掉|不同步|不見|遺失/.test(s)) {
    return { issue_category: 'BUG', severity: 'HIGH', needs_human: true };
  }
  if (/升級|訂閱|匯款|發票|刷卡|方案|費用|續約|停權|退款|帳單/.test(s)) {
    return { issue_category: 'BILLING', severity: 'MEDIUM', needs_human: true };
  }
  if (/薪資|加班費|勞基法|銀行|csv|匯出|津貼|扣款|現金|發薪/.test(s)) {
    return { issue_category: 'PAYROLL', severity: 'MEDIUM', needs_human: false };
  }
  if (/line|打卡|gps|qr|補卡|請假|簽核|綁定|遲到|早退|換手機/.test(s)) {
    return { issue_category: 'ATTENDANCE_LINE', severity: 'MEDIUM', needs_human: false };
  }
  if (/排班|班表|連班|工時|工作站|早班|晚班|休假|人力/.test(s)) {
    return { issue_category: 'SCHEDULING', severity: 'LOW', needs_human: false };
  }
  if (/門市|分店|多店|權限|店長|密碼|帳號|新增員工/.test(s)) {
    return { issue_category: 'ACCOUNT', severity: 'LOW', needs_human: false };
  }
  if (/建議|希望|能不能增加|許願|新功能|報表可以/.test(s)) {
    return { issue_category: 'FEATURE_REQUEST', severity: 'LOW', needs_human: false };
  }
  return { issue_category: 'OTHER', severity: 'LOW', needs_human: false };
}

function buildFallbackReply(question, account, classification) {
  const name = account?.company_name ? `${account.company_name} 您好` : '您好';
  const cat = classification.issue_category;

  const kb = {
    ATTENDANCE_LINE: `${name}！關於 LINE 打卡與簽核設定：\n1. 請至「人員管理」點選該員工的 LINE 綁定 QR Code，讓員工用手機 LINE 掃描即可綁定。\n2. 若員工換手機或清除快取，透過我們雲端綁定索引點選圖文選單會自動恢復，無須重掃。\n3. 若 GPS 打卡定位異常，請確認「門市設定」中的門市座標與允許打卡半徑（建議 100–200 公尺），以及手機已開啟 LINE 定位權限。\n\n此對話已自動歸檔至您的專屬問題紀錄中，若仍有特定員工無法打卡，歡迎直接補充細節！`,
    SCHEDULING: `${name}！關於 AI 排班與班表規則：\n1. 請先確認「門市設定」的各時段工作站與最低人力需求。\n2. 點選「AI 智慧排班」會自動避開勞基法連班、單週超時與未滿 11 小時休息間隔。\n3. 若要調整特定員工的偏好班別或不可排班時段，可在「人員管理 → 班別偏好」設定後重新排班。\n\n需要更細部的排班規則協助嗎？歡迎直接補充說明！`,
    PAYROLL: `${name}！關於薪資計算與報表匯出：\n1. 在「薪資結算」頁面選擇結算月份，系統會自動彙整打卡工時、加班費倍率（1.34 / 1.67）與請假扣款。\n2. 領現員工即使未填寫銀行帳號，現在也已支援正常匯出薪資明細與銀行轉帳 CSV。\n3. 若發現特定日期工時有落差，建議先至「考勤異常 / 補卡單」確認是否有未簽核的補卡或加班單。`,
    BILLING: `${name}！關於方案訂閱與升級：\n• 目前您的方案為 **${account?.plan_code || 'PRO'}**（上限 ${account?.max_stores || 1} 家門市）。\n• 升級方案或調整門市數上限後，原有員工資料與歷史班表會**完整保留**，系統也會自動寄出升級歡迎信與進階功能說明信。\n• 我已將您的需求自動歸檔追蹤，確認後將透過 Email 通知您！`,
    ACCOUNT: `${name}！關於帳號與多門市管理：\n1. 您目前的方案最多可管理 **${account?.max_stores || 1} 家門市**。\n2. 可從主畫面左上角的門市切換選單點選「新增門市」，所有門市資料都會透過雲端即時同步。\n3. 若需要增加門市上限或新增分店店長權限，可隨時告知我們為您調整方案。`,
    BUG: `${name}！非常抱歉造成您的困擾！\n我已將您回報的異常狀況標記為**高優先度案件**並歸檔至您的專屬問題紀錄中。\n為了讓工程團隊最快定位問題，方便的話請補充：\n• 發生時間與操作頁面（例如：排班表 / 考勤 / 薪資）\n• 使用裝置（電腦瀏覽器或手機 LINE）\n\n我們的團隊會儘速追蹤並透過 Email 回覆您！`,
    FEATURE_REQUEST: `${name}！非常感謝您提供寶貴的系統改進建議！\n我已將您的建議完整建檔到「功能建議與需求」分類中，並會納入我們的系統問題改善報告，提供給產品團隊評估排程。`,
    OTHER: `${name}！感謝詢問班匠 ShiftCraft AI 客服機器人。\n您可以直接詢問我關於：\n• AI 智慧排班與班別設定\n• LINE 員工打卡、請假與補卡簽核\n• 薪資試算與銀行轉帳 CSV 匯出\n• 多門市切換、方案升級與帳務問題\n\n所有對話都會自動歸檔至您的專屬問題紀錄中持續追蹤！`,
  };

  return kb[cat] || kb.OTHER;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3-flash', 'gemini-2.5-flash'];

async function callGemini(prompt, systemInstruction, { temperature = 0.3 } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const preferred = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const candidates = [preferred, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== preferred)];
  let lastErr = null;

  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature },
      }),
    });

    if (resp.ok) {
      const data = await resp.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
    }

    const errText = await resp.text().catch(() => '');
    lastErr = new Error(`Gemini API 錯誤 (${resp.status}): ${errText.slice(0, 200)}`);
    if (resp.status === 404) {
      console.warn(`[Gemini] Model ${model} returned 404, trying fallback...`);
      continue;
    }
    throw lastErr;
  }

  throw lastErr || new Error('Gemini API 呼叫失敗');
}

async function answerCustomerQuestion({ question, history = [], account = null, agentConfig = null }) {
  const fallbackCls = classifyIssue(question);
  const basePrompt =
    agentConfig?.system_prompt ||
    `你是「班匠 ShiftCraft AI（台灣餐飲排班與考勤系統）」的專業 AI 客服專員。
請使用自然親切的台灣繁體中文簡潔回答客戶的操作與方案問題。
若遇到系統 Bug、金流帳務確認、或需要人工調整權限的問題，請先安撫並告知已建檔轉交工程／客服專人追蹤。`;
  const knowledgeAddendum = agentConfig?.persona_config?.knowledge_addendum
    ? `\n\n補充知識與最新公告：\n${agentConfig.persona_config.knowledge_addendum}`
    : '';
  const examples = Array.isArray(agentConfig?.training_examples)
    ? agentConfig.training_examples.filter((e) => e.type === 'GOOD').slice(0, 4)
    : [];
  const examplesBlock = examples.length
    ? `\n\n回覆風格示範：\n${examples.map((e) => `客戶問：「${e.post_text}」\n理想回覆：「${e.reply_text}」`).join('\n---\n')}`
    : '';

  const sysPrompt = `${basePrompt}${knowledgeAddendum}${examplesBlock}
客戶背景：品牌「${account?.company_name || '訪客'}」、方案「${account?.plan_code || '未知'}」、狀態「${account?.sub_status || '未知'}」、門市上限 ${account?.max_stores || 1} 店。`;

  const historyText = history
    .slice(-6)
    .map((m) => `${m.direction === 'INBOUND' ? '客戶' : 'AI客服'}: ${m.body_text}`)
    .join('\n');

  let reply = null;
  let usedGemini = false;
  if (process.env.GEMINI_API_KEY) {
    try {
      reply = await callGemini(
        `${historyText ? `先前對話：\n${historyText}\n\n` : ''}客戶最新提問：${question}`,
        sysPrompt
      );
      usedGemini = Boolean(reply);
    } catch (err) {
      console.warn('[AI Support Bot] Gemini fallback:', err.message);
    }
  }

  if (!reply) {
    reply = buildFallbackReply(question, account, fallbackCls);
  }

  return {
    reply,
    used_gemini: usedGemini,
    issue_category: fallbackCls.issue_category,
    severity: fallbackCls.severity,
    needs_human: fallbackCls.needs_human,
  };
}

function computeIssueAnalytics(allMessages) {
  // Only analyze customer-initiated support threads (exclude auto welcome/guide emails)
  const supportMsgs = allMessages.filter((m) => m.category === 'SUPPORT');
  const threadMap = new Map();

  for (const m of supportMsgs) {
    if (!threadMap.has(m.thread_id)) {
      threadMap.set(m.thread_id, {
        thread_id: m.thread_id,
        customer_email: m.customer_email,
        customer_name: m.customer_name || m.customer_email,
        channel: m.channel || 'EMAIL',
        issue_category: m.issue_category || classifyIssue(`${m.subject} ${m.body_text}`).issue_category,
        severity: m.severity || classifyIssue(`${m.subject} ${m.body_text}`).severity,
        status: m.status,
        ai_resolved: Boolean(m.ai_resolved),
        subject: m.subject,
        first_inbound_text: m.direction === 'INBOUND' ? m.body_text : '',
        last_at: m.created_at,
        messages: [m],
      });
    } else {
      const t = threadMap.get(m.thread_id);
      t.messages.push(m);
      if (new Date(m.created_at) >= new Date(t.last_at)) {
        t.last_at = m.created_at;
        t.status = m.status;
      }
      if (m.ai_resolved) t.ai_resolved = true;
      if (m.direction === 'INBOUND' && !t.first_inbound_text) {
        t.first_inbound_text = m.body_text;
      }
      if (m.severity === 'HIGH') t.severity = 'HIGH';
    }
  }

  const issues = Array.from(threadMap.values()).sort(
    (a, b) => new Date(b.last_at) - new Date(a.last_at)
  );

  const totalIssues = issues.length;
  const unresolvedIssues = issues.filter((i) => i.status === 'OPEN' || i.status === 'PENDING');
  const aiChatIssues = issues.filter((i) => i.channel === 'AI_CHAT');
  const emailIssues = issues.filter((i) => i.channel !== 'AI_CHAT');
  const aiResolvedCount = issues.filter((i) => i.ai_resolved && i.status === 'RESOLVED').length;

  const catCounts = {};
  const brandCounts = {};
  for (const iss of issues) {
    const c = iss.issue_category || 'OTHER';
    if (!catCounts[c]) {
      catCounts[c] = {
        category: c,
        label: ISSUE_CATEGORIES[c] || c,
        count: 0,
        unresolved: 0,
        high_severity: 0,
        brands: new Set(),
        samples: [],
      };
    }
    catCounts[c].count += 1;
    if (iss.status !== 'RESOLVED') catCounts[c].unresolved += 1;
    if (iss.severity === 'HIGH') catCounts[c].high_severity += 1;
    catCounts[c].brands.add(iss.customer_name);
    if (catCounts[c].samples.length < 3) {
      catCounts[c].samples.push({
        customer: iss.customer_name,
        channel: iss.channel,
        subject: iss.subject,
        excerpt: (iss.first_inbound_text || iss.subject).slice(0, 120),
      });
    }

    const bk = iss.customer_email;
    if (!brandCounts[bk]) {
      brandCounts[bk] = {
        email: iss.customer_email,
        company_name: iss.customer_name,
        total: 0,
        open: 0,
        ai_chat: 0,
        email_count: 0,
      };
    }
    brandCounts[bk].total += 1;
    if (iss.status !== 'RESOLVED') brandCounts[bk].open += 1;
    if (iss.channel === 'AI_CHAT') brandCounts[bk].ai_chat += 1;
    else brandCounts[bk].email_count += 1;
  }

  const topCategories = Object.values(catCounts)
    .map((c) => ({ ...c, brands: Array.from(c.brands) }))
    .sort((a, b) => b.high_severity - a.high_severity || b.count - a.count);

  const brandHeatmap = Object.values(brandCounts).sort((a, b) => b.open - a.open || b.total - a.total);

  return {
    total_issues: totalIssues,
    unresolved_count: unresolvedIssues.length,
    ai_chat_count: aiChatIssues.length,
    email_count: emailIssues.length,
    ai_resolved_count: aiResolvedCount,
    ai_resolution_rate: aiChatIssues.length
      ? Math.round((aiResolvedCount / aiChatIssues.length) * 100)
      : 0,
    top_categories: topCategories,
    brand_heatmap: brandHeatmap,
    priority_queue: unresolvedIssues
      .sort((a, b) => (b.severity === 'HIGH' ? 1 : 0) - (a.severity === 'HIGH' ? 1 : 0))
      .slice(0, 10),
    issues,
  };
}

const IMPROVEMENT_PLAYBOOK = {
  BUG: {
    priority: 'P0 緊急修復',
    root_cause: '客戶端操作流程、跨裝置同步或邊界資料狀態觸發未預期異常。',
    recommended_fix: '優先補上錯誤監控與重現步驟檢查，修復關鍵異常並加入自動重試／友善錯誤提示。',
  },
  ATTENDANCE_LINE: {
    priority: 'P1 體驗優化',
    root_cause: '員工端 LINE 綁定、GPS 打卡半徑或換手機重新登入流程容易造成現場困惑。',
    recommended_fix: '在門市設定頁加入「GPS 範圍地圖預覽」與「一鍵診斷員工 LINE 綁定狀態」，降低現場打卡失敗率。',
  },
  PAYROLL: {
    priority: 'P1 體驗優化',
    root_cause: '月底結薪時若仍有未簽核補卡單或特殊計薪規則，店長難以快速定位工時差異來源。',
    recommended_fix: '在薪資結算頁頂部加入「未簽核單據提醒橫幅」與「單日工時異常點擊展開明細」。',
  },
  SCHEDULING: {
    priority: 'P1 體驗優化',
    root_cause: '多店或複雜工作站人力規則在初次導入時設定門檻較高。',
    recommended_fix: '新增「餐飲業常見班別範本（早午餐／拉麵／茶飲）」一鍵套用，減少首次建置時間。',
  },
  BILLING: {
    priority: 'P1 流程自動化',
    root_cause: '客戶欲升級方案或擴充門市上限時，需等待人工對帳與開通。',
    recommended_fix: '在客戶端「方案與帳單」頁新增自助升級申請與即時試算，並串接金流 Webhook 自動開通。',
  },
  ACCOUNT: {
    priority: 'P2 權限優化',
    root_cause: '多門市品牌需要更清楚的店長權限分層與分店切換指引。',
    recommended_fix: '於初次建立第二家分店時顯示互動式導覽提示，並簡化分店店長指派介面。',
  },
  FEATURE_REQUEST: {
    priority: 'P2 產品規劃',
    root_cause: '客戶在實際營運中提出延伸需求，反映高價值升級動能。',
    recommended_fix: '將高頻許願功能納入下季 Roadmap，並於功能上線後主動寄信通知提出建議的客戶。',
  },
  OTHER: {
    priority: 'P2 文件補強',
    root_cause: '一般操作疑問多來自新手引導不足。',
    recommended_fix: '將高頻問答補充至《使用說明信》與客戶端 AI 客服快速提問按鈕中。',
  },
};

async function generateImprovementReport(allMessages, { periodLabel = '全部期間', generatedBy = 'Issue-Tracker-Agent' } = {}) {
  const stats = computeIssueAnalytics(allMessages);
  const nowDate = new Date().toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const title = `ShiftCraft AI 系統問題改善報告（${nowDate}）`;

  const painPoints = stats.top_categories.slice(0, 6).map((cat) => {
    const guide = IMPROVEMENT_PLAYBOOK[cat.category] || IMPROVEMENT_PLAYBOOK.OTHER;
    return {
      category: cat.category,
      label: cat.label,
      priority: cat.high_severity > 0 ? 'P0 緊急修復' : guide.priority,
      count: cat.count,
      unresolved: cat.unresolved,
      affected_brands: cat.brands,
      root_cause: guide.root_cause,
      recommended_fix: guide.recommended_fix,
      samples: cat.samples,
    };
  });

  // Build structured Markdown report
  let md = `# ${title}\n\n`;
  md += `- **產生時間**：${new Date().toLocaleString('zh-TW', { hour12: false })}\n`;
  md += `- **分析範圍**：${periodLabel}（整合客戶端 AI 客服機器人 + 客服 Email）\n`;
  md += `- **分析執行者**：${generatedBy}\n\n`;

  md += `## 1. 問題追蹤總覽\n\n`;
  md += `| 指標 | 數值 |\n| :--- | :---: |\n`;
  md += `| 累計客戶問題數（Email + AI 客服） | **${stats.total_issues}** 筆 |\n`;
  md += `| 來源分布 | AI 客服 ${stats.ai_chat_count} 筆 / Email ${stats.email_count} 筆 |\n`;
  md += `| 尚未結案待追蹤 | **${stats.unresolved_count}** 筆 |\n`;
  md += `| AI 客服自助解決數（解決率） | ${stats.ai_resolved_count} 筆（${stats.ai_resolution_rate}%） |\n\n`;

  md += `## 2. 優先改善項目與系統改進建議\n\n`;
  if (!painPoints.length) {
    md += `目前尚無客戶問題紀錄。\n\n`;
  } else {
    painPoints.forEach((p, idx) => {
      md += `### ${idx + 1}. [${p.priority}] ${p.label}（共 ${p.count} 筆，未結案 ${p.unresolved} 筆）\n`;
      md += `- **影響客戶**：${p.affected_brands.join('、') || '無'}\n`;
      md += `- **可能根因**：${p.root_cause}\n`;
      md += `- **建議系統改進方向**：${p.recommended_fix}\n`;
      if (p.samples.length) {
        md += `- **客戶實際回饋摘錄**：\n`;
        p.samples.forEach((s) => {
          md += `  - （${s.channel === 'AI_CHAT' ? 'AI 客服' : 'Email'} / ${s.customer}）「${s.excerpt}」\n`;
        });
      }
      md += `\n`;
    });
  }

  // Optional Gemini executive synthesis if GEMINI_API_KEY is configured
  if (process.env.GEMINI_API_KEY && painPoints.length) {
    try {
      const aiSummary = await callGemini(
        `以下是 ShiftCraft AI 排班考勤系統近期的客戶問題統計與實際回饋，請用繁體中文撰寫 3 點精簡的「產品總監行動建議」（聚焦最能降低客訴與提升付費轉換的系統改進）：\n${JSON.stringify(painPoints, null, 2)}`,
        '你是資深 SaaS 產品分析 Agent，輸出簡潔、具體、可執行的繁體中文 Markdown 條列建議。'
      );
      if (aiSummary) {
        md += `## 3. AI Agent 深度行動建議（Gemini 分析）\n\n${aiSummary}\n`;
      }
    } catch (err) {
      console.warn('[Issue Tracker Agent] Gemini synthesis skipped:', err.message);
    }
  }

  return {
    title,
    period_label: periodLabel,
    total_issues: stats.total_issues,
    unresolved_count: stats.unresolved_count,
    ai_resolved_count: stats.ai_resolved_count,
    top_categories: stats.top_categories.map(({ category, label, count, unresolved }) => ({
      category,
      label,
      count,
      unresolved,
    })),
    pain_points: painPoints,
    markdown_report: md,
    generated_by: generatedBy,
  };
}

module.exports = {
  ISSUE_CATEGORIES,
  SEVERITY_LABEL,
  callGemini,
  classifyIssue,
  answerCustomerQuestion,
  computeIssueAnalytics,
  generateImprovementReport,
};
