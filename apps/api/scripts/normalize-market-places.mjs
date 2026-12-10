#!/usr/bin/env node
/**
 * Menaikkan nama kota event pasar lama ke kota/kabupatennya (P40-52, keputusan pemilik 2026-12-10).
 *
 * Event sebelum P40-52 menyimpan nama kota versi basis data IP, yang sering setingkat kecamatan
 * ("Ciputat"). Skrip ini mencocokkan titik tiap baris ke daftar kota/kabupaten yang sama dengan
 * yang dipakai API dan mengganti nama kotanya — serta provinsinya bila titik itu ternyata di provinsi
 * lain (basis data IP masih menaruh Ciputat di Jawa Barat). Titik dan isi lain tidak disentuh.
 *
 *   node scripts/normalize-market-places.mjs            # hanya melaporkan
 *   node scripts/normalize-market-places.mjs --apply    # menulis
 *
 * Idempoten. Hanya berjalan ke host loopback, sama seperti `db-apply.mjs`. Butuh `dist/` (build).
 */
import mysql from 'mysql2/promise';
import { placeAt } from '../dist/modules/market-intelligence/domain/region.js';
import { DistrictFile } from '../dist/modules/market-intelligence/infrastructure/district-file.js';

const apply = process.argv.includes('--apply');
const host = process.env.DB_HOST;
if (!host || !process.env.DB_DATABASE) throw new Error('DB_HOST dan DB_DATABASE wajib diisi.');
if (!new Set(['127.0.0.1', '::1', 'localhost']).has(host)) {
  throw new Error(`Hanya berjalan ke host lokal, bukan ${host}.`);
}
const index = new DistrictFile().index();
if (index === null) throw new Error('data/places/id-districts.json tidak ditemukan.');

const connection = await mysql.createConnection({
  host,
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
});
const [groups] = await connection.query(
  `SELECT region, city, lat, lng, COUNT(*) AS n FROM market_events
   WHERE city IS NOT NULL AND lat IS NOT NULL AND lng IS NOT NULL
   GROUP BY region, city, lat, lng ORDER BY n DESC`,
);
// Baris yang kotanya sudah berupa nama kota/kabupaten tidak dicocokkan ulang: tanpa nama
// kecamatan sebagai petunjuk, titik yang dibulatkan bisa jatuh ke kota tetangga, dan menjalankan
// skrip ini dua kali akan merusak hasil yang pertama.
const districtNames = new Set(index.districts.map(([name]) => name));
let changed = 0;
for (const group of groups) {
  const where = `${group.city}, ${group.region} [${group.lat}, ${group.lng}]`;
  const place = placeAt(index, Number(group.lat), Number(group.lng), group.city);
  if (
    districtNames.has(group.city) ||
    place === null ||
    place.province === null ||
    (place.province === group.region && place.city === group.city)
  ) {
    console.log(`  tetap   ${group.n}× ${where}`);
    continue;
  }
  console.log(
    `  ${apply ? 'diganti' : 'akan   '} ${group.n}× ${where} → ${place.city}, ${place.province}`,
  );
  changed += Number(group.n);
  if (apply) {
    // Provinsi ikut diganti bila titiknya ada di provinsi lain: kota dan provinsi dari satu sumber.
    await connection.query(
      'UPDATE market_events SET city = ?, region = ? WHERE region <=> ? AND city = ? AND lat = ? AND lng = ?',
      [place.city, place.province, group.region, group.city, group.lat, group.lng],
    );
  }
}
await connection.end();
console.log(
  `${apply ? '✓' : '▸'} ${changed} baris ${apply ? 'diganti' : 'akan diganti (jalankan dengan --apply)'}.`,
);
