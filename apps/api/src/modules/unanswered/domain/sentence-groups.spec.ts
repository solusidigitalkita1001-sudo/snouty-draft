/**
 * P41-01 — pengelompokan kalimat tak terjawab: serakah, berambang, dan deterministik.
 * Vektornya dibuat tangan (dua dimensi, ternormalisasi) supaya kemiripannya bisa dibaca.
 */
import { describe, expect, it } from 'vitest';
import { groupSentences, phraseKey, type SentenceWithVector } from './sentence-groups.js';
import type { StoredSentence, UnansweredReason } from './unanswered-sentence.js';

/** Vektor satuan pada sudut `deg` — kosinus dua vektor = kosinus selisih sudutnya. */
function at(deg: number): Float32Array {
  const rad = (deg * Math.PI) / 180;
  return Float32Array.from([Math.cos(rad), Math.sin(rad)]);
}

let seq = 0;
function row(
  sentence: string,
  vector: Float32Array | null,
  over: Partial<StoredSentence> = {},
): SentenceWithVector {
  seq += 1;
  return {
    vector,
    sentence: {
      id: `ID${String(seq).padStart(24, '0')}`,
      sentence,
      reason: 'no_source' as UnansweredReason,
      intent: null,
      topic: null,
      occurredOn: '2026-12-01',
      handledOn: null,
      ...over,
    },
  };
}

describe('phraseKey', () => {
  it('huruf besar, tanda baca dan spasi ganda tidak membedakan kalimat', () => {
    expect(phraseKey('Pipa  SUBDUCT itu apa??')).toBe(phraseKey('pipa subduct itu apa'));
  });
});

describe('groupSentences', () => {
  it('kalimat yang mirip di atas ambang jadi satu kelompok, yang jauh berdiri sendiri', () => {
    const groups = groupSentences(
      [
        row('pipa subduct itu apa', at(0)),
        row('subduct buat apa ya', at(20)), // cos 20° = 0,94
        row('ada pipa gas?', at(90)), // cos 90° = 0
      ],
      0.74,
    );
    expect(groups.map((g) => g.count)).toEqual([2, 1]);
    expect(groups[0]!.sentences.map((s) => s.sentence).sort()).toEqual([
      'pipa subduct itu apa',
      'subduct buat apa ya',
    ]);
    expect(groups[1]!.representative).toBe('ada pipa gas?');
  });

  it('tepat di bawah ambang tidak digabung', () => {
    // cos 45° = 0,707 < 0,74
    const groups = groupSentences([row('a satu', at(0)), row('b dua', at(45))], 0.74);
    expect(groups).toHaveLength(2);
  });

  it('wakil kelompok adalah frasa yang paling sering, dan kelompok terbesar tampil dulu', () => {
    const groups = groupSentences(
      [
        row('ada pipa gas?', at(90)),
        row('harga pipa gas', at(80)),
        row('Pipa gas ada?', at(85)),
        row('pipa gas ada', at(85)),
        row('pipa subduct itu apa', at(0)),
      ],
      0.74,
    );
    expect(groups[0]!.count).toBe(4);
    expect(phraseKey(groups[0]!.representative)).toBe('pipa gas ada');
    expect(groups[1]!.count).toBe(1);
  });

  it('bergabung dengan wakil yang PALING mirip, bukan yang pertama lolos ambang', () => {
    const groups = groupSentences(
      [
        row('topik a', at(0)),
        row('topik a', at(0)),
        row('topik b', at(50)),
        row('topik b', at(50)),
        // 30° dari A (0,87), 20° dari B (0,94) → B.
        row('di antara', at(30)),
      ],
      0.74,
    );
    const b = groups.find((g) => g.representative === 'topik b')!;
    expect(b.sentences.map((s) => s.sentence)).toContain('di antara');
    expect(groups.find((g) => g.representative === 'topik a')!.count).toBe(2);
  });

  it('urutan masukan tidak mengubah hasil', () => {
    const items = [
      row('pipa subduct itu apa', at(0)),
      row('subduct buat apa ya', at(20)),
      row('ada pipa gas?', at(90)),
      row('pipa gas ada?', at(88), { occurredOn: '2026-11-20' }),
      row('garansi berapa lama', at(170)),
    ];
    const shape = (list: readonly SentenceWithVector[]) =>
      groupSentences(list, 0.74).map((g) => [g.id, g.sentences.map((s) => s.id)]);
    expect(shape([...items].reverse())).toEqual(shape(items));
    expect(shape([items[2]!, items[4]!, items[0]!, items[3]!, items[1]!])).toEqual(shape(items));
  });

  it('kalimat tanpa vektor tetap tampil dan hanya menyatu dengan yang sama persis', () => {
    const groups = groupSentences(
      [
        row('pipa subduct itu apa', null),
        row('Pipa subduct itu apa?', null),
        row('subduct buat apa ya', null),
      ],
      0.74,
    );
    expect(groups.map((g) => g.count)).toEqual([2, 1]);
  });

  it('kelompok membawa jalur, label terbanyak, dan rentang tanggalnya', () => {
    const [group] = groupSentences(
      [
        row('pipa subduct itu apa', at(0), {
          reason: 'no_source',
          topic: 'subduct',
          intent: 'product_concept',
          occurredOn: '2026-11-03',
        }),
        row('pipa subduct itu apa', at(0), {
          reason: 'no_source',
          topic: 'subduct',
          intent: 'product_concept',
          occurredOn: '2026-12-09',
        }),
        row('subduct buat apa', at(10), { reason: 'overview_fallback', occurredOn: '2026-11-15' }),
      ],
      0.74,
    );
    expect(group!.reasons).toEqual([
      { reason: 'no_source', count: 2 },
      { reason: 'overview_fallback', count: 1 },
    ]);
    expect(group!.topic).toBe('subduct');
    expect(group!.intent).toBe('product_concept');
    expect(group!.firstOn).toBe('2026-11-03');
    expect(group!.lastOn).toBe('2026-12-09');
    // Terbaru dulu.
    expect(group!.sentences[0]!.occurredOn).toBe('2026-12-09');
  });

  it('tanpa masukan: tanpa kelompok', () => {
    expect(groupSentences([])).toEqual([]);
  });
});
