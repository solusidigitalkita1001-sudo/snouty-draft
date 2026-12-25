/** Audit live 2026-12-25: "ga paham, jelasin yang gampang dong" dijelaskan ulang, bukan ditanya balik. */
import { describe, expect, it } from 'vitest';
import { understood } from '../../understanding/testing/understood.js';
import { answerableTopics } from '../application/knowledge-answer.js';
import { simpleAnswerFor } from './simple-answers.js';

describe('simpleAnswerFor', () => {
  it('memilih penjelasan dari topik pertanyaan sebelumnya', () => {
    const asked = understood('apa bedanya sni sama jis?', { knowledgeTopics: ['sni vs jis'] });
    expect(simpleAnswerFor(asked, 'id')).toContain('aturan Jepang');
    expect(simpleAnswerFor(asked, 'en')).toContain('Japanese');
  });

  it('memilih dari keluarga yang disebut, persis', () => {
    const both = understood('beda aw sama d', { families: ['pvc aw', 'pvc d'] });
    const one = understood('pvc aw itu apa', { families: ['pvc aw'] });
    expect(simpleAnswerFor(both, 'id')).toContain('air keluar pakai D');
    expect(simpleAnswerFor(one, 'id')).toContain('PVC AW itu pipa dinding tebal');
  });

  it('setiap topik yang dijawab dari pengetahuan punya versi gampang di dua bahasa', () => {
    const missing = [...answerableTopics()].filter((topic) => {
      const asked = understood('?', { knowledgeTopics: [topic as never] });
      return simpleAnswerFor(asked, 'id') === null || simpleAnswerFor(asked, 'en') === null;
    });
    expect(missing).toEqual([]);
  });

  it('pokok bahasan tanpa versi gampang tidak dikarang', () => {
    expect(
      simpleAnswerFor(
        understood('toren berapa liter?', { knowledgeTopics: ['ukuran toren'] }),
        'id',
      ),
    ).toBeNull();
  });
});
