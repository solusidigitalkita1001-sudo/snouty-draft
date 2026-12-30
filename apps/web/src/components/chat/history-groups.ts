/**
 * Riwayat dikelompokkan menurut waktu, jadi tiap barisnya cukup judulnya saja (permintaan pemilik
 * 2026-12-30: jarak antar topik terlalu lebar dibanding ChatGPT dan Claude). Fungsi murni.
 */
import type { Locale } from '@snouty/shared-types';

export interface HistoryGroup<T> {
  readonly label: string;
  readonly items: readonly T[];
}

const LABELS = {
  id: {
    today: 'Hari ini',
    yesterday: 'Kemarin',
    week: '7 hari terakhir',
    month: '30 hari terakhir',
  },
  en: {
    today: 'Today',
    yesterday: 'Yesterday',
    week: 'Previous 7 days',
    month: 'Previous 30 days',
  },
} as const;

const DAY_MS = 86_400_000;
const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

function labelFor(updatedAt: string, now: Date, locale: Locale): string {
  const date = new Date(updatedAt);
  const copy = LABELS[locale];
  if (Number.isNaN(date.getTime())) return copy.month;
  // Pembulatan menutup selisih satu jam di zona waktu yang memakai jam musim panas.
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days <= 0) return copy.today;
  if (days === 1) return copy.yesterday;
  if (days <= 7) return copy.week;
  if (days <= 30) return copy.month;
  return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'id-ID', {
    month: 'long',
    year: 'numeric',
  });
}

/** Urutan daftarnya dipertahankan: server sudah mengirim yang terbaru lebih dulu. */
export function groupHistory<T extends { readonly updatedAt: string }>(
  items: readonly T[],
  now: Date,
  locale: Locale,
): readonly HistoryGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const label = labelFor(item.updatedAt, now, locale);
    groups.set(label, [...(groups.get(label) ?? []), item]);
  }
  return [...groups].map(([label, grouped]) => ({ label, items: grouped }));
}
