'use client';

/** Target (P42-52): angka sebulan dibanding target yang disetujui, dibaca sebulan sekali. */
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../locale';
import {
  fetchUsage,
  type Loaded,
  type TargetKey,
  type TargetResult,
  type UsageReport,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { ChatIcon, CheckIcon, FlagIcon, NoteIcon, PersonIcon } from './dashboard-icons';
import styles from './dashboard.module.css';
import { Kpi } from './kpi';
import market from './market.module.css';
import own from './targets.module.css';

/** Layar ini lahir Desember 2026; sebelum itu tidak ada yang dibandingkan. */
const EARLIEST_MONTH = '2026-12';

const ICONS: Readonly<Record<TargetKey, () => React.ReactNode>> = {
  consultations: ChatIcon,
  accounts: PersonIcon,
  reports: NoteIcon,
  won: CheckIcon,
  wrong: FlagIcon,
};

function shifted(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

export function TargetsPanel() {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const TEXT = COPY.targets;
  const [month, setMonth] = useState<string | null>(null);
  const [data, setData] = useState<Loaded<UsageReport> | null>(null);

  const load = useCallback(async () => setData(await fetchUsage(month)), [month]);
  useEffect(() => {
    void load();
  }, [load]);

  const language = locale === 'en' ? 'en-GB' : 'id-ID';
  const report = data?.kind === 'ok' ? data.value : null;
  const number = (n: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(n);
  const monthName = (value: string) =>
    new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${value}-01T00:00:00Z`),
    );

  const card = (result: TargetResult, lead: boolean) => {
    const Icon = ICONS[result.key];
    const written = (n: number) => `${number(n)}${result.unit === 'percent' ? '%' : ''}`;
    const atMost = result.key === 'wrong';
    const verdict = result.met ? TEXT.met : atMost ? TEXT.over : TEXT.unmet;
    return (
      <Kpi
        key={result.key}
        lead={lead}
        icon={<Icon />}
        label={TEXT.label[result.key]}
        value={result.value === null ? '–' : written(result.value)}
        {...(result.met === null || report?.beforeTargets === true ? {} : { share: verdict })}
        {...(result.value === null ? {} : { ratio: result.value / result.target })}
        detail={
          <>
            <span className={own.goal}>
              {atMost ? TEXT.limit(written(result.target)) : TEXT.goal(written(result.target))}
            </span>
            {result.value === null
              ? TEXT.none[result.key]
              : TEXT.detail[result.key](number(result.part), number(result.total ?? 0))}
          </>
        }
      />
    );
  };

  return (
    <div className={market.page}>
      <div className={market.head}>
        <div>
          <h1 className={market.title}>{TEXT.title}</h1>
          <p className={market.subtitle}>{TEXT.subtitle}</p>
        </div>
        {report !== null && (
          <div className={own.month}>
            <button
              type="button"
              aria-label={TEXT.earlier}
              disabled={report.month <= EARLIEST_MONTH}
              onClick={() => setMonth(shifted(report.month, -1))}
            >
              ‹
            </button>
            <span className={own.monthName} aria-live="polite">
              {monthName(report.month)}
            </span>
            <button
              type="button"
              aria-label={TEXT.later}
              disabled={report.month >= report.currentMonth}
              onClick={() => setMonth(shifted(report.month, 1))}
            >
              ›
            </button>
          </div>
        )}
      </div>

      {data === null && <p className={styles.muted}>{COPY.loading}</p>}
      {data !== null && data.kind !== 'ok' && (
        <div className={styles.notice} role="alert">
          <p>{COPY.failed}</p>
          <button type="button" className={styles.secondary} onClick={() => void load()}>
            {COPY.retry}
          </button>
        </div>
      )}

      {report !== null && (
        <>
          {report.beforeTargets ? (
            <p className={styles.muted}>{TEXT.before}</p>
          ) : (
            report.month === report.currentMonth && <p className={styles.muted}>{TEXT.running}</p>
          )}
          <div className={own.grid}>
            {report.targets.map((result, at) => card(result, at === 0))}
          </div>
        </>
      )}
    </div>
  );
}
