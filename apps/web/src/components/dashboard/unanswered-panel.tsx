'use client';

/**
 * Pertanyaan tak terjawab (P41-01, keputusan pemilik 2026-12-11).
 *
 * Yang dibaca di sini bukan angka, melainkan TOPIK: kalimat yang maknanya berdekatan sudah
 * dikumpulkan server, dan yang paling sering ditanyakan tampil paling atas. Tim menandai sebuah
 * topik "sudah ditangani" begitu pengetahuannya diisi, dan topik itu pindah dari daftar kerja.
 *
 * Layar ini tidak punya nama, email, atau tautan ke percakapan — dan tidak boleh punya: barisnya
 * memang disimpan tanpa identitas (docs/PRIVACY.md §5). Label maksud dan topik milik mesin juga
 * tidak ditampilkan; yang ditulis adalah kalimat orangnya dan sebabnya dalam bahasa biasa.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../locale';
import { RankList } from './charts';
import {
  fetchUnanswered,
  markUnansweredHandled,
  type Loaded,
  type UnansweredGroup,
  type UnansweredReport,
  type UnansweredView,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { ChartIcon, ChatIcon, QuestionIcon, SearchIcon } from './dashboard-icons';
import styles from './dashboard.module.css';
import { EmptyState } from './empty-state';
import { Kpi } from './kpi';
import market from './market.module.css';
import { Panel } from './panel';
import panel from './panel.module.css';
import css from './unanswered.module.css';

/** Masa simpannya sembilan puluh hari, jadi tidak ada jendela yang lebih panjang untuk dipilih. */
const PERIODS = [30, 90] as const;
/** Topik yang tampil sebelum "Tampilkan semua": yang di bawah itu hampir selalu muncul sekali. */
const TOP = 12;
const VIEWS: readonly UnansweredView[] = ['open', 'handled'];

