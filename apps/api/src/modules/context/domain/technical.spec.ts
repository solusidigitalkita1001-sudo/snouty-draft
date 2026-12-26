/**
 * Jalur kasus teknis umum (Fase 14). Yang dipaku: deteksi kasus dan lanjutannya, fakta tersurat
 * jadi parameter `known`, "Belum tahu" tidak ditanya ulang, pertanyaan ≤ 4 berbahasa pengguna,
 * lengkap = tanpa parameter kritis yang kosong.
 */
import { describe, expect, it } from 'vitest';
import { CASE_PROFILES } from '@snouty/engineering';
import type { TechnicalUseCase } from '@snouty/shared-types';
import { USE_CASES } from '../../understanding/domain/labels.js';
import { mergeRequirement } from './context-merger.js';
import { emptyRequirementState } from './requirement-state.factory.js';
import {
  applyTechnicalAnswers,
  applyTechnicalFacts,
  detectTechnicalCase,
  formatTechnicalValue,
  isTechnicalComplete,
  planTechnicalClarification,
  technicalAnswerValue,
  technicalCaptured,
  technicalGuidance,
  technicalMissing,
} from './technical.js';

const T0 = '2026-01-01T00:00:00.000Z';

describe('detectTechnicalCase', () => {
  it('kasus dari label pemahaman: rumah dan irigasi bukan jalur ini; gorong-gorong iya; percakapan teknis berlanjut apa pun labelnya', () => {
    const empty = emptyRequirementState(T0);
    expect(detectTechnicalCase('residential_clean_water', empty)).toBeNull();
    expect(detectTechnicalCase('irrigation', empty)).toBeNull();
    expect(detectTechnicalCase(null, empty)).toBeNull();
    expect(detectTechnicalCase('bukan-kasus', empty)).toBeNull();
    expect(detectTechnicalCase('culvert', empty)).toBe('culvert');
    const ongoing = applyTechnicalFacts(empty, 'pump_transfer', 'transfer air dari sungai').state;
    expect(detectTechnicalCase(null, ongoing)).toBe('pump_transfer');
  });

  it('label katalog use-case sama persis dengan CaseId engineering', () => {
    const profiles = CASE_PROFILES.map((p) => p.id).sort();
    expect([...USE_CASES].sort()).toEqual(profiles);
  });
});

describe('jaringan cluster — kamar mandi yang disebut pengguna (pemilik 2026-11-04)', () => {
  // Angkanya datang lewat parameter kasus, seperti di produksi — bukan lewat `fixtures`.
  const cluster = applyTechnicalFacts(
    emptyRequirementState(T0),
    'residential_cluster',
    'cluster 60 unit, tiap rumah 2 kamar mandi, jaraknya 900 m',
  ).state;

  it('angkanya disebut balik beserta cara membacanya: per rumah, atau untuk semua rumah', () => {
    expect(technicalGuidance(cluster, 'id')).toContain(
      '2 kamar mandi itu saya anggap jumlah di tiap',
    );
    const total = applyTechnicalFacts(
      emptyRequirementState(T0),
      'residential_cluster',
      'cluster 60 unit, jaraknya 900 m, 120 kamar mandi',
    ).state;
    expect(technicalGuidance(total, 'id')).toContain('jumlah untuk semua rumah');
  });

  it('nilai asumsi dan denah yang diatur pengguna bertahan sampai jumlah rumahnya berubah', () => {
    const useCase = cluster.useCase as TechnicalUseCase;
    const siteLayout = {
      main: [
        { x: 0, y: 0 },
        { x: 9, y: 0 },
      ],
      houses: [],
      statedRouteLengthM: 9,
    };
    const arranged = {
      ...cluster,
      useCase: { ...useCase, siteLayout, assumptionOverrides: { DEMAND_LPCD_150: 120 } },
    };
    const same = applyTechnicalFacts(arranged, 'residential_cluster', 'sumbernya dari PDAM').state;
    expect(same.useCase).toMatchObject({
      siteLayout,
      assumptionOverrides: { DEMAND_LPCD_150: 120 },
    });
    const more = applyTechnicalFacts(arranged, 'residential_cluster', 'jadi 70 unit').state;
    expect(more.useCase).not.toHaveProperty('siteLayout');
    expect(more.useCase).toMatchObject({ assumptionOverrides: { DEMAND_LPCD_150: 120 } });
  });

  it('kasus lain tidak ikut membawa kalimat itu', () => {
    const pump = applyTechnicalFacts(
      mergeRequirement(
        emptyRequirementState(T0),
        [{ path: 'fixtures.bathrooms', value: 2, source: 'user_stated' }],
        T0,
      ).state,
      'pump_transfer',
      'transfer air dari sungai ke tandon, jaraknya 800 m, 2 kamar mandi',
    ).state;
    expect(technicalGuidance(pump, 'id')).not.toContain('sambungan rumah');
  });

  it('bahasa Inggris memakai angka yang sama', () => {
    const text = technicalGuidance(cluster, 'en');
    expect(text).toContain('I take the 2 bathrooms as the number in each house');
  });
});

