import { describe, expect, it } from 'vitest';
import { absentInchSize } from './product-question-pipeline.js';

describe('ukuran inci yang tidak dibuat (audit live 2026-12-23)', () => {
  it('7 inch tidak ada: disebut ukuran terdekat dari tabel ukuran', () => {
    expect(absentInchSize('ada pipa pvc ukuran 7 inch?', 'id')).toBe(
      'Pipa 7" tidak dibuat Pralon; ukuran itu tidak ada di tabel ukuran pipa Pralon. Ukuran terdekat 6" dan 8".',
    );
  });
  it('ukuran yang ada dan ukuran mm tidak dijawab di sini', () => {
    expect(absentInchSize('ada pipa pvc 6 inch?', 'id')).toBeNull();
    expect(absentInchSize('pipa 1 1/4 inch ada?', 'id')).toBeNull();
    expect(absentInchSize('hdpe 110 mm ada?', 'id')).toBeNull();
  });
});
