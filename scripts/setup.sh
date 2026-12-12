
#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")/.."

if [[ -f package-lock.json ]] && node -e 'const p = require("./package.json"); process.exit(p.dependencies?.next && p.devDependencies?.vitest && p.devDependencies?.["eslint-config-next"] ? 0 : 1)'; then
  npm ci
else
  npm install --save-exact \
    next@16.5.1 \
    react@latest \
    react-dom@latest \
    lucide-react@latest \
    zod@latest

  npm install --save-dev --save-exact \
    typescript@6.0.3 \
    @types/node@22 \
    @types/react@latest \
    @types/react-dom@latest \
    tailwindcss@latest \
    @tailwindcss/postcss@latest \
    postcss@latest \
    eslint@9 \
    eslint-config-next@16.5.1 \
    prettier@latest \
    vitest@latest \
    tsx@latest
fi

printf '\nReady. Run npm run check, then npm run dev.\n'
