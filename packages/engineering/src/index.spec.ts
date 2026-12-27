/**
 * P6-01a — kontrak registry dan invarian yang berlaku atas SELURUH aturan.
 * docs/ENGINEERING_RULES.md §6 · invarian R-1, P-1.
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_RULES,
  AUTOMATIC_SUPPLY_MAX_WSFU,
  computeHouseDrainage,
  computeSolution,
  ruleStandard,
  RULE_REGISTRY,
  RuleInputError,
  RuleRegistrationError,
  RuleRegistry,
  supplyLoadWsfu,
} from './index.js';

describe('kutipan sumber hitungan', () => {
  // Permintaan pemilik 2026-10-27: hitungan teknis menyebut sumbernya — mula-mula kode
  // plambing yang memberi angkanya, lalu rumusnya sendiri ("tolong sertakan sumber
  // rumusnya biar valid"). Yang punya nama atau dokumen mengutipnya; aritmetika dasar tidak.
  it('aturan yang membaca tabel kode mengutip kodenya', () => {
    expect(ruleStandard('ENG-601')).toBe('UPC Table 702.1');
    expect(ruleStandard('ENG-604')).toBe('UPC Table 703.2');
    // Beban alatnya dari UPC, konversinya ke debit dari kurva IPC — keduanya disebut.
    expect(ruleStandard('ENG-701')).toBe('UPC Table A 103.1; IPC Appendix E, Table E103.3(3)');
    expect(ruleStandard('ENG-801')).toContain('UPC Table A 103.1');
  });

  it('aturan yang memakai rumus bernama mengutip rumusnya', () => {
    expect(ruleStandard('ENG-202')).toBe('Hazen-Williams (SI)');
    expect(ruleStandard('ENG-401')).toBe('Rumus Manning');
    expect(ruleStandard('ENG-403')).toBe('Metode rasional');
    expect(ruleStandard('ENG-411')).toBe('Joukowsky (surja tekanan)');
    expect(ruleStandard('ENG-409')).toBe('Kriteria perencanaan SPAM');
    expect(ruleStandard('ENG-101')).toBe('KP-01 Kriteria Perencanaan Irigasi');
    expect(ruleStandard('ENG-502')).toContain('Noerbambang & Morimura');
    // Ukuran dipilih dari kecepatan (kontinuitas) dan gradien kerugian (Hazen-Williams).
    expect(ruleStandard('ENG-205')).toBe('Persamaan kontinuitas; Hazen-Williams (SI)');
    expect(ruleStandard('ENG-206')).toBe('Daya hidraulik (P = ρ · g · Q · H)');
  });

  it('aritmetika dasar tidak diberi label sumber', () => {
    // Volume kolam = panjang × lebar × tinggi air, dan debit kuras = volume ÷ waktu.
    expect(ruleStandard('ENG-301')).toBeNull();
    expect(ruleStandard('ENG-302')).toBeNull();
    // Debit per riser = debit menit puncak ÷ jumlah riser.
    expect(ruleStandard('ENG-504')).toBeNull();
  });

  // Nama metode dan dokumen yang sudah tercatat di aturannya harus ikut sampai ke layar;
  // aturan baru yang menyebutnya tetapi lupa mengutipnya gagal di sini.
  it('sumber yang sudah tercatat tidak pernah berhenti di kode', () => {
    const named =
      /\b(IPC|UPC|SNI|ISO)\b|Hazen-Williams|Manning|Joukowsky|Noerbambang|KP-01|SPAM|SPALD-T|etode rasional|ontinuitas|koefisien kerugian/;
    const uncited = ALL_RULES.filter(
      (rule) => named.test(rule.sourceReference ?? '') && rule.standard === undefined,
    ).map((rule) => rule.ruleId);
    expect(uncited).toEqual([]);
  });
});

describe('beban alat suplai dari kebutuhan (WSFU)', () => {
  // Produksi 2026-10-27: beban di luar tabel muncul sebagai analisis yang gagal tanpa penjelasan.
  // Beban alat UPC kolom umum: kloset 2,5 + keran 1,0 per toilet.
  it('toilet umum: 143 toilet di atas batas otomatis; 30 toilet (105 WSFU) di dalamnya', () => {
    expect(supplyLoadWsfu({ buildingType: 'public_building', bathrooms: 30 })).toBe(105);
    expect(supplyLoadWsfu({ buildingType: 'public_building', bathrooms: 143 })).toBeGreaterThan(
      AUTOMATIC_SUPPLY_MAX_WSFU,
    );
    expect(supplyLoadWsfu({ buildingType: 'public_building', bathrooms: 24 })).toBe(84);
    // Rumah: 3 kamar mandi (kloset 2,5 + shower 2,0), 3 wastafel 1,0, 1 dapur 1,5 = 18.
    expect(supplyLoadWsfu({ buildingType: 'residential', bathrooms: 3 })).toBe(18);
    expect(supplyLoadWsfu({ buildingType: 'residential', bathrooms: null })).toBe(1.5);
  });

  it('urinoir dan wastafel yang disebut ikut dihitung', () => {
    const base = supplyLoadWsfu({ buildingType: 'place_of_worship', bathrooms: 4 });
    const withUrinals = supplyLoadWsfu({
      buildingType: 'place_of_worship',
      bathrooms: 4,
      urinals: 2,
    });
    expect(withUrinals - base).toBe(6); // 2 × 3 WSFU urinoir kolom pertemuan
  });
});

describe('bangunan sampai batas otomatis selalu selesai dihitung (P42-49)', () => {
  // Gedung yang diterima cakupan tidak boleh gagal di tengah: air bersih DAN pembuangannya.
  const types = [
    'residential',
    'boarding_house',
    'light_commercial',
    'industrial',
    'public_building',
    'place_of_worship',
  ] as const;
  const largest = (buildingType: (typeof types)[number]) => {
    let bathrooms = 1;
    while (
      supplyLoadWsfu({ buildingType, bathrooms: bathrooms + 1 }) <= AUTOMATIC_SUPPLY_MAX_WSFU
    ) {
      bathrooms += 1;
    }
    return bathrooms;
  };

  it.each(types)('%s di 1, 2, dan 4 lantai, semua sumber air', (buildingType) => {
    const bathrooms = largest(buildingType);
    for (const floors of [1, 2, 4]) {
      for (const waterSource of ['rooftop_tank', 'ground_tank', 'pump', 'municipal'] as const) {
        const solution = computeSolution({
          buildingType,
          floors,
          bathrooms,
          basins: null,
          kitchens: null,
          waterSource,
          installationType: 'both',
          floorHeightM: null,
          mainRunMeters: null,
          planLengthM: 40,
          planWidthM: 20,
        });
        expect(solution.mainSize).toBeTruthy();
        expect(solution.overallProvenance).not.toBe('VERIFIED');
      }
      const perFloor = Array.from({ length: floors }, (_, k) => ({
        bathrooms: Math.floor(bathrooms / floors) + (k === 0 ? bathrooms % floors : 0),
        basins: Math.floor(bathrooms / floors) + (k === 0 ? bathrooms % floors : 0),
        kitchens: k === 0 ? 1 : 0,
      }));
      const drainage = computeHouseDrainage({
        bathrooms,
        basins: bathrooms,
        kitchens: 1,
        floors: perFloor,
      } as Parameters<typeof computeHouseDrainage>[0]);
      expect(drainage.soil).not.toBeNull();
      expect(drainage.waste).not.toBeNull();
    }
  });

  it('kantor 18 toilet dan 6 pantry: 108 WSFU → 45,3 gpm = 2,858 l/s', () => {
    expect(supplyLoadWsfu({ buildingType: 'light_commercial', bathrooms: 18, kitchens: 6 })).toBe(
      108,
    );
    const demand = RULE_REGISTRY.latest('ENG-701')!;
    expect(
      demand.compute(
        demand.parseInput({
          waterClosets: 18,
          showers: 18,
          lavatories: 18,
          kitchenSinks: 6,
          wsfuWaterCloset: 2.5,
          wsfuShower: 2,
          wsfuLavatory: 1,
          wsfuKitchenSink: 1.5,
        }),
      ),
    ).toEqual({ wsfu: 108, peakFlowGpm: 45.3, peakFlowLs: 2.858 });
  });
});

describe('registry aturan teknik', () => {
  it('memuat keempat belas aturan', () => {
    expect(ALL_RULES).toHaveLength(86);
    expect(RULE_REGISTRY.all()).toHaveLength(86);
  });

  it('memakai ID + versi yang unik', () => {
    const keys = ALL_RULES.map((r) => `${r.ruleId}@v${r.version}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('setiap aturan punya setidaknya satu test case (invarian R-1)', () => {
    for (const rule of ALL_RULES) {
      expect(rule.testCases.length).toBeGreaterThan(0);
    }
  });

  it('menolak pendaftaran aturan tanpa test case', () => {
    const registry = new RuleRegistry();
    expect(() =>
      registry.register({
        ruleId: 'ENG-999',
        version: 1,
        category: 'load_sizing',
        parseInput: () => ({}),
        compute: () => ({}),
        validationStatus: 'REQUIRES_DOMAIN_VALIDATION',
        testCases: [],
        explain: () => '',
      }),
    ).toThrow(RuleRegistrationError);
  });

  it('menolak mendaftarkan versi yang sama dua kali', () => {
    const registry = new RuleRegistry();
    const rule = ALL_RULES[0]!;
    registry.register(rule);
    expect(() => registry.register(rule)).toThrow(/sudah terdaftar/);
  });

  it('semua 86 aturan (12 bangunan + 5 irigasi + 8 bertekanan + 4 kolam + 3 hidroponik + 21 gravitasi/jaringan + 6 gedung bertingkat + 7 pembuangan rumah + 14 air bersih rumah + 3 tempat ibadah + 4 renovasi) masih menunggu validasi ahli domain (OQ-06)', () => {
    expect(RULE_REGISTRY.awaitingValidation()).toHaveLength(86);
  });

  it('tidak ada aturan VALIDATED tanpa jejak sumber (invarian P-1)', () => {
    for (const rule of ALL_RULES) {
      if (rule.validationStatus === 'VALIDATED') {
        expect(rule.sourceReference).toBeDefined();
        expect(rule.validatedBy).toBeDefined();
      }
    }
  });

  it('setiap aturan mencatat dari mana angkanya berasal', () => {
    for (const rule of ALL_RULES) {
      expect(rule.sourceReference, `${rule.ruleId} tanpa sourceReference`).toBeTruthy();
    }
  });

  it('latest mengembalikan versi tertinggi', () => {
    expect(RULE_REGISTRY.latest('ENG-003')?.version).toBe(2);
    // Aturan yang dihapus (ENG-002, ENG-009, ENG-011) tidak terdaftar lagi.
    expect(RULE_REGISTRY.latest('ENG-009')).toBeNull();
    expect(RULE_REGISTRY.latest('ENG-999')).toBeNull();
  });
});

describe('test case setiap aturan benar-benar lulus', () => {
  // Inti pengujian engine: test case yang dideklarasikan aturan DIJALANKAN, bukan
  // sekadar didata. Aturan yang test case-nya bohong lebih buruk daripada tanpa tes.
  for (const rule of ALL_RULES) {
    for (const testCase of rule.testCases) {
      it(`${rule.ruleId}: ${testCase.name}`, () => {
        const parsed = rule.parseInput(testCase.input);
        expect(rule.compute(parsed)).toEqual(testCase.expected);
      });
    }
  }
});

describe('kemurnian compute', () => {
  it('masukan sama selalu menghasilkan keluaran sama', () => {
    for (const rule of ALL_RULES) {
      const first = rule.compute(rule.parseInput(rule.testCases[0]!.input));
      const second = rule.compute(rule.parseInput(rule.testCases[0]!.input));
      expect(second).toEqual(first);
    }
  });

  it('explain menghasilkan kalimat untuk setiap aturan', () => {
    for (const rule of ALL_RULES) {
      const input = rule.parseInput(rule.testCases[0]!.input);
      const text = rule.explain(input, rule.compute(input));
      expect(text.length, `${rule.ruleId} tanpa penjelasan`).toBeGreaterThan(10);
    }
  });
});

describe('judul langkah hitung', () => {
  it('setiap aturan terdaftar punya judul yang bisa dibaca pengguna', async () => {
    const { hasStepTitle, ruleStepTitle } = await import('./index.js');
    for (const rule of ALL_RULES) {
      expect(hasStepTitle(rule.ruleId), rule.ruleId).toBe(true);
      expect(ruleStepTitle(rule.ruleId, 'id')).not.toMatch(/ENG-/);
    }
  });
});

/**
 * Masukan di luar domain adalah GALAT MASUKAN, bukan gangguan layanan (smoke test 13 Nov 2026,
 * temuan 3: nol titik air membuat ENG-704 melempar dan API menjawab "layanan sedang tidak
 * tersedia, coba lagi" — pengguna disuruh mengulang selamanya atas data yang tidak akan berubah).
 * Setiap aturan diuji dengan masukan rusak: ia boleh menolak, tetapi penolakannya harus
 * `RuleInputError` supaya lapisan API bisa memetakannya ke galat validasi.
 */
