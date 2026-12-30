/** P42-70..73: temuan putaran uji 2026-12-30 atas skenario yang belum dicoba tim. */
import { computeGravity, extractTechnicalContext } from '@snouty/engineering';
import { describe, expect, it } from 'vitest';
import { understood } from '../../understanding/testing/understood.js';
import { gravityHighlights, gravityPlanFrom } from '../../recommendation/domain/gravity-view.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import {
  UNKNOWN,
  applyTechnicalAnswers,
  applyTechnicalFacts,
  caseFromHouseCount,
  isTechnicalComplete,
} from '../domain/technical.js';
import { compareFittings } from '../infrastructure/fitting-roles.js';
import { certainIntent } from './intent-router.js';

const T0 = '2026-12-30T00:00:00.000Z';

describe('air hujan atap rumah', () => {
  it('atap 8 × 12 m dengan data lain belum tahu tetap terhitung', () => {
    const started = applyTechnicalFacts(
      emptyRequirementState(T0),
      'stormwater',
      'pipa talang air hujan buat atap 8 x 12 meter pake ukuran berapa',
    ).state;
    const state = applyTechnicalAnswers(started, [
      { key: 'rainfall_intensity', value: UNKNOWN },
      { key: 'route_length', value: UNKNOWN },
    ]).state;
    expect(isTechnicalComplete(state)).toBe(true);
    const result = computeGravity(gravityPlanFrom(state)!.input);
    expect(result.stormwater).toMatchObject({ downspouts: 2 });
    expect(gravityHighlights(result, 0)).toContainEqual({
      label: 'Turunan talang',
      value: '2 titik (tangkapan 48 m² per turunan)',
    });
  });
});

describe('banyak rumah adalah satu jaringan', () => {
  it('jumlah rumah menentukan kasusnya bila jenisnya tidak terbaca', () => {
    const estate = 'perumahan 40 rumah mau dialirin air dari sumur bor, jaraknya 300 meter';
    expect(caseFromHouseCount(estate)).toBe('residential_cluster');
    expect(caseFromHouseCount('bangun 12 unit rumah')).toBe('residential_cluster');
  });

  it('jarak yang disebut sesudah sumurnya bukan kedalaman sumur', () => {
    const read = (text: string) =>
      Object.fromEntries(
        extractTechnicalContext(text, 'residential_cluster').map((p) => [p.key, p.value]),
      );
    const far = read('perumahan 40 rumah mau dialirin air dari sumur bor, jaraknya 300 meter');
    expect(far).toMatchObject({ route_length: 300, number_of_connections: 40 });
    expect(far).not.toHaveProperty('well_depth');
    expect(read('perumahan 40 rumah, sumur bor kedalaman 60 meter')).toMatchObject({
      well_depth: 60,
    });
  });

  it('satu rumah, lantai, atau unit barang bukan perumahan', () => {
    for (const text of ['rumah 12 lantai', 'mau bangun 2 rumah', 'butuh 50 unit elbow'])
      expect(caseFromHouseCount(text)).toBeNull();
  });
});

describe('beda dua jenis fitting', () => {
  it('dijawab dari fungsinya', () => {
    const text = compareFittings(['elbow', 'tee'], 'id');
    expect(text).toContain('**Elbow:** untuk belokan');
    expect(text).toContain('**Tee:** untuk percabangan');
  });

  it('satu jenis saja, atau bercampur bahan, bukan urusannya', () => {
    expect(compareFittings(['elbow'], 'id')).toBeNull();
    expect(compareFittings(['elbow', 'hdpe'], 'id')).toBeNull();
  });
});

describe('pompa yang ditanyakan, bukan disebutkan', () => {
  it('dijawab cara memilihnya; menyebut pompa sebagai sumber tetap mengubah kebutuhan', () => {
    const asked = understood('pake pompa apa', {
      intent: 'use_question',
      knowledgeTopics: ['pompa'],
    });
    const stated = understood('pake pompa aja', {
      intent: 'requirement_mutation',
      knowledgeTopics: ['pompa'],
    });
    expect(certainIntent(asked, false)?.intent).toBe('PRODUCT_LOOKUP');
    expect(certainIntent(stated, true)?.intent).not.toBe('PRODUCT_LOOKUP');
  });
});