describe('skenario D transfer pompa', () => {
  const start = applyTechnicalFacts(
    emptyRequirementState(T0),
    'pump_transfer',
    'mau transfer air dari sungai ke tandon, jaraknya 800 m, tandonnya 12 m lebih tinggi, debit 5 l/s',
  );

  it('fakta tersurat tercatat known dengan satuan; pertanyaan sisa ≤ 4, bahasa pengguna', () => {
    expect(start.changed).toBe(true);
    expect(start.state.useCase).toMatchObject({ kind: 'technical', caseId: 'pump_transfer' });
    const p = (
      start.state.useCase as { parameters: Record<string, { value: unknown; unit?: string }> }
    ).parameters;
    expect(p['route_length']).toMatchObject({ value: 800, unit: 'm', origin: 'known' });
    expect(p['static_head']).toMatchObject({ value: 12, unit: 'm' });
    expect(p['design_flow']).toMatchObject({ value: 5, unit: 'l/s' });
    expect(p['source_type']).toMatchObject({ value: 'Sungai / saluran' });
    const missing = technicalMissing(start.state);
    expect(missing.length).toBeLessThanOrEqual(4);
    expect(missing.map((m) => m.key)).not.toContain('route_length');
    expect(isTechnicalComplete(start.state)).toBe(true); // semua kritis sudah ada
    const text = technicalGuidance(start.state);
    expect(text).toContain('Oke, transfer air dengan pompa');
    expect(text).toContain('panjang jalur 800 m');
    expect(text).not.toMatch(/\*\*Data|Jawab langsung|asumsi awal yang ditandai/);
    expect(text).toContain('pilih jawabannya di bawah');
    expect(text).not.toMatch(/\d\s*(bar|mm|inci)\b/); // tanpa angka teknik hasil hitungan
  });

  it('jawaban kartu: enum kanonik, angka, boolean; "Belum tahu" jadi assumed dan tidak ditanya lagi', () => {
    expect(technicalAnswerValue('material', 'hdpe')).toEqual({ key: 'material', value: 'HDPE' });
    expect(technicalAnswerValue('pump_power', '2 HP')).toEqual({ key: 'pump_power', value: 2 });
    expect(technicalAnswerValue('pump_required', 'Ya')).toEqual({
      key: 'pump_required',
      value: true,
    });
    expect(technicalAnswerValue('material', 'asbes')).toBeNull();
    expect(technicalAnswerValue('bukan_parameter', 'x')).toBeNull();

    const answered = applyTechnicalAnswers(start.state, [
      { key: 'material', value: 'Belum tahu' },
      { key: 'required_pressure', value: 1.5 },
    ]);
    expect(answered.changed).toBe(true);
    const keys = technicalMissing(answered.state).map((m) => m.key);
    expect(keys).not.toContain('material');
    expect(keys).not.toContain('required_pressure');
    expect(technicalCaptured(answered.state).map((r) => r.label)).not.toContain('Bahan pipa');
  });
});

describe('transfer pompa dengan sumber air "Belum tahu" (P42-41)', () => {
  it('tetap lengkap: debit, panjang, dan beda tinggi sudah cukup untuk dihitung', () => {
    const asked = applyTechnicalFacts(
      emptyRequirementState(T0),
      'pump_transfer',
      'transfer air pakai pompa debit 5 liter per detik jarak 100 meter beda tinggi 12 meter',
    ).state;
    const answered = applyTechnicalAnswers(asked, [{ key: 'source_type', value: 'Belum tahu' }]);
    expect(isTechnicalComplete(answered.state)).toBe(true);
    expect(technicalMissing(answered.state).map((m) => m.key)).not.toContain('source_type');
  });
});

describe('skenario E gorong-gorong tanpa angka', () => {
  it('belum lengkap: angka inti ditanya di kartu sebagai isian, pilihan sebagai chip; teks tidak mengulang', () => {
    const r = applyTechnicalFacts(
      emptyRequirementState(T0),
      'culvert',
      'mau pasang gorong-gorong melintasi jalan desa',
    );
    expect(isTechnicalComplete(r.state)).toBe(false);
    const plan = planTechnicalClarification(r.state);
    const ids = plan.card.map((q) => q.id);
    expect(ids).toEqual(expect.arrayContaining(['design_flow', 'road_width', 'slope']));
    // Kritis lebih dulu: debit dan lebar jalan mendahului pilihan beban jalan.
    expect(ids.indexOf('design_flow')).toBeLessThan(ids.indexOf('traffic_load'));
    const flow = plan.card.find((q) => q.id === 'design_flow')!;
    expect(flow.inputs).toEqual([
      expect.objectContaining({ key: 'design_flow', unit: 'l/s', required: true }),
    ]);
    expect(flow.options).toEqual([]);
    expect(plan.card.every((q) => q.allowUnknown)).toBe(true);
    expect(plan.text).toEqual([]);
    expect(technicalGuidance(r.state)).toContain('pilih jawabannya di bawah');
    // Jawaban isian kartu `kunci=angka` terbaca sebagai angka parameternya.
    expect(technicalAnswerValue('design_flow', 'design_flow=300')).toEqual({
      key: 'design_flow',
      value: 300,
    });
    expect(technicalAnswerValue('design_flow', 'route_length=300')).toBeNull();
  });
});

