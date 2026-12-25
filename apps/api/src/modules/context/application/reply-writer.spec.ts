/**
 * ReplyWriter: model merangkai, kode memeriksa. Yang dipaku: angka di luar DATA →
 * fallback; merek lain → fallback; bentuk salah atau model gagal → fallback; dan
 * konteks membawa giliran terakhir supaya balasan nyambung.
 */
import { describe, expect, it } from 'vitest';
import { ReplyWriter, buildReplyContext, passesGuards } from './reply-writer.js';

const ai = (raw: unknown) => ({ writeProse: async () => raw });
const base = {
  intent: 'OUT_OF_SCOPE' as const,
  userMessage: 'kok lu ngaco',
  recentTurns: [
    { role: 'user' as const, text: 'hai' },
    { role: 'assistant' as const, text: 'Halo! Saya SNOUTY.' },
  ],
  fallback: 'Teks tetap.',
};

describe('ReplyWriter — bahasa (Fase 15)', () => {
  it('prompt per bahasa dipilih dari locale; konteks menegaskan bahasa Inggris', async () => {
    const seen: { systemPrompt: string; userMessage: string }[] = [];
    const writer = new ReplyWriter(
      {
        writeProse: async (input) => {
          seen.push(input);
          return { text: 'Sure, what would you like to know?' };
        },
      },
      (locale) => (locale === 'en' ? 'SYS-EN' : 'SYS-ID'),
    );
    await writer.write({ ...base, locale: 'en' });
    await writer.write(base);
    expect(seen[0]?.systemPrompt).toBe('SYS-EN');
    expect(seen[0]?.userMessage).toContain('ANSWER LANGUAGE: English');
    expect(seen[1]?.systemPrompt).toBe('SYS-ID');
    expect(seen[1]?.userMessage).not.toContain('ANSWER LANGUAGE');
  });
});

