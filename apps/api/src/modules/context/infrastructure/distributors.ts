/**
 * Toko dan distributor resmi Pralon sebagai DATA (`data/knowledge/distributors.json`), dan nama
 * kota/kabupaten yang dikenali di pesan (`data/places/id-districts.json`). Distributor baru
 * ditambah di berkas itu tanpa menyentuh kode.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { findDataDir } from '../../understanding/infrastructure/catalog-files.js';

const DistributorSchema = z
  .object({
    name: z.string().min(1),
    areas: z.array(z.string().min(1)).min(1),
    address: z.string().min(1).optional(),
    phone: z.string().min(1).optional(),
    source: z.string().min(1),
  })
  .strict();

const DistributorFileSchema = z.object({
  $comment: z.string().optional(),
  distributors: z.array(DistributorSchema),
});
const PlaceFileSchema = z.object({
  districts: z.array(z.tuple([z.string(), z.string().nullable()])),
});

export type Distributor = z.infer<typeof DistributorSchema>;

/** Kabupaten Batang bernama sama dengan satuan pipa: "beli 10 batang di mana" bukan nama tempat. */
const AMBIGUOUS_PLACES: ReadonlySet<string> = new Set(['batang']);

function dataFile(...path: string[]): unknown {
  const understanding = findDataDir();
  const file = understanding ? join(dirname(understanding), ...path) : null;
  return file !== null && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

let distributorCache: readonly Distributor[] | null = null;
let placeCache: readonly string[] | null = null;

export function distributors(): readonly Distributor[] {
  if (distributorCache === null) {
    const raw = dataFile('knowledge', 'distributors.json');
    distributorCache = raw === null ? [] : DistributorFileSchema.parse(raw).distributors;
  }
  return distributorCache;
}

function placeNames(): readonly string[] {
  if (placeCache === null) {
    const raw = dataFile('places', 'id-districts.json');
    const districts = raw === null ? [] : PlaceFileSchema.parse(raw).districts;
    const names = districts.map(([name]) =>
      name.replace(/^(?:Kota Administrasi|Kabupaten Administrasi|Kota|Kabupaten)\s+/, ''),
    );
    // "Jakarta" sendiri provinsi, bukan salah satu kotanya; nama terpanjang dicocokkan lebih dulu.
    placeCache = [...new Set([...names, 'Jakarta'])]
      .filter((name) => !AMBIGUOUS_PLACES.has(name.toLowerCase()))
      .sort((a, b) => b.length - a.length);
  }
  return placeCache;
}

/** Kota/kabupaten yang disebut pesan, atau `null`. */
export function placeNamedIn(message: string): string | null {
  const text = ` ${message.toLowerCase().replace(/[^\p{L}]+/gu, ' ')} `;
  return placeNames().find((name) => text.includes(` ${name.toLowerCase()} `)) ?? null;
}
