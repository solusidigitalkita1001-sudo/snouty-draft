import { describe, expect, it } from 'vitest';
import type { CaseId } from './profiles.js';
import { extractTechnicalContext } from './extractor.js';

const facts = (message: string, caseId: CaseId | null = null) =>
  Object.fromEntries(extractTechnicalContext(message, caseId).map((f) => [f.key, f.value]));

describe('extractTechnicalContext — English', () => {
  it('reads flow, distance and a destination-higher head from a transfer sentence', () => {
    const f = facts(
      'transfer water from a well to a tank, 5 liters per second, 800 m, 12 m higher',
      'pump_transfer',
    );
    expect(f).toMatchObject({ design_flow: 5, route_length: 800, static_head: 12 });
  });

  it('reads a river that is lower than the destination as a positive head', () => {
    expect(facts('the river is 4 meters lower, 150 metres away', 'pump_transfer')).toMatchObject({
      static_head: 4,
      route_length: 150,
      source_type: 'Sungai / saluran',
    });
  });

  it('reads pond dimensions and depth', () => {
    expect(facts('fish pond 4 x 4 m, 1.2 m deep', 'fish_pond')).toMatchObject({
      pond_length: 4,
      pond_width: 4,
      pond_depth: 1.2,
    });
    expect(facts('a pond 4 by 3 meters', 'fish_pond')).toMatchObject({
      pond_length: 4,
      pond_width: 3,
    });
  });

  it('reads pond sides stated one by one, and leaves a stated route length alone', () => {
    expect(
      facts('panjang 4 meter lebar 3 meter dalam air 1 meter, 2 kolam', 'fish_pond'),
    ).toMatchObject({
      pond_length: 4,
      pond_width: 3,
      pond_depth: 1,
      number_of_ponds: 2,
    });
    // "panjang jalur" tetap panjang jalur: hanya kata "kolam" boleh berdiri di antara penanda
    // dan angkanya.
    expect(facts('kolam 5 x 8 m, panjang jalur 30 meter', 'fish_pond')).toMatchObject({
      pond_length: 5,
      pond_width: 8,
      route_length: 30,
    });
    expect(facts('a pond 4 m wide, lebar kolam tidak disebut', 'fish_pond')).toMatchObject({
      pond_width: 4,
    });
  });

  it('membaca jumlah turunan talang yang disebut pengguna', () => {
    expect(facts('atap gudang 2 ha, talangnya turun di 6 titik', 'stormwater')).toMatchObject({
      downspouts: 6,
      catchment_surface: 'Atap bangunan',
    });
    expect(facts('air hujan atap 1 ha dengan 4 turunan talang', 'stormwater')).toMatchObject({
      downspouts: 4,
    });
    // Bukan kasus air hujan: "4 turunan" tidak berarti apa pun di sini.
    expect(facts('sawah 40 x 60 meter', 'irrigation')).not.toHaveProperty('downspouts');
  });

  it('reads catchment area and slope for stormwater', () => {
    expect(
      facts('rainwater drainage for a 2 hectare parking lot, slope 1%', 'stormwater'),
    ).toMatchObject({ catchment_area: 2, slope: 1, fluid_type: 'Air hujan' });
  });

  // Produksi 2026-10-27: "gudang baru 40 x 60 meter, mau pasang pipa air hujan dari atap" tercatat
  // panjang/lebar lahan, lalu luas tangkapannya ditanyakan dalam hektar.
  it('two sides in a stormwater case are the catchment they drain', () => {
    const out = facts(
      'gudang baru 40 x 60 meter, mau pasang pipa air hujan dari atap',
      'stormwater',
    );
    expect(out).toMatchObject({ catchment_area: 0.24, fluid_type: 'Air hujan' });
    expect(out).not.toHaveProperty('field_length');
    expect(out).not.toHaveProperty('field_width');
    expect(facts('gorong-gorong di bawah tangkapan 50 x 50 m', 'culvert')).toMatchObject({
      catchment_area: 0.25,
    });
    // Atapnya disebut, jadi airnya turun lewat talang — bukan mengalir ke satu saluran (OQ-86).
    expect(out).toMatchObject({ catchment_surface: 'Atap bangunan' });
    expect(facts('air hujan dari halaman parkir 2 ha', 'stormwater')).toMatchObject({
      catchment_surface: 'Permukaan tanah',
    });
    // Lahan irigasi tetap panjang × lebar lahan: luasnya dipakai lain.
    expect(facts('sawah 40 x 60 meter', 'irrigation')).toMatchObject({
      field_length: 40,
      field_width: 60,
    });
  });

  it('Indonesian "jalan desa lebar 6 meter": the width belongs to the road, not the route length', () => {
    const out = facts('mau pasang gorong-gorong lewat jalan desa lebar 6 meter', 'culvert');
    expect(out).toMatchObject({ road_width: 6 });
    expect(out).not.toHaveProperty('route_length');
  });

  it('reads road width and traffic for a culvert', () => {
    expect(facts('culvert under a 6 m road for trucks', 'culvert')).toMatchObject({
      road_width: 6,
      traffic_load: 'Truk / berat',
    });
  });

  it('reads connections and main line length for a housing estate', () => {
    expect(
      facts('housing estate with 40 houses, 300 m main line', 'residential_cluster'),
    ).toMatchObject({ number_of_connections: 40, route_length: 300 });
  });

  it('reads well depth, floors and flow in other units', () => {
    expect(facts('a 60 m deep borehole, 18 m3/h', 'well_distribution')).toMatchObject({
      well_depth: 60,
      design_flow: 5,
    });
    expect(facts('a 5 storey building with 10 bathrooms')).toMatchObject({
      building_floors: 5,
      bathrooms: 10,
    });
  });

  it('does not read "without a pump" as a pump request', () => {
    expect(facts('gravity only, without a pump')).toMatchObject({ pump_required: false });
  });
});

