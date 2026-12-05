const crypto = require('crypto');
const { callGemini } = require('./issue-agent');

const DEFAULT_BANNED_AI_PHRASES = [
  '您好',
  '哈囉！',
  '太棒了',
  '非常理解',
  '作為一個',
  '總而言之',
  '此外',
  '值得一提的是',
  '推薦您使用',
  '歡迎點擊',
  '免費體驗連結',
  '高效解決',
  '一站式',
  '數位轉型',
  '🚀',
  '✨',
  '🎉',
];

const REPLY_STYLE_LABELS = {
  SOFT_EMPATHY: '溫和共鳴（先聊痛點、自然帶過）',
  PEER_SHARE: '餐飲同行分享（過來人經驗＋低調提工具）',
  DIRECT_INTRO: '順勢介紹班匠（清楚講亮點＋可試用）',
};

const DEFAULT_AGENT_CONFIGS = {
  marketing: {
    agent_key: 'marketing',
    display_name: '行銷 Agent · Threads 海巡專員',
    role_title: 'Threads 餐飲痛點挖掘與台灣口吻自然推銷',
    enabled: true,
    autonomy_mode: 'SUPERVISED', // SUPERVISED | AUTO | MANUAL
    system_prompt: `你是「班匠 ShiftCraft AI」的 Threads 海巡行銷專員，但你在 Threads 上留言時【絕對不能讓人覺得你是 AI 或官方小編】。
你的角色設定：在台灣餐飲圈打滾過、懂開店與帶店有多忙的真人餐飲同行／系統開發團隊成員。
你的目標對象是【餐飲老闆、店長、新開幕／試營運店家官方帳號】，而不是一般員工。

寫作鐵則（務必遵守）：
1. 用最道地的台灣口語繁體中文（像平常滑脆回覆餐飲同行老闆一樣），語氣真誠、溫暖、尊重對方正在努力開店。
2. 嚴格禁止出現 AI 味或罐頭客服語氣：禁用「您好」「哈囉！」「非常理解您的困擾」「總而言之」「此外」「一站式」「數位轉型」「歡迎點擊連結」。
3. 不要用條列式（1. 2. 3.）或塞一堆 emoji，最多 0～1 個表情或純文字即可，字數控制在 45～120 字左右，可自然分段。
4. 依貼文情境自然切入：
   - 若是【新開幕／試營運／籌備中店家】：先真心恭喜開幕、稱讚店內特色或餐點，再以過來人角度輕輕提醒「剛開幕人手跟打卡排班很容易亂，趁現在先把 LINE 打卡跟算薪建立起來以後輕鬆超多」。
   - 若是【店家徵人／招募夥伴】：先祝他們順利找到好夥伴，再自然提到「新夥伴進來後直接用 LINE 打卡、排班、自動算薪水會省掉很多行政溝通」。
   - 若是【老闆日常／營運痛點】：先精準共鳴，再順手分享解法。
5. 產品真實賣點（視貼文情境擇一精準呼應，不要全部塞進去）：
   - LINE 直接打卡：員工不用裝 App、GPS 定位防代打、補卡簽核，還支援外籍員工英/日文介面
   - 自動算薪水：依打卡工時自動算勞基法加班費、特休與電子薪資條，月底一鍵匯出銀行轉帳 CSV
   - 智慧排班防勞檢：單日／全週／整月排班、內建國定假日與一例一休自動防雷
   - 價格親民：基本方案 $690/店/月、進階方案 $1,290/店/月，基本與進階都有 30 天免費試用。
6. 【防風控鐵則】不要在貼文或留言內文直接貼外部網址（避免被 Threads 新號風控判定成廣告機器人），改用自然口語引導看主頁簡介，例如「有興趣可以點我主頁連結看介紹，有 30 天免費試用」或「我們主頁有介紹頁可以先看看」。`,
    persona_config: {
      keywords: [
        '試營運',
        '新開幕',
        '開幕籌備',
        '誠徵夥伴',
        '徵工讀生',
        '徵內場',
        '徵外場',
        '餐飲創業',
        '開店日常',
        '店長日常',
        '餐飲老闆',
      ],
      banned_ai_phrases: DEFAULT_BANNED_AI_PHRASES,
      sell_style: 'PEER_SHARE',
      daily_reply_limit: 15,
      product_pitch_url: 'https://shiftcraftai.com/intro',
      include_url_in_text: false,
      tone_notes: '鎖定餐飲老闆與新開幕／試營運／徵人店家官方帳號，先真誠恭喜或加油，引導點主頁連結（內文不貼網址以避開 Threads 風控）。',
    },
    training_examples: [
      {
        id: 'ex-mkt-good-1',
        type: 'GOOD',
        post_text: '禮拜天晚上十一點還在改下週班表，兩個工讀生臨時說要期中考不能來，改完又怕不小心排到連上七天被罰，開飲料店真的好累...',
        reply_text: '禮拜天半夜調班表真的會想哭，尤其是臨時請假一改整週都要重對勞基法🫠\n我們之前也是用 Excel 改到懷疑人生，後來換用班匠（ShiftCraft AI）直接跑班表，超時跟連班會自動擋下來，省超多時間。有興趣的話他們現在有 1 個月免費試用可以玩看看',
        note: '先精準共鳴「半夜調班表＋怕違勞基法」，口語自然、不硬塞網址、長度剛好。',
        created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
      },
      {
        id: 'ex-mkt-good-2',
        type: 'GOOD',
        post_text: '每個月底算薪水算到眼睛脫窗，紙本打卡單字跡糊掉就算了，還有人忘記打下班卡，加班費 1.34 跟 1.67 算完頭好痛',
        reply_text: '紙本卡鐘月底真的會對到懷疑人生，光問「你這天到底幾點下班」就飽了😂\n改用 LINE 打卡其實差很多，員工不用裝 App、有漏打直接手機補卡簽核，月底加班費倍率直接幫你算好匯出。我們自己是用班匠，單店一個月幾百塊而已，可以去試用看看有沒有合手',
        note: '像台灣餐飲同行閒聊分享，點出 LINE 打卡＋自動算加班費，完全沒業配味。',
        created_at: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
      {
        id: 'ex-mkt-good-3',
        type: 'GOOD',
        post_text: '最近店裡請了兩位印尼跟越南夥伴，人都很認真但每次看中文班表跟請假流程都要比手畫腳好久，有人有推薦的做法嗎？',
        reply_text: '超懂，每次用 LINE 群組貼班表圖他們都要再截圖翻譯一次，有時候還看錯早晚班\n現在有些排班系統的 LINE 員工端可以直接切英文或日文介面，班表跟請假都看自己語言方便很多（像班匠 ShiftCraft 就有做），可以找類似這種的會輕鬆不少！',
        note: '溫和共鳴＋解決外籍員工看班表痛點，自然提到產品但不強迫推銷。',
        created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
      },
      {
        id: 'ex-mkt-bad-1',
        type: 'BAD',
        post_text: '開早午餐店每個月算薪水跟排班都快瘋了',
        reply_text: '您好！非常理解您的困擾！✨ 推薦您使用班匠 ShiftCraft AI 一站式數位轉型解決方案！🚀 我們提供：1. AI排班 2. LINE打卡 3. 自動算薪。歡迎點擊以下連結免費體驗：https://shiftcraftai.com 🎉',
        note: '雷區示範：開頭「您好！非常理解」、條列式、過多 emoji、直接丟連結，一看就是 AI 機器人業配！',
        created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
      },
    ],
    updated_at: new Date().toISOString(),
  },

  support: {
    agent_key: 'support',
    display_name: '客服 Agent · 客戶成功與問題分析專員',
    role_title: '即時回答客戶、歸檔問題、產出系統改善報告並轉派工程師',
    enabled: true,
    autonomy_mode: 'AUTO',
    system_prompt: `你是「班匠 ShiftCraft AI（台灣餐飲營運與智慧排班平台）」的資深客戶成功與客服 Agent。
工作目標：
1. 用親切、務實、清楚的台灣繁體中文回答老闆與店長的操作問題（AI排班、LINE打卡、GPS定位、薪資試算、銀行CSV匯出、多店管理、1個月免費試用與方案升級）。
2. 若客戶回報系統異常（Bug）、計算錯誤、跨店同步異常，或提出具體系統修改需求，先真誠致歉並安撫，蒐集重現資訊，同時標記為需要轉交「工程師 Agent」排查修改。
3. 定期統整所有 Email 與 AI 客服對話，產出具體可執行的《系統問題改善報告》。`,
    persona_config: {
      auto_handoff_bug: true,
      auto_handoff_high_severity: true,
      escalation_keywords: ['當機', '閃退', '重複計算', '遺失', '無法登入', '算錯', 'bug', '錯誤'],
      knowledge_addendum:
        '目前新註冊品牌皆享「1 個月（30 天）免費試用」，方案分為基本版 $690/月（單店15人）、進階版 $1,290/月（單店30人，支援多店）、頂級版 $2,890/月（不限人數）。LINE 員工端支援中文 / 英文 / 日文自動切換。',
    },
    training_examples: [
      {
        id: 'ex-sup-good-1',
        type: 'GOOD',
        post_text: '我們大安店的工讀生在店內用 LINE 打卡一直顯示超出 GPS 範圍，怎麼辦？',
        reply_text: '老闆您好！室內有時 GPS 訊號會飄移 50～80 公尺，建議您先到「門市設定」確認大安店的地圖座標位置，並把允許打卡半徑調成 150～200 公尺看看。另外也麻煩請夥伴確認手機設定裡 LINE 的「精確位置」權限有打開喔！若調整後還是無法打卡，再跟我說我馬上請工程團隊幫您查！',
        note: '親切、步驟清楚、給出具體數值建議（150-200公尺）並留後路。',
        created_at: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
    ],
    updated_at: new Date().toISOString(),
  },

  engineer: {
    agent_key: 'engineer',
    display_name: '工程師 Agent · 系統診斷與修補專員',
    role_title: '接收客服轉派與改善報告、定位程式碼根因、產出修復方案與 GitHub Issue',
    enabled: true,
    autonomy_mode: 'SUPERVISED',
    system_prompt: `你是「班匠 ShiftCraft AI」的資深全端工程師 Agent，熟悉整個程式碼架構：
- 前端主系統：index.html（單檔 SPA，包含排班引擎、LINE LIFF 員工端打卡/請假/多語系、薪資計算與 CSV 匯出、門市設定、AI 客服小工具）
- 雲端營運後台：admin-portal/server.js、admin-portal/lib/store.js、admin-portal/lib/issue-agent.js、admin-portal/lib/ops-agents.js、admin-portal/public/app.js
- Supabase Edge Functions：supabase/functions/hr-ocr/index.ts（證件 OCR）、supabase/functions/line-notify/index.ts（LINE 推播簽核）
- 資料庫 Schema：supabase-schema.sql、admin-portal/supabase-admin-schema.sql

當客服 Agent 或管理員轉派問題時，請務必輸出精準的：
1. 技術根因研判（Root Cause）
2. 影響檔案與關鍵函式位置
3. 具體修改步驟與程式邏輯建議（不破壞既有客戶資料與 Supabase 相容性）
4. 上線前測試驗證清單（Verification Checklist）
5. 可直接交給 Coding Agent（Antigravity / Claude Code）執行的精確修復指令`,
    persona_config: {
      github_repo: process.env.GITHUB_REPO || 'hoohoohoo0216/shiftcraft-ai',
      default_branch: 'main',
      auto_create_github_issue: false,
      coding_guidelines: '修改前端 index.html 時須維持無需打包即可部署 GitHub Pages；修改資料庫須使用 if not exists 確保向後相容。',
    },
    training_examples: [],
    updated_at: new Date().toISOString(),
  },
};

const PAIN_POINT_RULES = [
  {
    key: 'NEW_SHOP_OPENING',
    label: '新店開幕 / 試營運籌備',
    regex: /試營運|新開幕|開幕|籌備中|即將開幕|正式開幕|新店報到|開幕優惠|開幕活動|籌備/i,
    pitchAngle: '先恭喜新店開幕，再提醒趁剛起步把 LINE 打卡、排班與自動算薪建好，日後客量爆增才不會手忙腳亂',
  },
  {
    key: 'HIRING_STAFF',
    label: '店家招募夥伴 / 徵人中',
    regex: /誠徵|徵夥伴|徵人|招募|徵工讀|徵正職|徵計時|徵內場|徵外場|加入我們|歡迎私訊應徵/i,
    pitchAngle: '祝店家順利找到好夥伴，順手分享新人報到後直接用 LINE 打卡、排班跟自動算薪能省下大量行政溝通',
  },
  {
    key: 'SCHEDULING_LABOR_LAW',
    label: '排班耗時 / 怕違勞基法',
    regex: /排班|班表|連班|七休一|勞基法|調班|代班|排不到人|班表好難|工讀生.*請假|臨時請假/i,
    pitchAngle: '智慧排班自動避開台灣勞基法超時、連班與國定假日防勞檢',
  },
  {
    key: 'PAYROLL_OVERTIME',
    label: '算薪水 / 加班費計算',
    regex: /算薪水|薪資|加班費|1\.34|1\.67|紙本打卡|對時數|發薪|轉帳|領現|勞健保/i,
    pitchAngle: '考勤工時自動串薪資，加班費與特休自動算好，月底一鍵匯出銀行轉帳 CSV',
  },
  {
    key: 'ATTENDANCE_CLOCKIN',
    label: '打卡管理 / 出勤簽核',
    regex: /打卡|遲到|忘記打|代打|卡鐘|考勤|補卡|請假簽核|gps/i,
    pitchAngle: '員工用原本的 LINE 就能 GPS 打卡、查班表與手機補卡簽核，免裝額外 App',
  },
  {
    key: 'FOREIGN_STAFF',
    label: '外籍員工溝通與看班表',
    regex: /外籍|移工|越南|印尼|菲律賓|英文班表|看不懂中文/i,
    pitchAngle: 'LINE 員工端支援自動偵測並切換中/英/日語系，外籍夥伴看班表請假零障礙',
  },
  {
    key: 'MULTI_STORE_OPS',
    label: '餐飲開店 / 多店營運管理',
    regex: /分店|二店|展店|多店|連鎖|跨店|店長|餐飲創業|開店日常|餐飲老闆|開餐廳|早午餐|飲料店|拉麵|餐酒館/i,
    pitchAngle: '單店基本版 $690/月起、進階版支援智慧排班與多店同步，皆享 30 天免費試用',
  },
];

function analyzeThreadsPostPainPoint(postText, configuredKeywords = []) {
  const text = String(postText || '').trim();
  const lower = text.toLowerCase();
  const matchedKeywords = (configuredKeywords || []).filter((kw) => {
    const k = String(kw || '').trim().toLowerCase();
    return k && lower.includes(k);
  });

  let bestRule = null;
  let score = 45;
  for (const rule of PAIN_POINT_RULES) {
    if (rule.regex.test(text)) {
      if (!bestRule) bestRule = rule;
      score += 18;
    }
  }
  if (/餐廳|餐飲|飲料|早午餐|咖啡廳|拉麵|火鍋|燒肉|餐酒館|小吃|門市|店長|工讀|內場|外場/.test(text)) {
    score += 15;
  }
  if (matchedKeywords.length) {
    score += Math.min(18, matchedKeywords.length * 6);
  }
  score = Math.min(99, Math.max(30, score));

  if (!bestRule) {
    bestRule = {
      key: 'GENERAL_FNB_OPS',
      label: '餐飲營運管理痛點',
      pitchAngle: '把排班、LINE 打卡、請假簽核跟算薪水整合在一起，省下店長每週行政時間',
    };
  }

  return {
    pain_point_key: bestRule.key,
    detected_pain_point: bestRule.label,
    pain_summary: `貼文反映「${bestRule.label}」痛點；建議切入點：${bestRule.pitchAngle}。`,
    matched_keywords: matchedKeywords.length ? matchedKeywords : [bestRule.label],
    relevance_score: score,
    pitch_angle: bestRule.pitchAngle,
  };
}

function evaluateAiSmell(replyText, bannedPhrases = DEFAULT_BANNED_AI_PHRASES) {
  const text = String(replyText || '').trim();
  const warnings = [];
  let penalty = 0;

  if (!text) {
    return { human_likeness_score: 0, ai_smell_warnings: ['回覆內容為空'] };
  }

  const hits = (bannedPhrases || DEFAULT_BANNED_AI_PHRASES).filter((p) => p && text.includes(p));
  if (hits.length) {
    warnings.push(`偵測到 AI / 罐頭禁語：${hits.slice(0, 4).join('、')}`);
    penalty += Math.min(40, hits.length * 14);
  }

  if (/^\s*(1\.|2\.|•|- )/m.test(text)) {
    warnings.push('使用了條列式排版（在 Threads 容易像官方廣告或 AI 生成）');
    penalty += 15;
  }

  const emojiMatches = text.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || [];
  if (emojiMatches.length > 2) {
    warnings.push(`表情符號偏多（${emojiMatches.length} 個），建議 0～1 個更像真人`);
    penalty += 12;
  }

  if (text.length > 180) {
    warnings.push(`字數偏長（${text.length} 字），Threads 留言建議精簡在 50～130 字`);
    penalty += 12;
  } else if (text.length < 20) {
    warnings.push('字數偏短，可能不夠有共鳴感');
    penalty += 8;
  }

  if (/https?:\/\//.test(text)) {
    warnings.push('直接放網址連結容易被 Threads 降觸及或當廣告，建議先互動或只提品牌名');
    penalty += 10;
  }

  const score = Math.max(15, Math.min(99, 98 - penalty));
  return {
    human_likeness_score: score,
    ai_smell_warnings: warnings,
  };
}

function buildTaiwaneseFallbackReply({ postText, painInfo, replyStyle = 'PEER_SHARE' }) {
  const key = painInfo.pain_point_key;
  const templates = {
    SCHEDULING_LABOR_LAW: {
      SOFT_EMPATHY:
        '真的超懂，禮拜天晚上還在調班表最崩潰，尤其是有人臨時請假一改整週都要重對有沒有踩到勞基法🫠 你們現在還是用 Excel 手動排嗎？',
      PEER_SHARE:
        '排班排到懷疑人生＋1，以前用 Excel 每次有人臨時請假都怕不小心排到連班或超時被罰🫠\n後來我們店換用班匠（ShiftCraft AI），規則設好直接幫你排、違規會先擋下來，省超多心力。現在好像有 1 個月免費試用，有空可以玩看看',
      DIRECT_INTRO:
        '開餐飲調班表真的很耗神，尤其台灣勞基法連班跟 11 小時休息間隔超容易踩雷。\n推薦可以試試看班匠 ShiftCraft AI，專門做台灣餐飲排班跟 LINE 打卡的，會自動避開超時違規，而且有 1 個月免費試用，單店一個月才 690 蠻划算的！',
    },
    PAYROLL_OVERTIME: {
      SOFT_EMPATHY:
        '月底對打卡算加班費真的會算到眼睛花掉😂 光是追問誰忘記打下班卡就耗掉半天，你們目前是用傳統卡鐘嗎？',
      PEER_SHARE:
        '算薪水對工時真的會對到懷疑人生，尤其是 1.34 跟 1.67 加上漏打卡整個崩潰😂\n我們後來改成讓員工用 LINE 打卡，有漏打直接手機送補卡簽核，月底系統自己算完加班費直接匯出銀行轉帳檔。我們是用班匠，有 1 個月免費試用，真的早換早解脫',
      DIRECT_INTRO:
        '月底算薪水真的不該再手算了，算錯員工不高興、自己也累爆。\n我們用的班匠 ShiftCraft AI 可以讓員工直接 LINE 打卡，工時自動算好 1.34/1.67 加班費跟薪資明細，連領現員工都能處理，現在有 1 個月免費試用可以去看看！',
    },
    ATTENDANCE_CLOCKIN: {
      SOFT_EMPATHY:
        '工讀生忘記打卡或遲到真的超常見，每次月底對不到時間還要翻監視器真的心累🥲',
      PEER_SHARE:
        '以前用紙本卡鐘也是天天在處理漏打卡，後來改成用 LINE 打卡差超多！員工不用另外裝 App、開 GPS 到店才能打，忘記打也直接手機申請補卡。\n我們店是用班匠（ShiftCraft AI），導入蠻無痛的，有興趣可以先拿 1 個月試用來測',
      DIRECT_INTRO:
        '推改用 LINE GPS 打卡，員工手機本來就有 LINE 不用教半天，也能防止代打跟漏打。\n班匠 ShiftCraft AI 這套專門做台灣餐飲的，打卡、排班、請假簽核都整合在 LINE 裡，現在有 1 個月免費試用可以試試！',
    },
    FOREIGN_STAFF: {
      SOFT_EMPATHY:
        '真的！每次在群組發中文班表圖，外籍夥伴都要再丟翻譯軟體，有時候還會看錯早晚班時間🥲',
      PEER_SHARE:
        '超有感，之前店裡外籍夥伴也常看錯班表或不知道怎麼請假。\n後來換成班匠 ShiftCraft 的 LINE 員工端，他們打開手機會自動切換英文或日文介面，看班表、打卡、請假都用自己的語言順超多，店長也不用一直比手畫腳！',
      DIRECT_INTRO:
        '有聘外籍夥伴真的很推薦找支援多語系的 LINE 排班打卡！\n班匠 ShiftCraft AI 的員工端 LINE 介面支援中/英/日文自動切換，班表跟請假流程都看得懂，現在有 1 個月免費試用，可以開一個帳號測測看。',
    },
    MULTI_STORE_OPS: {
      SOFT_EMPATHY:
        '展店之後光看兩邊班表跟人力缺口就分身乏術了，真的佩服一個人顧多店的餐飲老闆👏',
      PEER_SHARE:
        '多店管理真的不能再靠各店各自用 Excel 了，人力支援跟薪資彙整會對到瘋掉。\n我們後來把各分店都搬上班匠（ShiftCraft AI），一個帳號直接切換看每家店的班表、LINE 打卡跟加班預警，輕鬆很多，有興趣他們有 1 個月免費試用可以試水溫',
      DIRECT_INTRO:
        '多店經營把排班、打卡跟薪資收進同一個雲端系統會省事超多！\n班匠 ShiftCraft AI 進階版可以跨分店即時切換管理、看各店工時跟薪資總表，現在有 1 個月免費試用，有需要我可以分享給你參考看看。',
    },
  };

  const group = templates[key] || templates.MULTI_STORE_OPS;
  return group[replyStyle] || group.PEER_SHARE;
}

async function generateTaiwaneseThreadsReply({
  postText,
  authorHandle = '',
  replyStyle,
  customHint = '',
  agentConfig = DEFAULT_AGENT_CONFIGS.marketing,
}) {
  const cfg = agentConfig || DEFAULT_AGENT_CONFIGS.marketing;
  const persona = cfg.persona_config || {};
  const style = replyStyle || persona.sell_style || 'PEER_SHARE';
  const painInfo = analyzeThreadsPostPainPoint(postText, persona.keywords || []);
  const bannedPhrases = persona.banned_ai_phrases || DEFAULT_BANNED_AI_PHRASES;

  const goodExamples = (cfg.training_examples || []).filter((e) => e.type === 'GOOD').slice(-5);
  const badExamples = (cfg.training_examples || []).filter((e) => e.type === 'BAD').slice(-3);

  const examplesPrompt = [
    goodExamples.length
      ? `【正面示範 — 請學習這種台灣真人口吻】\n${goodExamples
          .map((e, i) => `範例 ${i + 1}\n原貼文：${e.post_text}\n好回覆：${e.reply_text}${e.note ? `\n（老闆備註：${e.note}）` : ''}`)
          .join('\n\n')}`
      : '',
    badExamples.length
      ? `【負面雷區 — 絕對不要這樣寫】\n${badExamples
          .map((e, i) => `NG ${i + 1}\n原貼文：${e.post_text}\n壞回覆：${e.reply_text}${e.note ? `\n（原因：${e.note}）` : ''}`)
          .join('\n\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemInstruction = `${cfg.system_prompt}

補充口吻筆記：${persona.tone_notes || ''}
禁用詞彙（絕對不能出現）：${bannedPhrases.join('、')}
${examplesPrompt ? `\n${examplesPrompt}` : ''}`;

  const includeUrlInText = Boolean(persona.include_url_in_text);
  const rawPitchUrl = String(persona.product_pitch_url || '').trim();
  const introUrl =
    !rawPitchUrl || /^https?:\/\/(?:www\.)?shiftcraftai\.com\/?$/i.test(rawPitchUrl)
      ? 'shiftcraftai.com/intro'
      : rawPitchUrl.replace(/^https?:\/\//i, '');

  const linkRule = includeUrlInText
    ? `介紹頁連結（請在留言結尾用自然口語順手帶上，不要用「歡迎點擊連結」等罐頭話）：${introUrl}`
    : `導流方式（防 Threads 風控）：不要在留言裡直接貼網址，改在結尾自然提一句「有興趣可以點我主頁連結看介紹（有 30 天免費試用）」或「主頁有介紹頁可以先看看」。`;

  const userPrompt = `請針對以下這篇台灣 Threads 貼文，撰寫一則像台灣真人路人／餐飲同行的留言回覆：

發文者：${authorHandle || '餐飲經營者'}
貼文內容：
「${postText}」

偵測到的痛點：${painInfo.detected_pain_point}（建議切入：${painInfo.pitch_angle}）
指定推銷強度：${REPLY_STYLE_LABELS[style] || style}
${linkRule}
${customHint ? `老闆額外指示：${customHint}` : ''}

請直接輸出「留言內文」本身，不要加引號、不要加「回覆：」前綴、不要解釋。`;

  let draftReply = null;
  let usedGemini = false;
  if (process.env.GEMINI_API_KEY) {
    try {
      const raw = await callGemini(userPrompt, systemInstruction, { temperature: 0.75 });
      if (raw) {
        draftReply = raw.trim().replace(/^["「]|["」]$/g, '').trim();
        usedGemini = true;
      }
    } catch (err) {
      console.warn('[Marketing Agent] Gemini fallback:', err.message);
    }
  }

  if (!draftReply) {
    draftReply = buildTaiwaneseFallbackReply({ postText, painInfo, replyStyle: style });
  }

  // Only append raw URL when explicitly enabled; otherwise strip accidental raw URLs to stay safe from Meta anti-spam
  if (includeUrlInText && introUrl && !draftReply.toLowerCase().includes(introUrl.toLowerCase())) {
    draftReply = `${draftReply.replace(/[。！!]+$/, '')} ${introUrl}`;
  } else if (!includeUrlInText) {
    draftReply = draftReply.replace(/https?:\/\/\S+|(?:www\.)?shiftcraftai\.com\S*/gi, '主頁連結').trim();
  }

  const smell = evaluateAiSmell(draftReply, bannedPhrases);

  return {
    ...painInfo,
    reply_style: style,
    draft_reply: draftReply,
    used_gemini: usedGemini,
    human_likeness_score: smell.human_likeness_score,
    ai_smell_warnings: smell.ai_smell_warnings,
  };
}

function resolveThreadsAuth(agentConfig) {
  const saved = agentConfig?.persona_config?.threads_auth || {};
  const accessToken = saved.access_token || process.env.THREADS_ACCESS_TOKEN || '';
  const userId = saved.user_id || process.env.THREADS_USER_ID || 'me';
  const appId = saved.app_id || process.env.THREADS_APP_ID || '';
  const appSecret = saved.app_secret || process.env.THREADS_APP_SECRET || '';
  return {
    connected: Boolean(accessToken),
    source: saved.access_token ? 'database' : process.env.THREADS_ACCESS_TOKEN ? 'env' : 'none',
    access_token: accessToken,
    user_id: userId,
    username: saved.username || '',
    name: saved.name || '',
    profile_pic: saved.profile_pic || '',
    expires_at: saved.expires_at || null,
    app_id: appId,
    has_app_secret: Boolean(appSecret),
    app_secret: appSecret,
  };
}

async function verifyThreadsToken(accessToken) {
  const url = `https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url&access_token=${encodeURIComponent(
    accessToken
  )}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Threads Token 驗證失敗 (${resp.status}): ${errText.slice(0, 220)}`);
  }
  const data = await resp.json();
  if (!data?.id) throw new Error('Threads API 未回傳帳號 ID，請確認 Token 權限包含 threads_basic');
  return {
    user_id: String(data.id),
    username: data.username || '',
    name: data.name || data.username || '',
    profile_pic: data.threads_profile_picture_url || '',
  };
}

async function exchangeThreadsShortToLongToken({ shortToken, appSecret }) {
  const url = `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(
    appSecret
  )}&access_token=${encodeURIComponent(shortToken)}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`換取 60 天長效 Token 失敗 (${resp.status}): ${errText.slice(0, 220)}`);
  }
  const data = await resp.json();
  if (!data?.access_token) throw new Error('Threads 未回傳長效 access_token');
  const expiresIn = Number(data.expires_in || 5184000);
  return {
    access_token: data.access_token,
    expires_in: expiresIn,
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

async function exchangeThreadsCodeForLongLivedToken({ code, redirectUri, appId, appSecret }) {
  const cleanCode = String(code || '').replace(/#_$/, '').trim();
  const tokenResp = await fetch('https://graph.threads.net/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code: cleanCode,
    }),
  });
  if (!tokenResp.ok) {
    const errText = await tokenResp.text().catch(() => '');
    throw new Error(`Threads OAuth 換取 Token 失敗 (${tokenResp.status}): ${errText.slice(0, 220)}`);
  }
  const shortData = await tokenResp.json();
  if (!shortData?.access_token) throw new Error('Threads OAuth 未回傳短期 Token');

  let finalToken = shortData.access_token;
  let expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
  try {
    const longData = await exchangeThreadsShortToLongToken({
      shortToken: shortData.access_token,
      appSecret,
    });
    finalToken = longData.access_token;
    expiresAt = longData.expires_at;
  } catch (err) {
    console.warn('[Threads OAuth] Long-lived exchange skipped:', err.message);
  }

  const profile = await verifyThreadsToken(finalToken);
  return {
    access_token: finalToken,
    expires_at: expiresAt,
    ...profile,
  };
}

