/**
 * `AssistantCard` — union **tertutup**. docs/API_CONTRACTS.md §3 · docs/DOMAIN_MODEL.md §6.
 *
 * Balasan asisten tidak pernah berisi HTML maupun markdown bebas, dan itu bukan
 * pilihan gaya: membatasi kartu pada union tertutup menutup satu jalur prompt
 * injection seluruhnya. Dokumen atau email yang disisipi markup tidak bisa
 * menghasilkan markup di layar karena **tidak ada jalur render untuk itu**
 * (docs/SECURITY.md §6, docs/AI_BEHAVIOR.md §8).
 *
 * Konsekuensinya mengikat ke arah sebaliknya juga: menambah satu bentuk balasan
 * berarti menambah varian di sini, bukan menyelipkan string yang akan dirender
 * mentah. Kalau suatu hari ada yang butuh "sedikit markdown saja", itu pertanda
 * varian baru yang kurang — bukan pertanda union ini terlalu ketat.
 *
 * Isi tiap varian mengeras di fasenya masing-masing; yang dibekukan sekarang adalah
 * **daftar varian**, karena itulah yang menjadi pagar keamanan.
 */

import type { Provenance } from './provenance.js';
import type { ProductMatchState } from './catalog.js';
import type { SolutionNeed } from './recommendation.js';

/** Pasangan label–nilai untuk kartu yang menampilkan data tertangkap. */
export interface KeyValue {
  readonly label: string;
  readonly value: string;
}

/** Satu baris kartu "Yang sudah saya pahami" (layar 02). Mengeras di Fase 4. */
export interface SummaryField {
  readonly label: string;
  readonly value: string;
  /** Nilai yang ditampilkan **selalu** membawa asal-usulnya (SPEC §5 Policy 4). */
  readonly provenance: Provenance;
  /** Wajib terisi saat `provenance` adalah `ASSUMED` — invarian TV-1. */
  readonly reason?: string;
}

/** Satu pertanyaan klarifikasi (layar 03). Mengeras di Fase 5. */
export interface ClarificationQuestion {
  readonly id: string;
  readonly question: string;
  /** Nilai pilihan — protokol (dikirim balik apa adanya), selalu label Indonesia kanonik. */
  readonly options: readonly string[];
  /**
   * Label tampilan per pilihan dalam bahasa percakapan (Fase 15), sejajar dengan `options`.
   * Tidak ada = tampilkan `options` apa adanya.
   */
  readonly optionLabels?: readonly string[];
  /** "Belum tahu" selalu tersedia — pengguna tidak dipaksa menebak. */
  readonly allowUnknown: boolean;
  /**
   * Isian angka bebas sebagai pengganti pilihan (ukuran bangunan dan tanah, 2026-10-12). Jawaban
   * dikirim sebagai satu `option`: `"lengthM=8;widthM=12"` — kunci dari `inputs`, nilai angka.
   */
  readonly inputs?: readonly ClarificationInput[];
}

/** Satu isian angka di kartu klarifikasi. */
export interface ClarificationInput {
  readonly key: string;
  /** Kelompok tampilan ("Bangunan", "Tanah"); isian sekelompok diisi berpasangan. */
  readonly group: string;
  readonly label: string;
  readonly unit: string;
  /** Kelompok wajib — kelompok opsional boleh dikosongkan seluruhnya. */
  readonly required: boolean;
  readonly min: number;
  readonly max: number;
}

/** Satu kriteria pemilihan (layar 08). Mengeras di Fase 5. */
export interface CriteriaItem {
  readonly label: string;
  readonly detail: string;
}

/**
 * Kartu produk (layar 07). Mengeras di Fase 7.
 *
 * `productId` wajib dan hanya pernah berasal dari katalog Pralon: kartu produk
 * tanpa baris di `products` tidak bisa dirakit, dan itulah yang membuat invarian
 * C-2 struktural, bukan sekadar aturan prompt.
 */
export interface ProductCardDto {
  readonly productId: string;
  readonly sku: string;
  readonly name: string;
  readonly sizeLabel: string | null;
  readonly state: ProductMatchState;
  readonly provenance: Provenance;
  readonly sourceDocument: string;
  readonly sourcePage: number;
  readonly imageUrl: string | null;
}

/** Topik sebuah video Pralon — sama dengan tag yang dipasang staf di pustaka video. */
export type VideoTopic = 'product' | 'installation' | 'usage';

/**
 * Satu video Instagram Pralon yang ditawarkan di samping jawaban (P41-03).
 *
 * Sengaja TIDAK membawa caption: caption adalah teks luar, dan kartu ini pelengkap jawaban —
 * bukan sumber nilai teknik. `title` adalah baris pertama caption yang sudah dirapikan server
 * (tanpa angka); `null` berarti klien menulis judul umum per topik.
 */
export interface VideoCardItem {
  readonly id: string;
  /** Selalu tautan https ke instagram.com — disaring server, diperiksa lagi klien. */
  readonly permalink: string;
  readonly thumbnailUrl: string | null;
  readonly title: string | null;
  readonly topic: VideoTopic;
}

export type AssistantCard =
  | {
      readonly kind: 'summary';
      readonly fields: readonly SummaryField[];
      readonly readCount: number;
    }
  /** Maksimum 4 — lebih dari itu berhenti terasa seperti percakapan. */
  | { readonly kind: 'clarification'; readonly questions: readonly ClarificationQuestion[] }
  | { readonly kind: 'criteria'; readonly items: readonly CriteriaItem[] }
  | {
      readonly kind: 'unsupported';
      readonly reasons: readonly string[];
      readonly captured: readonly KeyValue[];
      readonly slaHours: number;
    }
  | { readonly kind: 'product'; readonly products: readonly ProductCardDto[] }
  | {
      readonly kind: 'cta';
      /** `CONTACT_SALES`: minta penawaran/dihubungi tim sales Pralon (P26-04) — bukan tim teknis. */
      readonly action: 'ANALYZE' | 'REGISTER' | 'CONTACT_TECHNICAL' | 'CONTACT_SALES';
      /**
       * ANALYZE yang langsung dijalankan klien tanpa menunggu tombol (pemilik 2026-10-20: "Hitung
       * dulu + asumsi") — rumah yang datanya lengkap atau dilengkapi anggapan di giliran itu.
       */
      readonly auto?: boolean;
    }
  /** Pertanyaan terdekat saat maksud pengguna belum pasti (P42-29); ditekan = dikirim sebagai pesan. */
  | { readonly kind: 'suggestions'; readonly questions: readonly string[] }
  /**
   * Potongan instalasi di dalam chat (P22-02): kebutuhan bergambar solusi yang sudah dihitung —
   * data yang sama dengan tab Denah, digambar klien. Tidak pernah berisi markup.
   */
  | { readonly kind: 'drawing'; readonly needs: readonly SolutionNeed[] }
  /**
   * Video Pralon yang pas dengan jawaban (P41-03), maksimum dua. Dibuka di Instagram pada tab
   * baru; tidak pernah disematkan, tidak pernah diputar otomatis.
   */
  | { readonly kind: 'video'; readonly videos: readonly VideoCardItem[] };

export type AssistantCardKind = AssistantCard['kind'];

/** Maksimum pertanyaan klarifikasi dalam satu kartu (SPEC §33, layar 03). */
export const MAX_CLARIFICATION_QUESTIONS = 4;
