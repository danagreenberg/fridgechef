// AIProviderAdapter — one interface for every AI model the app uses (PRD ch. 09, model-agnostic).
// Swap the provider with env vars only; no app or function code changes:
//   AI_PROVIDER = gemini (default) | anthropic | ollama
//   AI_VISION_MODEL / AI_TEXT_MODEL  — optional model overrides
//   OLLAMA_BASE_URL                  — for a local Ollama server (e.g. http://localhost:11434)
// On Netlify, Gemini and Anthropic credentials are injected by Netlify AI Gateway
// (GEMINI_API_KEY + GOOGLE_GEMINI_BASE_URL, ANTHROPIC_API_KEY + ANTHROPIC_BASE_URL) — no keys in code.
// Photos are passed through in memory only and never stored or logged (PRD iron rule 4).

export const DEFAULT_MODELS = {
  gemini: { vision: 'gemini-flash-latest', text: 'gemini-flash-lite-latest' },
  anthropic: { vision: 'claude-sonnet-5-5', text: 'claude-haiku-5-5' },
  ollama: { vision: 'llava', text: 'llama3.2' }
};

/** Pull the first JSON object out of a model reply (tolerates ```json fences and stray text). */
export function parseJSON(text) {
  const s = String(text ?? '').replace(/```(?:json)?/gi, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no_json_in_reply');
  return JSON.parse(s.slice(start, end + 1));
}

function geminiProvider(client, models) {
  const run = async (model, parts) => {
    const res = await client.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json', temperature: 0.1 }
    });
    return parseJSON(res.text);
  };
  return {
    vision: ({ prompt, imageBase64, mimeType }) =>
      run(models.vision, [{ text: prompt }, { inlineData: { mimeType, data: imageBase64 } }]),
    text: ({ prompt }) => run(models.text, [{ text: prompt }])
  };
}

function anthropicProvider(client, models) {
  const run = async (model, content) => {
    const msg = await client.messages.create({
      model,
      max_tokens: 2048,
      temperature: 0.1,
      messages: [{ role: 'user', content }]
    });
    return parseJSON(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  };
  return {
    vision: ({ prompt, imageBase64, mimeType }) =>
      run(models.vision, [
        { type: 'image', source: { type: 'base64', media_type: mimeType, data: imageBase64 } },
        { type: 'text', text: prompt }
      ]),
    text: ({ prompt }) => run(models.text, [{ type: 'text', text: prompt }])
  };
}

function ollamaProvider(baseUrl, models, fetchImpl) {
  const run = async (model, message) => {
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, stream: false, format: 'json', options: { temperature: 0.1 }, messages: [message] })
    });
    if (!res.ok) throw new Error(`ollama_http_${res.status}`);
    const data = await res.json();
    return parseJSON(data.message && data.message.content);
  };
  return {
    vision: ({ prompt, imageBase64 }) => run(models.vision, { role: 'user', content: prompt, images: [imageBase64] }),
    text: ({ prompt }) => run(models.text, { role: 'user', content: prompt })
  };
}

/**
 * Build the adapter. Returns null when the chosen provider has no credentials / URL,
 * so callers fall back to demo data instead of failing.
 * deps lets tests inject fake SDK clients: { gemini, anthropic, fetch }.
 */
export async function createAIAdapter(env = process.env, deps = {}) {
  const name = (env.AI_PROVIDER || 'gemini').toLowerCase();
  const base = DEFAULT_MODELS[name];
  if (!base) throw new Error(`unknown_ai_provider:${name}`);
  const models = { vision: env.AI_VISION_MODEL || base.vision, text: env.AI_TEXT_MODEL || base.text };

  let impl = null;
  if (name === 'gemini' && (env.GEMINI_API_KEY || deps.gemini)) {
    const client = deps.gemini || new (await import('@google/genai')).GoogleGenAI({});
    impl = geminiProvider(client, models);
  } else if (name === 'anthropic' && (env.ANTHROPIC_API_KEY || deps.anthropic)) {
    const client = deps.anthropic || new (await import('@anthropic-ai/sdk')).default();
    impl = anthropicProvider(client, models);
  } else if (name === 'ollama' && env.OLLAMA_BASE_URL) {
    impl = ollamaProvider(env.OLLAMA_BASE_URL, models, deps.fetch || fetch);
  }
  return impl ? { provider: name, models, ...impl } : null;
}

/**
 * Ask the model, validate with a Zod schema, retry once on bad output (PRD: Zod + Retry).
 * call: () => Promise<object>; schema: zod schema. Throws 'ai_invalid_output' after 2 bad replies.
 */
export async function askValidated(call, schema, attempts = 2) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      const out = schema.safeParse(await call());
      if (out.success) return out.data;
      lastError = new Error('ai_invalid_output');
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}