describe('extractTechnicalContext — Indonesian unchanged', () => {
  it('still reads the original phrasing', () => {
    expect(facts('sungai 150 m, 4 m lebih rendah, debit 5 liter per detik')).toMatchObject({
      static_head: 4,
      route_length: 150,
      design_flow: 5,
      source_type: 'Sungai / saluran',
    });
    expect(facts('kolam 4 x 4 m, kedalaman 1,2 m', 'fish_pond')).toMatchObject({
      pond_length: 4,
      pond_width: 4,
      pond_depth: 1.2,
    });
    expect(facts('perumahan 40 unit, jalur 300 m')).toMatchObject({
      number_of_connections: 40,
      route_length: 300,
    });
  });
});

describe('extractTechnicalContext — beda tinggi (laporan pemilik 2026-10-08)', () => {
  it('penanda netral "beda tinggi 15 m" dari sumur ke tandon → +15 (air dinaikkan), bukan −15', () => {
    expect(
      facts('transfer air dari sumur bor ke tandon jarak 300 m beda tinggi 15 m', 'pump_transfer'),
    ).toMatchObject({ static_head: 15, route_length: 300 });
  });

  it('angka tanpa satuan di ujung klausa tetap terbaca, yang diikuti benda lain tidak (P42-36)', () => {
    expect(
      facts('sumber PDAM jarak 16 meter, beda tinggi 0', 'water_supply_network'),
    ).toMatchObject({
      static_head: 0,
    });
    expect(
      facts('beda tinggi 3 rumah di ujung belum tahu', 'water_supply_network').static_head,
    ).toBeUndefined();
  });

  it('"ubah beda tingginya jadi 20 meter" mengubah beda tinggi, bukan panjang jalur', () => {
    const f = facts('ubah beda tingginya jadi 20 meter', 'pump_transfer');
    expect(f).toMatchObject({ static_head: 20 });
    expect(f).not.toHaveProperty('route_length');
  });

  it('air yang dipompa dinaikkan bila beda tingginya tanpa subjek; subjek yang disebut tetap menang', () => {
    for (const text of [
      'I need to pump water from a river, 2 l/s, 150 m away, 10 m higher',
      'mau pompa air dari sungai, debit 2 l/s, jarak 150 m, 10 m lebih tinggi',
      'mau mompa dari sungai, jarak 150 m, lebih tinggi 10 m',
      '10 m lebih tinggi',
    ]) {
      expect(facts(text, 'pump_transfer'), text).toMatchObject({ static_head: 10 });
    }
    for (const text of [
      'mau pompa air ke rumah, sumbernya 10 m lebih tinggi',
      'dari mata air 150 m, 10 m lebih tinggi',
      'dari mata air 150 m, 10 m lebih tinggi, perlu pompa air ga?',
    ]) {
      expect(facts(text, 'pump_transfer'), text).toMatchObject({ static_head: -10 });
    }
  });

  it('"lebih rendah/lebih tinggi" tetap menentukan arah dari subjek kalimat', () => {
    expect(facts('sungainya 4 m lebih rendah', 'pump_transfer')).toMatchObject({ static_head: 4 });
    expect(facts('sumbernya 6 m lebih tinggi', 'pump_transfer')).toMatchObject({ static_head: -6 });
  });

  /**
   * Produksi 2026-11-27: "jaringan air bersih desa, 300 rumah, sumber mata air di atas
   * permukiman, beda tinggi 40 meter turun ke permukiman" dibaca sebagai angkat 40 m, dan
   * jawabannya pompa 143 m untuk desa yang airnya justru mengalir sendiri.
   */
  it('penanda netral dengan arah menurun berarti gravitasi', () => {
    expect(facts('beda tinggi 40 meter turun ke permukiman', 'water_supply_network')).toMatchObject(
      { static_head: -40 },
    );
    expect(facts('elevasi 25 m menurun ke desa', 'water_supply_network')).toMatchObject({
      static_head: -25,
    });
    expect(
      facts('elevation difference 30 m dropping to the village', 'water_supply_network'),
    ).toMatchObject({ static_head: -30 });
  });

  it('"turun 30 meter" dari sumbernya berarti gravitasi (uji 2026-12-30)', () => {
    expect(
      facts('jaringan air dari mata air, jarak 2 km turun 30 meter', 'water_supply_network'),
    ).toMatchObject({ static_head: -30, route_length: 2000 });
    expect(facts('talang turun 4 meter', 'stormwater')['static_head']).toBeUndefined();
  });

  it('luas yang ditulis dengan kata dan jumlah baris hidroponik terbaca (uji 2026-12-30)', () => {
    expect(facts('kebun setengah hektar', 'irrigation')).toMatchObject({ total_area: 0.5 });
    expect(facts('sawah satu setengah hektar', 'irrigation')).toMatchObject({ total_area: 1.5 });
    expect(facts('lahan sehektar', 'irrigation')).toMatchObject({ total_area: 1 });
    expect(facts('hidroponik 6 baris panjang 10 meter', 'hydroponic')).toMatchObject({
      gully_count: 6,
      gully_length: 10,
    });
  });

  it('penanda netral tanpa arah tetap berarti dinaikkan', () => {
    expect(facts('beda tinggi 12,5 meter', 'pump_transfer')).toMatchObject({ static_head: 12.5 });
    expect(facts('beda tinggi 20 meter ke tandon atas', 'pump_transfer')).toMatchObject({
      static_head: 20,
    });
    expect(facts('naik 15 m', 'pump_transfer')).toMatchObject({ static_head: 15 });
  });
});

