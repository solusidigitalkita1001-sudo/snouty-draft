/**
 * Pemanasan sebelum rilis (P42-37): menyandikan contoh yang baru dan melatih pemeringkatnya ke cache
 * bersama, saat API lama masih melayani. Tanpa ini penanya pertama setelah rilis yang mengubah data
 * menunggu sampai 46 detik (produksi 2026-12-25). Dijalankan `deploy/deploy.sh warm`.
 */
import pino from 'pino';
import { loadEnv } from './config/env.js';
import { OpenAiEmbeddingEncoder } from './modules/ai/infrastructure/openai-embedding.encoder.js';
import { UnderstandingService } from './modules/understanding/application/understanding.service.js';
import { EntityLexicon } from './modules/understanding/domain/vocabulary.js';
import { FileVectorCache } from './modules/understanding/infrastructure/file-vector.cache.js';
import { understandingData } from './modules/understanding/understanding.module.js';

const log = pino({ name: 'snouty-warm' });
const env = loadEnv();
const data = understandingData();
const service = new UnderstandingService(
  data.catalogs,
  new EntityLexicon(data.vocabulary),
  env.LLM_MODEL_EMBEDDING ? new OpenAiEmbeddingEncoder(env.LLM_MODEL_EMBEDDING) : null,
  new FileVectorCache(env.UNDERSTANDING_CACHE_DIR),
  log,
);
await service.whenReady();
process.exit(service.available ? 0 : 1);
