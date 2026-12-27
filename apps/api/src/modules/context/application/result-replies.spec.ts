/** P42-36 — pesan tentang hasil hitungan dijawab dari hasilnya (uji live 2026-12-26). */
import { describe, expect, it } from 'vitest';
import type { ActiveSolution } from '../domain/active-solution.port.js';
import { resultReply } from './result-replies.js';

const line = (role: string, name: string, size: string, reason = '') => ({
  role,
  name,
  size,
  reason,
  path: 'Sumber → titik air',
});
const row = (purpose: string, item: string, size: string, quantity: number, over = {}) => ({
  purpose,
  item,
  size,
  quantity,
  unit: 'pcs',
  basis: '',
  ...over,
});

function house(over: Record<string, unknown> = {}): ActiveSolution {
  return {
    stale: false,
    recommendation: {
      kind: 'building',
      headline: 'Sistem distribusi untuk 10 titik air',
      systemLines: [
        line('main', 'Pipa distribusi utama', '1¼"', 'Dicoba 10 ukuran; 1¼" yang terkecil.'),
        line('branch', 'Cabang 2 kamar mandi', '1"'),
        line('fitting', 'Tekanan dari toren atap', '0,13 bar', 'Itu di bawah 0,3 bar.'),
      ],
      needs: [{ kind: 'booster_pump', count: 1, residualBar: 0.13, minimumStandM: 3 }],
      tankStand: { minimumBar: 0.3, options: [] },
      bom: [
        row('Pipa utama', 'Pipa PVC AW', '1¼"', 6, {
          unit: 'batang',
          netLengthM: 20.5,
          allowancePct: 10,
        }),
        row('Elbow cabang · Elbow ke alat', 'Elbow', '1/2"', 12),
        row('Drat kran', 'Faucet elbow', '1/2"', 10),
        { item: 'Lem PVC quick dry', size: '—', quantity: 0, unit: 'kaleng', pending: true },
      ],
      ...over,
    },
  } as unknown as ActiveSolution;
}
const enoughPressure = { needs: [], tankStand: undefined };
const ask = (label: Parameters<typeof resultReply>[0], text = '', solution = house()) =>
  resultReply(label, text, solution, 'id') ?? '';

describe('ragu atas hasilnya', () => {
  it('ukuran pipanya cukup tetapi tekanannya kurang: dua-duanya dikatakan', () => {
    const reply = ask('enough');
    expect(reply).toContain('pipa distribusi utama 1¼" sanggup');
    expect(reply).toContain('Yang belum cukup tekanan airnya');
    expect(reply).toContain('0,13 bar, padahal butuh minimal 0,3 bar');
    expect(reply).toContain('tim teknis Pralon memeriksanya');
  });

  it('tanpa kekurangan tekanan tidak menyebut pompa', () => {
    expect(ask('enough', '', house(enoughPressure))).not.toMatch(/pompa|tekanan/i);
  });

  it('pekerjaan di pipa lama dan solusi tanpa pipa utama diteruskan ke jalur biasa', () => {
    expect(resultReply('enough', '', house({ existingPipe: {} }), 'id')).toBeNull();
    expect(resultReply('enough', '', house({ systemLines: [] }), 'id')).toBeNull();
  });
});

describe('menawar ukuran', () => {
  it('lebih kecil: kurang, dengan tempat ukuran itu dipakai', () => {
    const reply = ask('try_size', 'kalo 1 inci aja gimana');
    expect(reply).toContain('kurang: hitungannya butuh 1¼"');
    expect(reply).toContain('Ukuran 1" tetap terpakai, tapi untuk cabang 2 kamar mandi');
  });
  it('sama dan lebih besar', () => {
    expect(ask('try_size', 'pake 1 1/4 inci ya')).toContain('Pas');
    expect(ask('try_size', 'kalo 2 inci gimana')).toContain('hanya lebih mahal');
  });
  it('ukuran yang sudah dipilih sendiri: dibandingkan dengan hasil hitungannya', () => {
    const chosen = house({
      systemLines: [
        {
          ...line('main', 'Pipa distribusi utama', '2"', 'Dicoba 10 ukuran; 1¼" yang terkecil.'),
          calculatedSize: '1¼"',
        },
      ],
    });
    expect(ask('try_size', 'pake 1 1/4 inci aja', chosen)).toContain('Pas');
    expect(ask('try_size', 'kalo 1 1/2 inci', chosen)).toContain('1¼" sudah cukup');
    expect(ask('size_doubt', '', chosen)).toContain('pilihan Anda sendiri');
  });
  it('lebih besar: menunjuk tempat menggantinya, hanya untuk bangunan', () => {
    expect(ask('try_size', 'kalo 2 inci')).toContain('ganti sendiri di layar solusi');
    expect(ask('try_size', 'kalo 2 inci', house({ kind: 'technical' }))).not.toContain('layar');
  });
  it('milimeter tidak dibandingkan dengan inci', () => {
    expect(resultReply('try_size', 'kalau 63 mm gimana', house(), 'id')).toBeNull();
  });
  it('jalur yang bukan bertekanan tidak diberi alasan tekanan', () => {
    const drain = house({ systemLines: [line('main', 'Pipa air kotor PVC D', '4"', 'Beban 9')] });
    const reply = ask('try_size', 'pake 3 inci aja', drain);
    expect(reply).toContain('kurang: hitungannya butuh 4"');
    expect(reply).not.toContain('tekanan');
  });
});