describe('extractTechnicalContext — temuan smoke 2026-10-16', () => {
  it('"tinggi lantai 4 m" bukan panjang jalur: menjadi tinggi bangunan 8 × 4 m', () => {
    const f = facts(
      'gedung kantor 8 lantai, 4 toilet per lantai, tinggi lantai 4 m, air dari pdam ke tangki bawah',
      'multistorey_building_water',
    );
    expect(f).toMatchObject({ building_floors: 8, building_height: 32 });
    expect(f).not.toHaveProperty('route_length');
  });

  it('"tandon di bukit 40 meter" adalah beda tinggi, bukan panjang jalur', () => {
    const f = facts(
      'transfer air dari sungai ke tandon di bukit 40 meter, jarak 500 m, debit 5 liter per detik',
      'pump_transfer',
    );
    expect(f).toMatchObject({ static_head: 40, route_length: 500, design_flow: 5 });
  });
});

describe('extractTechnicalContext — audit PDAM 2026-10-16: angka pengguna dipertahankan', () => {
  it('"1.500 meter" adalah 1 500 m, bukan 1,5 m; "1,5 km" adalah 1 500 m; "2.000 sambungan" 2 000', () => {
    expect(
      facts('jaringan distribusi pdam, pipa induk 1.500 meter', 'water_supply_network'),
    ).toMatchObject({
      route_length: 1500,
    });
    expect(facts('pipa transmisi 1,5 km', 'water_supply_network')).toMatchObject({
      route_length: 1500,
    });
    expect(facts('spam untuk 2.000 sambungan rumah', 'water_supply_network')).toMatchObject({
      number_of_connections: 2000,
    });
    expect(facts('beda tinggi 12,5 meter', 'pump_transfer')).toMatchObject({ static_head: 12.5 });
    expect(facts('debit 2.5 liter per detik', 'pump_transfer')).toMatchObject({ design_flow: 2.5 });
  });
});

