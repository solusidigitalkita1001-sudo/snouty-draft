import { describe, expect, it } from 'vitest';
import { understood } from '../../understanding/testing/understood.js';
import { EXAMPLES_ONLY_AI } from './examples-only-ai.js';
import { IntentRouter } from './intent-router.js';

describe('percakapan tanpa model generatif (P42-25)', () => {
  const router = new IntentRouter(EXAMPLES_ONLY_AI, 15_000);

  it('pesan yang ragu diputuskan peringkat contoh, bukan menunggu model', async () => {
    const u = understood('kalau yang ini gimana?', {
      intentRanking: [{ label: 'product_spec', score: 0.6, example: 'ukurannya apa aja?' }],
    });
    expect((await router.route(u, false, [], undefined)).intent).toBe('PRODUCT_LOOKUP');
  });

  it('pesan yang tidak terbaca tidak mengaku kehabisan waktu', async () => {
    const d = await router.route(understood('blabla'), false, [], undefined);
    expect(d.intent).toBe('CLARIFICATION_NEEDED');
    expect(d.modelUnavailable).toBeUndefined();
  });
});
