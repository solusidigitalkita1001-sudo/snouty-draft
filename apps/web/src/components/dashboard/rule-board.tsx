'use client';

/**
 * Validasi aturan teknik (P31-82, dirombak P40-49 atas laporan pemilik 2026-12-10: "susah dibaca").
 *
 * Yang membaca layar ini ahli pipa Pralon, bukan pengembang. Sebelumnya tiap aturan tampil dengan
 * kodenya ("ENG-701") sebagai judul, jadi tidak ada cara mengetahui isinya tanpa membukanya satu
 * per satu. Sekarang judulnya nama aturan dalam bahasa biasa — judul langkah yang sama dengan
 * yang dibaca pengguna di layar solusi — dan kodenya hanya rujukan kecil di sampingnya.
 *
 * Delapan aturan diminta dibaca lebih dulu; sisanya ada di bawah, tidak disembunyikan. Tiap
 * aturan membawa sumbernya dan contoh kerja yang diambil dari test case aturan itu sendiri.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../locale';
import {
  decideRule,
  fetchRuleBoard,
  withdrawRuleDecision,
  type Loaded,
  type RuleBoard,
  type RuleCard,
  type RuleStatus,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { RulerIcon, SearchIcon } from './dashboard-icons';
import css from './crm.module.css';
import styles from './dashboard.module.css';
import { Panel } from './panel';

type StatusFilter = RuleStatus | 'all';

const STATUS_CLASS: Readonly<Record<RuleStatus, string>> = {
  REQUIRES_DOMAIN_VALIDATION: 'ruleWaiting',
  VALIDATED: 'ruleApproved',
  REJECTED: 'ruleRejected',
};

export function RuleBoardPanel() {
  const { locale } = useLocale();
  const BOARD = dashboardCopy(locale);
  const COPY = BOARD.rules;
  const [board, setBoard] = useState<Loaded<RuleBoard> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showRest, setShowRest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [category, setCategory] = useState('');

  const load = useCallback(async () => {
    setBoard(await fetchRuleBoard(locale));
  }, [locale]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (card: RuleCard, decision: 'approved' | 'rejected', note: string) => {
    setError(null);
    const problem = await decideRule(card.ruleId, card.version, decision, note);
    if (problem !== null) {
      setError(
        decision === 'rejected' && note === ''
          ? COPY.noteRequired
          : (BOARD.errors['generic'] ?? ''),
      );
      return;
    }
    await load();
  };

  const withdraw = async (card: RuleCard) => {
    setError(null);
    const problem = await withdrawRuleDecision(card.ruleId, card.version);
    if (problem !== null) {
      setError(BOARD.errors['generic'] ?? '');
      return;
    }
    await load();
  };

  if (board === null) return <p className={styles.muted}>{BOARD.loading}</p>;
  if (board.kind === 'forbidden') {
    return (
      <div className={styles.notice}>
        <p>{BOARD.forbidden}</p>
        <a className={styles.primary} href="/login">
          {BOARD.signIn}
        </a>
      </div>
    );
  }
  if (board.kind === 'failed') {
    return (
      <div className={styles.notice} role="alert">
        <p>{BOARD.failed}</p>
        <button type="button" className={styles.secondary} onClick={() => void load()}>
          {BOARD.retry}
        </button>
      </div>
    );
  }

  const { priority, rest, signedOff, total } = board.value;
  const all = [...priority, ...rest];
  const rejected = all.filter((card) => card.status === 'REJECTED').length;
  const waiting = total - signedOff - rejected;
  const categories = [...new Set(all.map((card) => card.category))];
  const q = search.trim().toLowerCase();
  const narrowed = q !== '' || status !== 'all' || category !== '';
  const matches = (card: RuleCard) =>
    (status === 'all' || card.status === status) &&
    (category === '' || card.category === category) &&
    (q === '' ||
      [card.title, card.ruleId, card.why, card.standard]
        .filter(Boolean)
        .some((text) => text!.toLowerCase().includes(q)));

  const row = (card: RuleCard) => (
    <li key={card.ruleId}>
      <RuleRow
        card={card}
        locale={locale}
        expanded={open === card.ruleId}
        onToggle={() => setOpen(open === card.ruleId ? null : card.ruleId)}
        onDecide={(decision, note) => void decide(card, decision, note)}
        onWithdraw={() => void withdraw(card)}
      />
    </li>
  );

  const statusFilters: readonly (readonly [StatusFilter, string, number])[] = [
    ['all', COPY.allStatuses, total],
    ['REQUIRES_DOMAIN_VALIDATION', COPY.counts.waiting, waiting],
    ['VALIDATED', COPY.counts.approved, signedOff],
    ['REJECTED', COPY.counts.rejected, rejected],
  ];

  return (
    <div className={css.board}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>{COPY.title}</h1>
        <p className={styles.subtitle}>{COPY.subtitle}</p>
      </div>

      {/* Seberapa jauh pekerjaannya, dalam satu pandang: tiga angka dan satu pita. */}
      <Panel
        icon={<RulerIcon />}
        title={COPY.progressTitle}
        caption={COPY.of(total)}
        note={COPY.progress(signedOff, total)}
      >
        <div className={css.ruleCounts}>
          <div className={[css.ruleCount, css.ruleApproved].join(' ')}>
            <span className={css.ruleCountValue}>{signedOff}</span>
            <span className={css.ruleCountLabel}>{COPY.counts.approved}</span>
          </div>
          <div className={[css.ruleCount, css.ruleRejected].join(' ')}>
            <span className={css.ruleCountValue}>{rejected}</span>
            <span className={css.ruleCountLabel}>{COPY.counts.rejected}</span>
          </div>
          <div className={[css.ruleCount, css.ruleWaiting].join(' ')}>
            <span className={css.ruleCountValue}>{waiting}</span>
            <span className={css.ruleCountLabel}>{COPY.counts.waiting}</span>
          </div>
        </div>
        {total > 0 && (
          <div className={css.ruleBar} aria-hidden="true">
            {signedOff > 0 && (
              <span className={css.ruleBarApproved} style={{ flexGrow: signedOff }} />
            )}
            {rejected > 0 && (
              <span className={css.ruleBarRejected} style={{ flexGrow: rejected }} />
            )}
            {waiting > 0 && <span className={css.ruleBarWaiting} style={{ flexGrow: waiting }} />}
          </div>
        )}
      </Panel>

      {error !== null && (
        <p className={styles.rowError} role="alert">
          {error}
        </p>
      )}

      <div className={css.ruleTools}>
        <span className={css.search}>
          <SearchIcon />
          <input
            type="search"
            placeholder={COPY.search}
            aria-label={COPY.search}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </span>
        <select
          className={styles.control}
          aria-label={COPY.allCategories}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option value="">{COPY.allCategories}</option>
          {categories.map((key) => (
            <option key={key} value={key}>
              {COPY.categories[key] ?? key}
            </option>
          ))}
        </select>
        <div className={css.segmented} role="group" aria-label={COPY.title}>
          {statusFilters.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              className={css.segment}
              aria-pressed={status === key}
              onClick={() => setStatus(key)}
            >
              {label}
              <span className={css.segmentCount}>{count}</span>
            </button>
          ))}
        </div>
      </div>

      {narrowed ? (
        // Saat mencari, pembagian "dibaca dulu / lainnya" hanya menghalangi: satu daftar hasil.
        <section className={css.ruleSection}>
          <h2 className={css.sectionTitle}>{COPY.matches(all.filter(matches).length)}</h2>
          {all.filter(matches).length === 0 ? (
            <p className={styles.muted}>{COPY.noMatch}</p>
          ) : (
            <ul className={css.ruleList}>{all.filter(matches).map(row)}</ul>
          )}
        </section>
      ) : (
        <>
          <section className={css.ruleSection}>
            <h2 className={css.sectionTitle}>{COPY.priorityTitle}</h2>
            <p className={css.hint}>{COPY.priorityHint}</p>
            <ul className={css.ruleList}>{priority.map(row)}</ul>
          </section>

          <section className={css.ruleSection}>
            <button
              type="button"
              className={styles.secondary}
              aria-expanded={showRest}
              onClick={() => setShowRest(!showRest)}
            >
              {showRest ? COPY.hideRest : COPY.showRest(rest.length)}
            </button>
            {showRest && <ul className={css.ruleList}>{rest.map(row)}</ul>}
          </section>
        </>
      )}
    </div>
  );
}