describe('ReplyWriter', () => {
  it('memakai teks model bila bentuknya benar dan lolos pagar', async () => {
    const writer = new ReplyWriter(ai({ text: 'Maaf, maksud Anda yang mana?' }), 'sys');
    expect(await writer.write(base)).toEqual({
      text: 'Maaf, maksud Anda yang mana?',
      source: 'llm',
    });
  });

  it('angka yang tidak ada di DATA → teks tetap', async () => {
    const writer = new ReplyWriter(ai({ text: 'Tekanan kerjanya 10 bar.' }), 'sys');
    expect(await writer.write({ ...base, facts: 'Material uPVC.' })).toMatchObject({
      source: 'fallback',
    });
  });

  it('penanda daftar bernomor Markdown bukan angka teknik; angka di dalam butirnya tetap dijaga', async () => {
    const list = '1. Kaku.\n2. Dilem.\n3. Batangan.\n4. Tanpa alat.';
    // DATA yang sudah berbutir boleh dijawab berbutir (lihat pagar struktur di bawah).
    const listed = { ...base, facts: '- Kaku\n- Dilem\n- Batangan\n- Tanpa alat' };
    const writer = new ReplyWriter(ai({ text: list }), 'sys');
    expect(await writer.write(listed)).toEqual({ text: list, source: 'llm' });
    const leaky = new ReplyWriter(ai({ text: '3. Tekanan 10 bar.' }), 'sys');
    expect((await leaky.write(listed)).source).toBe('fallback');
  });

  // P27-03 — pemilik 2026-10-23: "format deliver answer di snouty terlalu text book".
  it('struktur yang tidak ada di DATA ditolak: judul, tabel, dan baris tebal; daftar butir boleh', async () => {
    const plain = { ...base, facts: 'uPVC kaku dan dipasok batangan.' };
    const rejected = [
      '## Ringkasan\n\nuPVC kaku.',
      '| Aspek | uPVC |\n| --- | --- |\n| Bentuk | kaku |',
      '**Kesimpulan:**\nuPVC kaku.',
    ];
    for (const text of rejected) {
      const writer = new ReplyWriter(ai({ text }), 'sys');
      expect((await writer.write(plain)).source, text).toBe('fallback');
    }
    const listed = new ReplyWriter(ai({ text: '- uPVC kaku\n- dipasok batangan' }), 'sys');
    expect((await listed.write(plain)).source).toBe('llm');
    const prose = new ReplyWriter(ai({ text: 'uPVC kaku dan dipasok batangan.' }), 'sys');
    expect((await prose.write(plain)).source).toBe('llm');
  });

  it('tabel yang memang ada di DATA boleh diteruskan', async () => {
    const table = '| Aspek | uPVC |\n| --- | --- |\n| Bentuk | kaku |';
    const writer = new ReplyWriter(ai({ text: table }), 'sys');
    expect((await writer.write({ ...base, facts: table })).source).toBe('llm');
  });

  it('angka yang ada di DATA boleh', async () => {
    const writer = new ReplyWriter(ai({ text: 'Standarnya SNI 06-0084, ya.' }), 'sys');
    const result = await writer.write({ ...base, facts: 'Standar: SNI 06-0084' });
    expect(result.source).toBe('llm');
  });

  it('menyebut merek lain → teks tetap', async () => {
    const writer = new ReplyWriter(ai({ text: 'Rucika juga bagus kok.' }), 'sys');
    expect((await writer.write(base)).source).toBe('fallback');
  });

  it('batas panjang: 700 untuk percakapan, pemanggil boleh melonggarkannya (jalur FAQ)', async () => {
    const long = 'a'.repeat(1200);
    const writer = new ReplyWriter(ai({ text: long }), 'sys');
    expect((await writer.write(base)).source).toBe('fallback');
    expect(await writer.write({ ...base, maxLength: 1800 })).toEqual({ text: long, source: 'llm' });
  });

  it('bentuk salah atau model gagal → teks tetap', async () => {
    expect((await new ReplyWriter(ai({ reply: 'x' }), 'sys').write(base)).source).toBe('fallback');
    expect((await new ReplyWriter(ai(null), 'sys').write(base)).source).toBe('fallback');
    const throwing = {
      writeProse: async () => {
        throw new Error('putus');
      },
    };
    expect((await new ReplyWriter(throwing, 'sys').write(base)).source).toBe('fallback');
  });

  it('konteks memuat giliran terakhir, pesan sekarang, dan DATA berpembatas', () => {
    const context = buildReplyContext({ ...base, facts: 'Material uPVC.' });
    expect(context).toContain('Pengguna: hai');
    expect(context).toContain('SNOUTY: Halo! Saya SNOUTY.');
    expect(context).toContain('PESAN PENGGUNA SEKARANG: kok lu ngaco');
    expect(context).toContain('--- MULAI DATA');
    expect(context).toContain('Material uPVC.');
  });
});

describe('passesGuards', () => {
  it('tanpa DATA hanya 0, 1, 2 yang boleh', () => {
    expect(passesGuards('Ada 2 cara.', undefined)).toBe(true);
    expect(passesGuards('Biasanya 3 lantai.', undefined)).toBe(false);
  });
});

describe('passesGuards — penanda teknis harus sama dengan DATA', () => {
  const facts =
    'Di katalog Pralon yang aktif:\n- **HDPE** — 1.326 produk · ukuran 16 mm–900 mm · kelas PN-8, PN-16';

  it('angka dari "16 mm" tidak boleh menjadi kelas atau tekanan', () => {
    expect(passesGuards('HDPE Pralon tersedia sampai SDR-16.', facts)).toBe(false);
    expect(passesGuards('Pipanya tahan 16 bar.', facts)).toBe(false);
    expect(passesGuards('Pipa HDPE memenuhi ISO 4427.', facts)).toBe(false);
  });

  it('penanda dan ukuran yang memang ada di DATA lolos; penulisan koma/spasi setara', () => {
    expect(passesGuards('Kelasnya PN 8 dan PN-16, ukuran 16 mm sampai 900 mm.', facts)).toBe(true);
  });

  it('1" = 1 inci = 1 inch (ringkasan sales 2026-10-21); ukuran lain tetap ditolak', () => {
    const data = 'pipa utama: 1", produk: Pipa AW 1" x 4 Meter';
    expect(passesGuards('Pipa utamanya 1 inci, batang 4 meter.', data)).toBe(true);
    expect(passesGuards('Pipa utamanya 1 inch.', data)).toBe(true);
    expect(passesGuards('Pipa utamanya 2 inci.', data)).toBe(false);
  });
});
