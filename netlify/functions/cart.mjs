// POST /api/cart — scores a household's shopping list against the store's catalog and promos,
// returning best-value deals and total savings. Items the catalog doesn't recognise are first
// mapped to real store products by the AI matching agent (via AIProviderAdapter / Netlify AI Gateway).
import { createCartHandler } from './lib/catalog-api.mjs';
import { createAIAdapter } from './lib/ai/adapter.mjs';
import { productMatcher } from './lib/ai/agents.mjs';

let handler;
export default async (req) => {
  if (!handler) {
    const ai = await createAIAdapter();
    handler = createCartHandler(ai ? productMatcher(ai) : null);
  }
  return handler(req);
};
export const config = {
  path: '/api/cart',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
