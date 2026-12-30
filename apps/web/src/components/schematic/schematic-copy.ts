/**
 * Teks skema (layar 09 dan pratinjau layar 06), apa adanya dari desain.
 *
 * Dua penegasan di `MANDATORY_NOTES` **tidak boleh diparafrase dan tidak boleh
 * disembunyikan** (invarian S-1). Keduanya bukan disclaimer hukum yang ditempel
 * belakangan, melainkan pernyataan tepat tentang apa yang sistem memang tahu: ia tidak
 * punya denah bangunan, jadi ia tidak tahu posisi fisik apa pun.
 */

import type { Locale } from '@snouty/shared-types';
import { pickCopy, type CopyShape } from '../copy';

export const SCHEMATIC_COPY = {
  title: 'Skema Instalasi',
  routeListTitle: 'DAFTAR JALUR',
  titleBlockLabels: {
    drawing: 'GAMBAR',
    scale: 'SKALA',
    floorHeight: 'TINGGI LANTAI',
    basis: 'DASAR',
    source: 'SUMBER',
  },
  legend: [
    { label: 'Jalur utama & riser', role: 'main' as const },
    { label: 'Cabang per lantai', role: 'branch' as const },
    { label: 'Sambungan fixture', role: 'fixture_connection' as const },
    { label: 'Tee + reducer', role: 'fitting' as const },
  ],
  groundLabel: '±0.00 MUKA TANAH',
  /** Memindahkan titik air ke lantai lain (pemilik 2026-12-10). */
  move: {
    hint: 'Seret titik air ke lantai lain, atau ketuk titiknya lalu pilih lantainya.',
    recalculating: 'Menghitung ulang ukuran pipa…',
    pick: (name: string) => `Pindahkan ${name.trim()}`,
    to: (kind: 'bathrooms' | 'basins' | 'kitchens' | 'taps' | 'washingMachines') =>
      `Pindahkan 1 ${
        {
          bathrooms: 'kamar mandi',
          basins: 'wastafel',
          kitchens: 'dapur',
          taps: 'keran',
          washingMachines: 'mesin cuci',
        }[kind]
      } ke`,
    floor: (level: number) => `Lantai ${level}`,
  },
  /** Denah cluster yang bisa digeser (pemilik 2026-12-26). */
  plan: {
    hint: 'Geser rumah, titik belok, atau jalur pipanya. Rumah yang tersambung ke jalur itu ikut bergeser. Satu kotak = 5 m.',
    main: 'Pipa utama',
    connections: (houses: number) => `Sambungan ke ${houses} rumah`,
    pump: 'Pompa',
    sizePending: 'menunggu dihitung ulang',
    house: (n: number) => `Rumah ${n}`,
    point: (n: number) => `Titik pipa ${n}`,
    segment: (n: number) => `Jalur pipa ${n}`,
    source: (name: string) => `Sumber air ${name}`,
    turn: 'Putar 90°',
    addBend: 'Tambah belokan',
    removePoint: 'Hapus titik ini',
    zoomIn: 'Perbesar denah',
    zoomOut: 'Perkecil denah',
    pondHint:
      'Geser kolam, sumber air, pipa, atau saluran buangnya. Ketuk pipanya untuk menambah belokan. Satu kotak = 5 m.',
    pondInlet: 'Pipa masuk',
    pondDrain: 'Pipa kuras',
    pond: (n: number) => `Kolam ${n}`,
    channel: 'Saluran buang',
    channelPoint: (n: number) => `Ujung saluran buang ${n}`,
    pondSaving: 'Menghitung ulang bahannya…',
    save: 'Hitung ulang dengan denah ini',
    cancel: 'Batalkan',
    reset: 'Kembalikan denah awal',
    saving: 'Menghitung ulang ukuran pipa…',
    failed: 'Denahnya belum terhitung. Coba lagi.',
  },
  /** Alternatif teks untuk pembaca layar (§8) — ringkasan terstruktur, bukan "gambar". */
  ariaIntro: 'Skema instalasi air bersih, disajikan sebagai daftar jalur per lantai.',
  flowAriaIntro: 'Skema aliran instalasi, dari sumber sampai titik ujung.',
  textAlternative: 'Uraian skema dalam teks',
  flowLegend: [
    { label: 'Jalur utama & riser', role: 'main' as const },
    { label: 'Cabang', role: 'branch' as const },
    { label: 'Sambungan titik', role: 'fixture_connection' as const },
  ],
  flowRoles: {
    main: 'Jalur utama',
    riser: 'Riser',
    branch: 'Cabang',
    drain: 'Saluran',
    fixture_connection: 'Sambungan titik',
  },
} as const;

