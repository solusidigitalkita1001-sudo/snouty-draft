'use client';

import { useEffect, useState } from 'react';
import { useLocale } from '../locale';
import { SnoutyAvatar } from '../mascot/snouty';
import { chatCopy } from './chat-copy';
import { thinkingMood, thinkingPhase, untilNextPhase } from './thinking-phase';
import styles from './thinking-row.module.css';

/** Pipa kecil dengan air mengalir: tanda "sedang dikerjakan" di chat dan di kartu hitungan. */
export function PipeFlow() {
  return (
    <span className={styles.pipe} aria-hidden="true">
      <span className={styles.water} />
    </span>
  );
}

/** Baris tunggu selama jawaban disiapkan. Dipasang saat pesan terkirim, dilepas saat dijawab. */
export function ThinkingRow() {
  const { locale } = useLocale();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const wait = untilNextPhase(elapsed);
    if (wait === null) return;
    const timer = setTimeout(() => setElapsed(elapsed + wait), wait);
    return () => clearTimeout(timer);
  }, [elapsed]);

  const phase = thinkingPhase(elapsed);
  return (
    <div className={styles.row} role="status">
      <SnoutyAvatar mood={thinkingMood(phase)} size={36} />
      <div className={styles.text}>
        <span key={phase} className={styles.label}>
          {chatCopy(locale).thinkingPhase[phase]}
        </span>
        <PipeFlow />
      </div>
    </div>
  );
}
