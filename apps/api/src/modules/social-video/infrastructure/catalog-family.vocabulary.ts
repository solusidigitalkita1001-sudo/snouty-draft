/**
 * Kosakata keluarga produk dari katalog yang sedang dipakai, lewat use case `product-catalog` —
 * bukan lewat MySQL langsung, dan bukan dari daftar di modul ini.
 */
import {
  CatalogUnavailableError,
  SampleCatalogRefusedError,
} from '../../product-catalog/domain/catalog.errors.js';
import type { CatalogFamily, FamilyVocabulary } from '../domain/family-vocabulary.port.js';

/** Yang dibutuhkan dari `CatalogQueryService`; dideklarasikan di sini supaya tesnya tanpa katalog. */
export interface FamilyReader {
  familyCounts(): Promise<readonly { readonly family: string }[]>;
  categoryCounts(family: string): Promise<readonly { readonly category: string }[]>;
}

export class CatalogFamilyVocabulary implements FamilyVocabulary {
  constructor(private readonly catalog: FamilyReader) {}

  async families(): Promise<readonly CatalogFamily[]> {
    let counts: readonly { readonly family: string }[];
    try {
      counts = await this.catalog.familyCounts();
    } catch (error: unknown) {
      // Belum ada katalog yang boleh dipakai: tidak ada keluarga yang bisa disebut, dan itu
      // jawaban yang benar. Galat lain (database putus) tetap naik — daftar kosong di sana
      // akan menolak tag yang sebenarnya sah.
      if (error instanceof CatalogUnavailableError || error instanceof SampleCatalogRefusedError) {
        return [];
      }
      throw error;
    }
    const families: CatalogFamily[] = [];
    for (const { family } of counts) {
      const categories = await this.catalog.categoryCounts(family);
      families.push({ family, categories: categories.map((entry) => entry.category) });
    }
    return families;
  }
}