export const SCHEMATIC_COPY_EN: CopyShape<typeof SCHEMATIC_COPY> = {
  title: 'Installation Schematic',
  routeListTitle: 'ROUTE LIST',
  titleBlockLabels: {
    drawing: 'DRAWING',
    scale: 'SCALE',
    floorHeight: 'FLOOR HEIGHT',
    basis: 'BASIS',
    source: 'SOURCE',
  },
  legend: [
    { label: 'Main line & riser', role: 'main' },
    { label: 'Branch per floor', role: 'branch' },
    { label: 'Fixture connection', role: 'fixture_connection' },
    { label: 'Tee + reducer', role: 'fitting' },
  ],
  groundLabel: '±0.00 GROUND LEVEL',
  move: {
    hint: 'Drag a fixture to another floor, or tap it and pick the floor.',
    recalculating: 'Recalculating the pipe sizes…',
    pick: (name: string) => `Move ${name.trim()}`,
    to: (kind: 'bathrooms' | 'basins' | 'kitchens' | 'taps' | 'washingMachines') =>
      `Move 1 ${
        {
          bathrooms: 'bathroom',
          basins: 'basin',
          kitchens: 'kitchen',
          taps: 'tap',
          washingMachines: 'washing machine',
        }[kind]
      } to`,
    floor: (level: number) => `Floor ${level}`,
  },
  plan: {
    hint: 'Drag a house, a bend, or a run of pipe. Houses connected to that run move with it. One square = 5 m.',
    main: 'Main pipe',
    connections: (houses: number) => `Connections to ${houses} houses`,
    pump: 'Pump',
    sizePending: 'waiting to be recalculated',
    house: (n: number) => `House ${n}`,
    point: (n: number) => `Pipe point ${n}`,
    segment: (n: number) => `Pipe run ${n}`,
    source: (name: string) => `Water source ${name}`,
    turn: 'Turn 90°',
    addBend: 'Add a bend',
    removePoint: 'Remove this point',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    pondHint:
      'Drag a pond, the water source, the pipe, or the discharge channel. Tap the pipe to add a bend. One square = 5 m.',
    pondInlet: 'Inlet pipe',
    pondDrain: 'Drain pipe',
    pond: (n: number) => `Pond ${n}`,
    channel: 'Discharge channel',
    channelPoint: (n: number) => `Discharge channel end ${n}`,
    pondSaving: 'Recalculating the materials…',
    save: 'Recalculate with this plan',
    cancel: 'Discard',
    reset: 'Restore the original plan',
    saving: 'Recalculating the pipe sizes…',
    failed: 'The plan was not calculated. Try again.',
  },
  ariaIntro: 'Clean water installation schematic, presented as a list of routes per floor.',
  flowAriaIntro: 'Installation flow schematic, from the source to the end points.',
  textAlternative: 'Schematic described in text',
  flowLegend: [
    { label: 'Main line & riser', role: 'main' },
    { label: 'Branch', role: 'branch' },
    { label: 'Outlet connection', role: 'fixture_connection' },
  ],
  flowRoles: {
    main: 'Main line',
    riser: 'Riser',
    branch: 'Branch',
    drain: 'Drain',
    fixture_connection: 'Outlet connection',
  },
};

export function schematicCopy(locale: Locale): CopyShape<typeof SCHEMATIC_COPY> {
  return pickCopy(locale, SCHEMATIC_COPY, SCHEMATIC_COPY_EN);
}

/** Invarian S-1 — tidak ada mode yang menghilangkan keduanya. */
export const MANDATORY_NOTES = {
  banner: 'SKEMATIK · BUKAN GAMBAR KERJA',
  noteTitle: 'CATATAN SKEMA',
  noteBody:
    'Skema menunjukkan hubungan antar jalur, bukan posisi fisik pipa di bangunan. Panjang jalur dan posisi shaft ditentukan saat pelaksanaan.',
} as const;

export const MANDATORY_NOTES_EN: CopyShape<typeof MANDATORY_NOTES> = {
  banner: 'SCHEMATIC · NOT A WORKING DRAWING',
  noteTitle: 'SCHEMATIC NOTE',
  noteBody:
    'The schematic shows how routes relate to each other, not the physical position of pipes in the building. Route lengths and shaft positions are determined during construction.',
};

export function mandatoryNotes(locale: Locale): CopyShape<typeof MANDATORY_NOTES> {
  return pickCopy(locale, MANDATORY_NOTES, MANDATORY_NOTES_EN);
}
