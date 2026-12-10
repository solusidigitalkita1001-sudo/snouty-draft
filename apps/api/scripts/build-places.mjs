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

// Nama kecamatan dan kota: basis data IP menyebut tempat dengan nama setingkat ini ("Ciputat"),
// dan titiknya sering meleset beberapa kilometer ke kota tetangga. Nama + titik bersama-sama
// menunjuk kota/kabupaten yang benar. Kecamatan tanpa kode kota/kabupaten di GeoNames diberi
// kota/kabupaten dari permukiman terdekatnya.
const nearest = (lat, lng) => {
  const shrink = Math.cos((lat * Math.PI) / 180);
  let best = -1;
  let bestSquared = Infinity;
  for (let i = 0; i < points.length; i += 3) {
    const dy = points[i] / 1000 - lat;
    const dx = (points[i + 1] / 1000 - lng) * shrink;
    const squared = dx * dx + dy * dy;
    if (squared < bestSquared) {
      bestSquared = squared;
      best = points[i + 2];
    }
  }
  return best;
};
const named = [];
for (const line of lines('ID.txt')) {
  const f = line.split('\t');
  const lat = Number(f[4]);
  const lng = Number(f[5]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
  const known = indexOf.get(f[11]);
  if (f[6] === 'A' && f[7] === 'ADM3') {
    const name = f[1].replace(/^(Kecamatan|Distrik)\s+/i, '').trim();
    const index = known ?? nearest(lat, lng);
    if (name !== '' && index >= 0)
      named.push([name, Math.round(lat * 1000), Math.round(lng * 1000), index]);
  } else if (f[6] === 'P' && known !== undefined && (Number(f[14]) > 0 || f[7] !== 'PPL')) {
    named.push([f[1], Math.round(lat * 1000), Math.round(lng * 1000), known]);
  }
}

writeFileSync(
  out,
  JSON.stringify({
    source: 'GeoNames (geonames.org), CC BY 4.0',
    // [nama kecamatan/kota, lintang×1000, bujur×1000, indeks ke `districts`]
    named,
    // [nama kota/kabupaten, nama provinsi GeoNames (Inggris)]
    districts,
    // deret rata: lintang×1000, bujur×1000, indeks ke `districts`
    points,
  }),
);
console.log(
  `${districts.length} kota/kabupaten, ${points.length / 3} titik, ${named.length} nama → ${out}`,
);
