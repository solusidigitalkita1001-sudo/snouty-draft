'use client';

/**
 * Penilaian jawaban (P42-48): balasan berjempol bawah beserta pertanyaannya, untuk diperbaiki lalu
 * ditandai. Angkanya hanya pengantar; yang dikerjakan adalah daftarnya (docs/EVALUATION.md §7).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../locale';
import {
  fetchFeedback,
  markFeedbackHandled,
  type FeedbackItem,
  type FeedbackReport,
  type Loaded,
  type UnansweredView,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { ChatIcon, ThumbIcon } from './dashboard-icons';
import styles from './dashboard.module.css';
import { EmptyState } from './empty-state';
import { Kpi } from './kpi';
import market from './market.module.css';
import { Panel } from './panel';
import panel from './panel.module.css';
import css from './unanswered.module.css';
import own from './feedback.module.css';

const PERIODS = [30, 90] as const;
const VIEWS: readonly UnansweredView[] = ['open', 'handled'];

export function FeedbackPanel() {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const TEXT = COPY.feedback;
  // Periode, keping tampilan, dan tombol tandai: kata yang sama dengan layar pertanyaan.
  const SHARED = COPY.unanswered;
  const [days, setDays] = useState<number>(90);
  const [view, setView] = useState<UnansweredView>('open');
  const [data, setData] = useState<Loaded<FeedbackReport> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => setData(await fetchFeedback(days, view)), [days, view]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  const mark = async (item: FeedbackItem) => {
    setBusy(true);
    const problem = await markFeedbackHandled(item.messageId, view === 'open');
    setFailed(problem !== null);
    if (problem === null) await load();
    setBusy(false);
  };

  const language = locale === 'en' ? 'en-GB' : 'id-ID';
  const day = (iso: string) =>
    new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(new Date(iso));
  const report = data?.kind === 'ok' ? data.value : null;
  const total = report === null ? 0 : report.up + report.down;
  const share = (n: number) =>
    new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 }).format(
      n / total,
    );

  return (
    <div className={market.page}>
      <div className={market.head}>
        <div>
          <h1 className={market.title}>{TEXT.title}</h1>
          <p className={market.subtitle}>{TEXT.subtitle}</p>
        </div>
        <div className={market.period} role="group" aria-label={SHARED.period}>
          {PERIODS.map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
              {SHARED.days(n)}
            </button>
          ))}
        </div>
      </div>

      {failed && (
        <p className={styles.rowError} role="alert">
          {SHARED.saveFailed}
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

      {report !== null && (
        <>
          {total > 0 && (
            <div className={market.kpis}>
              {(['up', 'down'] as const).map((rating) => (
                <Kpi
                  key={rating}
                  lead={rating === 'up'}
                  icon={rating === 'up' ? <ThumbIcon /> : <ChatIcon />}
                  value={String(report[rating])}
                  label={TEXT.kpi[rating]}
                  share={share(report[rating])}
                  ratio={report[rating] / total}
                  detail={TEXT.of(total)}
                />
              ))}
            </div>
          )}
          <Panel
            icon={<ThumbIcon />}
            title={view === 'open' ? TEXT.listTitle : TEXT.handledTitle}
            caption={report.items.length > 0 ? TEXT.answers(report.items.length) : undefined}
          >
            <div className={css.views} role="group" aria-label={SHARED.view.label}>
              {VIEWS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={[panel.chip, view === option ? panel.chipOn : ''].join(' ')}
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                >
                  {SHARED.view[option]}
                </button>
              ))}
            </div>
            {report.items.length === 0 ? (
              <EmptyState mood="idle" text={view === 'open' ? TEXT.empty : TEXT.emptyHandled} />
            ) : (
              <ul className={panel.rows}>
                {report.items.map((item) => (
                  <li key={item.messageId} className={[panel.row, css.topic].join(' ')}>
                    <div className={panel.rowMain}>
                      {item.question !== null && <span className={css.quote}>{item.question}</span>}
                      <Answer text={item.answer} more={TEXT.full} less={TEXT.less} />
                      <span className={css.meta}>
                        <span>{day(item.createdAt)}</span>
                        {item.reason !== null && (
                          <span className={panel.chip}>{TEXT.reasons[item.reason]}</span>
                        )}
                      </span>
                      <div className={css.actions}>
                        <button
                          type="button"
                          className={styles.secondary}
                          disabled={busy}
                          onClick={() => void mark(item)}
                        >
                          {view === 'open' ? SHARED.markHandled : SHARED.reopen}
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

function Answer({ text, more, less }: { text: string; more: string; less: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  // Terpotong atau tidak bergantung lebar layar, jadi diukur, bukan ditebak dari jumlah huruf.
  useEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (el !== null && !open) setCut(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, text]);
  // Penanda tebal milik gelembung chat; di daftar ini yang dibaca kalimatnya.
  const plain = text.replaceAll('**', '');
  return (
    <>
      <p ref={ref} className={[own.answer, open ? '' : own.short].join(' ')}>
        {plain}
      </p>
      {(cut || open) && (
        <button
          type="button"
          className={own.toggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? less : more}
        </button>
      )}
    </>
  );
}
