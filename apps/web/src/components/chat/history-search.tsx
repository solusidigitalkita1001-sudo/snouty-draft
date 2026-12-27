'use client';

/**
 * Cari di riwayat (P42-48). Pencariannya di server: daftar di samping hanya memuat percakapan
 * terbaru, sedangkan yang dicari orang justru yang sudah lama.
 */
import { useEffect, useState } from 'react';
import { fetchHistory, type ConversationSummary } from './chat-api';
import styles from './chat-workspace.module.css';

const TYPING_PAUSE_MS = 250;

/** `null` selama tidak ada yang dicari. `refreshKey` berubah → hasilnya dimuat ulang. */
export function useHistorySearch(query: string, refreshKey: unknown) {
  const [found, setFound] = useState<readonly ConversationSummary[] | null>(null);
  const wanted = query.trim();
  useEffect(() => {
    if (wanted === '') {
      setFound(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      void fetchHistory(wanted)
        .then((result) => {
          if (!stale && result.kind === 'ok') setFound(result.items);
        })
        .catch(() => undefined);
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [wanted, refreshKey]);
  return wanted === '' ? null : found;
}

export function HistorySearchField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <input
      type="search"
      className={styles.historySearch}
      value={value}
      maxLength={80}
      placeholder={label}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
