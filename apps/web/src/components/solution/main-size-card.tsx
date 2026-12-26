'use client';

/**
 * Mengganti ukuran pipa utama (P42-40). Pilihannya dari `GET /recommendations/:id/main-sizes`,
 * tiap angkanya dihitung engine; kartu tidak tampil bila ukurannya tidak bisa dipilih.
 */

import type { MainSizeChoices, MainSizeOption } from '@snouty/shared-types';
import { sizeWithMm } from '@snouty/engineering';
import { useEffect, useState } from 'react';
import { apiFetch, authHeaders } from '../auth/session';
import { useLocale } from '../locale';
import { solutionCopy } from './solution-copy';
import styles from './solution.module.css';

/** Diameter luar sebagai baris sendiri: `Ø42 mm`; kosong untuk ukuran yang sudah dalam mm. */
function millimetres(size: string): string {
  return /\((.+)\)/.exec(sizeWithMm(size))?.[1] ?? '';
}

export function MainSizeCard({
  recommendationId,
  onChoose,
}: {
  recommendationId: string;
  onChoose: (size: string | null) => Promise<boolean>;
}) {
  const { locale } = useLocale();
  const copy = solutionCopy(locale).mainSize;
  const [choices, setChoices] = useState<MainSizeChoices | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');

  useEffect(() => {
    let cancelled = false;
    void apiFetch(`/api/v1/recommendations/${encodeURIComponent(recommendationId)}/main-sizes`, {
      credentials: 'include',
      headers: authHeaders(),
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const body = (await response.json()) as MainSizeChoices | { error: unknown };
        return 'error' in body ? null : body;
      })
      .then((body) => {
        if (!cancelled) setChoices(body);
      })
      .catch(() => {
        // Tanpa pilihan kartunya tidak tampil; ukuran di tabel tetap ada.
      });
    return () => {
      cancelled = true;
    };
  }, [recommendationId]);

  if (choices === null || choices.options.length < 2) return null;

  const number = (n: number) =>
    n.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
  const badge = (option: MainSizeOption) =>
    !option.sufficient
      ? copy.tooSmall
      : option.size === choices.current
        ? copy.current
        : option.size === choices.calculated
          ? copy.calculated
          : null;
  const choose = async (option: MainSizeOption) => {
    if (option.size === choices.current) return;
    setStatus('saving');
    const ok = await onChoose(option.size === choices.calculated ? null : option.size);
    setStatus(ok ? 'idle' : 'failed');
  };

  return (
    <section className={styles.card} data-testid="main-size">
      <h3 className={styles.cardTitle}>{copy.title}</h3>
      <p className={styles.body}>{copy.hint}</p>
      <div className={styles.scenarioButtons} role="group" aria-label={copy.title}>
        {choices.options.map((option) => (
          <button
            key={option.size}
            type="button"
            className={styles.scenarioButton}
            aria-pressed={option.size === choices.current}
            disabled={!option.sufficient || status === 'saving'}
            onClick={() => void choose(option)}
          >
            <span className={styles.needCount}>{option.size}</span>
            <span className={styles.needCaption}>{millimetres(option.size)}</span>
            <span className={styles.sizeBadge}>{badge(option)}</span>
            <span className={styles.needCaption}>{copy.speed(number(option.velocityMs))}</span>
            {option.sufficient && (
              <span className={styles.needCaption}>
                {option.residualBar === null
                  ? copy.loss(number(option.pressureLossM))
                  : copy.residual(number(option.residualBar))}
              </span>
            )}
            {option.slow && <span className={styles.sizeWarning}>{copy.slow}</span>}
          </button>
        ))}
      </div>
      {status !== 'idle' && (
        <p className={styles.needCaption} role="status">
          {status === 'saving' ? copy.saving : copy.failed}
        </p>
      )}
    </section>
  );
}
