/**
 * Fakta pengetahuan pipa sebagai DATA (`data/knowledge/pipe-facts.json`) — jawaban dirangkai dari
 * fakta bersumber dan data katalog yang dihitung saat itu, bukan teks jawaban per pertanyaan
 * (pemilik 2026-10-09: "jangan dibikin static"). Fakta baru ditambah di file itu tanpa kode.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { findDataDir } from '../../understanding/infrastructure/catalog-files.js';
import { KNOWLEDGE_TOPICS } from '../../understanding/domain/labels.js';

const CatalogHookSchema = z
  .object({
    families: z.array(z.string().min(1)).optional(),
    lengths: z.boolean().optional(),
    pressure: z.boolean().optional(),
    rods: z.boolean().optional(),
    /** Jenis produk per keluarga dari nama produk ("Pipa HDPE Gas", "Pipa HDPE Telkom"). */
    types: z.boolean().optional(),
    /** Saring nama produk per keluarga: { "HDPE": "gas" }. */
    nameIncludes: z.record(z.string(), z.string().min(1)).optional(),
    /** Nama tampil per keluarga bila saringannya mempersempit keluarga ({ "FITTING PVC": "Faucet Socket" }). */
    labels: z.record(z.string(), z.string().min(1)).optional(),
  })
  .strict();

/** Kalimat pembuka yang menjawab langsung bila pesan menyebut bahan itu ("PVC bisa buat air panas?"). */
const LeadSchema = z
  .object({
    families: z.array(z.string().min(1)).min(1),
    text: z.string().min(1),
    textEn: z.string().min(1),
  })
  .strict();

const FactSchema = z
  .object({
    topic: z.enum(KNOWLEDGE_TOPICS),
    /**
     * Kosong bila fakta hanya membawa data katalog: kalimat pengantar seperti "ukurannya tercatat di
     * katalog" adalah pengisi, bukan jawaban (keluhan pemilik 2026-10-20 pada "beda AW sama D").
     */
    text: z.string().default(''),
    textEn: z.string().default(''),
    source: z.string().min(1),
    catalog: CatalogHookSchema.optional(),
    /**
     * Bahan yang dibicarakan fakta ini (keluarga kanonis kosakata, mis. "hdpe", "pvc"). Pesan yang
     * menyebut bahan lain tidak memakai fakta ini (tes FAQ 2026-10-12: "kegunaan HDPE" dijawab
     * kegunaan uPVC). Tanpa `subject` = berlaku untuk semua bahan.
     */
    subject: z.array(z.string().min(1)).min(1).optional(),
    leads: z.array(LeadSchema).optional(),
    /**
     * Kalimat pembukanya sudah memuat seluruh jawaban untuk bahan itu, jadi paragraf utama fakta
     * ini tidak ikut (P30-05). Dipakai fakta yang paragraf utamanya membicarakan bahan LAIN:
     * "beda SDR 11 dan SDR 17?" dijawab kalimat pembuka HDPE, lalu disusul paragraf kelas PVC —
     * benar, tetapi tidak ditanya (produksi 2026-10-26). `gap`-nya pun tidak ikut: ia milik
     * paragraf yang tidak dipakai, dan menawarkan tim teknis untuk pertanyaan yang sudah terjawab
     * adalah eskalasi yang tidak perlu.
     */
    leadAnswersFully: z.boolean().optional(),
    /**
     * Fakta ini menjawab "ada di katalog Pralon atau tidak". Pertanyaan yang menyebut Pralon
     * dibuka dengannya, bukan dengan paragraf pelajaran bahannya: "pipa air panas pralon ada?"
     * dulu dibuka paragraf PPR dan baru kalimat terakhirnya mengatakan PPR bukan produk Pralon
     * (produksi 2026-11-04).
     */
    catalogAnswer: z.boolean().optional(),
    /**
     * Dijawab dulu walau pesannya menyebut data bangunan ("rumah tingkat 2, shower atas ga keluar
     * air"): keluhan dan aturan pakai. `always` = pokok ini tidak pernah menjadi kasus hitungan,
     * seyakin apa pun kalimatnya berbunyi kebutuhan.
     */
    answerFirst: z.enum(['always', 'unless_requirement']).optional(),
    /** Tindak lanjutnya di tim Pralon: jawabannya membawa tombol menghubungi. */
    contact: z.boolean().optional(),
    /** Jawabannya utuh sendirian: topik lain yang ikut terbaca tidak ditempelkan di bawahnya. */
    complete: z.boolean().optional(),
    /** Pokok ini sebagai pertanyaan baku: ditawarkan saat maksud pengguna mendekati tapi belum pasti. */
    question: z.string().min(1).optional(),
    questionEn: z.string().min(1).optional(),
    /**
     * Data resmi yang belum ada untuk topik ini (umur pakai, tabel kimia, tekanan kerja PVC). Jawaban
     * yang memakai fakta ini menawarkan tim teknis dan tercatat di log sebagai data yang dicari.
     */
    gap: z.string().min(1).optional(),
  })
  .strict()
  .refine((f) => (f.text === '') === (f.textEn === '') && (f.text !== '' || f.catalog), {
    message:
      'fakta tanpa kalimat harus membawa data katalog, dan kedua bahasa sama-sama terisi atau kosong',
  });

const FactsFileSchema = z.object({ $comment: z.string().optional(), facts: z.array(FactSchema) });

export type KnowledgeFact = z.infer<typeof FactSchema>;
export type CatalogHook = z.infer<typeof CatalogHookSchema>;

let cached: readonly KnowledgeFact[] | null = null;

/** Fakta dari `data/knowledge/pipe-facts.json`; berkas tidak ada → tanpa fakta (bukan galat). */
export function knowledgeFacts(): readonly KnowledgeFact[] {
  if (cached !== null) return cached;
  const understanding = findDataDir();
  const file = understanding ? join(dirname(understanding), 'knowledge', 'pipe-facts.json') : null;
  cached =
    file !== null && existsSync(file)
      ? FactsFileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).facts
      : [];
  return cached;
}

/** Topik yang punya fakta data — jalur pengetahuan didahulukan untuk topik ini. */
export function factTopics(): ReadonlySet<string> {
  return new Set(knowledgeFacts().map((f) => f.topic));
}
