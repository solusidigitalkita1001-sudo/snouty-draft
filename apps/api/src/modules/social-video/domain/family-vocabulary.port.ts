/**
 * Kosakata keluarga produk — dari katalog yang sedang dipakai, bukan dari daftar di modul ini.
 * Nama keluarga tidak pernah dikarang: bila katalog belum dimuat, daftarnya kosong dan video
 * hanya bisa diberi topik.
 */
export const FAMILY_VOCABULARY = Symbol('FAMILY_VOCABULARY');

export interface CatalogFamily {
  /** Kunci keluarga persis seperti di katalog (`products.family`). */
  readonly family: string;
  /** Kategori resmi keluarga itu, untuk dibandingkan dengan keterangan video. */
  readonly categories: readonly string[];
}

export interface FamilyVocabulary {
  families(): Promise<readonly CatalogFamily[]>;
}
