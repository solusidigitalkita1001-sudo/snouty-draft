/**
 * Membangun `data/places/id-districts.json` dari GeoNames (CC BY 4.0, geonames.org) — P40-52.
 *
 *   node apps/api/scripts/build-places.mjs <folder berisi ID.txt dan admin2Codes.txt, admin1CodesASCII.txt>
 *
 * Berkas sumber: https://download.geonames.org/export/dump/ (ID.zip, admin2Codes.txt,
 * admin1CodesASCII.txt). Keluarannya daftar kota/kabupaten dan titik-titik permukiman yang
 * menunjuk ke sana; koordinat dicocokkan ke titik terdekat. Titik dijarangkan ke kisi 0,02°
 * (±2 km) per kota/kabupaten: batasnya tetap terwakili, berkasnya tinggal ratusan KB.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , source, out = 'data/places/id-districts.json'] = process.argv;
if (!source) throw new Error('beri folder sumber GeoNames');
const CELL = 0.02;

const lines = (file) => readFileSync(join(source, file), 'utf8').split('\n');
const provinces = new Map();
for (const line of lines('admin1CodesASCII.txt')) {
  const [code, name] = line.split('\t');
  if (code?.startsWith('ID.')) provinces.set(code.slice(3), name);
}
const districts = [];
const indexOf = new Map();
for (const line of lines('admin2Codes.txt')) {
  const [code, name] = line.split('\t');
  if (!code?.startsWith('ID.')) continue;
  const [, admin1, admin2] = code.split('.');
  indexOf.set(admin2, districts.length);
  districts.push([name, provinces.get(admin1) ?? null]);
}

const seen = new Set();
const points = [];
for (const line of lines('ID.txt')) {
  const f = line.split('\t');
  if (f[6] !== 'P') continue;
  const index = indexOf.get(f[11]);
  if (index === undefined) continue;
  const lat = Number(f[4]);
  const lng = Number(f[5]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
  const key = `${index}|${Math.round(lat / CELL)}|${Math.round(lng / CELL)}`;
  if (seen.has(key)) continue;
  seen.add(key);
  points.push(Math.round(lat * 1000), Math.round(lng * 1000), index);
}

writeFileSync(
  out,
  JSON.stringify({
    source: 'GeoNames (geonames.org), CC BY 4.0',
    // [nama kota/kabupaten, nama provinsi GeoNames (Inggris)]
    districts,
    // deret rata: lintang×1000, bujur×1000, indeks ke `districts`
    points,
  }),
);
console.log(`${districts.length} kota/kabupaten, ${points.length / 3} titik → ${out}`);
