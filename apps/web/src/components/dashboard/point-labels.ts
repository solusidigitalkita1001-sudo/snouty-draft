/**
 * Penempatan nama kota di sekitar titiknya (P40-53).
 *
 * Nama dulu selalu ditulis di bawah titik. Kota yang berdekatan (Tangerang, Tangerang Selatan,
 * Jakarta Barat) menumpuk namanya menjadi satu gumpalan yang tidak terbaca. Di sini tiap nama
 * mencoba empat sisi titiknya dan mengambil sisi pertama yang tidak menabrak titik atau nama
 * lain; kota terbesar memilih lebih dulu. Yang tidak mendapat tempat tidak ditulis di peta —
 * namanya tetap ada di daftar samping dan muncul saat titiknya ditunjuk.
 *
 * Semua ukuran dalam piksel layar, supaya hasilnya sama di zoom mana pun.
 */

export interface Dot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly label: string;
}

export interface LabelSpot {
  /** Pergeseran dari pusat titik ke jangkar teks. */
  readonly dx: number;
  readonly dy: number;
  readonly anchor: 'start' | 'middle' | 'end';
}

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export const LABEL_FONT = 11;
const LINE = 14;
const GAP = 4;
/** Lebar rata-rata huruf pada 11px; cukup untuk menaksir tabrakan, bukan untuk mengukur teks. */
const CHAR = 6.1;

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function candidates(dot: Dot): readonly { spot: LabelSpot; rect: Rect }[] {
  const width = dot.label.length * CHAR;
  const reach = dot.r + GAP;
  const beside = (dx: number, anchor: 'start' | 'end') => ({
    spot: { dx, dy: 0, anchor },
    rect: {
      left: anchor === 'start' ? dot.x + dx : dot.x + dx - width,
      right: anchor === 'start' ? dot.x + dx + width : dot.x + dx,
      top: dot.y - LINE / 2,
      bottom: dot.y + LINE / 2,
    },
  });
  const stacked = (dy: number) => ({
    spot: { dx: 0, dy, anchor: 'middle' as const },
    rect: {
      left: dot.x - width / 2,
      right: dot.x + width / 2,
      top: dot.y + dy - LINE / 2,
      bottom: dot.y + dy + LINE / 2,
    },
  });
  return [
    stacked(reach + LINE / 2),
    beside(reach, 'start'),
    beside(-reach, 'end'),
    stacked(-reach - LINE / 2),
  ];
}

/**
 * Satu tempat per titik, urutannya sama dengan `dots`; `null` berarti tidak ada sisi yang lega.
 * `dots` diharapkan sudah terurut dari yang terpenting.
 */
export function placeLabels(
  dots: readonly Dot[],
  frame: { readonly width: number; readonly height: number },
): readonly (LabelSpot | null)[] {
  const discs: Rect[] = dots.map((d) => ({
    left: d.x - d.r,
    right: d.x + d.r,
    top: d.y - d.r,
    bottom: d.y + d.r,
  }));
  const taken: Rect[] = [];

  return dots.map((dot, index) => {
    for (const { spot, rect } of candidates(dot)) {
      const inside =
        rect.left >= GAP &&
        rect.top >= GAP &&
        rect.right <= frame.width - GAP &&
        rect.bottom <= frame.height - GAP;
      if (!inside) continue;
      if (discs.some((disc, other) => other !== index && overlaps(rect, disc))) continue;
      if (taken.some((label) => overlaps(rect, label))) continue;
      taken.push(rect);
      return spot;
    }
    return null;
  });
}

/**
 * Lencana angka provinsi yang bertetangga (Banten, Jakarta, Jawa Barat) jatuh di tempat yang hampir
 * sama dan saling menutupi angkanya. Di sini lencana yang bertumpuk saling mendorong sampai lega;
 * pemanggil menggambar garis tipis dari lencana ke tempat asalnya. Urutan masuk = urutan keluar.
 */
export function spreadDiscs(
  discs: readonly { readonly x: number; readonly y: number; readonly r: number }[],
): readonly { readonly x: number; readonly y: number }[] {
  const placed = discs.map((d) => ({ x: d.x, y: d.y }));
  for (let round = 0; round < 40; round += 1) {
    let moved = false;
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = placed[i]!;
        const b = placed[j]!;
        const need = discs[i]!.r + discs[j]!.r + GAP / 2;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= need) continue;
        // Dua lencana di titik yang persis sama: dorong mendatar, arah mana pun sama baiknya.
        if (distance < 0.01) [dx, dy] = [1, 0];
        const push = (need - distance) / 2 / Math.max(distance, 1);
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return placed;
}
