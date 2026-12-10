/**
 * Manifest aplikasi (P40-33). Yang dipaku: syarat pemasangan browser (nama, ikon 192 dan 512,
 * tampilan standalone, alamat awal) dan bahwa setiap ikon yang dijanjikan memang ada berkasnya —
 * ikon yang 404 membuat tawaran pemasangan hilang tanpa pesan apa pun.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from './manifest';

// Tes web berjalan dari apps/web; di lingkungan jsdom `import.meta.url` bukan alamat berkas.
const publicDir = join(process.cwd(), 'public');

describe('manifest aplikasi', () => {
  const app = manifest();

  it('memenuhi syarat pemasangan', () => {
    expect(app.name).toBe('SNOUTY');
    expect(app.short_name).toBe('SNOUTY');
    expect(app.display).toBe('standalone');
    expect(app.start_url).toBe('/');
    const sizes = (app.icons ?? []).map((icon) => icon.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
  });

  it('punya ikon maskable supaya Android tidak memotong maskotnya', () => {
    expect((app.icons ?? []).some((icon) => icon.purpose === 'maskable')).toBe(true);
  });

  it('setiap ikon ada berkasnya', () => {
    for (const icon of app.icons ?? []) {
      expect(existsSync(`${publicDir}${icon.src}`), icon.src).toBe(true);
    }
  });
});
