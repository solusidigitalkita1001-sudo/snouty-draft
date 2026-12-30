/**
 * Alat diagnosis, bukan tes: mencetak bagaimana kalimat-kalimat dipahami (intent, aspek, topik, kasus)
 * dengan penyandi SUNGGUHAN (Ollama `bge-m3` lokal). Dipakai saat audit live menemukan jawaban yang
 * salah arah — penyebabnya hampir selalu contoh data, dan alat ini menunjukkan contoh mana yang menang.
 * Berjalan hanya bila `PROBE` diisi (satu kalimat per baris); hasil ditulis ke `PROBE_OUT`.
 *
 *   PROBE=kalimat.txt PROBE_OUT=hasil.txt npx vitest run understanding.probe
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import { rank } from '../domain/classifier.js';
import { EntityLexicon } from '../domain/vocabulary.js';
import { findDataDir, loadUnderstandingData } from '../infrastructure/catalog-files.js';
import { FileVectorCache } from '../infrastructure/file-vector.cache.js';
import { UnderstandingService } from './understanding.service.js';

const BASE_URL = process.env['UNDERSTANDING_EVAL_URL'] ?? 'http://127.0.0.1:11434/v1';
const MODEL = process.env['UNDERSTANDING_EVAL_MODEL'] ?? 'bge-m3';

class OllamaEncoder implements TextEncoder {
  readonly id = `eval:${MODEL}`;
  async encode(texts: readonly string[]): Promise<readonly Float32Array[]> {
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 32) {
      const r = await fetch(`${BASE_URL}/embeddings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, input: texts.slice(i, i + 32) }),
      });
      const body = (await r.json()) as { data: { index: number; embedding: number[] }[] };
      for (const row of [...body.data].sort((a, b) => a.index - b.index)) {
        const v = Float32Array.from(row.embedding);
        let s = 0;
        for (const x of v) s += x * x;
        const l = Math.sqrt(s);
        for (let k = 0; k < v.length; k++) v[k] = v[k]! / l;
        out.push(v);
      }
    }
    return out;
  }
}

const top = (ranking: readonly { label: string; score: number }[] | undefined) =>
  JSON.stringify((ranking ?? []).slice(0, 3).map((r) => `${r.label}=${r.score.toFixed(3)}`));

/**
 * Peringkat `use-case` tidak ada di `MessageUnderstanding` — yang keluar hanya labelnya. Tanpa
 * peringkat itu, kasus kolam/rumah/kolam ikan hanya bisa ditebak lalu diukur ulang lewat eval
 * penuh, empat menit sekali putaran (P35-04). Di sini ia dihitung sendiri dari katalognya, dan
 * yang penting bukan hanya skornya: CONTOH MANA yang menang — itu yang menunjukkan bahwa ekor
 * kalimat ("…, butuh pipa apa") bisa mengalahkan subjeknya ("kolam ikan").
 *
 * Contohnya disandikan SEKALI untuk seluruh daftar, bukan sekali per kalimat: yang pertama
 * membuat probe dua belas kalimat menembus batas sepuluh menit dan mati tanpa hasil (12 Nov
 * 2026), karena setiap kalimat mengulang penyandian seluruh katalog use-case.
 */
async function useCaseRanker(
  data: ReturnType<typeof loadUnderstandingData>,
  encoder: TextEncoder,
  cache: FileVectorCache,
): Promise<(message: string) => Promise<string>> {
  const catalog = data.catalogs.find((c) => c.name === 'use-case');
  if (!catalog) return async () => '-';
  const examples = Object.entries(catalog.labels).flatMap(([label, texts]) =>
    (texts as readonly string[]).map((text) => ({ label, text: text.trim().toLowerCase() })),
  );
  const fresh = examples.filter((e) => cache.get(encoder.id, e.text) === undefined);
  const vectors = await encoder.encode(fresh.map((e) => e.text));
  fresh.forEach((e, i) => cache.set(encoder.id, e.text, vectors[i]!));
  await cache.flush();
  const embedded = examples.map((e) => ({ ...e, vector: cache.get(encoder.id, e.text)! }));
  return async (message: string) => {
    const [query] = await encoder.encode([message.trim().toLowerCase()]);
    return rank(query!, embedded)
      .slice(0, 3)
      .map((r) => `${r.label}=${r.score.toFixed(3)} ("${r.example}")`)
      .join(', ');
  };
}

it.skipIf(!process.env['PROBE'])(
  'probe pemahaman',
  async () => {
    const data = loadUnderstandingData(findDataDir()!);
    const encoder = new OllamaEncoder();
    // Contoh yang tidak berubah tidak disandikan ulang: putaran kedua hitungan detik, bukan menit.
    const cache = new FileVectorCache(process.env['UNDERSTANDING_CACHE_DIR']);
    const service = new UnderstandingService(
      data.catalogs,
      new EntityLexicon(data.vocabulary),
      encoder,
      cache,
    );
    await service.whenReady();
    const rankUseCase = await useCaseRanker(data, encoder, cache);
    const lines: string[] = [];
    for (const t of readFileSync(process.env['PROBE']!, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const u = await service.understand(t);
      lines.push(
        [
          t.padEnd(50),
          u.intent?.label ?? '-',
          top(u.intentRanking),
          u.productAspect ?? '-',
          JSON.stringify(u.knowledgeTopics),
          top(u.topicRanking),
          `perusahaan=${u.companyTopic ?? '-'}`,
          u.useCase ?? '-',
          await rankUseCase(t),
          JSON.stringify(u.families),
          `req=${u.mentionsRequirement}`,
          `hemat=${u.savingRequest ?? '-'}`,
          `hasil=${u.resultQuestion ?? '-'}`,
          `ubah=${u.caseChange ?? '-'}`,
          `jumlah=${u.mutationOp ?? '-'}`,
          `bahan=${u.chosenMaterial ?? '-'} tanya=${u.askedMaterials.join('+')}`,
        ].join(' | '),
      );
    }
    appendFileSync(process.env['PROBE_OUT'] ?? 'probe-out.txt', lines.join('\n') + '\n');
  },
  600_000,
);
