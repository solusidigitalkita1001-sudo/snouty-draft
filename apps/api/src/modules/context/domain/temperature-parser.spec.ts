import { describe, expect, it } from 'vitest';
import { parseTemperature } from './temperature-parser.js';

describe('parseTemperature', () => {
  it('suhu tersurat dalam °C, derajat, degrees', () => {
    expect(parseTemperature('Jalur air proses pabrik, suhu 70°C, panjang 200 meter')).toBe(70);
    expect(parseTemperature('pipa untuk air suhu 60 derajat')).toBe(60);
    expect(parseTemperature('process water at 70 degrees C, 200 m run')).toBe(70);
    expect(parseTemperature('suhu 30 derajat di luar')).toBe(30);
  });

  it('sudut belokan fitting bukan suhu', () => {
    // Produksi 2026-12-09: permintaan BOQ rumah 2 lantai diserahkan ke tim teknis sebagai air panas.
    expect(parseTemperature('fitting utama (elbow/knee 90° dan 45°, tee, reducer)')).toBeNull();
    expect(parseTemperature('butuh knee 45 derajat 6 buah dan elbow 90 derajat')).toBeNull();
    expect(parseTemperature('2 elbows at 90 degrees and a 22.5° bend')).toBeNull();
  });

  it('derajat tanpa skala tetap suhu bila besarannya disebut atau angkanya bukan sudut fitting', () => {
    expect(parseTemperature('suhu airnya sekitar 90 derajat')).toBe(90);
    expect(parseTemperature('air panas 45° dari heater')).toBe(45);
    expect(parseTemperature('airnya 70 derajat')).toBe(70);
    expect(parseTemperature('elbow 90° untuk jalur air 90°C')).toBe(90);
  });

  it('yang terpanas yang dipakai', () => {
    expect(parseTemperature('suhu luar 30 derajat, airnya 70°C')).toBe(70);
  });

  it('angka tanpa satuan suhu bukan suhu', () => {
    expect(parseTemperature('rumah 2 lantai, 30 meter')).toBeNull();
    expect(parseTemperature('pipa 63 mm')).toBeNull();
    expect(parseTemperature('jaraknya 150 m')).toBeNull();
  });
});
