// POST /api/cart — scores a household's shopping list against the store's
// catalog and promos, returning best-value deals and total savings.
import { createCartHandler } from './lib/catalog-api.mjs';

export default createCartHandler();
export const config = { path: '/api/cart' };