describe('masukan di luar domain ditolak sebagai RuleInputError', () => {
  const hostile = (input: unknown): readonly unknown[] => {
    const cases: unknown[] = [{}, null, undefined, [], 'x', 0, -1];
    if (input !== null && typeof input === 'object') {
      const entries = Object.entries(input as Record<string, unknown>);
      for (const [key, value] of entries) {
        for (const broken of typeof value === 'number'
          ? [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e12]
          : typeof value === 'string'
            ? ['', 'tidak ada', '???']
            : typeof value === 'boolean'
              ? [null]
              : [null]) {
          cases.push({ ...(input as Record<string, unknown>), [key]: broken });
        }
        // Field yang hilang sama sekali.
        cases.push(Object.fromEntries(entries.filter(([k]) => k !== key)));
      }
    }
    return cases;
  };

  for (const rule of ALL_RULES) {
    it(`${rule.ruleId} v${rule.version}`, () => {
      for (const input of hostile(rule.testCases[0]!.input)) {
        try {
          const parsed = rule.parseInput(input);
          const output = rule.compute(parsed);
          rule.explain(parsed, output);
        } catch (error) {
          expect(
            error,
            `${rule.ruleId} menolak ${JSON.stringify(input)} dengan ${String(error)}`,
          ).toBeInstanceOf(RuleInputError);
        }
      }
    });
  }
});

describe('sambungan kloset di gedung besar (P42-49)', () => {
  it('80 kamar mandi: jalurnya 5", tiap kloset tetap 4"', () => {
    const drainage = computeHouseDrainage({ bathrooms: 80, basins: 80, kitchens: 1 });
    expect(drainage.soil?.size).toBe('5"');
    expect(drainage.fixtures.find((f) => f.fixture === 'water_closet')?.size).toBe('4"');
  });
});
