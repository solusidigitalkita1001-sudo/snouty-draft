#!/usr/bin/env node
/**
 * Menaikkan nama kota event pasar lama ke kota/kabupatennya (P40-52, keputusan pemilik 2026-12-10).
 *
 * Event sebelum P40-52 menyimpan nama kota versi basis data IP, yang sering setingkat kecamatan
 * ("Ciputat"). Skrip ini mencocokkan titik tiap baris ke daftar kota/kabupaten yang sama dengan
 * yang dipakai API, dan hanya mengganti NAMA kotanya — provinsi, titik, dan isi lain tidak disentuh.
 * Baris yang kota terdekatnya ada di provinsi lain dibiarkan.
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
let changed = 0;
for (const group of groups) {
  const place = placeAt(index, Number(group.lat), Number(group.lng));
  if (place === null || place.province !== group.region || place.city === group.city) {
    console.log(`  tetap   ${group.n}× ${group.city} (${group.region})`);
    continue;
  }
  console.log(
    `  ${apply ? 'diganti' : 'akan   '} ${group.n}× ${group.city} → ${place.city} (${group.region})`,
  );
  changed += Number(group.n);
  if (apply) {
    await connection.query(
      'UPDATE market_events SET city = ? WHERE region = ? AND city = ? AND lat = ? AND lng = ?',
      [place.city, group.region, group.city, group.lat, group.lng],
    );
  }
}
await connection.end();
console.log(
  `${apply ? '✓' : '▸'} ${changed} baris ${apply ? 'diganti' : 'akan diganti (jalankan dengan --apply)'}.`,
);
