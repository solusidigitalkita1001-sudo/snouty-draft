/**
 * "Toren 1000 liter cukup ngga buat rumah 6 orang?" (probe v8, keputusan pemilik 2026-12-23).
 *
 * Dulu dijawab "sudah saya catat: toren atap 1.000 liter" berikut formulir — pertanyaannya tidak
 * disentuh. Hitungannya milik engine (`tankCoverage`, anggapan `DEMAND_LPCD_150`); di sini hanya
 * angkanya dibaca dari pesan dan hasilnya diucapkan. Angka per orang selalu disebut sebagai
 * perkiraan umum, karena memang belum divalidasi Pralon.
 */
import { DEFAULT_LOCALE, type Locale, type RequirementState } from '@snouty/shared-types';
import { assumption, tankCoverage, TANK_DEMAND_ASSUMPTION } from '@snouty/engineering';
import { extractionToUpdates } from './extraction-to-updates.js';

/** Jumlah penghuni yang disebut: "6 orang", "penghuni 5", "4 people" — parser nilai bersatuan. */
export function peopleStated(message: string): number | undefined {
  const text = message.toLowerCase();
  const found =
    /\b(\d{1,4})\s*(?:orang|jiwa|penghuni|org|people|persons?|occupants?)\b/.exec(text) ??
    /\b(?:penghuni(?:nya)?|isi(?:nya)?|occupants?)\s*(?:ada\s*)?(\d{1,4})\b/.exec(text);
  const value = found ? Number(found[1]) : undefined;
  return value !== undefined && value > 0 ? value : undefined;
}

/** Volume toren yang disebut di pesan, atau yang sudah tercatat di kebutuhan. */
function tankLitres(message: string, state: RequirementState | undefined): number | undefined {
  const updates = extractionToUpdates({}, message);
  const stated = (path: string) => {
    const value = updates.find((u) => u.path === path)?.value;
    return typeof value === 'number' && value > 0 ? value : undefined;
  };
  return (
    stated('water.roofTankL') ??
    stated('water.groundTankL') ??
    state?.water.roofTankL?.value ??
    state?.water.groundTankL?.value ??
    undefined
  );
}

const number = (value: number, locale: Locale) =>
  value.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 });

export function tankCoverageReply(
  message: string,
  state: RequirementState | undefined,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const en = locale === 'en';
  const people = peopleStated(message);
  const tank = tankLitres(message, state);
  const perPerson = assumption(TANK_DEMAND_ASSUMPTION).value as number;

  if (people === undefined) {
    return en
      ? `A tank is sized from daily use: the number of people × about ${perPerson} litres per person per day, a common estimate for urban households that Pralon has not validated. Tell me how many people live there and I will work out how many days the tank lasts.`
      : `Ukuran toren dilihat dari pemakaian sehari: jumlah penghuni × sekitar ${perPerson} liter per orang per hari — perkiraan umum rumah tangga perkotaan, belum divalidasi Pralon. Sebutkan jumlah penghuninya, saya hitungkan toren itu cukup untuk berapa hari.`;
  }
  if (tank === undefined) {
    const daily = number(perPerson * people, locale);
    return en
      ? `${people} people use about ${daily} litres a day (${perPerson} litres per person, a common estimate Pralon has not validated). A tank of that size holds one day; if the supply is unreliable, size it for two days or more.`
      : `${people} orang memakai sekitar ${daily} liter sehari (${perPerson} liter per orang, perkiraan umum yang belum divalidasi Pralon). Toren sebesar itu menampung pemakaian sehari; kalau pasokannya sering mati, siapkan untuk dua hari atau lebih.`;
  }

  const c = tankCoverage(tank, people);
  const days = number(c.days, locale);
  const daily = number(c.dailyLitres, locale);
  const volume = number(c.tankLitres, locale);
  const verdict =
    c.days >= 1
      ? en
        ? `so a full ${volume}-litre tank lasts about ${days} days without any refill`
        : `jadi toren ${volume} liter yang penuh bertahan sekitar ${days} hari tanpa diisi`
      : en
        ? `so a full ${volume}-litre tank covers less than a day (${days}) and has to refill during the day`
        : `jadi toren ${volume} liter yang penuh tidak sampai sehari (${days} hari) dan harus terisi lagi di hari yang sama`;
  return en
    ? `${people} people use about ${daily} litres a day (${c.litresPerPersonPerDay} litres per person, a common estimate Pralon has not validated), ${verdict}. With mains water or a pump that refills it every day that is enough; if the supply often stops, a larger tank or a second one helps. If you know your actual daily use, tell me and I will recalculate.`
    : `${people} orang memakai sekitar ${daily} liter sehari (${c.litresPerPersonPerDay} liter per orang, perkiraan umum yang belum divalidasi Pralon), ${verdict}. Dengan PDAM atau pompa yang mengisinya tiap hari itu cukup; kalau pasokannya sering mati, toren yang lebih besar atau toren kedua membantu. Kalau pemakaian sehari Anda diketahui, sebutkan saja, hitungannya saya ulang.`;
}
