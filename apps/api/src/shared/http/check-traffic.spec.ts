/** P42-52 — tanda uji berlaku hanya untuk permintaan yang membawanya. */
import { describe, expect, it } from 'vitest';
import { CheckTrafficMiddleware, isCheckTraffic } from './check-traffic.js';

const during = async (headers: Record<string, string>) => {
  let seen: boolean | null = null;
  await new Promise<void>((resolve) => {
    new CheckTrafficMiddleware().use({ headers } as never, {} as never, () => {
      // Pencatatnya berjalan sesudah beberapa langkah async, bukan langsung di middleware.
      setTimeout(() => {
        seen = isCheckTraffic();
        resolve();
      }, 1);
    });
  });
  return seen;
};

describe('CheckTrafficMiddleware', () => {
  it('membaca tanda, dan hanya nilai yang disepakati', async () => {
    const [marked, plain, odd] = await Promise.all([
      during({ 'x-snouty-check': '1' }),
      during({}),
      during({ 'x-snouty-check': 'ya' }),
    ]);
    expect([marked, plain, odd]).toEqual([true, false, false]);
    expect(isCheckTraffic()).toBe(false);
  });
});
