/**
 * Kalimat siap simpan: kontak diredaksi, spasi dirapikan, panjang dibatasi. Fungsi murni.
 *
 * Redaksinya memakai perangkat yang sudah ada untuk email (`email/domain/redactor.ts`): alamat
 * email, nomor telepon, dan deret angka panjang (rekening, NPWP, NIK). Semuanya parser NILAI —
 * tidak ada satu pun yang menebak apa yang ditanyakan. Baris alamat tidak ikut: polanya dibuat
 * untuk kaki email dan di chat ia menyapu awal pertanyaannya sendiri.
 *
 * Yang tidak bisa dijanjikan fungsi ini: nama orang atau alamat yang ditulis sebagai kalimat
 * biasa. Karena itu kalimatnya disimpan tanpa identitas apa pun di sampingnya dan dihapus
 * setelah sembilan puluh hari — redaksi adalah lapis kedua, bukan satu-satunya.
 */
import { redact } from '../../email/domain/redactor.js';
import { SENTENCE_MAX_LENGTH } from './unanswered-sentence.js';

export const HANDLE_TOKEN = '[AKUN]';

/** Nama akun media sosial atau pesan singkat: `@nama` yang berdiri sendiri. */
const HANDLE = /(^|[\s(])@[\w.]{3,}/g;

/** Tautan `wa.me/…` dan `t.me/…` memuat nomor atau nama akun di jalurnya. */
const CONTACT_LINK = /\b(?:https?:\/\/)?(?:wa\.me|t\.me|api\.whatsapp\.com)\/\S+/gi;

export function redactContact(text: string): string {
  const withoutLinks = text.replace(CONTACT_LINK, HANDLE_TOKEN);
  const redacted = redact(withoutLinks, { addressLines: false }).text;
  return redacted.replace(HANDLE, (_match, lead: string) => `${lead}${HANDLE_TOKEN}`);
}

/**
 * Bentuk yang disimpan, atau `null` bila tidak ada yang layak disimpan: kalimat tanpa satu huruf
 * pun ("👍", "???") tidak punya topik untuk dikelompokkan.
 */
export function sentenceForStorage(raw: string): string | null {
  const flat = redactContact(raw).replace(/\s+/g, ' ').trim();
  // Penanda redaksi sendiri berhuruf: pesan yang isinya hanya nomor telepon bukan pertanyaan.
  if (!/\p{L}/u.test(flat.replace(/\[[A-Z]+\]/g, ''))) return null;
  return flat.length > SENTENCE_MAX_LENGTH ? flat.slice(0, SENTENCE_MAX_LENGTH).trimEnd() : flat;
}
