// POST /api/scan — detect grocery items from an uploaded fridge photo.
// PRD Iron Rule 4: photos are forwarded in memory to Gemini Vision (if GEMINI_API_KEY
// is configured) and immediately discarded — never stored in Postgres or on disk.
import { createScanHandler } from './lib/scan-api.mjs';

const GEMINI_MODEL = 'gemini-2.5-flash';

async function geminiVisionProvider({ mode, imageBase64, mimeType, baselineNames }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const hint = baselineNames.length
    ? `Prefer matching these household item names when applicable: ${baselineNames.join(', ')}.`
    : '';
  const prompt = [
    `Analyze this ${mode === 'baseline' ? 'full' : 'current'} refrigerator photo.`,
    'Return ONLY valid JSON: {"confidence": 0.0-1.0, "items": [{"name": "Hebrew product name", "cat": "Hebrew category", "qty": integer}]}.',
    'If the photo is too dark, blurry, or not a fridge, set confidence below 0.5 and return an empty items array.',
    hint
  ].filter(Boolean).join(' ');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: imageBase64 } }
        ]
      }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
    })
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  return JSON.parse(text);
}

const provider = process.env.GEMINI_API_KEY ? geminiVisionProvider : null;

export default createScanHandler(provider);
export const config = { path: '/api/scan' };