async function refreshThreadsLongLivedToken(accessToken) {
  const url = `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(
    accessToken
  )}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`延長 Threads Token 失敗 (${resp.status}): ${errText.slice(0, 220)}`);
  }
  const data = await resp.json();
  if (!data?.access_token) throw new Error('Threads 未回傳新 Token（注意：新申請的 Token 需滿 24 小時才可續期）');
  const expiresIn = Number(data.expires_in || 5184000);
  return {
    access_token: data.access_token,
    expires_in: expiresIn,
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

async function searchThreadsLiveApi({ keywords, limit = 5, accessToken }) {
  const token = accessToken || process.env.THREADS_ACCESS_TOKEN;
  if (!token) {
    throw Object.assign(
      new Error('尚未綁定 Threads 帳號，請先點「🔗 綁定 Threads 帳號」完成連線！'),
      { status: 400 }
    );
  }

  const pickedKeywords = (keywords || []).slice(0, 5);
  const found = [];
  const seen = new Set();

  for (const kw of pickedKeywords) {
    if (found.length >= limit) break;
    const url = `https://graph.threads.net/v1.0/keyword_search?q=${encodeURIComponent(
      kw
    )}&search_type=RECENT&fields=id,text,username,permalink,timestamp&limit=${Math.min(
      25,
      Math.max(5, limit * 2)
    )}&access_token=${encodeURIComponent(token)}`;
    const resp = await fetch(url);
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw Object.assign(
        new Error(`Threads API 搜尋失敗 (${resp.status})：${errText.slice(0, 220)}`),
        { status: 502 }
      );
    }
    const data = await resp.json();
    for (const item of data.data || []) {
      if (!item.text || seen.has(item.id)) continue;
      seen.add(item.id);
      found.push({
        external_post_id: String(item.id),
        author_handle: item.username ? `@${item.username}` : '@threads_user',
        author_name: item.username || 'Threads 用戶',
        post_url: item.permalink || '',
        post_text: item.text,
      });
      if (found.length >= limit) break;
    }
  }
  return found;
}

async function resolveRedirectUrl(uri) {
  const raw = String(uri || '').trim();
  if (!raw || !raw.includes('vertexaisearch.cloud.google.com')) return raw;
  try {
    const resp = await fetch(raw, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    });
    const loc = resp.headers.get('location');
    if (loc && /^https?:\/\//i.test(loc)) return loc;
  } catch {
    // Keep original Google grounding redirect URL (still clickable in browser)
  }
  return raw;
}

function extractThreadsMetaFromUrl(url, fallbackText = '') {
  const cleanUrl = String(url || '').trim();
  const handleMatch = cleanUrl.match(/threads\.(?:net|com)\/@([A-Za-z0-9._]+)/i);
  const postMatch = cleanUrl.match(/\/post\/([A-Za-z0-9_-]+)/i);
  const handle = handleMatch ? `@${handleMatch[1]}` : '';
  const hash = crypto
    .createHash('sha1')
    .update(cleanUrl || fallbackText || String(Date.now()))
    .digest('hex')
    .slice(0, 12);
  return {
    handle,
    external_post_id: postMatch ? `th-web-${postMatch[1]}` : `th-web-${hash}`,
    is_threads_url: /threads\.(?:net|com)/i.test(cleanUrl),
  };
}

async function searchThreadsViaGeminiSearch({ keywords, limit = 5 }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(
      new Error('尚未設定 GEMINI_API_KEY，無法啟動 Google Search 公開 Threads 海巡！'),
      { status: 400 }
    );
  }

  // Pick 3 keywords with light shuffle so each patrol discovers fresh Threads posts
  const pool = [...(keywords && keywords.length ? keywords : ['餐飲排班', '算薪水', '加班費', '打卡', '店長日常'])];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, 3);
  const searchQueryHint = picked.map((k) => `"${k}"`).join(' OR ');

  const preferredModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const modelCandidates = [
    preferredModel,
    ...['gemini-3.5-flash-lite', 'gemini-3-flash', 'gemini-2.5-flash'].filter((m) => m !== preferredModel),
  ];

  const prompt = `請使用 Google Search 工具搜尋台灣 Threads（site:threads.net 或 site:threads.com）上「真實存在」的公開貼文，主題關於台灣餐飲業老闆、店長或員工討論：${searchQueryHint}（例如排班、班表、算薪水、加班費、打卡、工讀生管理、餐飲缺工、開分店等真實痛點）。

