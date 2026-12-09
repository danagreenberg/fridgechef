import { describe, it, expect } from 'vitest';

// parsePromo lives in the spike script; importing it does not launch a browser (no CLI args).
vi.mock('playwright', () => ({ chromium: {} }));
import { vi } from 'vitest';
const { parsePromo } = await import('../spikes/shufersal/search.mjs');

describe('spike: Shufersal promo text', () => {
  it('reads "N יח\' ב- X ₪" promos', () => {
    expect(parsePromo("מבצע 2 יח' ב- 22 ₪כמותמגבות נייר")).toEqual({ qty: 2, price: 22 });
    expect(parsePromo('מבצע 5 יח׳ ב-20 ₪')).toEqual({ qty: 5, price: 20 });
  });
  it('ignores "מבצע" labels without a real N-for-X deal', () => {
    expect(parsePromo('מבצע חלב 3% בבקבוק 1 ליטר')).toBeNull();
    expect(parsePromo('מבצע ב- 20.90 ₪')).toBeNull();
  });
});