describe('jumlah barang', () => {
  it('batang: panjang tiap jalur dan sisa potongnya', () => {
    const reply = ask('rods');
    expect(reply).toContain('- **Pipa utama** 1¼": 6 batang untuk 20,5 m');
    expect(reply).toContain('ditambah 10%');
  });
  it('fitting: total dan peruntukannya, tanpa pipa', () => {
    const reply = ask('fittings');
    expect(reply).toContain('Totalnya 22 buah');
    expect(reply).toContain('- **Elbow cabang dan elbow ke alat:** 12');
    expect(reply).not.toContain('Pipa utama');
  });
  it('yang sudah dan belum masuk daftar', () => {
    const reply = ask('included');
    expect(reply).toContain('- Pipa utama');
    expect(reply).toContain('belum dihitung: Lem PVC quick dry');
  });
});

describe('pompa dan tekanan', () => {
  it('jawabannya dulu, lalu angkanya', () => {
    expect(ask('pump')).toMatch(/^Perlu, untuk kondisi sekarang\. Titik air tertinggi/);
    expect(ask('pressure')).toMatch(/^Belum, airnya bakal lemah di atas\./);
  });
  it('pompa transfer menyebut kemampuannya; tanpa data tekanan diteruskan', () => {
    const lifted = house({
      needs: [{ kind: 'transfer_pump', count: 1, pumpFlowLpm: 17, pumpHeadM: 12 }],
    });
    expect(ask('pump', '', lifted)).toContain('minimal 17 liter per menit di head 12 m');
    expect(resultReply('pump', '', house({ ...enoughPressure, systemLines: [] }), 'id')).toBeNull();
  });
  it('toren yang cukup tidak perlu pompa; PDAM tergantung tekanan di meterannya', () => {
    expect(ask('pump', '', house({ needs: [] }))).toMatch(/^Tidak perlu/);
    const mains = house({
      ...enoughPressure,
      systemLines: [line('fitting', 'Tekanan yang dibutuhkan di meteran PDAM', '1,27 bar')],
    });
    expect(ask('pump', '', mains)).toContain('Kalau minimal 1,27 bar, tidak perlu pompa');
  });
});

describe('jelaskan hasilnya', () => {
  it('hasilnya, tiap jalur satu poin, arti ukurannya, dan kekurangan tekanannya', () => {
    const reply = ask('overview');
    expect(reply).toMatch(/^Sistem distribusi untuk 10 titik air\./);
    expect(reply).toContain('- **Cabang 2 kamar mandi:** 1"');
    expect(reply).toContain('Kenapa pipa utamanya 1¼": itu ukuran paling kecil');
    expect(reply).toContain('melayani semua alat');
    expect(reply).toContain('0,13 bar');
  });
  it('jejak hitungan berbahasa Inggris juga dijelaskan artinya', () => {
    const reply = resultReply(
      'overview',
      '',
      house({
        systemLines: [
          line('main', 'Main pipe', '1¼"', '10 sizes were tried; 1¼" is the smallest.'),
        ],
      }),
      'en',
    );
    expect(reply).toContain('Why 1¼" for the main pipe: it is the smallest size');
  });
  it('kasus teknis satu jalur: judulnya cukup, dan yang dibawa airnya, bukan alat', () => {
    const reply = ask(
      'overview',
      '',
      house({
        ...enoughPressure,
        kind: 'technical',
        headline: 'Pipa PVC AW 1/2" sejauh 100 m',
        systemLines: [line('main', 'Pipa utama', '1/2"', 'Dicoba 10 ukuran; 1/2" yang terkecil.')],
      }),
    );
    expect(reply).not.toContain('- **');
    expect(reply).toContain('membawa airnya');
    expect(reply).not.toMatch(/alat|Susun rekomendasi/);
  });
});