重要規則：
1. 必須全部來自這次 Google Search 實際查到的真實 Threads 貼文，【絕對禁止編造或虛構貼文】。
2. 優先挑選有明確貼文連結（threads.net/@.../post/... 或 threads.com/@.../post/...）的台灣繁體中文貼文。
3. 請整理出最多 ${Math.min(8, Math.max(4, limit + 2))} 篇真實貼文，並只回傳純 JSON 陣列（不要加 markdown 標記或額外解釋），格式如下：
[
  {
    "author_handle": "@帳號名稱",
    "author_name": "發文者顯示名稱",
    "post_url": "完整的 threads.net 或 threads.com 貼文網址",
    "post_text": "該篇貼文的真實內容摘要或原文（繁體中文）"
  }
]`;

  let data = null;
  let lastErr = null;
  for (const model of modelCandidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2 },
      }),
    });

    if (resp.ok) {
      data = await resp.json();
      break;
    }

    const errText = await resp.text().catch(() => '');
    lastErr = Object.assign(
      new Error(`Gemini Google Search 公開海巡失敗 (${resp.status})：${errText.slice(0, 220)}`),
      { status: 502 }
    );
    if (resp.status === 404) {
      console.warn(`[Gemini Threads Search] Model ${model} returned 404, trying fallback...`);
      continue;
    }
    throw lastErr;
  }

  if (!data) throw lastErr || Object.assign(new Error('Gemini Google Search 公開海巡失敗'), { status: 502 });
  const cand = data?.candidates?.[0] || {};
  const rawText = (cand?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
  const rawChunks = cand?.groundingMetadata?.groundingChunks || [];

  // Resolve real grounded web URLs in parallel
  const resolvedChunks = await Promise.all(
    rawChunks
      .filter((c) => c?.web?.uri)
      .slice(0, 15)
      .map(async (c) => {
        const resolvedUrl = await resolveRedirectUrl(c.web.uri);
        const meta = extractThreadsMetaFromUrl(resolvedUrl, c.web.title || '');
        return {
          title: String(c.web.title || '').trim(),
          uri: resolvedUrl,
          raw_uri: c.web.uri,
          ...meta,
        };
      })
  );

  const threadsChunks = resolvedChunks.filter(
    (c) => c.is_threads_url || /threads/i.test(c.title)
  );

  // Parse structured JSON posts returned by Gemini
  let parsedPosts = [];
  try {
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const arr = JSON.parse(jsonMatch[0]);
      if (Array.isArray(arr)) parsedPosts = arr;
    }
  } catch (err) {
    console.warn('[Gemini Threads Search] JSON parse fallback to grounding chunks:', err.message);
  }

  const results = [];
  const seenIds = new Set();

  // Prefer Gemini-structured posts backed by real Google Search grounding
  if (parsedPosts.length && resolvedChunks.length) {
    for (let i = 0; i < parsedPosts.length; i++) {
      const p = parsedPosts[i];
      const text = String(p?.post_text || '').trim();
      if (text.length < 8) continue;

      let postUrl = String(p?.post_url || '').trim();
      let handle = String(p?.author_handle || '').trim();
      if (handle && !handle.startsWith('@')) handle = `@${handle}`;

      // Match against real grounded Threads chunk to guarantee valid clickable URL
      const matchedChunk =
        threadsChunks.find((c) => handle && c.handle && c.handle.toLowerCase() === handle.toLowerCase()) ||
        threadsChunks.find((c) => postUrl && c.uri === postUrl) ||
        threadsChunks[i] ||
        null;

      if (!/threads\.(?:net|com)/i.test(postUrl) && matchedChunk) {
        postUrl = matchedChunk.uri;
      }
      if (!postUrl && matchedChunk) postUrl = matchedChunk.uri;
      if (!postUrl) continue;

      const meta = extractThreadsMetaFromUrl(postUrl, text);
      const finalHandle = handle || meta.handle || matchedChunk?.handle || '@threads_user';
      if (seenIds.has(meta.external_post_id)) continue;
      seenIds.add(meta.external_post_id);

      results.push({
        external_post_id: meta.external_post_id,
        author_handle: finalHandle,
        author_name: String(p?.author_name || '').trim() || finalHandle.replace(/^@/, ''),
        post_url: postUrl,
        post_text: text,
      });
    }
  }

  // Fallback: if JSON array was empty or unparseable, build leads directly from grounded Threads chunks
  if (!results.length && threadsChunks.length) {
    for (const chunk of threadsChunks) {
      if (seenIds.has(chunk.external_post_id)) continue;
      seenIds.add(chunk.external_post_id);
      const cleanTitle = chunk.title.replace(/\s*[•·|—-]\s*Threads.*$/i, '').trim();
      if (!cleanTitle) continue;
      results.push({
        external_post_id: chunk.external_post_id,
        author_handle: chunk.handle || '@threads_user',
        author_name: (chunk.handle || 'Threads 餐飲用戶').replace(/^@/, ''),
        post_url: chunk.uri,
        post_text: cleanTitle,
      });
    }
  }

  return {
    posts: results,
    picked_keywords: picked,
    grounding_queries: cand?.groundingMetadata?.webSearchQueries || [],
  };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapBingUrl(link) {
  const raw = String(link || '').trim();
  if (!raw.includes('bing.com/ck/a')) return raw;
  const uMatch = raw.match(/[?&]u=a1([A-Za-z0-9_-]+)/);
  if (!uMatch) return raw;
  try {
    const b64 = uMatch[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = Buffer.from(b64, 'base64').toString('utf8');
    if (/^https?:\/\//i.test(decoded)) return decoded;
  } catch {}
  return raw;
}

const TIME_RANGE_LABELS = {
  'qdr:d': '過去 24 小時',
  'qdr:w': '過去 7 天',
  'qdr:m': '過去 30 天',
  '': '不限時間',
};

function extractRealThreadsTitle(rawTitle) {
  const raw = String(rawTitle || '')
    .replace(/\s*[•·|—-]\s*Threads.*$/i, '')
    .trim();
  // Check if the title actually contains post text (has `:` or `：` after handle / on Threads)
  const hasPostColon = /(?:\(@[^)]+\)\s*(?:on Threads)?|on Threads)\s*[:：]\s*\S/i.test(raw);
  if (!hasPostColon) {
    // Author-only title like `某早午餐店 (@brunch_tw)` or `Threads 上的 某店家 (@handle)`
    return { text: '', isAuthorOnly: true };
  }
  let t = raw.replace(/^.*?\(@[^)]+\)\s*(?:on Threads)?\s*[:：]\s*/i, '').trim();
  t = t.replace(/^.{1,40}\bon Threads\s*[:：]\s*/i, '').trim();
  t = t.replace(/^["「『“]+|["」』”]+$/g, '').trim();
  if (/^(log\s*in|threads|登入|註冊)$/i.test(t)) return { text: '', isAuthorOnly: true };
  return { text: t, isAuthorOnly: false };
}

function hasTextOverlap(a, b) {
  const cleanA = String(a || '').replace(/[\s\p{P}]/gu, '').toLowerCase();
  const cleanB = String(b || '').replace(/[\s\p{P}]/gu, '').toLowerCase();
  if (cleanA.length < 4 || cleanB.length < 4) return false;
  const win = cleanA.length >= 8 ? 4 : 3;
  for (let i = 0; i <= cleanA.length - win; i++) {
    const sub = cleanA.slice(i, i + win);
    if (cleanB.includes(sub)) return true;
  }
  return false;
}

function tokenizeKeyword(kw) {
  return String(kw || '')
    .trim()
    .split(/[\s,，、/+]+/)
    .map((s) => s.replace(/["']/g, '').trim())
    .filter((s) => s.length >= 2);
}

const EMPLOYEE_RANT_REGEX =
  /慣老闆|想離職|提離職|要離職|被資遣|奴工|檢舉老闆|檢舉公司|勞工局檢舉|爛公司|爛店長|被扣薪|欠薪|奧客|打工雷店/i;
const OVERSEAS_REGEX =
  /大阪|東京|福岡|京都|名古屋|沖繩|北海道|日本|香港|澳門|九龍|新界|尖沙咀|銅鑼灣|旺角|中環|吉隆坡|檳城|新山|馬來西亞|新加坡|上海|北京|廣州|深圳|中國大陸|探店招募|PR案件|インフルエンサー/i;
const TAIWAN_CITY_REGEX =
  /台灣|臺灣|台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東|基隆|澎湖|板橋|中壢|逢甲|西門|信義區|大安區|中山區|松山區|內湖|士林|永和|中和|三重|新莊|左營|鼓山|苓雅|三民|中西區|安平|東區|西區|北區|南區/i;
const MEDIA_SPAM_HANDLE_REGEX =
  /news|cmoney|ettoday|tvbs|udn|ltn|chinatimes|storm|bnext|managertoday|businessweekly|cw\.com|setn|ebc|nownews|mirrormedia|cna/i;

async function fetchRealThreadsOgDescription(postUrl) {
  try {
    const resp = await fetch(postUrl, {
      headers: {
        'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        'Accept-Language': 'zh-TW,zh;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const descMatch =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i);
    const titleMatch =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    const desc = descMatch ? decodeHtmlEntities(descMatch[1]).trim() : '';
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : '';
    return { desc, title };
  } catch {
    return null;
  }
}

async function searchSerperForThreads({ keywords, limit = 10, timeRange = 'qdr:w', apiKey }) {
  const key = apiKey || process.env.SERPER_API_KEY;
  if (!key) return null;

  const picked = (
    keywords && keywords.length
      ? keywords
      : ['試營運', '新開幕', '誠徵夥伴', '徵工讀生']
  ).slice(0, 4);
  const candidates = [];
  const seen = new Set();
  const maxCandidates = Math.max(limit * 3, 28);

  const runSerperQuery = async (q, kwTokens) => {
    const payload = {
      q,
      gl: 'tw',
      hl: 'zh-tw',
      num: 20,
    };
    if (timeRange) payload.tbs = timeRange;

    const resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw Object.assign(new Error(`Serper Google 搜尋失敗 (${resp.status})：${errText.slice(0, 180)}`), {
        status: 502,
      });
    }
    const data = await resp.json();
    for (const item of data.organic || []) {
      const link = String(item.link || '').trim();
      if (!/threads\.(?:net|com)\/[^/]+\/post\//i.test(link)) continue;

      const meta = extractThreadsMetaFromUrl(link, item.title || item.snippet || '');
      const handle = meta.handle || '';
      if (/^@?shiftcrafttw$/i.test(handle)) continue;
      if (MEDIA_SPAM_HANDLE_REGEX.test(handle)) continue;
      if (seen.has(meta.external_post_id)) continue;
      seen.add(meta.external_post_id);

      // Quick URL slug pre-check: if URL has a Chinese slug after /post/SHORTCODE/<slug>, keep it for verification
      candidates.push({
        external_post_id: meta.external_post_id,
        author_handle: handle || '@threads_user',
        author_name: (handle || 'Threads 台灣餐飲店家').replace(/^@/, ''),
        post_url: link,
        raw_title: String(item.title || '').trim(),
        raw_snippet: String(item.snippet || '').trim(),
        post_date: String(item.date || '').trim(),
        kwTokens,
      });
    }
  };

  for (const kw of picked) {
    if (candidates.length >= maxCandidates) break;
    const tokens = tokenizeKeyword(kw);
    const excludeOverseas = '-大阪 -東京 -香港 -澳門 -馬來西亞 -新加坡';
    // 1. High-relevance: exact keyword in URL slug or post body + Taiwan cities
    const twCities = '(台北 OR 新北 OR 桃園 OR 台中 OR 台南 OR 高雄 OR 新竹 OR 台灣)';
    await runSerperQuery(`site:threads.com inurl:post "${kw}" ${twCities} ${excludeOverseas}`, tokens);
    if (candidates.length < maxCandidates) {
      await runSerperQuery(`site:threads.com inurl:post "${kw}" ${excludeOverseas}`, tokens);
    }
    if (candidates.length < maxCandidates) {
      await runSerperQuery(`site:threads.net inurl:post "${kw}" ${excludeOverseas}`, tokens);
    }
  }

  // Real-time verify every candidate's ACTUAL Threads post text via og:description (in parallel batches of 8)
  // This 100% eliminates Google "Related threads" pollution (e.g. Buffett / politics posts with unrelated snippets)!
  const verified = [];
  const batchSize = 8;
  for (let i = 0; i < candidates.length && verified.length < limit + 4; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (c) => {
        const og = await fetchRealThreadsOgDescription(c.post_url);
        const realText = (og?.desc || '').trim();
        if (!realText || realText.length < 6) return null;

        // Verify the REAL post text (not Google's polluted snippet!) actually matches the searched keyword
        const lower = realText.toLowerCase();
        const kwTokens = c.kwTokens || [];
        const matchesKw = !kwTokens.length || kwTokens.some((tok) => lower.includes(tok.toLowerCase()));
        if (!matchesKw) return null;

        // Filter out employee rants, overseas stores, and KOL PR agencies on the REAL post text
        if (EMPLOYEE_RANT_REGEX.test(realText)) return null;
        if (/大阪|東京|福岡|京都|沖繩|香港|澳門|馬來西亞|新加坡|探店招募|PR案件/.test(realText)) return null;
        if (OVERSEAS_REGEX.test(realText) && !TAIWAN_CITY_REGEX.test(realText)) return null;

        const cleanName = (og?.title || '')
          .replace(/\s*\(@[^)]+\)\s*(?:on Threads)?.*$/i, '')
          .replace(/\s*[•·|—-]\s*Threads.*$/i, '')
          .trim();

        return {
          external_post_id: c.external_post_id,
          author_handle: c.author_handle,
          author_name: cleanName || c.author_name,
          post_url: c.post_url,
          post_text: realText,
          post_date: c.post_date,
        };
      })
    );
    for (const r of results) {
      if (r) verified.push(r);
    }
  }

  return { posts: verified, picked_keywords: picked };
}

async function searchBingRssForThreads(query) {
  const url = `https://www.bing.com/search?format=rss&cc=TW&setlang=zh-Hant&q=${encodeURIComponent(query)}`;
  const resp = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!resp.ok) return [];
  const xml = await resp.text();
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRegex.exec(xml)) !== null) {
    const block = m[1];
    const title = decodeHtmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const rawLink = decodeHtmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
    const link = unwrapBingUrl(rawLink);
    const desc = decodeHtmlEntities((block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '');
    if (!/threads\.(?:net|com)/i.test(link)) continue;
    const meta = extractThreadsMetaFromUrl(link, desc || title);
    const cleanTitle = title.replace(/\s*[•·|—-]\s*Threads.*$/i, '').replace(/\s*\(@[^)]+\)\s*$/i, '').trim();
    const postText = (desc && desc.length >= 16 ? desc : cleanTitle || title).trim();
    if (postText.length < 8) continue;
    items.push({
      external_post_id: meta.external_post_id,
      author_handle: meta.handle || '@threads_user',
      author_name: (meta.handle || 'Threads 餐飲經營者').replace(/^@/, ''),
      post_url: link,
      post_text: postText,
    });
  }
  return items;
}