function RuleRow({
  card,
  locale,
  expanded,
  onToggle,
  onDecide,
  onWithdraw,
}: {
  card: RuleCard;
  locale: ReturnType<typeof useLocale>['locale'];
  expanded: boolean;
  onToggle: () => void;
  onDecide: (decision: 'approved' | 'rejected', note: string) => void;
  onWithdraw: () => void;
}) {
  const COPY = dashboardCopy(locale).rules;
  const [note, setNote] = useState('');
  const tone = css[STATUS_CLASS[card.status]] ?? '';

  return (
    <article className={[css.ruleCard, tone, expanded ? css.ruleCardOpen : ''].join(' ')}>
      <button type="button" className={css.ruleHead} aria-expanded={expanded} onClick={onToggle}>
        <span className={css.ruleHeadText}>
          <span className={css.ruleTitle}>{card.title ?? card.ruleId}</span>
          <span className={css.ruleRef}>
            {card.title !== null && <span className={css.ruleCode}>{card.ruleId}</span>}
            <span>{COPY.categories[card.category] ?? card.category}</span>
          </span>
        </span>
        <span className={[css.ruleStatus, tone].join(' ')}>{COPY.status[card.status]}</span>
        <span className={css.ruleChevron} aria-hidden="true">
          {expanded ? '−' : '+'}
        </span>
      </button>

      {card.why !== null && <p className={css.ruleWhy}>{card.why}</p>}

      <p className={css.ruleSource}>
        <span className={css.ruleSourceLabel}>{COPY.source}</span>
        {card.standard ?? COPY.ownMethod}
      </p>

      {!expanded && (
        <button type="button" className={css.ruleOpen} onClick={onToggle}>
          {COPY.open}
        </button>
      )}

      {expanded && (
        <div className={css.ruleBody}>
          {card.examples.map((example, index) => (
            <div key={example.name} className={css.ruleExample}>
              <span className={css.ruleExampleTag}>{COPY.example(index + 1)}</span>
              <p className={css.ruleExampleName}>{example.name}</p>
              <p className={css.ruleExampleText}>{example.explanation}</p>
            </div>
          ))}

          <div className={css.ruleDecision}>
            <h3 className={css.ruleDecisionTitle}>{COPY.decisionTitle}</h3>
            {card.decision === null ? (
              <>
                <p className={css.hint}>{COPY.decisionHint}</p>
                <label className={styles.field}>
                  <span className={styles.label}>{COPY.note}</span>
                  <textarea
                    className={[styles.control, css.ruleNote].join(' ')}
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </label>
                <p className={styles.actionRow}>
                  <button
                    type="button"
                    className={css.approve}
                    onClick={() => onDecide('approved', note.trim())}
                  >
                    {COPY.approve}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => onDecide('rejected', note.trim())}
                  >
                    {COPY.reject}
                  </button>
                </p>
              </>
            ) : (
              <>
                <p className={css.ruleDecided}>
                  <span className={[css.ruleStatus, tone].join(' ')}>
                    {COPY.status[card.status]}
                  </span>
                  {COPY.decidedBy(card.decision.by, day(card.decision.at, locale))}
                </p>
                {card.decision.note !== null && (
                  <p className={css.ruleExampleText}>{card.decision.note}</p>
                )}
                <p className={styles.actionRow}>
                  <button type="button" className={styles.secondary} onClick={onWithdraw}>
                    {COPY.withdraw}
                  </button>
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function day(iso: string, locale: ReturnType<typeof useLocale>['locale']): string {
  return new Date(iso).toLocaleDateString(locale === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
