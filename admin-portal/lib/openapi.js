function buildOpenApiSpec(baseUrl) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'ShiftCraft AI Admin & Customer Operations API',
      version: '1.0.0',
      description:
        '標準化 REST API，供 AI Agent（Claude / GPT / n8n / Dify / MCP）執行客戶帳號管理、開通與升級訂閱（自動寄出歡迎信與使用說明信）、收發客服信與查詢稽核日誌。請在 Header 帶入 X-API-Key 與選填的 X-Agent-Name。',
    },
    servers: [{ url: baseUrl || 'http://localhost:8080' }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/api/v1/accounts': {
        get: {
          operationId: 'listAccounts',
          summary: '查詢客戶帳號清單',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' }, description: '搜尋 Email、品牌名稱或備註' },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['TRIAL', 'ACTIVE', 'SUSPENDED'] } },
            { name: 'plan', in: 'query', schema: { type: 'string', enum: ['STARTER', 'PRO', 'ENTERPRISE'] } },
          ],
          responses: { '200': { description: '客戶帳號列表' } },
        },
        post: {
          operationId: 'createAccount',
          summary: '新增客戶帳號（若直接設為 ACTIVE 可自動寄出歡迎信與使用說明信）',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'company_name'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    company_name: { type: 'string' },
                    password: { type: 'string', description: '選填：初始密碼（有 Service Role Key 時會同步建立 Supabase Auth 帳號）' },
                    plan_code: { type: 'string', enum: ['STARTER', 'PRO', 'ENTERPRISE'], default: 'PRO' },
                    sub_status: { type: 'string', enum: ['TRIAL', 'ACTIVE'], default: 'TRIAL' },
                    billing_cycle: { type: 'string', enum: ['MONTHLY', 'YEARLY'], default: 'MONTHLY' },
                    max_stores: { type: 'integer', default: 1 },
                    amount_twd: { type: 'integer', default: 0 },
                    payment_ref: { type: 'string' },
                    note: { type: 'string' },
                    send_auto_emails: { type: 'boolean', default: true },
                  },
                },
              },
            },
          },
          responses: { '201': { description: '已建立客戶帳號' } },
        },
      },
      '/api/v1/accounts/{email}': {
        get: {
          operationId: 'getAccount',
          summary: '取得單一客戶帳號詳情與訂閱紀錄',
          parameters: [{ name: 'email', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: '客戶詳情' } },
        },
        patch: {
          operationId: 'updateAccount',
          summary: '更新客戶帳號資料（如停權、調整門市上限、備註）',
          parameters: [{ name: 'email', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { type: 'object' } } },
          },
          responses: { '200': { description: '更新成功' } },
        },
      },
      '/api/v1/accounts/{email}/subscribe': {
        post: {
          operationId: 'recordSubscriptionOrUpgrade',
          summary: '記錄初次訂閱、續約或方案升級（初次訂閱或升級將自動寄出歡迎信與使用說明信）',
          parameters: [{ name: 'email', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['plan_code'],
                  properties: {
                    plan_code: { type: 'string', enum: ['STARTER', 'PRO', 'ENTERPRISE'] },
                    billing_cycle: { type: 'string', enum: ['MONTHLY', 'YEARLY'], default: 'MONTHLY' },
                    max_stores: { type: 'integer' },
                    amount_twd: { type: 'integer', default: 0 },
                    payment_ref: { type: 'string' },
                    paid_until: { type: 'string', format: 'date-time' },
                    note: { type: 'string' },
                    send_auto_emails: { type: 'boolean', default: true },
                  },
                },
              },
            },
          },
          responses: { '200': { description: '訂閱更新成功並回傳自動寄信結果' } },
        },
      },
      '/api/v1/subscriptions': {
        get: {
          operationId: 'listSubscriptionEvents',
          summary: '查詢所有訂閱與方案升級紀錄',
          parameters: [{ name: 'email', in: 'query', schema: { type: 'string' } }],
          responses: { '200': { description: '訂閱紀錄列表' } },
        },
      },
      '/api/v1/emails/threads': {
        get: {
          operationId: 'listSupportThreads',
          summary: '查詢客服信件對話串清單',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['OPEN', 'PENDING', 'RESOLVED'] } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: '客服信對話串' } },
        },
      },
      '/api/v1/emails/send': {
        post: {
          operationId: 'sendSupportEmail',
          summary: '寄送新客服信或回覆既有客服對話串',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['to', 'subject', 'body_text'],
                  properties: {
                    to: { type: 'string', format: 'email' },
                    subject: { type: 'string' },
                    body_text: { type: 'string' },
                    thread_id: { type: 'string', description: '若為回覆既有對話串請填入 thread_id' },
                    mark_resolved: { type: 'boolean', default: false },
                  },
                },
              },
            },
          },
          responses: { '201': { description: '信件已寄出並記錄' } },
        },
      },
      '/api/v1/agent/issues/summary': {
        get: {
          operationId: 'getIssueTrackerSummary',
          summary: '取得問題追蹤 AI Agent 統整（整合 Email 與客戶端 AI 客服所有問題、高頻分類與待追蹤清單）',
          responses: { '200': { description: '問題追蹤統計與熱點分析' } },
        },
      },
      '/api/v1/agent/improvement-report': {
        post: {
          operationId: 'generateImprovementReport',
          summary: '觸發問題追蹤 AI Agent 生成《系統問題改善報告》（Markdown + 結構化優先級建議）',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    period_label: { type: 'string', default: '全部期間' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: '已生成並歸檔系統問題改善報告' } },
        },
      },
      '/api/v1/audit-logs': {
        get: {
          operationId: 'listAuditLogs',
          summary: '查詢管理員與 AI Agent 操作稽核日誌',
          responses: { '200': { description: '稽核日誌列表' } },
        },
      },
    },
  };
}

module.exports = { buildOpenApiSpec };
