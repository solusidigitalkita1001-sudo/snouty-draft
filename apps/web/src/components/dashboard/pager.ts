/**
 * Nomor halaman yang ditampilkan di bawah tabel: halaman pertama, terakhir, dan tetangga halaman
 * yang sedang dibuka; sisanya diringkas (`null` = celah). Dua puluh tombol berjajar tidak membantu
 * siapa pun menemukan halaman 7.
 */
export function pageList(page: number, pages: number): readonly (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  // Di tepi daftar, tiga nomor pertama/terakhir tampil utuh supaya lebarnya tidak berubah-ubah.
  if (page <= 3) [2, 3, 4].forEach((n) => keep.add(n));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => keep.add(n));
  const shown = [...keep].sort((a, b) => a - b);
  return shown.flatMap((n, index) => (index > 0 && n - shown[index - 1]! > 1 ? [null, n] : [n]));
}
