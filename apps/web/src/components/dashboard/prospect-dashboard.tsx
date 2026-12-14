'use client';

/**
 * Papan prospek (P26-05, dirombak P40-47 atas permintaan pemilik 2026-12-10).
 *
 * Dua hal yang dikeluhkan: tahap 5A tampil sebagai lima kotak yang diwarnai menurut jumlahnya —
 * peta panas yang tidak terbaca sebagai perjalanan — dan daftar pelanggannya satu tabel panjang
 * tanpa halaman. Kini tahapnya digambar sebagai jalur dari kenal sampai merekomendasikan, tiap
 * tahap dengan warnanya sendiri, dan daftarnya tabel yang saringan, urutan, dan halamannya
 * dikerjakan server.
 *
 * Semua angka dari API (`prospect-stage` di server) — komponen ini tidak menghitung tahap maupun
 * prioritas.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../locale';
import {
  assignProspect,
  fetchProspects,
  fetchSalesTeam,
  type Loaded,
  type Priority,
  type ProspectFilter,
  type ProspectItem,
  type ProspectPage,
  type ProspectQuery,
  type ProspectSort,
  type SalesMember,
  type Stage,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import {
  ContactIcon,
  FunnelIcon,
  ScaleIcon,
  SearchIcon,
  StageIcon,
  TeamIcon,
} from './dashboard-icons';
import { EmptyState } from './empty-state';
import { pageList } from './pager';
import { relativeTime } from './relative-time';
import css from './crm.module.css';
import styles from './dashboard.module.css';
import { Panel } from './panel';
import panel from './panel.module.css';

const STAGES: readonly Stage[] = ['aware', 'appeal', 'ask', 'act', 'advocate'];
const PRIORITIES: readonly Priority[] = ['hot', 'warm', 'cold'];
const PAGE_SIZES = [10, 25, 50] as const;
/** Jeda sebelum ketikan di kotak cari dikirim: satu permintaan per kata, bukan per huruf. */
const SEARCH_DELAY_MS = 300;

const FIRST_PAGE: ProspectQuery = { page: 1, pageSize: 10, sort: 'priority', order: 'desc' };

/** Arah pertama saat sebuah kolom ditekan: nama dari A, selebihnya dari yang terbesar/terbaru. */
const FIRST_ORDER: Readonly<Record<ProspectSort, 'asc' | 'desc'>> = {
  priority: 'desc',
  name: 'asc',
  stage: 'desc',
  activity: 'desc',
  registered: 'desc',
};

