'use client';

/**
 * Tab "Skema" di layar solusi — prototipe menggambar skemanya DI DALAM tab, bukan hanya
 * menautkannya. Gambarnya renderer yang sama dengan halaman /schematic (`SchematicView`),
 * dibentuk ulang deterministik dari rekomendasi; halaman penuh tetap tersedia lewat tautan.
 */
import { isFlowSchematic, type AnySchematic, type FloorPlacementKind } from '@snouty/shared-types';
import { useEffect, useState } from 'react';
import { countsAfterMove } from '../schematic/move-fixture';
import { SchematicSidePanel, SchematicView } from '../schematic/schematic-view';
import { solutionCopy } from './solution-copy';
import type { ArrangeSite } from '../schematic/site-plan-canvas';
import { useLocale } from '../locale';
import { apiFetch, authHeaders } from '../auth/session';
import styles from './solution.module.css';

/** Teks UI mengikuti bahasa yang dipilih (Fase 15). */
function useSolutionCopy() {
  return solutionCopy(useLocale().locale);
}

export function SchematicTab({
  recommendationId,
  available = true,
  preloaded,
  onPlaceFixtures,
  onArrangeSite,
}: {
  readonly recommendationId: string;
  /** `false` = jenis solusi ini tidak punya skema (teknis/irigasi): tanpa permintaan ke API. */
  readonly available?: boolean;
  /** Tautan bagikan (P24-03): skema sudah ada di payload — tanpa permintaan, tanpa tautan halaman penuh. */
  readonly preloaded?: AnySchematic | null;
  /**
   * Letak baru satu jenis titik air (jumlah per lantai, urut dari lantai 1) setelah pengguna
   * memindahkannya di gambar. `false` = belum tersimpan. Tanpa ini gambarnya diam.
   */
  readonly onPlaceFixtures?: (
    kind: FloorPlacementKind,
    perFloor: readonly number[],
  ) => Promise<boolean>;
  /** Denah cluster yang digeser: disimpan lalu dihitung ulang. Tanpa ini denahnya diam. */
  readonly onArrangeSite?: ArrangeSite;
}) {
  const COPY = useSolutionCopy();
  const [schematic, setSchematic] = useState<AnySchematic | null>(preloaded ?? null);
  const [failed, setFailed] = useState(!available || preloaded === null);
  // Dari saat titik air dilepas sampai gambar hasil hitungan barunya tiba.
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (preloaded !== undefined) {
      setSchematic(preloaded);
      setFailed(preloaded === null);
      return undefined;
    }
    // Gambar lama tetap di layar sampai gambar hasil hitungan barunya tiba.
    setFailed(!available);
    if (!available) return undefined;
    void apiFetch(`/api/v1/recommendations/${encodeURIComponent(recommendationId)}/schematic`, {
      credentials: 'include',
      // Akun memegang access token di memori, bukan cookie — tanpa header ini pengguna yang
      // sudah masuk selalu melihat "Skema belum tersedia" (laporan pemilik 2026-10-08).
      headers: authHeaders(),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as AnySchematic | { error: unknown };
        // Endpoint menjawab NOT_FOUND sebagai badan 200 — bukan skema.
        if ('error' in body) throw new Error('NOT_FOUND');
        return body;
      })
      .then((result) => {
        if (cancelled) return;
        setSchematic(result);
        setMoving(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [recommendationId, available, preloaded]);

  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <div className={styles.kicker}>{COPY.schematicKicker}</div>
        {/* Tautan hanya bila memang ada skema di baliknya. */}
        {schematic !== null && preloaded === undefined && (
          <a className={styles.linkButton} href={`/schematic?recommendation=${recommendationId}`}>
            {COPY.schematicOpen}
          </a>
        )}
      </div>
      {failed && <p className={styles.body}>{COPY.schematicUnavailable}</p>}
      {!failed && schematic === null && <p className={styles.body}>{COPY.schematicLoading}</p>}
      {schematic !== null && (
        <div className={styles.schematicLayout}>
          <SchematicView
            schematic={schematic}
            moving={moving}
            {...(onArrangeSite ? { onArrange: onArrangeSite } : {})}
            {...(onPlaceFixtures && !isFlowSchematic(schematic)
              ? {
                  onMove: (move) => {
                    const perFloor = countsAfterMove(schematic, move);
                    if (perFloor === null) return;
                    setMoving(true);
                    void onPlaceFixtures(move.kind, perFloor).then((saved) => {
                      // Tersimpan: gambar barunya datang bersama rekomendasi berikutnya.
                      if (!saved) setMoving(false);
                    });
                  },
                }
              : {})}
          />
          <SchematicSidePanel schematic={schematic} />
        </div>
      )}
    </section>
  );
}
