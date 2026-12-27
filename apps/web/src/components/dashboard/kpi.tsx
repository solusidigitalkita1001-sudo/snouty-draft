/**
 * Kartu angka di kepala layar back-office. Lahir di halaman Pasar (P40-55); dipindah ke sini
 * supaya layar pertanyaan tak terjawab memakai kartu yang sama, bukan salinannya (P41-01).
 */
import type { ReactNode } from 'react';
import market from './market.module.css';

export function Kpi({
  icon,
  value,
  label,
  share,
  ratio,
  detail,
  detailClassName,
  lead = false,
}: {
  icon: ReactNode;
  value: string;
  label: string;
  /** Porsi terhadap seluruh konsultasi, ditulis di samping angkanya. */
  share?: string;
  /** Porsi yang sama sebagai pita tipis; tanpa ini kartunya tidak berpita. */
  ratio?: number;
  detail?: ReactNode;
  /** Kelas tambahan untuk keterangan — mis. kutipan panjang yang dibatasi dua baris. */
  detailClassName?: string | undefined;
  lead?: boolean;
}) {
  return (
    <div className={[market.kpi, lead ? market.kpiLead : ''].join(' ')}>
      <span className={market.kpiLabel}>{label}</span>
      <span className={market.kpiIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={market.kpiValue}>
        {value}
        {share !== undefined && <span className={market.kpiShare}>{share}</span>}
      </span>
      {ratio !== undefined && (
        <span className={market.kpiMeter} aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} />
        </span>
      )}
      {detail !== undefined && (
        <span className={[market.kpiDetail, detailClassName ?? ''].join(' ')}>{detail}</span>
      )}
    </div>
  );
}
