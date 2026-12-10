/**
 * Daftar pelanggan berhalaman (P40-47): saringan, urutan, dan potongan halamannya dikerjakan di
 * sini, sementara angka corong dan prioritas tetap dari SEMUA pelanggan.
 */
import { describe, expect, it } from 'vitest';
import type { ProspectRecord, ProspectStore } from '../domain/prospect-board.js';
import { ProspectBoardService } from './prospect-board.service.js';

const NOW = new Date('2026-12-10T00:00:00Z');
const NAMES = ['Citra', 'Andi', 'Eko', 'Budi', 'Dewi', 'Fajar', 'Gita'];

function record(name: string, index: number): ProspectRecord {
  const at = new Date(NOW.getTime() - (index + 1) * 86_400_000);
  return {
    user: {
      id: `01JUSER${String(index).padStart(19, '0')}`,
      name,
      email: `${name.toLowerCase()}@contoh.test`,
      phone: `+62812000000${index}`,
      createdAt: at,
    },
    // Yang genap sudah menghitung kebutuhannya (Ask), yang ganjil baru mendaftar (Aware).
    events: [
      { kind: 'account_created', at },
      ...(index % 2 === 0 ? [{ kind: 'analysis' as const, at }] : []),
    ],
    scales: ['house'],
    salesContactConsent: index === 0,
    salesRequestedAt: null,
    conversationCount: 1,
    lead: null,
  };
}

function service(): ProspectBoardService {
  const store = { readAll: async () => NAMES.map(record) } as unknown as ProspectStore;
  return new ProspectBoardService(store, null, () => NOW);
}

describe('daftar pelanggan berhalaman', () => {
  it('memotong halaman tetapi menghitung corong dari semua pelanggan', async () => {
    const board = await service().board({}, { page: 2, pageSize: 3, sort: 'name', order: 'asc' });
    expect(board.items.map((row) => row.user.name)).toEqual(['Dewi', 'Eko', 'Fajar']);
    expect(board.matched).toBe(7);
    expect(board.page).toBe(2);
    expect(board.funnel.ask + board.funnel.aware).toBe(7);
    expect(board.priorities.hot + board.priorities.warm + board.priorities.cold).toBe(7);
    expect(board.contactable).toBe(1);
  });

  it('saringan menyusutkan yang cocok, bukan corongnya', async () => {
    const board = await service().board(
      { stage: 'ask' },
      { page: 1, pageSize: 10, sort: 'name', order: 'desc' },
    );
    expect(board.items.map((row) => row.user.name)).toEqual(['Gita', 'Eko', 'Dewi', 'Citra']);
    expect(board.matched).toBe(4);
    expect(board.funnel.aware).toBe(3);
  });

  it('halaman di luar jangkauan jatuh ke halaman terakhir', async () => {
    const board = await service().board(
      { q: 'di' },
      { page: 9, pageSize: 5, sort: 'activity', order: 'desc' },
    );
    expect(board.page).toBe(1);
    expect(board.items.map((row) => row.user.name)).toEqual(['Andi', 'Budi']);
  });

  it('nomor telepon ikut dicari', async () => {
    const board = await service().board({ q: '0000003' }, null);
    expect(board.items.map((row) => row.user.name)).toEqual(['Budi']);
  });

  it('tanpa halaman seluruh yang cocok dikembalikan, urut prioritas', async () => {
    const board = await service().board({});
    expect(board.items).toHaveLength(7);
    expect(board.items[0]!.score).toBeGreaterThanOrEqual(board.items[6]!.score);
  });
});