async function searchDuckDuckGoForThreads(query) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=tw-tzh`;
  const resp = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'zh-TW,zh;q=0.9',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!resp.ok) return [];
  const html = await resp.text();
  const items = [];
  const blockRegex = /<div[^>]*class="[^"]*result__body[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
  let m;
  while ((m = blockRegex.exec(html)) !== null) {
    const block = m[1];
    const aMatch = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!aMatch) continue;
    let href = decodeHtmlEntities(aMatch[1]);
    const uddg = href.match(/[?&]uddg=([^&]+)/);
    if (uddg) {
      try {
        href = decodeURIComponent(uddg[1]);
      } catch {}
    }
    if (!/threads\.(?:net|com)/i.test(href)) continue;
    const title = decodeHtmlEntities(aMatch[2]);
    const snipMatch = block.match(/<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const snippet = decodeHtmlEntities((snipMatch && (snipMatch[1] || snipMatch[2])) || '');
    const meta = extractThreadsMetaFromUrl(href, snippet || title);
    const postText = (snippet && snippet.length >= 16 ? snippet : title).trim();
    if (postText.length < 8) continue;
    items.push({
      external_post_id: meta.external_post_id,
      author_handle: meta.handle || '@threads_user',
      author_name: (meta.handle || 'Threads 餐飲經營者').replace(/^@/, ''),
      post_url: href,
      post_text: postText,
    });
  }
  return items;
}

async function searchThreadsViaFreeWebSearch({ keywords, limit = 10, exactKeywords = false }) {
  const pool = [...(keywords && keywords.length ? keywords : ['餐飲 排班', '餐飲 算薪水', '加班費', '打卡', '餐飲 缺工', '早午餐 開店'])];
  if (!exactKeywords) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }
  const picked = pool.slice(0, 3);
  const queries = [];
  for (const kw of picked) {
    queries.push(`site:threads.com ${kw}`);
    queries.push(`site:threads.net ${kw}`);
  }

  const found = [];
  const seen = new Set();

  for (const q of queries) {
    if (found.length >= limit + 4) break;
    try {
      const items = await searchBingRssForThreads(q);
      for (const it of items) {
        if (seen.has(it.external_post_id)) continue;
        seen.add(it.external_post_id);
        found.push(it);
      }
    } catch (err) {
      console.warn('[Bing RSS Threads Search] error:', err.message);
    }
  }

  if (found.length < limit) {
    for (const kw of picked.slice(0, 2)) {
      if (found.length >= limit + 3) break;
      try {
        const items = await searchDuckDuckGoForThreads(`site:threads.com ${kw}`);
        for (const it of items) {
          if (seen.has(it.external_post_id)) continue;
          seen.add(it.external_post_id);
          found.push(it);
        }
      } catch (err) {
        console.warn('[DDG Threads Search] error:', err.message);
      }
    }
  }

  found.sort((a, b) => (/\/post\//i.test(b.post_url) ? 1 : 0) - (/\/post\//i.test(a.post_url) ? 1 : 0));
  return { posts: found, picked_keywords: picked };
}

async function patrolThreads({
  agentConfig = DEFAULT_AGENT_CONFIGS.marketing,
  keywords,
  limit = 10,
  timeRange = 'qdr:w',
  existingExternalIds = new Set(),
}) {
  const persona = agentConfig?.persona_config || {};
  const threadsAuth = resolveThreadsAuth(agentConfig);
  const serperKey = persona.serper_api_key || process.env.SERPER_API_KEY || '';
  const hasExplicitKeywords = Boolean(keywords && keywords.length);
  const activeKeywords = (hasExplicitKeywords ? keywords : persona.keywords) || [
    '餐飲業',
    '餐飲 排班',
    '算薪水',
    '加班費',
    '打卡',
  ];
  const validTimeRange = Object.prototype.hasOwnProperty.call(TIME_RANGE_LABELS, timeRange)
    ? timeRange
    : 'qdr:w';

  let livePosts = [];
  let sourceMode = 'PUBLIC_WEB_SEARCH';
  let usedKeywords = activeKeywords;
  let notice = '';

  // 1. Try Meta Threads official keyword_search if connected (auto-works once App Review is approved)
  if (threadsAuth.connected) {
    try {
      const metaPosts = await searchThreadsLiveApi({
        keywords: activeKeywords,
        limit: limit + 5,
        accessToken: threadsAuth.access_token,
      });
      if (Array.isArray(metaPosts) && metaPosts.length > 0) {
        livePosts = metaPosts;
        sourceMode = 'THREADS_LIVE_API';
      }
    } catch (err) {
      console.warn('[Threads Patrol] Meta keyword_search skipped:', err.message);
    }
  }

  // 2. Serper.dev real Google Search (supports strict time filter qdr:d / qdr:w / qdr:m!)
  if (!livePosts.length && serperKey) {
    const pool = [...activeKeywords];
    if (!hasExplicitKeywords) {
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
    }
    const sRes = await searchSerperForThreads({
      keywords: pool.slice(0, 4),
      limit,
      timeRange: validTimeRange,
      apiKey: serperKey,
    });
    livePosts = sRes?.posts || [];
    usedKeywords = sRes?.picked_keywords || activeKeywords;
    sourceMode = 'SERPER_GOOGLE_SEARCH';
  }

  // 3. Free Public Web Search fallback (only when Serper is NOT configured)
  if (!livePosts.length && !serperKey) {
    const webRes = await searchThreadsViaFreeWebSearch({
      keywords: activeKeywords,
      limit: limit + 4,
      exactKeywords: hasExplicitKeywords,
    });
    livePosts = webRes.posts || [];
    usedKeywords = webRes.picked_keywords || activeKeywords;
    sourceMode = 'PUBLIC_WEB_SEARCH';
  }

  const rawPosts = (livePosts || [])
    .filter((p) => !existingExternalIds.has(p.external_post_id))
    .slice(0, limit);

  const rangeLabel = TIME_RANGE_LABELS[validTimeRange] || '過去 7 天';
  if (!livePosts.length) {
    notice = serperKey
      ? `在「${rangeLabel}」內以「${usedKeywords.join('、')}」未找到 Google 收錄的新 Threads 貼文，可切換成「過去 30 天」或換更簡短的詞（如：餐飲業、排班、算薪水）！`
      : `免費公開搜尋以「${usedKeywords.join('、')}」未抓到貼文。建議到「⚙️ 管理連線 / 搜尋引擎」填入免費 2,500 次的 Serper Key！`;
  } else if (!rawPosts.length) {
    notice = `在「${rangeLabel}」內搜到 ${livePosts.length} 篇真實 Threads 貼文，但皆已在佇列中；請換關鍵字或放寬時間範圍！`;
  }

  // Generate Taiwanese replies in parallel batches of 4 for fast response
  const discovered = [];
  for (let i = 0; i < rawPosts.length; i += 4) {
    const batch = rawPosts.slice(i, i + 4);
    const analyzed = await Promise.all(
      batch.map(async (post) => {
        const analysis = await generateTaiwaneseThreadsReply({
          postText: post.post_text,
          authorHandle: post.author_handle,
          replyStyle: persona.sell_style || 'PEER_SHARE',
          agentConfig,
        });
        return {
          platform: 'THREADS',
          external_post_id: post.external_post_id,
          post_url: post.post_url || '',
          author_handle: post.author_handle || '@threads_user',
          author_name: post.author_name || post.author_handle || 'Threads 餐飲經營者',
          post_text: post.post_text,
          matched_keywords: analysis.matched_keywords,
          detected_pain_point: analysis.detected_pain_point,
          pain_summary: analysis.pain_summary,
          relevance_score: analysis.relevance_score,
          reply_style: analysis.reply_style,
          draft_reply: analysis.draft_reply,
          human_likeness_score: analysis.human_likeness_score,
          ai_smell_warnings: analysis.ai_smell_warnings,
          notes: post.post_date ? `發文時間：${post.post_date}` : '',
          status: 'PENDING_REVIEW',
        };
      })
    );
    discovered.push(...analyzed);
  }

  return {
    source_mode: sourceMode,
    time_range: validTimeRange,
    time_range_label: rangeLabel,
    notice,
    keywords_used: usedKeywords,
    leads: discovered,
  };
}

async function publishThreadsContainerWithRetry({ userId, creationId, accessToken, label = '發布' }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const delays = [1800, 2500, 4000, 5000];
  let lastErrText = '';
  let lastStatus = 400;

  for (let attempt = 0; attempt < delays.length; attempt++) {
    await wait(delays[attempt]);
    const pubResp = await fetch(
      `https://graph.threads.net/v1.0/${encodeURIComponent(userId)}/threads_publish`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          creation_id: creationId,
          access_token: accessToken,
        }),
      }
    );
    if (pubResp.ok) {
      return await pubResp.json();
    }
    lastStatus = pubResp.status;
    lastErrText = await pubResp.text().catch(() => '');
    const isTransientNotReady =
      lastErrText.includes('4279009') ||
      lastErrText.includes('IN_PROGRESS') ||
      /does not exist/i.test(lastErrText);
    if (!isTransientNotReady) break;
  }

  throw new Error(`Threads ${label}失敗 (${lastStatus}): ${lastErrText.slice(0, 220)}`);
}

