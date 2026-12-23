import { describe, expect, it } from 'vitest';

describe('planOf — luas per lantai (laporan SNTY-2026-12-0003)', () => {
  it('luas satu lantai tidak dibagi jumlah lantai; luas bangunan total tetap dibagi', async () => {
    const { planOf } = await import('./solution-input.js');
    expect(planOf({ floorAreaM2: 200 }, 3).planLengthM).toBe(14.1);
    expect(planOf({ areaM2: 600 }, 3).planLengthM).toBe(14.1);
  });
});
