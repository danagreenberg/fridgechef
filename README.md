# FridgeChef — client-only demo

Lean demo of the FridgeChef flow (fridge scan → shopping list → agent fills the cart).
No server, no AI, no DB — all logic runs in the browser with demo data.

- `site/` — the app (static: `index.html`, `app.js`, `logic.js`, `styles.css`)
- `tests/` — Vitest unit tests for `site/logic.js`

```bash
npm install
npm test          # run tests
npm run coverage  # tests + coverage report (threshold 85%)
```

## Deploy
Connected to Netlify: push / merge to `main` → production. Pull request → Deploy Preview link.
Netlify runs `npm test` before publishing, so a failing test blocks the deploy.
