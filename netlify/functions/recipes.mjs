// GET /api/recipes — returns the server-side recipe catalog.
import { createRecipesHandler } from './lib/catalog-api.mjs';

export default createRecipesHandler();
export const config = { path: '/api/recipes' };
