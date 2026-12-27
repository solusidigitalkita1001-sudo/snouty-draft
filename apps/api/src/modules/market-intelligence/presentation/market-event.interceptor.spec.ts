/** P26-07 — event pasar hanya setelah rute bertanda berhasil, dengan id percakapan yang sah. */
import { describe, expect, it, vi } from 'vitest';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { MarketSignalSpec } from '../../../shared/market/market-signal.js';
import { asCheckTraffic } from '../../../shared/http/check-traffic.js';
import { MarketEventInterceptor } from './market-event.interceptor.js';

const ID = '01JC0NV00000000000000000AB';

function run(
  spec: MarketSignalSpec | undefined,
  params: Record<string, string>,
  ok = true,
  headers: Record<string, string> = {},
) {
  const market = { record: vi.fn(async () => undefined) };
  const interceptor = new MarketEventInterceptor({ get: () => spec } as never, market as never);
  const context = {
    getHandler: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ params, ip: '36.66.0.1', headers }) }),
  } as never;
  const handled = ok ? of(null) : throwError(() => new Error('gagal'));
  return { market, done: lastValueFrom(interceptor.intercept(context, { handle: () => handled })) };
}

describe('MarketEventInterceptor (P26-07)', () => {
  it('solusi berhasil → satu pencatatan dengan IP permintaan', async () => {
    const { market, done } = run({ trigger: 'solution', param: 'id' }, { id: ID });
    await done;
    expect(market.record).toHaveBeenCalledWith(ID, 'solution', '36.66.0.1', null);
  });

  it('uji rutin tidak menjadi data pasar (P42-52)', async () => {
    const { market, done } = asCheckTraffic(() =>
      run({ trigger: 'solution', param: 'id' }, { id: ID }),
    );
    await done;
    expect(market.record).not.toHaveBeenCalled();
  });

  it('titik perangkat di header ikut diteruskan, dibulatkan; header yang rusak diabaikan (P40-52)', async () => {
    const sent = run({ trigger: 'solution', param: 'id' }, { id: ID }, true, {
      'x-snouty-place': '-6.288412,106.717935',
    });
    await sent.done;
    expect(sent.market.record).toHaveBeenCalledWith(ID, 'solution', '36.66.0.1', {
      lat: -6.29,
      lng: 106.72,
    });

    const broken = run({ trigger: 'solution', param: 'id' }, { id: ID }, true, {
      'x-snouty-place': 'Ciputat',
    });
    await broken.done;
    expect(broken.market.record).toHaveBeenCalledWith(ID, 'solution', '36.66.0.1', null);
  });

  it('rute gagal, rute tanpa tanda, atau id tidak sah → tidak dicatat', async () => {
    const failed = run({ trigger: 'solution', param: 'id' }, { id: ID }, false);
    await expect(failed.done).rejects.toThrow('gagal');
    const unmarked = run(undefined, { id: ID });
    await unmarked.done;
    const bad = run({ trigger: 'technical', param: 'id' }, { id: '../etc' });
    await bad.done;
    for (const { market } of [failed, unmarked, bad]) expect(market.record).not.toHaveBeenCalled();
  });
});