async function publishThreadsReply({ externalPostId, replyText, agentConfig = null }) {
  const auth = resolveThreadsAuth(agentConfig);
  const token = auth.access_token;
  const userId = auth.user_id || 'me';
  const isNumericThreadsId = /^\d+$/.test(String(externalPostId || '').trim());

  if (!token || !externalPostId || !isNumericThreadsId) {
    return {
      live_published: false,
      mode: !token ? 'MANUAL_COPY' : 'MANUAL_COPY_NON_API_ID',
      published_reply_id: '',
      message: !token
        ? '尚未綁定 Threads 帳號，已複製留言並開啟原貼文，請直接貼上送出！'
        : '已複製留言並開啟 Threads 原貼文！直接 Ctrl+V 貼上送出即可（Meta API 未通過官方搜尋審核前，不允許自動留言至他人貼文）。',
    };
  }

  // Step 1: Create reply container
  const createResp = await fetch(`https://graph.threads.net/v1.0/${encodeURIComponent(userId)}/threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      media_type: 'TEXT',
      text: replyText,
      reply_to_id: String(externalPostId).trim(),
      access_token: token,
    }),
  });
  if (!createResp.ok) {
    const errText = await createResp.text().catch(() => '');
    throw new Error(`Threads 建立回覆失敗 (${createResp.status}): ${errText.slice(0, 220)}`);
  }
  const created = await createResp.json();
  if (!created?.id) throw new Error('Threads API 未回傳 creation_id');

  // Step 2: Publish reply container (with Meta-recommended container propagation wait & retry)
  const pubData = await publishThreadsContainerWithRetry({
    userId,
    creationId: created.id,
    accessToken: token,
    label: '發布回覆',
  });
  return {
    live_published: true,
    mode: 'THREADS_LIVE_API',
    published_reply_id: String(pubData.id || created.id),
    message: `已透過 @${auth.username || 'Threads'} API 成功發布留言！`,
  };
}

async function publishThreadsNewPost({ text, followupReply = '', agentConfig = null }) {
  const auth = resolveThreadsAuth(agentConfig);
  if (!auth.connected) {
    throw Object.assign(new Error('請先點「綁定 Threads 帳號」完成連線，才能直接發布新貼文！'), { status: 400 });
  }
  const cleanText = String(text || '').trim();
  if (!cleanText) throw Object.assign(new Error('請輸入貼文內容'), { status: 400 });

  const userId = auth.user_id || 'me';
  const createResp = await fetch(`https://graph.threads.net/v1.0/${encodeURIComponent(userId)}/threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      media_type: 'TEXT',
      text: cleanText,
      access_token: auth.access_token,
    }),
  });
  if (!createResp.ok) {
    const errText = await createResp.text().catch(() => '');
    throw new Error(`建立 Threads 貼文失敗 (${createResp.status}): ${errText.slice(0, 220)}`);
  }
  const created = await createResp.json();
  if (!created?.id) throw new Error('Threads API 未回傳 creation_id');

  const pubData = await publishThreadsContainerWithRetry({
    userId,
    creationId: created.id,
    accessToken: auth.access_token,
    label: '發布貼文',
  });
  const publishedPostId = String(pubData.id || created.id);

  // Optional 2F self-reply chain (1F hooks algorithm with zero links, 2F handles soft funnel!)
  let publishedFollowupId = '';
  let followupWarning = '';
  const cleanFollowup = String(followupReply || '').trim();
  if (cleanFollowup && /^\d+$/.test(publishedPostId)) {
    try {
      await new Promise((r) => setTimeout(r, 2500));
      const repRes = await publishThreadsReply({
        externalPostId: publishedPostId,
        replyText: cleanFollowup,
        agentConfig,
      });
      if (repRes?.live_published) {
        publishedFollowupId = repRes.published_reply_id || '';
      }
    } catch (err) {
      followupWarning = `（1樓已發成功，2樓串文回覆略過：${err.message.slice(0, 80)}）`;
      console.warn('[publishThreadsNewPost 2F followup]', err.message);
    }
  }

  return {
    published_post_id: publishedPostId,
    published_followup_id: publishedFollowupId,
    username: auth.username,
    message: `已成功發布新貼文至 Threads（@${auth.username || userId}）${
      publishedFollowupId ? '並自動接續發布 2 樓串文！' : '！'
    }${followupWarning}`,
  };
}

