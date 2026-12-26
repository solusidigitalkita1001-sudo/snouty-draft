import { describe, expect, it } from 'vitest';
import type { PublicRequest } from '../../../shared/http/actor.js';
import { RecommendationController } from './recommendation.controller.js';

const CONVERSATION = '01JBC0NV0000000000000000AB';
const REQUEST = { guestSessionId: 'g' } as unknown as PublicRequest;

/** Kebutuhan `counted` dihitung, lalu `now` kebutuhan percakapannya sekarang. */
function controller(counted: object, now: object, owned = true): RecommendationController {
  return new RecommendationController(
    {
      find: () => (owned ? Promise.resolve({}) : Promise.reject(new Error('bukan milik Anda'))),
    } as never,
    {
      current: () => Promise.resolve({ id: 'snap-2', state: now }),
      byId: () => Promise.resolve({ id: 'snap-1', state: counted }),
    } as never,
    {} as never,
    {
      findLatestForConversation: () => Promise.resolve({ id: 'rec-1', snapshotId: 'snap-1' }),
      findTraces: () => Promise.resolve([]),
    } as never,
  );
}

describe('hasil hitungan percakapan yang dibuka lagi (P42-39)', () => {
  const latest = (c: RecommendationController) => c.latest({ id: CONVERSATION }, REQUEST);

  it('kembali selama kebutuhannya sama, apa pun subjek dan urutan kuncinya', async () => {
    const result = await latest(
      controller(
        { floors: 2, bathrooms: 3, version: 1 },
        { bathrooms: 3, floors: 2, version: 2, subject: 'fitting' },
      ),
    );
    expect(result.recommendation).toMatchObject({ id: 'rec-1', outdated: false });
  });

  it('tidak kembali bila kebutuhannya sudah berubah', async () => {
    const result = await latest(controller({ floors: 2 }, { floors: 3 }));
    expect(result.recommendation).toBeNull();
  });

  it('percakapan orang lain ditolak', async () => {
    await expect(latest(controller({}, {}, false))).rejects.toThrow('bukan milik Anda');
  });
});
