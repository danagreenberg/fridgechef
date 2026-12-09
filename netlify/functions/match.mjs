import { createMatchHandler } from './lib/match-api.mjs';
import { createAIAdapter } from './lib/ai/adapter.mjs';
import { storePicker } from './lib/ai/agents.mjs';

let handler;
export default async (req) => {
  if (!handler) {
    const ai = await createAIAdapter();
    handler = createMatchHandler(ai ? storePicker(ai) : null);
  }
  return handler(req);
};
export const config = {
  path: '/api/match',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
