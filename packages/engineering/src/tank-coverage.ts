/**
 * Berapa hari sebuah toren menampung pemakaian penghuninya (keputusan pemilik 2026-12-23).
 *
 * "Toren 1000 liter cukup ngga buat rumah 6 orang?" dulu dijawab formulir kebutuhan. Hitungannya
 * memakai kebutuhan air per orang yang sama dengan hitungan jaringan dan gedung (`DEMAND_LPCD_150`)
 * — anggapan bertanda, bukan angka Pralon — jadi provenance-nya selalu ASSUMED dan pengguna yang
 * tahu pemakaiannya sendiri bisa menggantinya.
 */
import { assumption } from './parameters/assumptions.js';
import type { Provenance } from './provenance.js';

export const TANK_DEMAND_ASSUMPTION = 'DEMAND_LPCD_150';

export interface TankCoverage {
  readonly tankLitres: number;
  readonly people: number;
  readonly litresPerPersonPerDay: number;
  readonly dailyLitres: number;
  /** Hari pemakaian yang ditampung toren penuh, tanpa menghitung air yang masuk selama itu. */
  readonly days: number;
  readonly assumptionId: string;
  readonly reference: string;
  readonly provenance: Provenance;
}

export function tankCoverage(
  tankLitres: number,
  people: number,
  litresPerPersonPerDay?: number,
): TankCoverage {
  if (!(tankLitres > 0) || !Number.isInteger(people) || people <= 0) {
    throw new RangeError('volume toren dan jumlah orang harus positif');
  }
  const demand = assumption(TANK_DEMAND_ASSUMPTION);
  const perPerson = litresPerPersonPerDay ?? (demand.value as number);
  const dailyLitres = perPerson * people;
  return {
    tankLitres,
    people,
    litresPerPersonPerDay: perPerson,
    dailyLitres,
    days: Math.round((tankLitres / dailyLitres) * 10) / 10,
    assumptionId: demand.id,
    reference: demand.reference,
    // Angka per orang dari pengguna bukan tebakan, tetapi hitungan ini tetap belum divalidasi.
    provenance: 'ASSUMED',
  };
}
