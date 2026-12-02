# ShiftCraft AI 雲端客戶與訂閱管理系統 (`admin-portal`)

簡潔明瞭的雲端營運管理後台，專為 **班匠 ShiftCraft AI** 打造，支援直接串接既有 Supabase 資料庫、開通/升級訂閱自動寄送歡迎信與使用說明信、收發客服信，並提供完整 **REST API + OpenAPI 3.1 + 操作稽核日誌** 供 AI Agent 接手操作。

## 主要功能

1. **客戶帳號管理**：新增客戶帳號、搜尋/篩選（試用中 / 正式付費 / 停權）、調整門市上限與狀態。
2. **訂閱與升級紀錄 + 自動寄信**：
   - 記錄客戶初次訂閱、方案升級、續約與金流單號。
   - **初次訂閱**（`TRIAL → ACTIVE` 或直接建立正式帳號）與 **方案升級**（如 `STARTER → PRO`、`PRO → ENTERPRISE`）時，自動寄出《歡迎信》與《使用說明信》。
3. **客服信箱**：收信、回覆、撰寫新信、標記結案，右側即時顯示該客戶的品牌方案與門市上限；內建「模擬客戶來信」方便上線前測試。
4. **AI 營運團隊指揮中心（行銷 / 客服 / 工程師三位一體）**：
   - **📣 行銷 Agent（Threads 海巡專員）**：針對台灣餐飲關鍵字海巡 Threads 貼文（支援 Meta Threads API 或手動貼文／外部爬蟲匯入），自動分析排班／打卡／算薪水痛點、以去 AI 味的台灣口吻擬定留言草稿，內建「台灣真人感檢測」與「Few-Shot 範例訓練庫＋口吻測試沙盒」。
   - **🎧 客服 Agent（解答與改善報告）**：即時驅動客戶端 AI 客服機器人與 Email 擬稿，統整所有提問產出《系統問題改善報告》，遇到系統 Bug 或高優先案件可自動／一鍵轉派給工程師 Agent。
   - **🛠️ 工程師 Agent（診斷與修改系統）**：接收客服轉派與改善報告任務，自動定位 `shiftcraft-ai` 相關檔案並產出技術根因、修改步驟、驗收清單、Coding Agent 修復指令，並支援一鍵建立 GitHub Issue。
5. **AI Agent 標準化介面**：
   - 所有管理與多 Agent 任務動作皆對應 `/api/v1/*` REST API，支援 `X-API-Key` 與 `X-Agent-Name` Header。
   - 提供 `/api/v1/openapi.json`（OpenAPI 3.1 規格），可直接匯入 Claude / OpenAI / n8n / Dify / MCP 工具。
   - 完整操作稽核日誌，清楚區分管理員與各 AI Agent 的每次操作與交接紀錄。

---

## 本機快速啟動（模擬測試模式）

無須設定任何金鑰即可立即體驗完整功能（內建 4 家示範餐飲品牌與客服信）：

```bash
cd admin-portal
npm install
npm start
```

瀏覽器開啟 `http://localhost:8080`，預設密碼為 `shiftcraft2026`。

---

## 串接 ShiftCraft AI 正式 Supabase 資料庫

1. 登入您的 ShiftCraft AI Supabase 專案，打開左側 **SQL Editor → New query**。
2. 貼上 [`supabase-admin-schema.sql`](./supabase-admin-schema.sql) 並執行（不會影響既有的 `shiftcraft_accounts` 與 `shiftcraft_stores`）。
3. 複製 `.env.example` 為 `.env`，填入：
   - `SUPABASE_URL=https://cgbivmurzkvyjreoqpds.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY=你的_service_role_key`（在 Supabase Project Settings → API）

---

## 部署到 Google Cloud Run（搭配 Google AI Pro 每月 \$10 抵免額）

Google AI Pro 訂閱包含 **Google Developer Program 每月 US\$10 的 Google Cloud 抵免額**，搭配 **Google Cloud Run** 的免費額度（每月 200 萬次請求、閒置自動縮至 0），運作這個管理系統幾乎為 **\$0/月**。

### 步驟 1：領取每月 \$10 Google Cloud 抵免額
1. 使用訂閱 Google AI Pro 的主帳號登入 [Google AI Studio](https://aistudio.google.com/) 或 [Google Developer Program Benefits](https://developers.google.com/profile/help/benefits)。
2. 依照引導綁定 Google Cloud 帳單帳戶並兌換每月 US\$10 抵免額（勾選自動套用未來每月額度）。

### 步驟 2：一鍵部署至 Google Cloud Run（台灣機房 `asia-east1`）
```bash
cd admin-portal
chmod +x deploy-cloudrun.sh
PROJECT_ID=你的GCP專案ID \
ADMIN_PASSWORD=你的強密碼 \
AGENT_API_KEY=你的Agent密鑰 \
SUPABASE_URL=https://cgbivmurzkvyjreoqpds.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=你的ServiceRoleKey \
./deploy-cloudrun.sh
```

部署完成後會獲得一個專屬 HTTPS 網址（如 `https://shiftcraft-admin-portal-xxxx.a.run.app`），也可綁定自訂子網域（如 `ops.shiftcraftai.com`）。

---

## 後續啟用真實收發信（隨時切換）

### 發信（二選一）
- **Resend（推薦）**：設定 `EMAIL_PROVIDER=RESEND` 與 `RESEND_API_KEY=re_xxx`。
- **SMTP（Gmail / Google Workspace）**：設定 `EMAIL_PROVIDER=SMTP` 及 `SMTP_HOST`、`SMTP_USER`、`SMTP_PASS`。

### 收信（Inbound Webhook）
將 Resend Inbound / Cloudflare Email Routing / Mailgun 的收信轉發指向：
```
POST https://你的後台網址/api/webhooks/inbound-email
Header: X-Webhook-Secret: <你的 INBOUND_WEBHOOK_SECRET>
```
收到的客戶來信就會自動出現在後台的「客服信箱」並對應至客戶帳號。
