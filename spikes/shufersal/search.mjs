// SPIKE (PRD ch. 11, risk 1): can an agent search a real supermarket site?
// Read-only: searches Shufersal Online and prints products/prices/promos.
// It never logs in, never adds to cart, never pays. Not deployed (outside site/ and netlify/).
//
// Run on YOUR computer (Israeli IP — the site is geo-blocked from cloud servers):
//   npm i -D playwright && npx playwright install chromium
//   node spikes/shufersal/search.mjs "חלב 3%" "פסטה פנה" "נייר סופג"
import { chromium } from 'playwright';

const BASE = 'https://www.shufersal.co.il/online/he/search?text=';

/** "2 יח' ב- 22 ₪" → { qty: 2, price: 22 } (the shape logic.js / bestDeal() already uses). */
export function parsePromo(text) {
  const m = String(text).match(/(\d+)\s*יח['׳]?\s*ב[-־]?\s*([\d.]+)\s*₪/);
  return m ? { qty: Number(m[1]), price: Number(m[2]) } : null;
}

async function search(page, term, limit = 5) {
  const t0 = Date.now();
  await page.goto(BASE + encodeURIComponent(term), { waitUntil: 'domcontentloaded' });
  const blocked = await page.getByText(/מדינות נבחרות|captcha/i).count();
  if (blocked) return { term, blocked: true };
  await page.waitForSelector('[data-product-code][data-product-name]', { timeout: 15000 });
  const raw = await page.$$eval('[data-product-code][data-product-name]', (els) =>
    els.map((el) => ({
      code: el.getAttribute('data-product-code'),
      name: el.getAttribute('data-product-name'),
      price: Number(el.getAttribute('data-product-price')),
      text: el.textContent.replace(/\s+/g, ' ')
    })));
  const seen = new Set();
  const items = raw.filter((r) => !seen.has(r.code) && seen.add(r.code)).slice(0, limit)
    .map(({ text, ...r }) => ({ ...r, promo: parsePromo(text), out: /אזל|לא במלאי/.test(text) }));
  return { term, ms: Date.now() - t0, items };
}

const terms = process.argv.slice(2);
if (terms.length) {
  // Persistent profile = behaves like a returning visitor (PRD risk 1, prevention).
  const ctx = await chromium.launchPersistentContext('.spike-profile', { headless: false, locale: 'he-IL' });
  const page = ctx.pages()[0] || (await ctx.newPage());
  for (const term of terms) {
    console.log(JSON.stringify(await search(page, term), null, 1));
    await page.waitForTimeout(1500 + Math.random() * 1500); // human-like pause, rate limit
  }
  await ctx.close();
}