export function UnansweredPanel() {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const TEXT = COPY.unanswered;
  const [days, setDays] = useState<number>(90);
  const [view, setView] = useState<UnansweredView>('open');
  const [data, setData] = useState<Loaded<UnansweredReport> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(await fetchUnanswered(days, view));
  }, [days, view]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  const mark = async (group: UnansweredGroup, handled: boolean) => {
    setError(null);
    const problem = await markUnansweredHandled(
      group.sentences.map((sentence) => sentence.id),
      handled,
    );
    if (problem !== null) {
      setError(TEXT.saveFailed);
      return;
    }
    await load();
  };

  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`));
  const percent = (ratio: number) =>
    new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
      style: 'percent',
      maximumFractionDigits: 0,
    }).format(ratio);

  return (
    <div className={market.page}>
      <div className={market.head}>
        <div>
          <h1 className={market.title}>{TEXT.title}</h1>
          <p className={market.subtitle}>{TEXT.subtitle}</p>
        </div>
        <div className={market.period} role="group" aria-label={TEXT.period}>
          {PERIODS.map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
              {TEXT.days(n)}
            </button>
          ))}
        </div>
      </div>

      {error !== null && (
        <p className={styles.rowError} role="alert">
          {error}
        </p>
      )}

      {data === null && <p className={styles.muted}>{COPY.loading}</p>}
      {data !== null && data.kind !== 'ok' && (
        <div className={styles.notice} role="alert">
          <p>{COPY.failed}</p>
          <button type="button" className={styles.secondary} onClick={() => void load()}>
            {COPY.retry}
          </button>
        </div>
      )}

      {data?.kind === 'ok' && (
        <>
          {data.value.total > 0 && view === 'open' && (
            <Summary report={data.value} text={TEXT} day={day} percent={percent} />
          )}

          <div className={market.grid}>
            <Panel
              className={data.value.total > 0 ? panel.span7 : undefined}
              icon={<QuestionIcon />}
              title={view === 'open' ? TEXT.groupsTitle : TEXT.handledTitle}
              caption={
                data.value.groups.length > 0 ? TEXT.topics(data.value.groups.length) : undefined
              }
              note={data.value.truncated ? TEXT.truncated : null}
            >
              <div className={css.views} role="group" aria-label={TEXT.view.label}>
                {VIEWS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={[panel.chip, view === option ? panel.chipOn : ''].join(' ')}
                    aria-pressed={view === option}
                    onClick={() => setView(option)}
                  >
                    {TEXT.view[option]}
                  </button>
                ))}
              </div>

              {data.value.groups.length === 0 ? (
                <EmptyState
                  mood="confused"
                  text={view === 'open' ? TEXT.empty : TEXT.emptyHandled}
                />
              ) : (
                <Topics
                  // Daftar baru = hitungan "tampilkan semua" dan topik yang terbuka mulai dari awal.
                  key={`${days}-${view}`}
                  groups={data.value.groups}
                  view={view}
                  text={TEXT}
                  day={day}
                  onMark={mark}
                />
              )}
            </Panel>

            {data.value.total > 0 && (
              <Panel
                className={panel.span5}
                icon={<ChartIcon />}
                title={TEXT.reasonsTitle}
                caption={TEXT.sentences(data.value.total)}
              >
                <RankList
                  rows={data.value.reasons.map(({ reason, count }) => ({
                    key: reason,
                    label: TEXT.reasons[reason] ?? reason,
                    value: count,
                  }))}
                  total={data.value.total}
                  valueLabel={(n) => TEXT.sentences(n)}
                />
              </Panel>
            )}
          </div>
        </>
      )}
    </div>
  );
}

type Text = ReturnType<typeof dashboardCopy>['unanswered'];

/** Empat angka di atas daftar: berapa banyak, berapa topik, dan seberapa terpusat. */
function Summary({
  report,
  text,
  day,
  percent,
}: {
  report: UnansweredReport;
  text: Text;
  day: (iso: string) => string;
  percent: (ratio: number) => string;
}) {
  const largest = report.groups[0];
  const repeated = repeatedSentences(report.groups);
  const of = (n: number) => (report.total === 0 ? 0 : n / report.total);
  return (
    <div className={market.kpis}>
      <Kpi
        lead
        icon={<ChatIcon />}
        value={String(report.total)}
        label={text.kpi.sentences}
        detail={text.since(day(report.fromDay))}
      />
      <Kpi icon={<QuestionIcon />} value={String(report.groups.length)} label={text.kpi.topics} />
      {largest !== undefined && (
        <Kpi
          icon={<SearchIcon />}
          value={String(largest.count)}
          label={text.kpi.largest}
          share={percent(of(largest.count))}
          ratio={of(largest.count)}
          detail={largest.representative}
          detailClassName={css.clamp}
        />
      )}
      <Kpi
        icon={<ChartIcon />}
        value={percent(of(repeated))}
        label={text.kpi.repeated}
        ratio={of(repeated)}
        detail={text.sentences(repeated)}
      />
    </div>
  );
}

/** Kalimat yang topiknya muncul lebih dari sekali — penjumlahan angka server, bukan hitungan baru. */
export function repeatedSentences(groups: readonly UnansweredGroup[]): number {
  return groups.reduce((sum, group) => sum + (group.count > 1 ? group.count : 0), 0);
}

function Topics({
  groups,
  view,
  text,
  day,
  onMark,
}: {
  groups: readonly UnansweredGroup[];
  view: UnansweredView;
  text: Text;
  day: (iso: string) => string;
  onMark: (group: UnansweredGroup, handled: boolean) => Promise<void>;
}) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const shown = all ? groups : groups.slice(0, TOP);

  const mark = async (group: UnansweredGroup) => {
    setBusy(group.id);
    await onMark(group, view === 'open');
    setBusy(null);
  };

  return (
    <>
      <ol className={panel.rows}>
        {shown.map((group, index) => {
          const expanded = open === group.id;
          const listId = `unanswered-${group.id}`;
          return (
            <li key={group.id} className={[panel.row, css.topic].join(' ')}>
              <span className={css.no} aria-hidden="true">
                {index + 1}
              </span>
              <div className={panel.rowMain}>
                <span className={css.quote}>{group.representative}</span>
                <span className={css.meta}>
                  <span>
                    {group.firstOn === group.lastOn
                      ? day(group.lastOn)
                      : `${day(group.firstOn)} – ${day(group.lastOn)}`}
                  </span>
                  {group.reasons.map(({ reason }) => (
                    <span key={reason} className={panel.chip}>
                      {text.reasons[reason] ?? reason}
                    </span>
                  ))}
                </span>
                <div className={css.actions}>
                  {/* Topik satu kalimat sudah memperlihatkan kalimatnya; tidak ada yang dibuka. */}
                  {group.count > 1 && (
                    <button
                      type="button"
                      className={styles.secondary}
                      aria-expanded={expanded}
                      aria-controls={listId}
                      onClick={() => setOpen(expanded ? null : group.id)}
                    >
                      {expanded ? text.hide : text.show(group.count)}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={busy !== null}
                    onClick={() => void mark(group)}
                  >
                    {view === 'open' ? text.markHandled : text.reopen}
                  </button>
                </div>
              </div>
              <span className={css.count}>{text.times(group.count)}</span>
              {expanded && (
                <ul id={listId} className={css.sentences}>
                  {group.sentences.map((sentence) => (
                    <li key={sentence.id}>
                      <q>{sentence.sentence}</q>
                      <span className={css.when}>
                        {text.reasons[sentence.reason] ?? sentence.reason} ·{' '}
                        {day(sentence.occurredOn)}
                        {sentence.handledOn !== null &&
                          ` · ${text.handledOn(day(sentence.handledOn))}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {!all && groups.length > TOP && (
        <button
          type="button"
          className={[styles.secondary, css.more].join(' ')}
          onClick={() => setAll(true)}
        >
          {text.showAll(groups.length)}
        </button>
      )}
    </>
  );
}