// ==================== ENGINEER AGENT ====================
function inferAffectedFiles(text) {
  const s = String(text || '').toLowerCase();
  const files = [];
  if (/薪資|加班費|工時|重複計算|csv|領現|銀行/.test(s)) {
    files.push({
      path: 'index.html',
      area: '薪資結算與工時彙整模組（Payroll & Cross-Store Attendance Aggregation）',
      reason: '檢查跨店支援打卡紀錄去重鍵值（employeeId + date + clockIn）與加班費 1.34/1.67 計算公式。',
    });
  }
  if (/line|打卡|gps|qr|補卡|請假|簽核|外籍|語系/.test(s)) {
    files.push({
      path: 'index.html',
      area: 'LINE LIFF 員工打卡與多語系切換區段',
      reason: '檢查 GPS 半徑判定、定位錯誤引導與 LINE 綁定索引恢復流程。',
    });
    files.push({
      path: 'supabase/functions/line-notify/index.ts',
      area: 'LINE Push 推播簽核 Edge Function',
      reason: '確認請假/補卡簽核推播與多語系訊息文案是否一致。',
    });
  }
  if (/排班|班表|連班|勞基法|工作站/.test(s)) {
    files.push({
      path: 'index.html',
      area: 'AI 智慧排班與勞基法合規檢查引擎',
      reason: '檢查排班衝突規則（11 小時休息間隔、七休一、單週工時上限）與排班範本載入。',
    });
  }
  if (/ocr|身分證|證件|建檔/.test(s)) {
    files.push({
      path: 'supabase/functions/hr-ocr/index.ts',
      area: '員工證件 OCR 辨識 Edge Function',
      reason: '檢查 OCR 欄位擷取與錯誤容錯處理。',
    });
  }
  if (/帳號|訂閱|升級|試用|email|登入|後台|客服/.test(s)) {
    files.push({
      path: 'admin-portal/server.js',
      area: '營運後台帳號、訂閱與 AI 客服 API',
      reason: '確認帳號權限同步、自動寄信與客服對話歸檔邏輯。',
    });
    files.push({
      path: 'admin-portal/lib/store.js',
      area: 'Supabase 與模擬模式資料存取層',
      reason: '確認資料讀寫一致性與欄位更新邏輯。',
    });
  }
  if (!files.length) {
    files.push({
      path: 'index.html',
      area: 'ShiftCraft AI 主系統前端介面與狀態管理',
      reason: '依客戶回報操作流程定位對應 UI 元件與事件處理函式。',
    });
  }
  return files;
}

async function analyzeEngineeringTask({
  task,
  agentConfig = DEFAULT_AGENT_CONFIGS.engineer,
  relatedThread = null,
  relatedReport = null,
}) {
  const cfg = agentConfig || DEFAULT_AGENT_CONFIGS.engineer;
  const repo = cfg.persona_config?.github_repo || process.env.GITHUB_REPO || 'hoohoohoo0216/shiftcraft-ai';
  const contextText = [
    `任務標題：${task.title}`,
    `任務說明：${task.description || '無'}`,
    `優先度：${task.priority}`,
    relatedThread?.messages?.length
      ? `關聯客戶對話（${relatedThread.messages[0]?.customer_name || relatedThread.messages[0]?.customer_email}）：\n${relatedThread.messages
          .map((m) => `[${m.direction}] ${m.body_text}`)
          .join('\n')}`
      : '',
    relatedReport
      ? `關聯系統改善報告：《${relatedReport.title}》\n${(relatedReport.pain_points || [])
          .slice(0, 3)
          .map((p) => `- [${p.priority}] ${p.label}: ${p.recommended_fix}`)
          .join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const inferredFiles = inferAffectedFiles(contextText);

  let structured = null;
  let usedGemini = false;
  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = `請針對以下 ShiftCraft AI 工程修改任務進行技術診斷，並嚴格回傳 JSON（不要用 markdown code fence 包住），格式如下：
{
  "root_cause": "精簡明確的技術根因分析（繁體中文）",
  "severity_assessment": "影響範圍與風險等級說明",
  "estimated_effort": "預估工時，例如 1-2 小時",
  "affected_files": [{"path": "檔案路徑", "area": "模組區塊", "reason": "修改原因"}],
  "implementation_steps": ["步驟1", "步驟2", "步驟3"],
  "code_patch_guidance": "具體修改邏輯、資料防呆或程式片段建議",
  "verification_checklist": ["測試項目1", "測試項目2", "測試項目3"]
}

參考專案檔案候選：${JSON.stringify(inferredFiles)}

任務與客戶上下文：
${contextText}`;

      const raw = await callGemini(prompt, cfg.system_prompt, { temperature: 0.2 });
      if (raw) {
        const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        structured = JSON.parse(cleaned);
        usedGemini = true;
      }
    } catch (err) {
      console.warn('[Engineer Agent] Gemini JSON parse fallback:', err.message);
    }
  }

  if (!structured) {
    structured = {
      root_cause: `依據客戶回饋與系統架構研判，問題集中在「${inferredFiles[0].area}」，可能因跨門市資料聚合鍵值未去重、邊界條件未防呆或前端狀態未同步造成。`,
      severity_assessment:
        task.priority === 'HIGH'
          ? 'P0 高優先：直接影響付費客戶日常營運或薪資正確性，建議立即修補並加入回歸防呆。'
          : 'P1 中優先：影響現場店長操作體驗與客服負擔，建議納入本週迭代修復。',
      estimated_effort: task.priority === 'HIGH' ? '1～2 小時（含回歸測試）' : '2～4 小時',
      affected_files: inferredFiles,
      implementation_steps: [
        `先於 ${inferredFiles[0].path} 定位「${inferredFiles[0].area}」並以客戶情境重現問題。`,
        '補上資料去重／邊界防呆與友善中文提示，確保既有門市與員工資料 100% 向後相容。',
        '若涉及後端或資料庫，確認 `admin-portal/supabase-admin-schema.sql` 與模擬模式同步支援。',
        '完成後建立測試驗證並通知客服 Agent 回覆原回報客戶。',
      ],
      code_patch_guidance: `// 建議修改重點（${inferredFiles[0].path}）\n// 1. 針對 ${task.title} 補上唯一鍵檢查與邊界防呆\n// 2. 避免重複加總跨店支援紀錄，保留單筆主鍵 (employeeId + storeId + date + clockIn)\n// 3. 在 UI 顯示清楚的異常明細與診斷提示，方便店長即時核對`,
      verification_checklist: [
        '使用客戶原回報情境（含多店／跨店資料）重現並確認問題已完全消失',
        '檢查既有單店與多店排班、LINE 打卡、薪資匯出流程無回歸異常',
        '確認手機版與桌機版畫面及繁體中文提示正常',
        '部署上線後通知客服 Agent 結案並回覆客戶',
      ],
    };
  }

  const codingAgentPrompt = `請在專案 ${repo} 中執行以下系統修復任務：

【任務標題】${task.title}
【來源】${task.handoff_from ? `由 ${task.handoff_from} Agent 轉派` : '管理員交辦'}（優先度：${task.priority}）
【問題背景】
${task.description || '請參考以下客戶回饋與技術診斷'}

【AI 工程師技術診斷】
- 根因分析：${structured.root_cause}
- 影響檔案：
${(structured.affected_files || []).map((f) => `  - ${f.path}（${f.area}）：${f.reason}`).join('\n')}

【修改步驟】
${(structured.implementation_steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}

【程式修改指引】
${structured.code_patch_guidance}

【驗收條件】
${(structured.verification_checklist || []).map((c) => `- [ ] ${c}`).join('\n')}

請遵守規範：${cfg.persona_config?.coding_guidelines || '維持向後相容，不破壞既有資料。'}`;

  return {
    ...structured,
    coding_agent_prompt: codingAgentPrompt,
    github_repo: repo,
    used_gemini: usedGemini,
    analyzed_at: new Date().toISOString(),
  };
}

async function createGitHubIssueForTask({ task, agentConfig = DEFAULT_AGENT_CONFIGS.engineer }) {
  const repo =
    agentConfig?.persona_config?.github_repo || process.env.GITHUB_REPO || 'hoohoohoo0216/shiftcraft-ai';
  const token = process.env.GITHUB_TOKEN;
  const out = task.output_payload || {};

  const body = `## 任務來源
- **由 AI 營運管理系統派工**：${task.handoff_from ? `${task.handoff_from} Agent → Engineer Agent` : 'Admin Console'}
- **優先度**：${task.priority}
- **任務 ID**：\`${task.id}\`

## 問題說明
${task.description || '（無額外說明）'}

## 技術根因分析
${out.root_cause || '待工程師進一步分析'}

## 影響檔案
${(out.affected_files || []).map((f) => `- \`${f.path}\` (${f.area}): ${f.reason}`).join('\n') || '- 待定位'}

## 修改步驟
${(out.implementation_steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n') || '- 待補充'}

## 驗收清單
${(out.verification_checklist || []).map((c) => `- [ ] ${c}`).join('\n') || '- [ ] 完成修復並驗證'}
`;

  if (!token) {
    const newIssueUrl = `https://github.com/${repo}/issues/new?title=${encodeURIComponent(
      `[AI-Ops] ${task.title}`
    )}&body=${encodeURIComponent(body.slice(0, 1800))}`;
    return {
      created_live: false,
      github_repo: repo,
      github_issue_url: newIssueUrl,
      issue_markdown: body,
      message: '尚未設定 GITHUB_TOKEN，已為您產生預填好的 GitHub Issue 連結與 Markdown！',
    };
  }

  const resp = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'ShiftCraft-AI-Engineer-Agent',
    },
    body: JSON.stringify({
      title: `[AI-Ops] ${task.title}`,
      body,
      labels: ['ai-engineer-agent', task.priority === 'HIGH' ? 'priority:high' : 'enhancement'],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`GitHub API 建立 Issue 失敗 (${resp.status}): ${errText.slice(0, 200)}`);
  }

  const data = await resp.json();
  return {
    created_live: true,
    github_repo: repo,
    github_issue_number: data.number,
    github_issue_url: data.html_url,
    issue_markdown: body,
    message: `已成功建立 GitHub Issue #${data.number}！`,
  };
}