describe('extractTechnicalContext — jaringan PDAM: tekanan sumber dan jumlah cabang', () => {
  it('"tekanan pdam 1,5 bar" adalah tekanan sumber; "butuh 2 bar di ujung" tekanan yang dibutuhkan; "bercabang 4"', () => {
    const f = facts(
      'spam pdam 500 sambungan rumah, pipa induk 1.500 meter, beda tinggi 20 m, jalurnya bercabang 4, tekanan pdam 1,5 bar, pakai hdpe',
      'water_supply_network',
    );
    expect(f).toMatchObject({
      number_of_connections: 500,
      route_length: 1500,
      static_head: 20,
      number_of_branches: 4,
      source_pressure: 1.5,
    });
    expect(f).not.toHaveProperty('required_pressure');
    expect(facts('di ujung butuh 2 bar, 4 cabang', 'water_supply_network')).toMatchObject({
      required_pressure: 2,
      number_of_branches: 4,
    });
    expect(facts('mains pressure 3 bar, 6 branches', 'water_supply_network')).toMatchObject({
      source_pressure: 3,
      number_of_branches: 6,
    });
  });
});

describe('extractTechnicalContext — audit 2026-10-19: kolam sebagai tujuan, bukan sumber', () => {
  const source = (text: string) =>
    extractTechnicalContext(text).find((f) => f.key === 'source_type')?.value;

  it('"kolam lele 10 kolam" tidak mencatat sumber air', () => {
    expect(source('kolam lele 10 kolam, butuh pipa apa?')).toBeUndefined();
    expect(source('10 fish ponds, which pipe?')).toBeUndefined();
  });

  it('kolam yang disebut sebagai asal air tetap sumber', () => {
    expect(source('air dari kolam ke sawah 200 m')).toBe('Embung / kolam');
    expect(source('sumber airnya embung, jarak 300 m')).toBe('Embung / kolam');
    expect(source('water from a pond to the field')).toBe('Embung / kolam');
  });
});

describe('extractTechnicalContext — simulasi 2026-10-19: tinggi tandon tujuan', () => {
  const elevation = (text: string) =>
    extractTechnicalContext(text, 'well_distribution').find((f) => f.key === 'tank_elevation')
      ?.value;

  it('"tandon atas rumah setinggi 7 meter" dan "tinggi toren 6 m" terbaca', () => {
    expect(
      elevation('sumur bor 40 meter ke tandon atas rumah setinggi 7 meter, jarak 15 meter'),
    ).toBe(7);
    expect(elevation('tinggi toren 6 m dari tanah')).toBe(6);
    expect(elevation('pump to a tank at 12 m height')).toBe(12);
  });

  it('jarak dan beda tinggi bukan tinggi tandon', () => {
    expect(elevation('sumur bor 40 meter ke tandon atas rumah, jarak 15 meter')).toBeUndefined();
    expect(
      elevation('dari tandon bawah ke tandon atas, jarak 100 meter, beda tinggi 15 meter'),
    ).toBeUndefined();
  });
});

