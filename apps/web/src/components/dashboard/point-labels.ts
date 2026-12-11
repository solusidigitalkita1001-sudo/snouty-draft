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
