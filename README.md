# FridgeChef — client-only demo

Lean demo of the FridgeChef flow (fridge scan → shopping list → agent fills the cart).
Logic runs in the browser with demo data; the backend is being added step by step
as Netlify Functions:

- `/api/health` — status
- `/api/auth/*` — POST `/register`, `/login`, `/logout`, `/invite`, `/join`, and GET `/me`, `/members` (scrypt-hashed passwords, Postgres sessions, and 7-day household invite codes).
- `/api/list` — GET/PUT the household's shopping list, stored in Netlify Database (Postgres; enforces Bearer session token for registered households).
- `/api/baseline` — GET/PUT the full-fridge baseline inventory and the preferred store (enforces Bearer session token for registered households).
- `/api/orders` — POST a finished shopping round; GET returns the habit history learned from them (enforces Bearer session token for registered households).
- `/api/scan` — POST a fridge photo for in-memory AI Vision detection (uses `GEMINI_API_KEY` env var if set; falls back to demo detection otherwise — photos are never stored).
- `/api/recipes` — GET the recipe catalog.
- `/api/cart` — POST a shopping list to score store prices, promos, and substitutions server-side.

Only data is stored — fridge photos are never saved (PRD iron rule 4).
  Schema: `netlify/database/migrations/` (applied automatically on deploy).

- `site/` — the app (static: `index.html`, `app.js`, `logic.js`, `styles.css`)
- `netlify/functions/` — serverless API (`/api/*`), the only path to the backend
- `tests/` — Vitest unit tests

```bash
npm install
npm test          # run tests
npm run coverage  # tests + coverage report (threshold 85%)
```

## Deploy
Connected to Netlify: push / merge to `main` → production. Pull request → Deploy Preview link.
Netlify runs `npm test` before publishing, so a failing test blocks the deploy.

## AI (stage 4)
All model calls go through `netlify/functions/lib/ai/adapter.mjs` (AIProviderAdapter):

| env var | default | |
|---|---|---|
| `AI_PROVIDER` | `gemini` | `gemini` · `anthropic` · `ollama` |
| `AI_VISION_MODEL` / `AI_TEXT_MODEL` | per provider | optional overrides |
| `OLLAMA_BASE_URL` | — | local Ollama, e.g. `http://localhost:11434` |

On Netlify, credentials come from **Netlify AI Gateway** (billed in Netlify credits) — no API keys in the repo.
Agents (`lib/ai/agents.mjs`): fridge scanner (photo → items, Zod-validated, 1 retry) and product matcher
(maps unknown list items to real catalog products; shown to the shopper as a substitution to approve).
Without a provider the endpoints return demo data.

## Chrome extension (stage 6)
`extension/` — fills the Shufersal Online cart from the shopper's own browser (servers are geo-blocked, see
`spikes/shufersal/`). `/api/match` is the AI agent that picks the right product from real search results.
Install and usage: [`extension/README.md`](extension/README.md).
