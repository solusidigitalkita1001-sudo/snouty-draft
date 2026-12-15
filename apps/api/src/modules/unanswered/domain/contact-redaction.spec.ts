/**
 * P41-01 — kalimat tak terjawab disimpan tanpa kontak. Yang dipaku: nilai yang berbentuk kontak
 * (telepon, email, akun, deret angka panjang) hilang, sedangkan isi pertanyaannya — termasuk
 * ukuran dan jumlah — tetap terbaca.
 */
import { describe, expect, it } from 'vitest';
import { redact } from '../../email/domain/redactor.js';
import { redactContact, sentenceForStorage } from './contact-redaction.js';
import { SENTENCE_MAX_LENGTH } from './unanswered-sentence.js';

describe('redactContact', () => {
  it('telepon, email, akun dan tautan pesan singkat diganti penanda', () => {
    const out = redactContact(
      'pipa conduit ada? hubungi saya di 0812-3456-7890 atau budi.santoso@gmail.com, ig @budi_pipa, https://wa.me/6281234567890',
    );
    expect(out).not.toMatch(/0812|7890|budi|gmail|6281/i);
    expect(out).toContain('[TELEPON]');
    expect(out).toContain('[EMAIL]');
    expect(out).toContain('[AKUN]');
    expect(out).toContain('pipa conduit ada?');
  });

  it('nomor +62 dan deret angka panjang (rekening, NIK) ikut hilang', () => {
    const out = redactContact('wa +62 812 3456 7890, nik 3275012345678901 tolong dicek');
    expect(out).not.toMatch(/\d{6,}/);
    expect(out).not.toContain('3456');
    expect(out).toContain('tolong dicek');
  });

  it('ukuran, jumlah dan tahun bukan kontak: tetap utuh', () => {
    const sentence = 'butuh 500 batang pipa AW 4 inci panjang 6 meter untuk proyek 2026';
    expect(redactContact(sentence)).toBe(sentence);
  });

  it('awal pertanyaan yang berbunyi seperti alamat tidak tersapu', () => {
    const sentence = 'ruko 3 lantai di jalan raya pakai pipa apa?';
    expect(redactContact(sentence)).toBe(sentence);
    // Pembandingnya: redaksi email (baku) memang menyapu baris seperti ini.
    expect(redact(sentence).text).not.toBe(sentence);
  });
});

describe('sentenceForStorage', () => {
  it('merapikan spasi dan baris', () => {
    expect(sentenceForStorage('  pipa   subduct\n\nitu apa?  ')).toBe('pipa subduct itu apa?');
  });

  it('pesan tanpa huruf, atau yang isinya hanya kontak, tidak disimpan', () => {
    expect(sentenceForStorage('???')).toBeNull();
    expect(sentenceForStorage('   ')).toBeNull();
    expect(sentenceForStorage('0812-3456-7890')).toBeNull();
    expect(sentenceForStorage('budi@gmail.com 081234567890')).toBeNull();
  });

  it('kalimat panjang dipotong di batas kolomnya', () => {
    const out = sentenceForStorage(`pipa ${'sangat '.repeat(200)}panjang`);
    expect(out).not.toBeNull();
    expect(out!.length).toBeLessThanOrEqual(SENTENCE_MAX_LENGTH);
  });
});
