/**
 * P28-04 — back-office dulu punya dua sidebar yang tidak saling menyebut, dan separuh "alat"
 * tidak punya satu pun tautan dari dalam aplikasi: layar katalog hanya bisa dibuka dengan
 * mengetik alamatnya. Yang dipaku di sini: satu daftar, dan perannya menentukan isinya.
 */
import { describe, expect, it } from 'vitest';
import { backOfficeLinks, boardLinks, toolLinks } from './back-office-nav';

const user = (...roles: string[]) => ({ name: 'Uji', tier: 'registered' as const, roles });

describe('navigasi back-office', () => {
  it('admin melihat papan prospek DAN alat yang boleh dibukanya', () => {
    const hrefs = backOfficeLinks(user('admin'), 'id').map((l) => l.href);
    expect(hrefs).toContain('/internal/prospects');
    expect(hrefs).toContain('/internal/market');
    expect(hrefs).toContain('/internal/handoff');
  });

  it('katalog hanya untuk pemegang catalog_admin', () => {
    expect(toolLinks(user('admin'), 'id').map((l) => l.section)).not.toContain('catalog');
    expect(toolLinks(user('catalog_admin'), 'id').map((l) => l.section)).toContain('catalog');
  });

  it('video untuk admin dan catalog_admin — sama dengan yang diterima API-nya', () => {
    expect(toolLinks(user('admin'), 'id').map((l) => l.href)).toContain('/internal/videos');
    expect(toolLinks(user('catalog_admin'), 'id').map((l) => l.section)).toContain('videos');
    expect(toolLinks(user('sales'), 'id').map((l) => l.section)).not.toContain('videos');
    expect(toolLinks(user('technical_team'), 'id').map((l) => l.section)).not.toContain('videos');
  });

  it('antrean teknis untuk tim teknis dan admin — API pun menolak yang lain', () => {
    expect(toolLinks(user('catalog_admin'), 'id').map((l) => l.section)).not.toContain('handoff');
    expect(toolLinks(user('admin'), 'id').map((l) => l.section)).toContain('handoff');
    // P29-01: perannya memang `technical_team` (docs/BACKOFFICE.md §4.3); sebelum layarnya ada,
    // menu ini tidak pernah menyebutkannya sama sekali.
    expect(toolLinks(user('technical_team'), 'id').map((l) => l.section)).toContain('handoff');
  });

  it('pertanyaan tak terjawab untuk admin dan ahli domain — persis peran API-nya (P41-01)', () => {
    const sees = (...roles: string[]) =>
      toolLinks(user(...roles), 'id').some((l) => l.href === '/internal/unanswered');
    expect(sees('admin')).toBe(true);
    expect(sees('domain_expert')).toBe(true);
    expect(sees('sales')).toBe(false);
    expect(sees('sales_reviewer')).toBe(false);
    expect(sees('technical_team')).toBe(false);
    expect(sees('catalog_admin')).toBe(false);
    expect(toolLinks(user('admin'), 'en').map((l) => l.label)).toContain('Unanswered questions');
  });

  it('penilaian jawaban untuk admin dan ahli domain — persis peran API-nya (P42-48)', () => {
    const roles = ['admin', 'domain_expert', 'sales', 'technical_team', 'catalog_admin'];
    const sees = roles.filter((role) =>
      toolLinks(user(role), 'id').some((l) => l.href === '/internal/feedback'),
    );
    expect(sees).toEqual(['admin', 'domain_expert']);
  });

  it('sales hanya melihat prospeknya sendiri, bukan seluruh papan', () => {
    expect(boardLinks(user('sales'), 'id').map((l) => l.section)).toEqual(['leads']);
  });

  it('tamu tidak melihat apa pun', () => {
    expect(backOfficeLinks(null, 'id')).toEqual([]);
  });

  it('pasar tidak muncul dua kali walau kedua daftar menyebutnya', () => {
    const sections = backOfficeLinks(user('admin'), 'id').map((l) => l.section);
    expect(sections.filter((s) => s === 'market')).toHaveLength(1);
  });

  it('label ikut bahasa', () => {
    expect(boardLinks(user('admin'), 'en').map((l) => l.label)).toContain('Prospects');
  });
});
