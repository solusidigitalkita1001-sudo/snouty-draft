'use client';

/**
 * Katalog produk (P29-02). Versi yang pernah dimuat, dan mana yang sedang menjawab.
 *
 * API-nya sudah ada sejak Fase 1; layarnya tidak pernah menampilkan satu baris pun — ia
 * hanya memberi tahu pembacanya bahwa daftar versi "tersedia lewat API". Pemegang
 * `catalog_admin` tidak membaca API.
 *
 * Yang disebut paling keras adalah katalog contoh: selama versi aktifnya `sample`, jawaban
 * produk bukan data Pralon, dan itu harus terlihat sebelum ada yang mempercayainya.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../locale';
import {
  fetchCatalogVersions,
  promoteCatalogVersion,
  type CatalogVersionRow,
  type Loaded,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { EmptyState } from './empty-state';
import { BoxIcon, InboxIcon } from './dashboard-icons';
import { CatalogUpload } from './catalog-upload';
import styles from './dashboard.module.css';
import { Panel } from './panel';
import panel from './panel.module.css';

/** Berapa versi lama yang ikut ditampilkan sebelum sisanya cukup disebut jumlahnya. */
const ARCHIVED_SHOWN = 5;

export function CatalogPanel() {
  const { locale } = useLocale();
  const BOARD = dashboardCopy(locale);
  const COPY = BOARD.catalog;
  const [versions, setVersions] = useState<Loaded<{
    readonly items: readonly CatalogVersionRow[];
  }> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setVersions(await fetchCatalogVersions());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const promote = async (id: string) => {
    setBusy(id);
    setError(null);
    const problem = await promoteCatalogVersion(id);
    setBusy(null);
    if (problem !== null) {
      setError(BOARD.errors['generic'] ?? '');
      return;
    }
    await load();
  };

  if (versions === null) return <p className={styles.muted}>{BOARD.loading}</p>;
  if (versions.kind === 'forbidden') {
    return (
      <div className={styles.notice}>
        <p>{BOARD.forbidden}</p>
        <a className={styles.primary} href="/login">
          {BOARD.signIn}
        </a>
      </div>
    );
  }
  if (versions.kind === 'failed') {
    return (
      <div className={styles.notice} role="alert">
        <p>{BOARD.failed}</p>
        <button type="button" className={styles.secondary} onClick={() => void load()}>
          {BOARD.retry}
        </button>
      </div>
    );
  }

  const items = versions.value.items;
  const active = items.find((item) => item.status === 'active') ?? null;
  const others = items.filter((item) => item.status !== 'active');
  // Draft dulu — itulah yang bisa dipakai; arsip hanya beberapa yang terakhir. Riwayat
  // puluhan versi membuat satu-satunya tindakan di layar ini tenggelam di antara catatan.
  const drafts = others.filter((item) => item.status === 'draft');
  const archived = others.filter((item) => item.status !== 'draft');
  const shown = [...drafts, ...archived.slice(0, ARCHIVED_SHOWN)];
  const hidden = others.length - shown.length;

  return (
    <>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>{COPY.title}</h1>
        <p className={styles.subtitle}>{COPY.subtitle}</p>
      </div>
      <div className={panel.stack}>
        {error !== null && (
          <p className={styles.rowError} role="alert">
            {error}
          </p>
        )}

        {items.length === 0 && <EmptyState mood="confused" text={COPY.empty} />}

        {active !== null && active.kind === 'sample' && (
          <div className={styles.notice} role="status">
            <p>{COPY.sampleWarning}</p>
          </div>
        )}

        {active !== null && (
          <Panel icon={<BoxIcon />} title={COPY.activeTitle}>
            <div className={panel.row}>
              <VersionRow item={active} locale={locale} />
            </div>
          </Panel>
        )}

        {others.length > 0 && (
          <Panel
            icon={<BoxIcon />}
            title={COPY.otherTitle}
            note={[hidden > 0 ? COPY.olderHidden(hidden) : null, COPY.promoteHint]
              .filter(Boolean)
              .join(' ')}
          >
            <ul className={panel.rows}>
              {shown.map((item) => (
                <li key={item.id} className={panel.row}>
                  <VersionRow item={item} locale={locale} />
                  {item.status === 'draft' && (
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={busy !== null}
                      onClick={() => void promote(item.id)}
                    >
                      {busy === item.id ? COPY.promoting : COPY.promote}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <Panel icon={<InboxIcon />} title={COPY.uploadTitle}>
          <CatalogUpload onLoaded={load} />
        </Panel>
      </div>
    </>
  );
}

function VersionRow({
  item,
  locale,
}: {
  item: CatalogVersionRow;
  locale: ReturnType<typeof useLocale>['locale'];
}) {
  const COPY = dashboardCopy(locale).catalog;
  return (
    <div className={panel.rowMain}>
      <span className={panel.rowName}>
        {item.label}
        <span className={[panel.chip, item.status === 'active' ? panel.chipOn : ''].join(' ')}>
          {COPY.status[item.status]}
        </span>
        {/* Peringatan katalog contoh hanya di versi yang bisa menjawab hari ini; di arsip ia
            hanya kebisingan yang menutupi versi yang benar-benar perlu diperhatikan. */}
        {item.kind === 'sample' && item.status !== 'archived' && (
          <span className={[styles.priority, styles['priority_hot']].join(' ')}>{COPY.sample}</span>
        )}
      </span>
      <span className={panel.rowMeta}>
        {COPY.source(item.sourceDocument)} · {COPY.effective(day(item.effectiveFrom, locale))}
      </span>
    </div>
  );
}

/** Tanggal yang dibaca orang, bukan stempel waktu ISO. */
function day(iso: string, locale: ReturnType<typeof useLocale>['locale']): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(locale === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
