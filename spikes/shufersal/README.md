# Spike: searching a real supermarket site (Shufersal Online)

**Question (PRD ch. 11, risk 1):** can the shopping agent search a real chain's site, or will it be blocked?
**Scope:** read-only search. No login, no add-to-cart, no payment.
**Date:** 2026-12-09

## Results

| Where the agent ran | Result |
|---|---|
| Cloud server (Netlify / data center, outside Israel) | **Blocked.** Shufersal: "הגישה לאתר פתוחה ממדינות נבחרות בלבד" (geo-block). Rami Levy: HTTP 403. |
| The user's own computer (Israeli home IP, real browser) | **Works.** 6 searches in a row, no CAPTCHA, 250–475 ms each, up to 60 results per search. |

Each product tile exposes clean data attributes — `data-product-code`, `data-product-name`,
`data-product-price` — so no fragile CSS scraping is needed. Promos appear in the tile text as
"2 יח' ב- 22 ₪" (`parsePromo()` turns this into `{ qty: 2, price: 22 }`, the shape `bestDeal()` uses).

Sample (search "פסטה פנה"): `פסטה פנה` ₪5.90 — promo 5 for ₪20; `פסטה פנה ריגטה` ₪7.90 — promo 3 for ₪15.

## What we learned

1. **The cart agent cannot run on Netlify.** Data-center IPs are blocked, and Functions can't host a browser
   anyway. It must run on the shopper's side: their computer/browser (later: a browser extension or a small
   local helper the app talks to).
2. **The site's search alone is not enough.** "שמנת לבישול" returned oil and pasta sauces first;
   "קוטג׳ 5%" returned 9% first. Our AI product-matching agent (`lib/ai/agents.mjs`) is needed to choose the
   right product from the results — the design holds.
3. **Edge cases to handle:** weighted products (price per kg, e.g. yellow cheese), "מבצע" labels without a real
   N-for-X promo, duplicate tiles per product.

## Not tested yet
Login with the shopper's own account, adding to cart, other chains (Rami Levy blocks even plain requests).

## Next step
Run `search.mjs` locally for a full shopping list → feed results to the matching agent → show the shopper a
cart preview. Adding to the real cart only after the shopper signs in themselves and approves.
