# FridgeChef — client-only demo

Lean demo of the FridgeChef flow (fridge scan → shopping list → agent fills the cart).
Logic runs in the browser with demo data; the backend is being added step by step
as Netlify Functions:

- `/api/health` — status
- `/api/auth/*` — POST `/register`, `/login`, `/logout`, and GET `/me` (scrypt-hashed passwords + Postgres sessions linked to `household_id`).
- `/api/list` — GET/PUT the household's shopping list, stored in Netlify Database (Postgres).
- `/api/baseline` — GET/PUT the full-fridge baseline inventory and the preferred store.
- `/api/orders` — POST a finished shopping round; GET returns the habit history learned from them.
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
