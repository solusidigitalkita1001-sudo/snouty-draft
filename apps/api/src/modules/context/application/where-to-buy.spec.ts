import { describe, expect, it } from 'vitest';
import { placeNamedIn, type Distributor } from '../infrastructure/distributors.js';
import { whereToBuyReply } from './where-to-buy.js';

const shop = (name: string, ...areas: string[]): Distributor => ({
  name,
  areas,
  address: 'Jl. Contoh 1',
  phone: '021-000',
  source: 'data tes',
});

describe('placeNamedIn', () => {
  it.each([
    ['belinya dimana kalo di bekasi', 'Bekasi'],
    ['toko di bandung barat ada?', 'Bandung Barat'],
    ['yang jual di jakarta mana ya', 'Jakarta'],
    ['beli 10 batang di mana?', null],
    ['belinya di mana ya?', null],
  ])('%s → %s', (message, place) => {
    expect(placeNamedIn(message)).toBe(place);
  });
});

describe('whereToBuyReply', () => {
  it('tanpa daftar resmi: kotanya disebut, nama toko tidak dikarang', () => {
    const text = whereToBuyReply('belinya dimana kalo di bekasi', 'id', []);
    expect(text).toContain('Bekasi');
    expect(text).toContain('Tim Pralon');
  });

  it('dengan daftar: hanya yang melayani kota itu', () => {
    const list = [shop('Toko A', 'Bekasi', 'Karawang'), shop('Toko B', 'Bogor')];
    const text = whereToBuyReply('belinya dimana kalo di bekasi', 'id', list);
    expect(text).toContain('**Toko A**, Jl. Contoh 1, 021-000');
    expect(text).not.toContain('Toko B');
  });

  it('kota tidak disebut dan daftarnya panjang: kotanya ditanyakan', () => {
    const list = Array.from({ length: 9 }, (_, i) => shop(`Toko ${i}`, 'Bogor'));
    expect(whereToBuyReply('belinya di mana ya?', 'id', list)).toContain('kota mana');
  });
});
