'use client';

/**
 * Kerangka layar akun: panel merah bermaskot di kiri, isi di kanan. Dipakai halaman daftar/masuk
 * dan pop-up kunjungan pertama, supaya keduanya satu tampilan. Di ponsel panelnya menjadi kepala
 * pendek: yang dicari orang di sana kolom isiannya, bukan gambarnya.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useLocale } from '../locale';
import { Snouty } from '../mascot/snouty';
import { type Mood } from '../mascot/mood';
import { fetchBenefits, type OnboardingBenefit } from '../onboarding/onboarding-api';
import { authCopy } from './auth-copy';
import styles from './auth.module.css';

const MAX_BENEFITS = 4;

export function AuthShell({
  mode,
  title,
  subtitle,
  mood = 'happy',
  bubble,
  children,
}: {
  mode: 'login' | 'register' | 'location';
  title: string;
  subtitle: string;
  mood?: Mood;
  bubble?: string;
  children: ReactNode;
}) {
  const COPY = authCopy(useLocale().locale);
  // Keuntungan akun dibangkitkan server dari tabel hak akses (SPEC §33e), tidak ditulis di sini.
  const [benefits, setBenefits] = useState<readonly OnboardingBenefit[]>([]);
  useEffect(() => {
    if (mode !== 'register') return;
    let cancelled = false;
    fetchBenefits()
      .then((items) => {
        if (!cancelled) setBenefits(items.filter((b) => b.tag !== 'TAMU JUGA'));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode]);

  return (
    <div className={styles.shell}>
      <div className={styles.hero}>
        <div className={styles.heroBubble}>{bubble ?? COPY.bubble[mode]}</div>
        {mode === 'register' && benefits.length > 0 && (
          <ul className={styles.benefits}>
            {benefits.slice(0, MAX_BENEFITS).map((benefit) => (
              <li key={benefit.capability}>{benefit.label}</li>
            ))}
          </ul>
        )}
        <div className={styles.heroDisc} aria-hidden="true" />
        <div className={styles.heroMascot} aria-hidden="true">
          <Snouty mood={mood} size={190} />
        </div>
      </div>
      <div className={styles.content}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.subtitle}>{subtitle}</p>
        {children}
      </div>
    </div>
  );
}
