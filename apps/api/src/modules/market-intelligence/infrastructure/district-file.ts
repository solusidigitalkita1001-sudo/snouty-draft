/**
 * Daftar kota/kabupaten dari berkas (`data/places/id-districts.json`, GeoNames CC BY 4.0). Dibaca
 * sekali saat pertama dipakai. Tanpa berkas: `null`, dan event pasar memakai kota versi basis
 * data IP seperti sebelumnya — sekali dicatat di log.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Logger } from 'pino';
import type { DistrictIndex } from '../domain/region.js';

const FILE = join('data', 'places', 'id-districts.json');

/** Mencari berkasnya ke atas dari folder kerja: `apps/api` saat pengembangan, `/app/apps/api` di image. */
export function findDistrictFile(from: string = process.cwd()): string | null {
  let current = resolve(from);
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(current, FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

export class DistrictFile {
  private loaded: DistrictIndex | null | undefined;

  constructor(
    private readonly path: string | null = findDistrictFile(),
    private readonly log: Pick<Logger, 'warn'> | null = null,
  ) {}

  index(): DistrictIndex | null {
    if (this.loaded !== undefined) return this.loaded;
    this.loaded = this.read();
    return this.loaded;
  }

  private read(): DistrictIndex | null {
    if (this.path === null || !existsSync(this.path)) {
      this.log?.warn(
        { path: this.path },
        'daftar kota/kabupaten tidak ada; kota memakai nama dari IP',
      );
      return null;
    }
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<DistrictIndex>;
      if (!Array.isArray(raw.districts) || !Array.isArray(raw.points)) return null;
      return {
        districts: raw.districts,
        points: raw.points,
        named: Array.isArray(raw.named) ? raw.named : [],
      };
    } catch (error) {
      this.log?.warn({ err: error, path: this.path }, 'daftar kota/kabupaten tidak terbaca');
      return null;
    }
  }
}
