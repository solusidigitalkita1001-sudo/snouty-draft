/**
 * P41-02 — berkas contoh topik yang benar-benar dikirim (`data/social-video/topics.json`).
 * Yang diuji datanya sendiri: berkas yang salah bentuk menggagalkan boot, jadi ia harus sah di sini.
 */
import { describe, expect, it } from 'vitest';
import { VIDEO_TOPICS } from '../domain/social-video.js';
import { findTopicFile, loadTopicData } from './topic-file.js';

describe('contoh topik video', () => {
  it('berkasnya ditemukan dari folder aplikasi dan lolos skema', () => {
    expect(findTopicFile()).not.toBeNull();
    expect(Object.keys(loadTopicData().topics).sort()).toEqual([...VIDEO_TOPICS].sort());
  });

  it('tidak ada contoh yang sama di dua label — ia akan cocok ke keduanya', () => {
    const data = loadTopicData();
    const all = [...Object.values(data.topics).flat(), ...data.none].map((text) =>
      text.toLowerCase().trim(),
    );
    expect(new Set(all).size).toBe(all.length);
  });

  it('berkas yang tidak ada menggagalkan pemuatan dengan sebabnya', () => {
    expect(() => loadTopicData(null)).toThrow(/topics\.json/);
  });
});
