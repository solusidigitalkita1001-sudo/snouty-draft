/**
 * Balasan sosial tanpa model (uji proaktif 2026-10-07): "ok makasih" dijawab model 7B 49 detik
 * — lalu jatuh ke teks pembuka "Halo! Saya SNOUTY…" yang salah tempat. Ucapan terima kasih,
 * persetujuan singkat, dan pamit tidak membawa isi; jawabannya tetap, cepat, dan tidak mengubah
 * state apa pun.
 *
 * Bentuk kalimatnya dikenali modul `understanding` dari contoh (data). Pagar di sini: pesan yang
 * menyebut produk atau kebutuhan membawa isi, apa pun bentuk sosialnya ("makasih, terus bedanya
 * sama pipa AW apa?" bukan ucapan terima kasih yang berdiri sendiri).
 */
import { DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import { isSocial } from '../../understanding/domain/labels.js';

export type SocialKind = 'thanks' | 'ack' | 'bye' | 'complaint' | 'question_opener' | 'confused';

/** Jenis pesan sosial; `null` bila pesan membawa isi. */
export function socialKind(u: MessageUnderstanding): SocialKind | null {
  const intent = u.intent?.label;
  if (!isSocial(intent)) return null;
  if (u.families.length > 0 || u.mentionsCompetitor) return null;
  if (u.mentionsRequirement && !opensAboutHome(u)) return null;
  // "Mau nanya soal lem pipa" sudah menyebut topiknya: yang dijawab topiknya, bukan pembukanya.
  if (intent === 'question_opener' && (u.knowledgeTopics.length > 0 || u.productAspect !== null)) {
    return null;
  }
  return intent;
}

/**
 * "Saya mau tanya soal pipa air di rumah" baru membuka obrolan: tanpa satu angka pun belum ada yang
 * bisa dihitung, dan formulir jumlah kamar mandi bukan jawabannya (uji 2026-12-25). Pekerjaan lain
 * yang disebut namanya (kolam, irigasi) tetap dibuka sebagai kasusnya.
 */
function opensAboutHome(u: MessageUnderstanding): boolean {
  return (
    u.intent?.label === 'question_opener' &&
    (u.useCase === null || u.useCase === 'residential_clean_water') &&
    !/\d/.test(u.text)
  );
}

const COPY: Readonly<Record<Locale, Readonly<Record<SocialKind, string>>>> = {
  id: {
    thanks: 'Sama-sama! Kalau nanti ada yang mau ditanyakan lagi, tulis saja di sini.',
    ack: 'Siap. Kalau mau lanjut, tanya produknya atau ceritakan kebutuhan pipanya.',
    bye: 'Sampai ketemu lagi. Obrolan ini bisa dibuka lagi kapan saja.',
    // Keluhan bukan sapaan: jangan memperkenalkan diri lagi (laporan pemilik 2026-10-09: "dongo"
    // dijawab "Silakan, tanyakan saja…").
    complaint:
      'Maaf, jawaban saya tadi meleset. Yang Anda cari sebenarnya apa? Biar saya jawab ulang.',
    question_opener:
      'Boleh, silakan. Soal apanya?\n\n- **Memilih pipa:** jenis, ukuran, atau sambungannya\n- **Pemasangan:** cara menyambung, merawat, atau memperbaiki yang bocor\n- **Hitung kebutuhan:** sebutkan jumlah lantai, kamar mandi, dan sumber airnya\n\nTulis saja langsung pertanyaannya.',
    confused:
      'Maaf, jawaban saya bikin bingung ya. Bagian mana yang mau saya jelaskan lagi?\n\nKalau mau mulai dari awal, tulis saja apa yang mau dipasang atau ditanyakan, misalnya beda pipa AW dan D.',
  },
  en: {
    thanks: 'You are welcome. If anything else comes up, just write it here.',
    ack: 'Noted. Carry on whenever you like — ask about a product, or describe your piping needs.',
    bye: 'See you. You can reopen this conversation any time.',
    complaint:
      "Sorry, my last answer missed the mark. Which part was wrong, or what were you looking for? I'll answer again.",
    question_opener:
      'Sure, go ahead. What would you like to know?\n\n- **Choosing a pipe:** type, size, or fittings\n- **Installation:** joining, maintenance, or fixing a leak\n- **Working out what you need:** tell me the floors, bathrooms, and water source\n\nJust type your question.',
    confused:
      'Sorry, that was not clear. Which part should I explain again?\n\nTo start over, just tell me what you want to install or ask, for example the difference between AW and D pipes.',
  },
};

/** Kebingungan kedua berturut-turut: mengulang kalimat yang sama justru menambah bingung. */
const STILL_CONFUSED: Readonly<Record<Locale, string>> = {
  id: 'Oke, kita mulai dari yang gampang. Pipanya mau dipakai untuk apa?\n\n- Air bersih\n- Pembuangan\n- Keperluan lain, sebutkan saja',
  en: 'Alright, let us start simple. What is the pipe for?\n\n- Clean water\n- Drainage\n- Something else, just name it',
};

/** Teks balasan sosial, atau `null` bila pesan bukan pesan sosial. */
export function socialReply(
  u: MessageUnderstanding,
  locale: Locale = DEFAULT_LOCALE,
  previousReply: string | null = null,
): string | null {
  const kind = socialKind(u);
  if (kind === null) return null;
  const reply = COPY[locale][kind];
  return kind === 'confused' && previousReply === reply ? STILL_CONFUSED[locale] : reply;
}

/** Balasan ini ajakan bertanya — dipakai supaya ia tidak diucapkan dua kali berturut-turut. */
export function isOpenerReply(reply: string | null): boolean {
  return reply !== null && Object.values(COPY).some((copy) => copy.question_opener === reply);
}

/**
 * Isi pesan setelah potongan pertamanya: "gw mau nanya. kenapa harus pake pralon" → pertanyaannya.
 * Yang dipakai hanya tanda bacanya; apa isi sisanya dibaca penyandi seperti pesan lain. `null` bila
 * pesannya memang satu potong.
 */
export function afterFirstClause(text: string): string | null {
  const rest = /^[^.,;:!?\n]+[.,;:!?\n]+\s*(.*\p{L}.*)$/su.exec(text.trim())?.[1]?.trim();
  return rest === undefined || rest === '' ? null : rest;
}
