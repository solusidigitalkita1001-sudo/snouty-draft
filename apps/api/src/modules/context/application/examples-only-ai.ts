/**
 * Percakapan tanpa model generatif (P42-25). Empat hari catatan `llm_calls` di produksi
 * (2026-12-25): penulis balasan berhasil 6 dari 143 kali, pengenal maksud 0 dari 10, dan yang
 * berhasil pun memakan 10–90 detik — semuanya batas tunggu yang habis di CPU server. Pemahaman
 * dari contoh (bge-m3) menjawab dalam milidetik, jadi ia yang memutuskan sendiri.
 *
 * Yang diminta dari model ditolak seketika sebagai "tidak valid": pemanggilnya sudah punya
 * jalur tanpa model — fakta tersurat dari teks, peringkat contoh, lalu bertanya balik.
 * `LLM_IN_CONVERSATION=true` mengembalikan model bila perangkat kerasnya sudah sanggup.
 */
import { AiOutputInvalidError } from '../../ai/domain/ai.errors.js';
import type { AiService } from '../../ai/domain/ai.port.js';

const unavailable = (task: string) => (): Promise<never> =>
  Promise.reject(new AiOutputInvalidError(task as never, 'percakapan berjalan tanpa model'));

export const EXAMPLES_ONLY_AI: AiService = {
  extract: unavailable('extraction'),
  classifyIntent: unavailable('intent_classification'),
  parseProductQuestion: unavailable('product_question'),
  titleFor: unavailable('title'),
  writeProse: unavailable('explanation_prose'),
};