describe('extractTechnicalContext — produksi 2026-10-26: unit per lantai dan tinggi lantai', () => {
  const read = (text: string, key: string, floors?: number) =>
    extractTechnicalContext(text, 'multistorey_building_water', floors).find((f) => f.key === key)
      ?.value;

  it('titik air per unit dikali jumlah unit per lantai', () => {
    const text = 'gedung apartemen 12 lantai, 4 unit per lantai, tiap unit 2 kamar mandi';
    expect(read(text, 'bathrooms_per_floor')).toBe(8);
    expect(read(text, 'building_floors')).toBe(12);
    // "4 unit" sudah terpakai sebagai unit per lantai, bukan jumlah sambungan.
    expect(read(text, 'number_of_connections')).toBeUndefined();
  });

  it('titik air per lantai tanpa unit tetap apa adanya', () => {
    expect(read('gedung 8 lantai, 6 kamar mandi per lantai', 'bathrooms_per_floor')).toBe(6);
  });

  /**
   * Produksi 2026-11-27: "gedung 12 lantai, tiap lantai 4 kamar mandi dan 2 wastafel" — kamar
   * mandinya terbaca per lantai, wastafelnya jatuh ke jumlah TOTAL gedung dan kartu menanyakan
   * wastafel per lantai yang baru saja disebut pengguna.
   */
  it('satu penanda per lantai menaungi semua angka di klausanya', () => {
    const text = 'gedung 12 lantai, tiap lantai 4 kamar mandi dan 2 wastafel';
    expect(read(text, 'bathrooms_per_floor')).toBe(4);
    expect(read(text, 'basins_per_floor')).toBe(2);
    expect(read(text, 'basins')).toBeUndefined();
  });

  it('urutan terbalik dan bahasa Inggris ikut', () => {
    expect(read('8 kamar mandi per lantai', 'bathrooms_per_floor')).toBe(8);
    const en = 'office tower, 10 floors, each floor 6 toilets and 3 basins';
    expect(read(en, 'bathrooms_per_floor')).toBe(6);
    expect(read(en, 'basins_per_floor')).toBe(3);
  });

  it('"total" mengakhiri naungan per lantai', () => {
    const text = 'gedung 10 lantai, tiap lantai 4 kamar mandi, wastafel 20 total';
    expect(read(text, 'bathrooms_per_floor')).toBe(4);
    expect(read(text, 'basins_per_floor')).toBeUndefined();
  });

  it('tinggi per lantai menjadi tinggi bangunan dengan lantai yang sudah tercatat', () => {
    expect(read('tinggi per lantai 3,2 meter', 'building_height', 12)).toBe(38.4);
    expect(read('tinggi per lantai 3,2 meter', 'route_length', 12)).toBeUndefined();
    // Tanpa jumlah lantai di mana pun, tidak ada tinggi bangunan yang dikarang.
    expect(read('tinggi per lantai 3,2 meter', 'building_height')).toBeUndefined();
  });
});

describe('produksi 2026-10-26: tiang toren bukan panjang jalur', () => {
  it('"toren 10 kubik di atas tower 9 meter" → ketinggian tandon, bukan jalur', () => {
    const read = facts(
      'sumber airnya dari sumur dalam komunal, ada toren 10 kubik di atas tower 9 meter',
      'residential_cluster',
    );
    expect(read['tank_elevation']).toBe(9);
    expect(read['route_length']).toBeUndefined();
  });

  it('panjang jalur yang memang disebut tetap terbaca', () => {
    expect(facts('jalan utamanya 1,2 km', 'residential_cluster')['route_length']).toBe(1200);
  });
});

/**
 * Debit banjir dan debit saluran besar disebut dalam meter kubik per detik. "gorong-gorong di
 * bawah jalan desa, lebar jalan 6 m, debit banjir 0,8 m3 per detik" (produksi 2026-11-27): lebar
 * jalannya tercatat, debitnya hilang — lalu ditanya ulang sebagai pertanyaan pertama.
 */
describe('debit dalam meter kubik per detik', () => {
  const cases: readonly (readonly [string, number])[] = [
    ['gorong-gorong, debit banjir 0,8 m3 per detik', 800],
    ['saluran dengan debit 1,2 m³/s', 1200],
    ['debit rencana 0,05 m3/detik', 50],
    ['culvert with a design flow of 2 cubic meters per second', 2000],
    ['debit 0,35 kubik per detik', 350],
  ];
  for (const [text, lps] of cases) {
    it(text, () => {
      expect(facts(text, 'culvert')).toMatchObject({ design_flow: lps });
    });
  }

  it('meter kubik per jam tetap dibaca sebagai per jam', () => {
    expect(facts('pompa 18 m3/jam', 'pump_transfer')).toMatchObject({ design_flow: 5 });
  });

  it('liter per detik tidak terpengaruh', () => {
    expect(facts('debit 8 l/s', 'culvert')).toMatchObject({ design_flow: 8 });
  });
});