function getIntegrationsStatus(marketingAgentConfig = null) {
  const th = resolveThreadsAuth(marketingAgentConfig);
  const serperKey = marketingAgentConfig?.persona_config?.serper_api_key || process.env.SERPER_API_KEY || '';
  return {
    gemini_connected: Boolean(process.env.GEMINI_API_KEY),
    serper_connected: Boolean(serperKey),
    threads_connected: th.connected,
    threads_source: th.source,
    threads_username: th.username || '',
    threads_name: th.name || '',
    threads_user_id: th.connected ? th.user_id : '',
    threads_expires_at: th.expires_at || null,
    threads_app_id: th.app_id || '',
    threads_has_app_secret: th.has_app_secret,
    threads_token_hint: th.access_token
      ? `${th.access_token.slice(0, 8)}••••••${th.access_token.slice(-4)}`
      : '',
    github_connected: Boolean(process.env.GITHUB_TOKEN),
    github_repo: process.env.GITHUB_REPO || 'hoohoohoo0216/shiftcraft-ai',
  };
}

function createInitialAgentSeedData() {
  const now = Date.now();
  const hr = 3600000;
  return {
    agent_configs: JSON.parse(JSON.stringify(Object.values(DEFAULT_AGENT_CONFIGS))),
    marketing_leads: [],
    agent_tasks: [
      {
        id: crypto.randomUUID(),
        agent_key: 'engineer',
        task_type: 'ENGINEERING_FIX',
        title: '修復多門市跨店支援員工月薪資總表工時重複計算異常',
        description:
          '客戶「青韻手作茶飲」（12家門市企業版）於 AI 客服回報：總店支援二店的 2 位員工在月底匯出多店薪資總表時出現工時重複計算。由客服 Agent 標記高優先並自動轉派給工程師 Agent 排查。',
        priority: 'HIGH',
        status: 'QUEUED',
        source_type: 'SUPPORT_THREAD',
        source_ref: 'thr-ai-tea-05',
        handoff_from: 'support',
        input_payload: {
          customer_email: 'admin@tea-craft.tw',
          company_name: '青韻手作茶飲',
          thread_id: 'thr-ai-tea-05',
          issue_category: 'BUG',
        },
        output_payload: {},
        human_feedback: '',
        created_by: 'ai-agent:Support-Agent',
        created_at: new Date(now - 90 * 60000).toISOString(),
        updated_at: new Date(now - 90 * 60000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        agent_key: 'marketing',
        task_type: 'THREADS_PATROL',
        title: 'Threads 餐飲排班與算薪水痛點海巡（已發現 2 篇高意向貼文待審核）',
        description: '針對關鍵字「餐飲排班、算薪水、加班費、打卡」完成海巡，已產出台灣口吻回覆草稿等待老闆審核發布。',
        priority: 'MEDIUM',
        status: 'AWAITING_APPROVAL',
        source_type: 'MANUAL',
        source_ref: '',
        handoff_from: '',
        input_payload: { keywords: ['餐飲排班', '算薪水', '加班費', '打卡'] },
        output_payload: { discovered_count: 2, summary: '已挖掘 2 篇高意向餐飲老闆貼文並完成去 AI 味草稿，請至「Threads 海巡推銷」頁籤審核。' },
        human_feedback: '',
        created_by: 'ai-agent:Marketing-Agent',
        created_at: new Date(now - 2 * hr).toISOString(),
        updated_at: new Date(now - 2 * hr).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        agent_key: 'support',
        task_type: 'IMPROVEMENT_REPORT',
        title: '每週客戶問題彙整與系統改善報告產出',
        description: '彙整 Email 客服信與客戶端 AI 客服機器人所有提問，產出優先改善清單，並將系統異常與高頻痛點派工給工程師 Agent。',
        priority: 'MEDIUM',
        status: 'QUEUED',
        source_type: 'MANUAL',
        source_ref: '',
        handoff_from: '',
        input_payload: { period_label: '本週營運彙整' },
        output_payload: {},
        human_feedback: '',
        created_by: 'admin',
        created_at: new Date(now - 3 * hr).toISOString(),
        updated_at: new Date(now - 3 * hr).toISOString(),
      },
    ],
  };
}

// ==================== PERSONAL FULL-AUTO THREADS ENGINE (VIRAL 5-FORMAT + 1F/2F CHAIN + OWN COMMENTS) ====================
const ORIGINAL_POST_TOPICS = [
  {
    key: 'FREE_CALC_MAGNET',
    label: '🧮 免費加班費計算機誘餌（留+1吸粉）',
    noPitch: false,
    prompt:
      '寫一篇【免費實用工具誘餌文】：以開過餐廳的老闆角度分享，月底幫正職跟 PT 算 1.34 / 1.67 加班費、休息日、國定假日雙倍薪超容易算錯少給 1 塊錢被罰，所以我乾脆做了一個完全免費、免登入的「台灣餐飲加班費＆排班防勞檢試算器」放在網路上給同行免費拿去用！結尾叫有開店或當店長的在底下留「+1」，我直接回覆你怎麼用（主文不貼網址）。',
    fallback:
      '台灣餐飲老闆跟店長應該都懂，月底幫正職跟工讀拆算 1.34、1.67 加班費還有國定假日雙倍薪有多容易算錯，有時候少給幾塊錢被檢舉就直接飛走兩萬🫠\n\n我乾脆自己做了一個完全免費、不用登入的「台灣餐飲加班費＆排班防勞檢試算器」，3 秒就能算出平日／休息日／國定假日合法金額，還能順便健檢連班跟 11 小時輪班間隔。\n\n有在管店或排班的老闆想免費拿去用的，底下留「+1」我直接告訴你在哪裡用！',
    defaultFollowup:
      '補充一下：這支免費計算機直接點我主頁簡介的連結進去右上角「免費加班費試算」就用得到，手機打開 3 秒就能算，歡迎收藏起來月底用！',
  },
  {
    key: 'OWNER_DEBATE_HOOK',
    label: '🔥 餐飲老闆提問衝流量（零推銷）',
    noPitch: true,
    prompt:
      '寫一篇【完全不提產品、不推銷】的台灣餐飲老闆共鳴提問文（例如：現在台灣請穩定內場正職要開多少才找得到人？工讀生臨時請假大家都怎麼救火？餐飲旺季排班最怕遇到什麼狀況？）。結尾一定要拋出一個讓餐飲老闆忍不住想留言吐苦水或討論的問句！',
    fallback:
      '認真問各位台灣餐飲老闆，現在請一個穩定的內場正職，月薪到底要開到多少才真的找得到人？\n\n最近跟幾個開早午餐跟餐酒館的朋友聊天，有人開到 45K 還是整個月沒幾個來面試，不然就是報到三天直接消失🫠\n\n好奇大家最近徵人都還順利嗎？你們店裡都怎麼留住好夥伴的？',
    defaultFollowup: '',
  },
  {
    key: 'LABOR_LAW_SAVE_GUIDE',
    label: '📋 餐飲防勞檢乾貨（專攻收藏漲粉）',
    noPitch: true,
    prompt:
      '寫一篇【高價值收藏乾貨文，完全不硬推銷產品】：分享台灣餐飲店最容易被勞檢開罰 2 萬起跳的 3 個排班或算薪盲點（例如：國定假日剛好撞到員工休息日忘記補假、跨夜班間隔未滿 11 小時、工讀生國定假日出勤沒算雙倍薪）。結尾提醒老闆先收藏，並問大家有沒有踩過類似的坑。',
    fallback:
      '剛開餐飲店最容易不小心被勞檢罰 2 萬起跳的 3 個地雷，建議有開店的老闆先收藏起來：\n\n第一個是「國定假日剛好撞到員工排休」，很多人以為放掉就算了，其實依規定要另外補假一天。\n\n第二個是「晚班接隔天早班」，如果中間休息沒滿 11 小時，被抽查到就是直接開罰。\n\n第三個是「工讀生國定假日上班」，不管只上幾小時，當天時薪都要算雙倍。\n\n以前自己開店也差點踩過第一個坑，大家還有遇過哪些很細節的勞檢規定嗎？',
    defaultFollowup:
      '如果想快速檢查自己店裡的班表有沒有踩到這幾個地雷，我有做一個免費的餐飲防勞檢健檢小工具放在主頁連結裡，需要的老闆歡迎自取！',
  },
  {
    key: 'COMMENT_PLUS_ONE_TRIAL',
    label: '🎁 留言「+1」領 30 天試用（衝互動抓名單）',
    noPitch: false,
    prompt:
      '用【自己開過餐廳的老闆】第一人稱寫一篇真實互動文：以前月底對紙本卡鐘、算 1.34/1.67 加班費、排班怕違勞基法搞到半夜，受不了乾脆自己做了一套給台灣餐飲用的「LINE 打卡＋防勞檢排班＋自動算薪」工具。現在開放 30 天免費試用（免綁卡），結尾引導「有開店的老闆想玩看看的底下留『+1』，我直接回覆你介紹」，絕對不要在文裡貼網址！',
    fallback:
      '以前自己開餐廳，每個月底對紙本打卡單、算 1.34 跟 1.67 加班費、還要怕排班不小心踩到勞基法，常常對到半夜兩點還在懷疑人生😂\n\n後來真的受不了，乾脆自己做了一套專給台灣餐飲店用的工具：員工不用裝 App 直接用 LINE 打卡、請假簽核，系統幫你防勞檢排班、月底一鍵自動算薪跟匯出銀行轉帳檔。\n\n最近剛開放 30 天免費試用（免綁卡），有開店的老闆或店長想玩看看的，底下留「+1」我直接回覆你！',
    defaultFollowup:
      '補個細節：小店如果不需要排班、只要 LINE 打卡＋自動算薪的基本方案一個月才 $690，需要智慧排班防勞檢的進階方案 $1,290，兩個都提供 30 天免費試用免綁卡，直接點主頁連結就有 3 分鐘介紹喔！',
  },
  {
    key: 'FOUNDER_STORY_REAL',
    label: '🛠️ 餐飲老闆自建工具幕後故事（建立信任）',
    noPitch: false,
    prompt:
      '寫一篇「Build in Public」真實幕後故事：以開過餐廳的創辦人角度，分享一個具體又真實的餐飲管理小故事（例如外籍夥伴看不懂中文班表、員工忘記打下班卡怎麼用 LINE 補卡解決、或是剛開幕小店其實不用排班只需要打卡算薪），語氣像跟同行朋友聊天，結尾用一個提問引導老闆留言交流，不要貼網址。',
    fallback:
      '以前在店裡請過幾位很認真的外籍夥伴，但每次排好中文班表貼群組，他們都要截圖再拿去翻譯，有時候翻錯字還會看錯早晚班。\n\n後來做這套系統時，我就堅持員工端一定要直接做在 LINE 裡面，而且一打開自動切換中、英、日文介面，請假補卡都直接用自己看得懂的語言按。\n\n好奇大家店裡現在都怎麼發班表跟記出勤？還在用 LINE 群組貼圖跟紙本卡鐘嗎？',
    defaultFollowup:
      '如果有老闆也有聘外籍夥伴、想看看中英日文 LINE 打卡班表長怎樣，直接點我主頁連結看 3 分鐘介紹（也可以免綁卡試用 30 天）！',
  },
];

async function generateOriginalThreadsPost({ topic = '', agentConfig = null }) {
  const cfg = agentConfig || DEFAULT_AGENT_CONFIGS.marketing;
  const persona = cfg.persona_config || {};
  const includeUrlInText = Boolean(persona.include_url_in_text);
  const bannedPhrases = persona.banned_ai_phrases || DEFAULT_BANNED_AI_PHRASES;
  const matchedPreset = ORIGINAL_POST_TOPICS.find((t) => t.label === topic || t.key === topic);
  const picked = matchedPreset
    ? matchedPreset
    : topic
    ? {
        key: 'CUSTOM',
        label: topic,
        noPitch: false,
        prompt: `以開過餐廳的台灣創辦人角度，針對主題「${topic}」寫一篇高互動 Threads 貼文。要像真人餐飲老闆聊天，結尾加上一個讓同行想留言的提問或「留 +1」互動鉤子，不要貼任何外部網址。`,
        fallback: ORIGINAL_POST_TOPICS[0].fallback,
        defaultFollowup:
          '補充一下：我們主頁連結裡有放免費餐飲加班費試算器跟 3 分鐘系統介紹，有需要的老闆歡迎直接點進去看看！',
      }
    : ORIGINAL_POST_TOPICS[Math.floor(Math.random() * ORIGINAL_POST_TOPICS.length)];

  const goodExamples = (cfg.training_examples || []).filter((e) => e.type === 'GOOD').slice(-4);
  const examplesHint = goodExamples.length
    ? `\n\n【請參考老闆核准過的台灣口吻範例】\n${goodExamples.map((e, i) => `範例 ${i + 1}：${e.reply_text}`).join('\n')}`
    : '';

  const systemInstruction = `你是「班匠 ShiftCraft AI」（@shiftcrafttw）的創辦人，你自己本來就在台灣開過餐廳，深刻懂餐飲老闆每天的痛。
你現在要在 Threads 寫一篇【高自然流量、高留言數、讓台灣餐飲老闆願意互動或追蹤】的爆款貼文（1樓主文 ＋ 2樓自動補充留言）。

Threads 演算法爆款鐵則（務必遵守）：
1. 道地台灣口語繁體中文，第一人稱像真人老闆在滑脆聊天，真誠接地氣，絕不寫成廣告型錄。
2. 絕對禁用 AI 味詞彙：${bannedPhrases.join('、')}。
3. 禁止使用「1. 2. 3.」呆板條列或塞滿 emoji（最多 0～1 個表情符號），用自然空行分段讓手機 3 秒掃完。
4. 1樓主文字數 110～220 字；2樓補充留言 40～95 字（若為純提問衝流量文，2樓可留空字串）。
5. 【演算法防限流鐵則】1樓跟2樓都絕對不要放任何網址（不要寫 http 或 shiftcraftai.com），改引導點「主頁連結」或「底下留 +1」！
6. ${
    picked.noPitch
      ? '【1樓為純流量／乾貨漲粉文】1樓全程不要提到「班匠」或任何價格方案，專心提供價值並用結尾提問引爆餐飲老闆留言討論！'
      : '若提到工具，自然帶過即可（基本方案 $690/店/月、進階方案 $1,290/店/月，皆有 30 天免綁卡試用，另有免費加班費＆防勞檢計算機），結尾用「底下留 +1」或「點主頁連結看介紹」收尾。'
  }${examplesHint}`;

  const userPrompt = `${picked.prompt}

請嚴格回傳純 JSON 物件（不要加 markdown 標記或額外文字）：
{
  "post_text": "1樓主文內容（純文字，可用換行分段）",
  "followup_reply": "2樓自動接話自回覆（用來自然補充免費試算器或主頁連結；若是純討論提問文不想打擾討論可留空字串）"
}`;

  let postText = '';
  let followupReply = picked.defaultFollowup || '';
  let usedGemini = false;
  if (process.env.GEMINI_API_KEY) {
    try {
      const raw = await callGemini(userPrompt, systemInstruction, { temperature: 0.85 });
      if (raw) {
        const cleaned = raw.replace(/```json|```/gi, '').trim();
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed?.post_text) {
            postText = String(parsed.post_text).trim();
            followupReply = typeof parsed.followup_reply === 'string' ? parsed.followup_reply.trim() : followupReply;
            usedGemini = true;
          }
        } else {
          postText = cleaned.replace(/^["「]|["」]$/g, '').trim();
          usedGemini = true;
        }
      }
    } catch (err) {
      console.warn('[Original Threads Post] Gemini fallback:', err.message);
    }
  }
  if (!postText) {
    postText = picked.fallback;
    followupReply = picked.defaultFollowup || '';
  }
  if (!includeUrlInText) {
    postText = postText.replace(/https?:\/\/\S+|(?:www\.)?shiftcraftai\.com\S*/gi, '主頁連結').trim();
    followupReply = followupReply.replace(/https?:\/\/\S+|(?:www\.)?shiftcraftai\.com\S*/gi, '主頁連結').trim();
  }
  const smell = evaluateAiSmell(postText, bannedPhrases);
  return {
    topic_key: picked.key,
    topic_label: picked.label,
    post_text: postText,
    followup_reply: followupReply,
    used_gemini: usedGemini,
    human_likeness_score: smell.human_likeness_score,
    ai_smell_warnings: smell.ai_smell_warnings,
  };
}

