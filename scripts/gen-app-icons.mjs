// Membuat ikon aplikasi (layar utama ponsel, jendela terpasang) dari seni maskot.
//
//   node scripts/gen-app-icons.mjs
//
// Ikon biasa: maskot di atas warna kanvas, sedikit ruang di tepinya. Ikon "maskable": Android
// memotongnya menjadi lingkaran atau kotak membulat, jadi maskotnya harus muat di zona aman 80 %
// dan latarnya penuh sampai tepi — tanpa itu helmnya terpotong. iOS menolak transparansi (menjadi
// hitam), jadi semua ikon berlatar penuh.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// sharp adalah dependensi Next, bukan milik repo ini: dicari di toko pnpm.
const store = join(root, 'node_modules', '.pnpm');
const sharpDir = readdirSync(store).find((name) => name.startsWith('sharp@'));
if (sharpDir === undefined) throw new Error('sharp tidak ditemukan; jalankan pnpm install dulu');
const sharp = createRequire(join(store, sharpDir, 'node_modules', 'sharp', 'package.json'))(
  'sharp',
);

const web = join(root, 'apps', 'web');
const mascot = join(web, 'public', 'snouty-mascot.png');
// Sama dengan --snouty-canvas mode terang (packages/ui/src/tokens.css).
const CANVAS = '#f7f8f7';

/** Maskot selebar `share` dari sisi ikon, di tengah, di atas latar kanvas penuh. */
async function icon(size, share, out) {
  const inner = Math.round(size * share);
  const art = await sharp(mascot)
    .trim()
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: CANVAS } })
    .composite([{ input: art, gravity: 'centre' }])
    .flatten({ background: CANVAS })
    .png()
    .toFile(join(web, out));
  console.log(out);
}

await icon(192, 0.78, 'public/icons/app-192.png');
await icon(512, 0.78, 'public/icons/app-512.png');
await icon(512, 0.58, 'public/icons/app-maskable-512.png');
await icon(180, 0.76, 'src/app/apple-icon.png');