describe('technical dwibahasa', () => {
  const state = applyTechnicalFacts(
    emptyRequirementState(T0),
    'culvert',
    'mau pasang gorong-gorong melintasi jalan desa',
  ).state;

  it('id tidak berubah; en berbahasa Inggris dengan struktur sama', () => {
    expect(technicalGuidance(state, 'id')).toBe(technicalGuidance(state));
    const en = technicalGuidance(state, 'en');
    expect(en).toContain('Okay, a culvert.');
    expect(en).toMatch(/pick|choose|select/i);
    expect(en).not.toContain('tolong jawab');
    expect(en.split('\n').filter((l) => l.startsWith('- ')).length).toBe(
      technicalGuidance(state)
        .split('\n')
        .filter((l) => l.startsWith('- ')).length,
    );
  });

  it('withIntro: false (giliran jawaban kartu): tanpa kalimat pembuka kasus, langsung data tercatat + pertanyaan; tidak diawali baris kosong', () => {
    const answered = applyTechnicalAnswers(state, [
      { key: 'fluid_type', value: 'Air limbah' },
    ]).state;
    const text = technicalGuidance(answered, 'id', { withIntro: false });
    expect(text).not.toMatch(/^\s/);
    expect(text).not.toContain('Oke, gorong-gorong');
    expect(text).toMatch(/^Yang sudah saya catat: .*air limbah/i);
    expect(text).toContain('pilih jawabannya di bawah');
    expect(technicalGuidance(answered, 'id')).toMatch(/^Oke, gorong-gorong/);
  });

  it('pertanyaan yang tampil di kartu tidak diulang di teks; persen tanpa spasi', () => {
    const text = technicalGuidance(state, 'id');
    for (const q of planTechnicalClarification(state, 'id').card) {
      expect(text).not.toContain(q.question);
    }
    expect(
      formatTechnicalValue({ label: 'x', value: 1, unit: '%', origin: 'known' as const }),
    ).toBe('1%');
  });

  it('formatTechnicalValue: Ya/Tidak menjadi Yes/No; kartu boolean membawa optionLabels', () => {
    const p = { label: 'x', value: true, origin: 'known' as const };
    expect(formatTechnicalValue(p)).toBe('Ya');
    expect(formatTechnicalValue(p, 'en')).toBe('Yes');
    expect(formatTechnicalValue({ ...p, value: false }, 'en')).toBe('No');
    const boolQuestions = (locale: 'id' | 'en') =>
      planTechnicalClarification(state, locale).card.filter(
        (q) => q.options.length === 2 && q.options[0] === 'Ya',
      );
    for (const q of boolQuestions('id')) expect(q.optionLabels).toBeUndefined();
    for (const q of boolQuestions('en')) {
      expect(q.options).toEqual(['Ya', 'Tidak']);
      expect(q.optionLabels).toEqual(['Yes', 'No']);
    }
  });

  it('en: pertanyaan kartu dan label pilihan enum dari registry Inggris; nilai protokol tetap Indonesia', () => {
    const id = planTechnicalClarification(state, 'id');
    const en = planTechnicalClarification(state, 'en');
    expect(en.card.map((q) => q.id)).toEqual(id.card.map((q) => q.id));
    expect(en.text.map((m) => m.key)).toEqual(id.text.map((m) => m.key));
    en.card.forEach((q, i) => {
      expect(q.question).not.toBe(id.card[i]!.question);
      expect(q.options).toEqual(id.card[i]!.options);
      if (q.inputs) return; // isian angka: tanpa pilihan, labelnya di
      expect(q.optionLabels).toHaveLength(q.options.length);
      expect(q.optionLabels).not.toEqual(q.options);
    });
    for (const q of id.card) expect(q.optionLabels).toBeUndefined();
    // Pertanyaan angka di teks panduan juga Inggris.
    const guidance = technicalGuidance(state, 'en');
    for (const m of en.text) expect(guidance).toContain(`- ${m.questionEn}`);
  });

  it('en: label data yang tercatat dari registry Inggris, nilai dan urutan sama', () => {
    const captured = applyTechnicalFacts(
      emptyRequirementState(T0),
      'pump_transfer',
      'transfer water from a well to a tank, 5 liters per second, 800 m, 12 m higher',
    ).state;
    const id = technicalCaptured(captured, 'id');
    const en = technicalCaptured(captured, 'en');
    expect(en).toHaveLength(id.length);
    expect(id.map((r) => r.label)).toContain('Debit rencana');
    expect(en.map((r) => r.label)).toContain('Design flow');
    en.forEach((r, i) => expect(r.label).not.toBe(id[i]!.label));
    expect(technicalGuidance(captured, 'en')).toContain('design flow 5 l/s');
    // Nilai enum: protokol Indonesia di state, label Inggris saat ditampilkan.
    expect(id.find((r) => r.label === 'Sumber air')?.value).toBe('Sumur');
    const source = en.find((r) => r.label === 'Water source');
    expect(source?.value).not.toBe('Sumur');
    expect(source?.value).toMatch(/well/i);
  });

  it('technicalAnswerValue menerima label Inggris dan Yes/No, hasilnya nilai protokol', () => {
    const enumQuestion = planTechnicalClarification(state, 'en').card.find(
      (q) => q.options.length > 0 && q.options[0] !== 'Ya',
    )!;
    const protocolValue = enumQuestion.options[0]!;
    const englishLabel = enumQuestion.optionLabels![0]!;
    expect(englishLabel).not.toBe(protocolValue);
    expect(technicalAnswerValue(enumQuestion.id, englishLabel)).toEqual({
      key: enumQuestion.id,
      value: protocolValue,
    });
    expect(technicalAnswerValue(enumQuestion.id, protocolValue)).toEqual({
      key: enumQuestion.id,
      value: protocolValue,
    });
    expect(technicalAnswerValue('pump_required', 'Yes')).toEqual({
      key: 'pump_required',
      value: true,
    });
    expect(technicalAnswerValue('pump_required', 'No')).toEqual({
      key: 'pump_required',
      value: false,
    });
  });
});

