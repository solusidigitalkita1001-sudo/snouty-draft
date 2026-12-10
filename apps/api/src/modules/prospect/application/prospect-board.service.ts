import type { Notifier } from '../../../shared/notification/notifier.port.js';
import {
  AccountNotFoundError,
  canBeContacted,
  NotContactableError,
  NotSalesError,
  ProspectNotFoundError,
  type ProspectFilter,
  type ProspectPaging,
  type ProspectRow,
  type ProspectStore,
  type SalesMember,
} from '../domain/prospect-board.js';
import { assessProspect, STAGES, type Priority, type Stage } from '../domain/prospect-stage.js';

export interface ProspectBoard {
  /** Jumlah prospek per tahap 5A, sebelum filter — corong di atas papan. */
  readonly funnel: Readonly<Record<Stage, number>>;
  /** Jumlah per prioritas, juga sebelum filter. */
  readonly priorities: Readonly<Record<Priority, number>>;
  /** Yang lolos filter, di semua halaman. */
  readonly matched: number;
  /** Dari yang lolos filter, berapa yang boleh dihubungi — dasar petunjuk "belum ada yang bisa ditugaskan". */
  readonly contactable: number;
  readonly page: number;
  readonly pageSize: number;
  /** Baris halaman ini; seluruh yang lolos filter bila halaman tidak diminta. */
  readonly items: readonly ProspectRow[];
}

const STAGE_ORDER: Readonly<Record<Stage, number>> = Object.fromEntries(
  STAGES.map((stage, index) => [stage, index]),
) as Record<Stage, number>;

/** Urutan dasar: prioritas tertinggi dulu, lalu yang paling baru aktif. */
function byPriority(a: ProspectRow, b: ProspectRow): number {
  return b.score - a.score || b.lastActivityAt.getTime() - a.lastActivityAt.getTime();
}

function sorted(rows: readonly ProspectRow[], paging: ProspectPaging | null): ProspectRow[] {
  const base = [...rows].sort(byPriority);
  if (paging === null || paging.sort === 'priority')
    return paging?.order === 'asc' ? base.reverse() : base;
  const key: Record<
    Exclude<ProspectPaging['sort'], 'priority'>,
    (row: ProspectRow) => number | string
  > = {
    name: (row) => row.user.name.toLowerCase(),
    stage: (row) => STAGE_ORDER[row.stage],
    activity: (row) => row.lastActivityAt.getTime(),
    registered: (row) => row.user.createdAt.getTime(),
  };
  const read = key[paging.sort];
  const direction = paging.order === 'asc' ? 1 : -1;
  // Urutan dasar tetap menjadi pemecah seri: pengurutannya stabil, jadi yang setara tidak teracak.
  return base.sort((a, b) => {
    const x = read(a);
    const y = read(b);
    return (x < y ? -1 : x > y ? 1 : 0) * direction;
  });
}

/**
 * Dashboard admin (P26-05). Penilaian di memori: jumlah pengguna terdaftar masih ratusan, dan setiap
 * angka di papan dihitung dari aturan `prospect-stage` yang sama. Bila pengguna puluhan ribu, nilai ini
 * pindah ke tabel yang diperbarui terjadwal — aturannya tidak berubah.
 */
export class ProspectBoardService {
  constructor(
    private readonly store: ProspectStore,
    /** Pemberitahuan di dalam aplikasi (P27-07); `null` di tes dan di proses tanpa notifikasi. */
    private readonly notifier: Notifier | null = null,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async board(
    filter: ProspectFilter,
    paging: ProspectPaging | null = null,
  ): Promise<ProspectBoard> {
    const now = this.clock();
    const rows: ProspectRow[] = [];
    for (const record of await this.store.readAll()) {
      const view = assessProspect(record.events, record.scales, now);
      if (view === null) continue;
      rows.push({
        ...view,
        user: record.user,
        salesContactConsent: record.salesContactConsent,
        salesRequestedAt: record.salesRequestedAt,
        contactable: canBeContacted(record),
        conversationCount: record.conversationCount,
        lead: record.lead,
      });
    }
    const funnel = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
    const priorities: Record<Priority, number> = { hot: 0, warm: 0, cold: 0 };
    for (const row of rows) {
      funnel[row.stage] += 1;
      priorities[row.priority] += 1;
    }
    const q = filter.q?.trim().toLowerCase();
    const matching = rows
      .filter((row) => !filter.stage || row.stage === filter.stage)
      .filter((row) => !filter.priority || row.priority === filter.priority)
      .filter((row) => !filter.scale || row.scale === filter.scale)
      .filter(
        (row) => !filter.assignment || (filter.assignment === 'assigned') === (row.lead !== null),
      )
      .filter(
        (row) =>
          !q ||
          row.user.name.toLowerCase().includes(q) ||
          row.user.email.toLowerCase().includes(q) ||
          (row.user.phone ?? '').includes(q),
      );
    const ordered = sorted(matching, paging);
    // Halaman di luar jangkauan (filter baru menyusutkan daftar) jatuh ke halaman terakhir.
    const pageSize = paging?.pageSize ?? Math.max(1, ordered.length);
    const lastPage = Math.max(1, Math.ceil(ordered.length / pageSize));
    const page = Math.min(paging?.page ?? 1, lastPage);
    return {
      funnel,
      priorities,
      matched: ordered.length,
      contactable: ordered.filter((row) => row.contactable).length,
      page,
      pageSize,
      items: paging === null ? ordered : ordered.slice((page - 1) * pageSize, page * pageSize),
    };
  }

  /** Menugaskan prospek ke sales — hanya bila ada dasar sah untuk menghubunginya (OQ-76). */
  async assign(userId: string, salesUserId: string, assignedBy: string): Promise<void> {
    const basis = await this.store.contactBasis(userId);
    if (basis === null) throw new ProspectNotFoundError();
    if (!canBeContacted(basis)) throw new NotContactableError();
    if (!(await this.store.isSales(salesUserId))) throw new NotSalesError();
    await this.store.assign({ userId, salesUserId, assignedBy });
    // Sales tahu ada prospek baru tanpa harus membuka papannya (P27-07). Lewat port: modul ini
    // tidak boleh bergantung pada modul notifikasi.
    await this.notifier?.notify({
      userId: salesUserId,
      kind: 'lead_assigned',
      subjectId: userId,
    });
  }

  salesTeam(): Promise<readonly SalesMember[]> {
    return this.store.salesTeam();
  }

  async addSales(email: string, grantedBy: string): Promise<void> {
    const granted = await this.store.grantSales(email.trim().toLowerCase(), grantedBy);
    if (granted === null) throw new AccountNotFoundError();
  }

  /**
   * Mencabut anggota sales. Prospek berjalan yang dipegangnya dilepas supaya muncul lagi di
   * papan sebagai belum ditugaskan (keputusan pemilik 2026-11-24): sebelumnya penugasannya tetap
   * atas namanya padahal ia tidak bisa lagi membuka layar prospek, sehingga prospek itu hilang
   * dari pandangan semua orang. Yang sudah menang atau kalah tidak disentuh — itu riwayat.
   */
  removeSales(userId: string): Promise<readonly string[]> {
    return this.store.revokeSales(userId);
  }
}
