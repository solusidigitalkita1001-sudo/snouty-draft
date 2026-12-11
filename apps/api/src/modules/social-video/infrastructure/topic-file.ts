/**
 * Memuat contoh topik video dari `data/social-video/topics.json`. Berkas yang tidak valid
 * menggagalkan boot — contoh yang salah bentuk lebih baik ketahuan saat deploy daripada diam
 * tidak pernah menghasilkan saran.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { TopicDataSchema, type TopicData } from '../domain/tag-suggestion.js';

const TOPIC_FILE = join('data', 'social-video', 'topics.json');

/** Dicari ke atas dari `from` — berlaku untuk `apps/api` maupun `/app/apps/api` di kontainer. */
export function findTopicFile(from: string = process.cwd()): string | null {
  let current = resolve(from);
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(current, TOPIC_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

export function loadTopicData(path: string | null = findTopicFile()): TopicData {
  if (path === null) throw new Error(`${TOPIC_FILE} tidak ditemukan — jalankan dari repo`);
  const parsed = TopicDataSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`${TOPIC_FILE} tidak valid: ${issues}`);
  }
  return parsed.data;
}
