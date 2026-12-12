#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Install only when beginning the corresponding feature. No models are downloaded by this script intentionally; dependencies may fetch runtime assets.
case "${1:-all}" in
  pdf) npm install --save-exact pdfjs-dist@latest ;;
  semantic) npm install --save-exact @huggingface/transformers@latest ;;
  deep) npm install --save-exact ai@latest @ai-sdk/gateway@latest ;;
  storage) npm install --save-exact dexie@latest ;;
  e2e) npm install --save-dev --save-exact @playwright/test@latest ;;
  all)
    npm install --save-exact pdfjs-dist@latest @huggingface/transformers@latest ai@latest @ai-sdk/gateway@latest dexie@latest
    npm install --save-dev --save-exact @playwright/test@latest ;;
  *) echo 'Usage: npm run setup:extensions -- [pdf|semantic|deep|storage|e2e|all]' >&2; exit 1 ;;
esac