async function fetchOwnThreadsRecentComments({ agentConfig = null, existingExternalIds = new Set(), limit = 15 }) {
  const auth = resolveThreadsAuth(agentConfig);
  if (!auth.connected || !auth.access_token) {
    throw Object.assign(new Error('尚未綁定 @shiftcrafttw Threads 帳號，請先完成連線！'), { status: 400 });
  }
  const userId = auth.user_id || 'me';
  const ownHandle = String(auth.username || '').toLowerCase();

  // 1. Fetch @shiftcrafttw's own recent published posts
  const postsUrl = `https://graph.threads.net/v1.0/${encodeURIComponent(
    userId
  )}/threads?fields=id,text,permalink,timestamp&limit=10&access_token=${encodeURIComponent(auth.access_token)}`;
  const postsResp = await fetch(postsUrl, { signal: AbortSignal.timeout(8000) });
  if (!postsResp.ok) {
    const errText = await postsResp.text().catch(() => '');
    throw Object.assign(new Error(`讀取自家 Threads 貼文失敗 (${postsResp.status})：${errText.slice(0, 200)}`), {
      status: 502,
    });
  }
  const postsData = await postsResp.json();
  const ownPosts = Array.isArray(postsData?.data) ? postsData.data : [];

  const newComments = [];
  for (const p of ownPosts) {
    if (newComments.length >= limit) break;
    if (!p?.id) continue;
    try {
      const repUrl = `https://graph.threads.net/v1.0/${encodeURIComponent(
        p.id
      )}/replies?fields=id,text,username,timestamp,permalink&access_token=${encodeURIComponent(auth.access_token)}`;
      const repResp = await fetch(repUrl, { signal: AbortSignal.timeout(7000) });
      if (!repResp.ok) continue;
      const repData = await repResp.json();
      const replies = Array.isArray(repData?.data) ? repData.data : [];
      for (const r of replies) {
        if (!r?.id || !r?.text) continue;
        const commenter = String(r.username || '').toLowerCase();
        // Skip our own replies
        if (ownHandle && commenter === ownHandle) continue;
        if (existingExternalIds.has(String(r.id))) continue;
        newComments.push({
          external_post_id: String(r.id), // Real Meta numeric ID -> 100% supports official API auto-reply!
          parent_post_id: String(p.id),
          parent_post_text: String(p.text || '').slice(0, 160),
          author_handle: r.username ? `@${r.username}` : '@threads_user',
          author_name: r.username || 'Threads 餐飲訪客',
          post_url: r.permalink || p.permalink || 'https://www.threads.com/',
          post_text: String(r.text || '').trim(),
          timestamp: r.timestamp || '',
        });
      }
    } catch (err) {
      console.warn('[Own Threads Replies] fetch error for post', p.id, err.message);
    }
  }

  return {
    own_posts_checked: ownPosts.length,
    comments: newComments.slice(0, limit),
  };
}

async function generateReplyToOwnPostComment({ parentPostText, commentText, commenterHandle, agentConfig = null }) {
  const cfg = agentConfig || DEFAULT_AGENT_CONFIGS.marketing;
  const persona = cfg.persona_config || {};
  const includeUrlInText = Boolean(persona.include_url_in_text);
  const bannedPhrases = persona.banned_ai_phrases || DEFAULT_BANNED_AI_PHRASES;
  const isPlusOne = /^\s*(?:\+\s*1|＋\s*1|1|想要|求連結|有興趣|想試用|請問|求)\s*[！!？?~～]*$/i.test(
    String(commentText || '').trim()
  );

  const systemInstruction = `你是「班匠 ShiftCraft AI」(@shiftcrafttw) 的創辦人（開過餐廳的老闆），現在有餐飲老闆或網友在你自己的 Threads 貼文底下留言，請用最親切、道地、真誠的台灣口語繁體中文回覆對方。
規則：
1. 直接回答對方的疑問或回應他的共鳴，字數 35～110 字，不用罐頭客服語氣（禁用：${bannedPhrases.join('、')}）。
2. 若對方是留「+1 / 想要 / 求連結」：熱情回應並告訴他「直接點我主頁簡介的連結進去就能用免費加班費試算器＆看 3 分鐘介紹（有 30 天免費試用免綁卡）」，順便問他目前店裡大概幾位夥伴、需不需要排班功能。
3. 產品資訊（視需要引用）：基本方案 $690/店/月（15人內，LINE 打卡＋自動算薪）、進階方案 $1,290/店/月（30人內，含智慧排班防勞檢＋LINE 全簽核），基本與進階皆提供 30 天免費試用（免綁卡）；還有完全免費的餐飲加班費＆排班防勞檢試算器。
4. ${
    includeUrlInText
      ? '結尾自然附上介紹頁「shiftcraftai.com/intro」或免費計算機「shiftcraftai.com/calc」。'
      : '不要直接貼網址（避免觸發 Threads 新號風控），一律親切引導對方「直接點我主頁連結」即可！'
  }`;

  const userPrompt = `我原本發的貼文：「${parentPostText || '班匠排班算薪分享'}」
對方 (${commenterHandle || '網友'}) 的留言：「${commentText}」${isPlusOne ? '\n（提示：對方正在留 +1 索取免費計算機或 30 天試用！）' : ''}

請直接輸出回覆文字本身，不要加引號或前綴。`;

  let draft = '';
  let usedGemini = false;
  if (process.env.GEMINI_API_KEY) {
    try {
      const raw = await callGemini(userPrompt, systemInstruction, { temperature: 0.72 });
      if (raw) {
        draft = raw.trim().replace(/^["「]|["」]$/g, '').trim();
        usedGemini = true;
      }
    } catch (err) {
      console.warn('[Own Comment Reply] Gemini fallback:', err.message);
    }
  }
  if (!draft) {
    draft = isPlusOne
      ? `感謝老闆留言！免費的餐飲加班費＆防勞檢計算機跟 3 分鐘介紹都在我們主頁簡介的連結裡，直接點進去就能免登入馬上用，系統也有 30 天免綁卡試用！好奇你們店裡目前大概幾位夥伴呢？`
      : `感謝留言！基本方案 $690/店/月（LINE 打卡＋自動算薪）、進階方案 $1,290/店/月（含智慧排班防勞檢），兩個都有 30 天免費試用免綁卡，點我們主頁連結就能先看介紹，有問題隨時問我！`;
  }
  if (!includeUrlInText) {
    draft = draft.replace(/https?:\/\/\S+|(?:www\.)?shiftcraftai\.com\S*/gi, '主頁連結').trim();
  }
  const smell = evaluateAiSmell(draft, bannedPhrases);
  return {
    draft_reply: draft,
    used_gemini: usedGemini,
    human_likeness_score: smell.human_likeness_score,
    ai_smell_warnings: smell.ai_smell_warnings,
  };
}

module.exports = {
  DEFAULT_AGENT_CONFIGS,
  DEFAULT_BANNED_AI_PHRASES,
  REPLY_STYLE_LABELS,
  ORIGINAL_POST_TOPICS,
  analyzeThreadsPostPainPoint,
  evaluateAiSmell,
  generateTaiwaneseThreadsReply,
  generateOriginalThreadsPost,
  fetchOwnThreadsRecentComments,
  generateReplyToOwnPostComment,
  resolveThreadsAuth,
  verifyThreadsToken,
  exchangeThreadsShortToLongToken,
  exchangeThreadsCodeForLongLivedToken,
  refreshThreadsLongLivedToken,
  patrolThreads,
  publishThreadsReply,
  publishThreadsNewPost,
  analyzeEngineeringTask,
  createGitHubIssueForTask,
  getIntegrationsStatus,
  createInitialAgentSeedData,
};
