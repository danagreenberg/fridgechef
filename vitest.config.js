import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['site/logic.js', 'netlify/functions/lib/*-api.mjs', 'netlify/functions/lib/ai/*.mjs', 'extension/lib/*.js', 'netlify/functions/health.mjs'],
      reporter: ['text', 'html', 'json-summary'],
      // PRD target for business logic: 85%+ statements & branches
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 }
    }
  }
});
