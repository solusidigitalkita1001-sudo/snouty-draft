import { describe, expect, it } from 'vitest';
import { placeLabels } from './point-labels';

const FRAME = { width: 800, height: 400 };

describe('nama kota di sekitar titiknya (P40-53)', () => {
  it('titik yang sendirian: namanya di bawah titik', () => {
    const [spot] = placeLabels([{ x: 400, y: 200, r: 10, label: 'Bandung' }], FRAME);
    expect(spot).toMatchObject({ dx: 0, anchor: 'middle' });
    expect(spot!.dy).toBeGreaterThan(10);
  });

  it('dua kota berdekatan tidak menumpuk namanya', () => {
    const spots = placeLabels(
      [
        { x: 400, y: 200, r: 12, label: 'Kota Tangerang' },
        { x: 404, y: 222, r: 10, label: 'Kota Tangerang Selatan' },
      ],
      FRAME,
    );
    expect(spots[0]).not.toBeNull();
    expect(spots[1]).not.toBeNull();
    expect(spots[0]).not.toEqual(spots[1]);
    // Nama kota pertama tidak boleh jatuh di bawah: di sana ada titik kota kedua.
    expect(spots[0]!.anchor).not.toBe('middle');
  });

  it('nama tidak keluar dari bingkai peta', () => {
    const [spot] = placeLabels([{ x: 400, y: 392, r: 8, label: 'Denpasar' }], FRAME);
    expect(spot!.dy).toBeLessThanOrEqual(0);
  });

  it('tanpa sisi yang lega: tidak ditulis, bukan ditumpuk', () => {
    const crowd = [
      { x: 400, y: 200, r: 10, label: 'Tengah' },
      { x: 400, y: 224, r: 10, label: 'Bawah' },
      { x: 400, y: 176, r: 10, label: 'Atas' },
      { x: 424, y: 200, r: 10, label: 'Kanan' },
      { x: 376, y: 200, r: 10, label: 'Kiri' },
    ];
    // Yang di tengah memilih terakhir supaya keempat sisinya sudah terisi.
    const spots = placeLabels([...crowd.slice(1), crowd[0]!], FRAME);
    expect(spots[4]).toBeNull();
  });
});