/**
 * "saluran drainase perumahan, debit 1,2 m³/s, kemiringan 0,3 persen" (produksi 2026-11-27):
 * debitnya tercatat, kemiringannya hilang — "persen" ditulis penuh hanya terdaftar dalam bahasa
 * Inggris ("percent"), padahal kalimatnya Indonesia.
 */
describe('kemiringan dengan "persen" ditulis penuh', () => {
  it('kemiringan 0,3 persen', () => {
    expect(
      facts('saluran drainase, debit 50 l/s, kemiringan 0,3 persen', 'gravity_drainage'),
    ).toMatchObject({ slope: 0.3 });
  });

  it('1,5 persen slope dalam urutan terbalik', () => {
    expect(facts('a 1.5 percent slope along the drain', 'gravity_drainage')).toMatchObject({
      slope: 1.5,
    });
  });

  it('tanda % tetap terbaca', () => {
    expect(facts('kemiringan 2%', 'gravity_drainage')).toMatchObject({ slope: 2 });
  });
});

/** Jumlah lantai tidak pernah pecahan (produksi 2026-11-27: "rumah 1,5 lantai" → 5 lantai). */
describe('jumlah lantai dan pecahan', () => {
  it('"1,5 lantai" tidak diambil', () => {
    expect(
      facts('rumah 1,5 lantai, 2 kamar mandi', 'multistorey_building_water')['building_floors'],
    ).toBeUndefined();
  });

  it('angka bulat tetap terbaca', () => {
    expect(facts('gedung 12 lantai', 'multistorey_building_water')).toMatchObject({
      building_floors: 12,
    });
    expect(facts('office tower, 18 floors', 'multistorey_building_water')).toMatchObject({
      building_floors: 18,
    });
  });

  it('desimal lain di kalimat yang sama tidak mengganggu', () => {
    expect(
      facts('gedung 8 lantai, tinggi tiap lantai 3,5 m', 'multistorey_building_water'),
    ).toMatchObject({
      building_floors: 8,
    });
  });
});

describe('air minum ternak (OQ-109)', () => {
  it('jumlah ekor dicatat, dengan atau tanpa pemisah ribuan — hanya di kasus ternak', () => {
    expect(facts('kandang ayam 3000 ekor pakai nipple minum', 'livestock_water')).toMatchObject({
      livestock_count: 3000,
    });
    expect(facts('ayam petelur 12.500 ekor', 'livestock_water')).toMatchObject({
      livestock_count: 12500,
    });
    expect(facts('nipple line for 4000 birds', 'livestock_water')).toMatchObject({
      livestock_count: 4000,
    });
    expect(facts('kolam lele isi 3000 ekor', 'fish_pond')).not.toHaveProperty('livestock_count');
  });

  it('debit per jam dibaca sebagai debit; kebutuhan per hari tidak, karena itu volume', () => {
    expect(facts('butuh 900 liter per jam', 'livestock_water')).toMatchObject({
      design_flow: 0.25,
    });
    expect(facts('kebutuhannya 600 liter per hari', 'livestock_water')).not.toHaveProperty(
      'design_flow',
    );
  });
});

describe('jumlah yang disebut sesudah bendanya (2026-12-30)', () => {
  it('"kolamnya jadi 2" sama dengan "jadi 2 kolam"', () => {
    expect(facts('kolamnya jadi 2', 'fish_pond')).toMatchObject({ number_of_ponds: 2 });
    expect(facts('kolamnya jadi 5 aja', 'fish_pond')).toMatchObject({ number_of_ponds: 5 });
    expect(facts('talangnya jadi 8', 'hydroponic')).toMatchObject({ gully_count: 8 });
  });

  it('angka yang bersatuan bukan jumlah', () => {
    for (const said of [
      'kolamnya jadi 2 meter',
      'kolamnya jadi 2,5 m',
      'kolamnya jadi 4 x 6 meter',
    ])
      expect(facts(said, 'fish_pond')).not.toHaveProperty('number_of_ponds');
    expect(facts('rumahnya jadi 2 lantai')).not.toHaveProperty('number_of_connections');
  });
});