export function ProspectBoard() {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const [query, setQuery] = useState<ProspectQuery>(FIRST_PAGE);
  const [search, setSearch] = useState('');
  const [board, setBoard] = useState<Loaded<ProspectPage> | null>(null);
  const [loading, setLoading] = useState(false);
  const [team, setTeam] = useState<readonly SalesMember[]>([]);
  const [rowError, setRowError] = useState<{ userId: string; text: string } | null>(null);
  // Jawaban yang datang terlambat (ketikan cepat, klik beruntun) tidak boleh menimpa yang baru.
  const request = useRef(0);

  const loadTeam = useCallback(async () => {
    const result = await fetchSalesTeam();
    if (result.kind === 'ok') setTeam(result.value.items);
  }, []);

  const loadBoard = useCallback(async () => {
    const mine = (request.current += 1);
    setLoading(true);
    const result = await fetchProspects(query);
    if (mine !== request.current) return;
    setBoard(result);
    setLoading(false);
  }, [query]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const q = search.trim() || undefined;
      setQuery((current) => (current.q === q ? current : { ...current, q, page: 1 }));
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  /** Saringan baru selalu kembali ke halaman pertama: halaman 4 dari daftar lama tidak berarti apa-apa. */
  const narrow = (patch: Partial<ProspectFilter>) =>
    setQuery((current) => ({ ...current, ...patch, page: 1 }));

  const sortBy = (sort: ProspectSort) =>
    setQuery((current) => ({
      ...current,
      sort,
      order: current.sort === sort ? (current.order === 'asc' ? 'desc' : 'asc') : FIRST_ORDER[sort],
      page: 1,
    }));

  const clear = () => {
    setSearch('');
    setQuery((current) => ({ ...FIRST_PAGE, pageSize: current.pageSize }));
  };

  const errorText = useCallback(
    (code: string) => COPY.errors[code] ?? COPY.errors['generic'] ?? '',
    [COPY],
  );

  const assign = useCallback(
    async (userId: string, salesUserId: string) => {
      setRowError(null);
      const problem = await assignProspect(userId, salesUserId);
      if (problem !== null) {
        setRowError({ userId, text: errorText(problem) });
        return;
      }
      await Promise.all([loadBoard(), loadTeam()]);
    },
    [errorText, loadBoard, loadTeam],
  );

  if (board === null) return <p className={styles.muted}>{COPY.loading}</p>;
  if (board.kind === 'forbidden') {
    return (
      <div className={styles.notice}>
        <p>{COPY.forbidden}</p>
        <a className={styles.primary} href="/login">
          {COPY.signIn}
        </a>
      </div>
    );
  }
  if (board.kind === 'failed') {
    return (
      <div className={styles.notice} role="alert">
        <p>{COPY.failed}</p>
        <button type="button" className={styles.secondary} onClick={() => void loadBoard()}>
          {COPY.retry}
        </button>
      </div>
    );
  }

  const { funnel, priorities, matched, contactable, items, page, pageSize } = board.value;
  const everyone = STAGES.reduce((sum, stage) => sum + funnel[stage], 0);
  const pages = Math.max(1, Math.ceil(matched / pageSize));
  const narrowed =
    (query.stage ?? query.priority ?? query.scale ?? query.assignment ?? query.q) !== undefined;
  const dateFormat = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const now = new Date();

  const header = (sort: ProspectSort, label: string) => {
    const active = query.sort === sort;
    return (
      <th
        scope="col"
        aria-sort={active ? (query.order === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button
          type="button"
          className={[css.sortButton, active ? css.sortOn : ''].join(' ')}
          title={COPY.prospects.sortBy(label)}
          onClick={() => sortBy(sort)}
        >
          {label}
          <span className={css.sortArrow} aria-hidden="true">
            {active ? (query.order === 'asc' ? '↑' : '↓') : '↕'}
          </span>
        </button>
      </th>
    );
  };

  return (
    <div className={css.board}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>{COPY.prospects.title}</h1>
        <p className={styles.subtitle}>{COPY.prospects.subtitle}</p>
      </div>

      <Panel
        icon={<FunnelIcon />}
        title={COPY.prospects.journeyTitle}
        caption={COPY.prospects.total(everyone)}
        note={COPY.prospects.funnelHint}
      >
        <ol className={css.steps}>
          {STAGES.map((stage) => {
            const on = query.stage === stage;
            const value = funnel[stage];
            const share = everyone === 0 ? 0 : Math.round((value / everyone) * 100);
            return (
              <li key={stage} className={css.stepItem}>
                <button
                  type="button"
                  className={[css.step, css[`stage_${stage}`], on ? css.stepOn : ''].join(' ')}
                  aria-pressed={on}
                  onClick={() => narrow({ stage: on ? undefined : stage })}
                >
                  <span className={css.stepTop}>
                    <span className={css.stepIcon}>
                      <StageIcon stage={stage} />
                    </span>
                    <span className={css.stepName}>
                      {COPY.stages[stage].name}
                      <span className={css.stepMeaning}>{COPY.stages[stage].meaning}</span>
                    </span>
                  </span>
                  <span className={css.stepCount}>{value}</span>
                  <span className={css.stepShare}>{COPY.prospects.share(share)}</span>
                  <span className={css.stepDoes}>{COPY.prospects.does[stage]}</span>
                </button>
              </li>
            );
          })}
        </ol>
        {/* Satu pita yang lebarnya sebanding jumlahnya: sekali pandang terlihat di mana pelanggan menumpuk. */}
        {everyone > 0 && (
          <div className={css.flow} aria-hidden="true">
            {STAGES.filter((stage) => funnel[stage] > 0).map((stage) => (
              <span
                key={stage}
                className={[css.flowPart, css[`stage_${stage}`]].join(' ')}
                style={{ flexGrow: funnel[stage] }}
              />
            ))}
          </div>
        )}
      </Panel>

      <section className={css.tableCard} aria-label={COPY.prospects.listTitle}>
        <header className={[panel.panelHead, css.toolbar].join(' ')}>
          <span className={panel.panelIcon} aria-hidden="true">
            <TeamIcon />
          </span>
          <h2 className={panel.panelTitle}>{COPY.prospects.listTitle}</h2>
          <div className={css.segmented} role="group" aria-label={COPY.columns.priority}>
            <button
              type="button"
              className={css.segment}
              aria-pressed={query.priority === undefined}
              onClick={() => narrow({ priority: undefined })}
            >
              {COPY.prospects.allPriorities}
              <span className={css.segmentCount}>{everyone}</span>
            </button>
            {PRIORITIES.map((priority) => (
              <button
                key={priority}
                type="button"
                className={css.segment}
                aria-pressed={query.priority === priority}
                title={COPY.prospects.priorityHint}
                onClick={() =>
                  narrow({ priority: query.priority === priority ? undefined : priority })
                }
              >
                <i className={[css.dot, css[`dot_${priority}`]].join(' ')} aria-hidden="true" />
                {COPY.priority[priority]}
                <span className={css.segmentCount}>{priorities[priority]}</span>
              </button>
            ))}
          </div>
        </header>

        <div className={css.filters}>
          <span className={css.search}>
            <SearchIcon />
            <input
              type="search"
              placeholder={COPY.filters.search}
              aria-label={COPY.filters.search}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </span>
          <select
            className={styles.control}
            aria-label={COPY.columns.project}
            value={query.scale ?? ''}
            onChange={(event) =>
              narrow({ scale: (event.target.value || undefined) as ProspectFilter['scale'] })
            }
          >
            <option value="">{COPY.filters.allScales}</option>
            <option value="house">{COPY.scale.house}</option>
            <option value="building">{COPY.scale.building}</option>
            <option value="district">{COPY.scale.district}</option>
          </select>
          <select
            className={styles.control}
            aria-label={COPY.columns.sales}
            value={query.assignment ?? ''}
            onChange={(event) =>
              narrow({
                assignment: (event.target.value || undefined) as ProspectFilter['assignment'],
              })
            }
          >
            <option value="">{COPY.filters.allAssignments}</option>
            <option value="unassigned">{COPY.filters.unassigned}</option>
            <option value="assigned">{COPY.filters.assigned}</option>
          </select>
          {query.stage !== undefined && (
            <button
              type="button"
              className={[css.chip, css[`stage_${query.stage}`]].join(' ')}
              title={COPY.prospects.removeFilter}
              onClick={() => narrow({ stage: undefined })}
            >
              {COPY.prospects.stageChip(COPY.stages[query.stage].name)}
              <span aria-hidden="true">×</span>
            </button>
          )}
          {narrowed && (
            <button type="button" className={css.clear} onClick={clear}>
              {COPY.filters.clear}
            </button>
          )}
        </div>

        {/* Papan yang penuh tetapi tak satu pun bisa ditugaskan tampak rusak tanpa alasannya
            (uji pemilik 2026-10-21: 13 baris, nol opt-in, tim sales kosong). */}
        {matched > 0 && contactable === 0 && <p className={css.note}>{COPY.noneContactable}</p>}
        {matched > 0 && team.length === 0 && <p className={css.note}>{COPY.teamEmptyHint}</p>}

        {items.length === 0 ? (
          <EmptyState mood="confused" text={COPY.empty} />
        ) : (
          <div className={css.tableScroll} aria-busy={loading}>
            <table className={[css.table, loading ? css.tableLoading : ''].join(' ')}>
              <thead>
                <tr>
                  {header('name', COPY.columns.customer)}
                  {header('stage', COPY.columns.stage)}
                  {header('priority', COPY.columns.priority)}
                  <th scope="col">{COPY.columns.project}</th>
                  {header('activity', COPY.columns.activity)}
                  <th scope="col">{COPY.columns.contact}</th>
                  <th scope="col">{COPY.columns.sales}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.userId}>
                    <td data-label={COPY.columns.customer}>
                      <div className={css.person}>
                        <span
                          className={[css.avatar, css[`stage_${item.stage}`]].join(' ')}
                          aria-hidden="true"
                        >
                          {initialsOf(item.name)}
                        </span>
                        <span className={css.personText}>
                          <span className={css.personName}>{item.name}</span>
                          <span className={css.personMeta}>{item.email}</span>
                          <span className={css.personMeta}>
                            {[item.phone, COPY.conversations(item.conversationCount)]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td data-label={COPY.columns.stage}>
                      <span className={[css.stagePill, css[`stage_${item.stage}`]].join(' ')}>
                        <StageIcon stage={item.stage} />
                        {COPY.stages[item.stage].name}
                      </span>
                      <div className={css.cellMeta}>{COPY.stages[item.stage].meaning}</div>
                    </td>
                    <td data-label={COPY.columns.priority}>
                      <span className={css.priorityPill}>
                        <i
                          className={[css.dot, css[`dot_${item.priority}`]].join(' ')}
                          aria-hidden="true"
                        />
                        {COPY.priority[item.priority]}
                      </span>
                    </td>
                    <td data-label={COPY.columns.project}>
                      <span className={css.iconText}>
                        <ScaleIcon scale={item.scale} />
                        {COPY.scale[item.scale]}
                      </span>
                    </td>
                    <td data-label={COPY.columns.activity}>
                      <span>{relativeTime(item.lastActivityAt, now, locale)}</span>
                      <div className={css.cellMeta}>
                        {dateFormat.format(new Date(item.lastActivityAt))}
                      </div>
                    </td>
                    <td data-label={COPY.columns.contact}>
                      <span
                        className={[
                          css.contactPill,
                          item.contactable ? css.contactOn : css.contactOff,
                        ].join(' ')}
                      >
                        <ContactIcon
                          kind={
                            item.salesRequestedAt
                              ? 'requested'
                              : item.salesContactConsent
                                ? 'consent'
                                : 'none'
                          }
                        />
                        {item.salesRequestedAt
                          ? COPY.contact.requested
                          : item.salesContactConsent
                            ? COPY.contact.consent
                            : COPY.contact.none}
                      </span>
                    </td>
                    <td data-label={COPY.columns.sales}>
                      <AssignCell
                        item={item}
                        team={team}
                        copy={COPY}
                        onAssign={(salesUserId) => void assign(item.userId, salesUserId)}
                      />
                      {rowError?.userId === item.userId && (
                        <div className={styles.rowError} role="alert">
                          {rowError.text}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {matched > 0 && (
          <footer className={css.tableFoot}>
            <span className={css.showing}>
              {COPY.prospects.showing(
                (page - 1) * pageSize + 1,
                Math.min(page * pageSize, matched),
                matched,
              )}
            </span>
            <label className={css.pageSize}>
              {COPY.prospects.perPage}
              <select
                className={styles.control}
                value={pageSize}
                onChange={(event) =>
                  setQuery((current) => ({
                    ...current,
                    pageSize: Number(event.target.value),
                    page: 1,
                  }))
                }
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <nav className={css.pager} aria-label={COPY.prospects.pageOf(page, pages)}>
              <button
                type="button"
                className={css.pageButton}
                disabled={page <= 1}
                onClick={() => setQuery((current) => ({ ...current, page: page - 1 }))}
              >
                ‹<span className={css.pageWord}>{COPY.prospects.previous}</span>
              </button>
              {pageList(page, pages).map((n, index) =>
                n === null ? (
                  <span key={`gap-${index}`} className={css.pageGap} aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={n}
                    type="button"
                    className={[css.pageButton, n === page ? css.pageOn : ''].join(' ')}
                    aria-current={n === page ? 'page' : undefined}
                    aria-label={COPY.prospects.goTo(n)}
                    onClick={() => setQuery((current) => ({ ...current, page: n }))}
                  >
                    {n}
                  </button>
                ),
              )}
              <button
                type="button"
                className={css.pageButton}
                disabled={page >= pages}
                onClick={() => setQuery((current) => ({ ...current, page: page + 1 }))}
              >
                <span className={css.pageWord}>{COPY.prospects.next}</span>›
              </button>
            </nav>
          </footer>
        )}
      </section>
    </div>
  );
}

type Copy = ReturnType<typeof dashboardCopy>;

function AssignCell({
  item,
  team,
  copy,
  onAssign,
}: {
  item: ProspectItem;
  team: readonly SalesMember[];
  copy: Copy;
  onAssign: (salesUserId: string) => void;
}) {
  if (!item.contactable) {
    return (
      <>
        {item.lead && <div>{item.lead.salesName}</div>}
        <span className={css.cellMeta}>{copy.assignBlocked}</span>
      </>
    );
  }
  if (team.length === 0 && item.lead === null) {
    return <span className={css.cellMeta}>{copy.noSales}</span>;
  }
  return (
    <>
      <select
        className={[
          styles.control,
          css.assignSelect,
          item.lead === null ? css.assignOpen : '',
        ].join(' ')}
        aria-label={`${copy.columns.sales} — ${item.name}`}
        value={item.lead?.salesUserId ?? ''}
        onChange={(e) => {
          if (e.target.value !== '') onAssign(e.target.value);
        }}
      >
        {item.lead === null && <option value="">{copy.assign}</option>}
        {item.lead !== null && !team.some((m) => m.id === item.lead!.salesUserId) && (
          <option value={item.lead.salesUserId}>{item.lead.salesName}</option>
        )}
        {team.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name}
          </option>
        ))}
      </select>
      {item.lead && (
        <div className={css.cellMeta}>
          <span className={[css.leadStatus, css[`lead_${item.lead.status}`]].join(' ')}>
            {copy.leadStatus[item.lead.status]}
          </span>{' '}
          ·{' '}
          <a className={styles.back} href={`/internal/leads?u=${item.userId}`}>
            {copy.summary}
          </a>
        </div>
      )}
    </>
  );
}

/** Inisial nama untuk avatar baris pelanggan — maksimal dua huruf. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase());
  return letters.join('') || '?';
}