describe('isyarat renovasi (P23-02)', () => {
  it('"renovasi" tanpa jenis → jenis pekerjaan ditanya paling dulu sebagai kritis; jawaban menggugurkan isyaratnya', () => {
    const start = applyTechnicalFacts(
      emptyRequirementState(T0),
      'water_supply_network',
      'mau renovasi jaringan spam lama, 500 sr, jalur 2 km, beda tinggi 20 m',
    );
    expect(start.state.useCase).toMatchObject({ kind: 'technical', renovationHinted: true });
    const missing = technicalMissing(start.state);
    expect(missing[0]).toMatchObject({ key: 'work_type', importance: 'critical' });
    expect(isTechnicalComplete(start.state)).toBe(false);
    const card = planTechnicalClarification(start.state).card;
    expect(card[0]).toMatchObject({ id: 'work_type' });
    expect(card[0]!.options).toContain('Perluasan');
    const answered = applyTechnicalAnswers(start.state, [
      technicalAnswerValue('work_type', 'Perluasan')!,
    ]);
    expect(answered.state.useCase).not.toHaveProperty('renovationHinted');
    const keys = technicalMissing(answered.state).map((m) => m.key);
    expect(keys).toContain('existing_pipe_size');
    expect(keys).toContain('existing_connections');
    expect(isTechnicalComplete(answered.state)).toBe(true);
  });

  it('bangun baru biasa: tidak ada isyarat, tidak ada pertanyaan pipa lama', () => {
    const start = applyTechnicalFacts(
      emptyRequirementState(T0),
      'water_supply_network',
      'spam baru 500 sr, jalur 2 km, beda tinggi 20 m',
    );
    expect(start.state.useCase).not.toHaveProperty('renovationHinted');
    expect(technicalMissing(start.state).map((m) => m.key)).not.toContain('work_type');
  });
});

/**
 * Produksi 2026-11-27: mata air di atas desa tercatat benar sebagai -40 m, lalu barisnya di layar
 * berbunyi "tinggi statis -40 m" — angka bertanda minus adalah cara kode menyimpannya.
 */
describe('beda tinggi negatif terbaca sebagai arah, bukan tanda minus', () => {
  const head = (value: number, locale: 'id' | 'en' = 'id') =>
    formatTechnicalValue(
      { label: 'Tinggi statis', value, unit: 'm', origin: 'known' as const },
      locale,
      'static_head',
    );

  it('sumber di atas: arahnya disebut, minusnya tidak', () => {
    expect(head(-40)).toBe('40 m turun dari sumber');
    expect(head(-40, 'en')).toBe('40 m downhill from the source');
  });

  it('air yang dinaikkan tetap seperti dulu', () => {
    expect(head(40)).toBe('40 m');
    expect(head(12.5)).toBe('12,5 m');
  });
});
