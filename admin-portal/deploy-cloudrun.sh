#!/usr/bin/env bash
set -euo pipefail

# ShiftCraft AI 管理系統 — 一鍵部署至 Google Cloud Run
# 使用前請先安裝 gcloud CLI 並登入：gcloud auth login
# 使用範例：
#   PROJECT_ID=your-gcp-project ADMIN_PASSWORD=your-strong-pw AGENT_API_KEY=your-key ./deploy-cloudrun.sh

PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-asia-east1}" # 台灣彰濱機房，連線最順暢
SERVICE_NAME="${SERVICE_NAME:-shiftcraft-admin-portal}"

if [[ -z "$PROJECT_ID" ]]; then
  echo "請先指定 Google Cloud 專案 ID，例如："
  echo "  PROJECT_ID=my-gcp-project ./deploy-cloudrun.sh"
  exit 1
fi

ENV_VARS="NODE_ENV=production"
[[ -n "${ADMIN_PASSWORD:-}" ]] && ENV_VARS="${ENV_VARS},ADMIN_PASSWORD=${ADMIN_PASSWORD}"
[[ -n "${AGENT_API_KEY:-}" ]] && ENV_VARS="${ENV_VARS},AGENT_API_KEY=${AGENT_API_KEY}"
[[ -n "${SESSION_SECRET:-}" ]] && ENV_VARS="${ENV_VARS},SESSION_SECRET=${SESSION_SECRET}"
[[ -n "${SUPABASE_URL:-}" ]] && ENV_VARS="${ENV_VARS},SUPABASE_URL=${SUPABASE_URL}"
[[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]] && ENV_VARS="${ENV_VARS},SUPABASE_SERVICE_ROLE_KEY=${SUPABASE_SERVICE_ROLE_KEY}"
[[ -n "${EMAIL_PROVIDER:-}" ]] && ENV_VARS="${ENV_VARS},EMAIL_PROVIDER=${EMAIL_PROVIDER}"
[[ -n "${RESEND_API_KEY:-}" ]] && ENV_VARS="${ENV_VARS},RESEND_API_KEY=${RESEND_API_KEY}"
[[ -n "${GEMINI_API_KEY:-}" ]] && ENV_VARS="${ENV_VARS},GEMINI_API_KEY=${GEMINI_API_KEY}"
[[ -n "${THREADS_ACCESS_TOKEN:-}" ]] && ENV_VARS="${ENV_VARS},THREADS_ACCESS_TOKEN=${THREADS_ACCESS_TOKEN}"
[[ -n "${THREADS_USER_ID:-}" ]] && ENV_VARS="${ENV_VARS},THREADS_USER_ID=${THREADS_USER_ID}"
[[ -n "${GITHUB_TOKEN:-}" ]] && ENV_VARS="${ENV_VARS},GITHUB_TOKEN=${GITHUB_TOKEN}"
[[ -n "${GITHUB_REPO:-}" ]] && ENV_VARS="${ENV_VARS},GITHUB_REPO=${GITHUB_REPO}"

echo "正在部署 ${SERVICE_NAME} 至 Google Cloud Run (${PROJECT_ID} / ${REGION})..."

gcloud run deploy "${SERVICE_NAME}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --source . \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 2 \
  --memory 512Mi \
  --set-env-vars "${ENV_VARS}"

echo "部署完成！"
