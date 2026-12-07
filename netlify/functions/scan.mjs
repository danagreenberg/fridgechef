// POST /api/scan — detect grocery items from an uploaded fridge photo (FridgeScannerAgent).
// The photo goes to the vision model through the AIProviderAdapter (Netlify AI Gateway on Netlify,
// or a local Ollama server) and is discarded right after — never stored or logged (PRD iron rule 4).
// Every reply is validated with Zod and retried once; without a configured provider → demo data.
import { createScanHandler } from './lib/scan-api.mjs';
import { createAIAdapter } from './lib/ai/adapter.mjs';
import { fridgeScanner } from './lib/ai/agents.mjs';

let handler;
export default async (req) => {
  if (!handler) {
    const ai = await createAIAdapter();
    handler = createScanHandler(ai ? fridgeScanner(ai) : null);
  }
  return handler(req);
};
export const config = {
  path: '/api/scan',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
