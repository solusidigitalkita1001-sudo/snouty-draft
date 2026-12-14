/**
 * Kartu back-office: kepala (ikon, judul, keterangan), badan, dan catatan kaki. Lahir di halaman
 * Pasar (P40-55); dipindah ke sini supaya tim sales dan katalog memakai kartu yang sama (P40-56),
 * lalu prospek, antrean teknis, dan validasi aturan (P40-58).
 */
import type { ReactNode } from 'react';
import styles from './panel.module.css';

export function Panel({
  className,
  icon,
  title,
  caption,
  action,
  note,
  children,
}: {
  className?: string | undefined;
  icon: ReactNode;
  title: string;
  /** Keterangan singkat di kanan kepala kartu: rentang bulan, "8 teratas". */
  caption?: string | undefined;
  /** Tombol atau pilihan yang bekerja atas seluruh isi kartu, di kanan kepalanya. */
  action?: ReactNode;
  /** Catatan kaki kartu, mis. kelompok yang ditahan ambang. */
  note?: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <section className={[styles.panel, className ?? ''].join(' ')}>
      <header className={styles.panelHead}>
        <span className={styles.panelIcon} aria-hidden="true">
          {icon}
        </span>
        <h2 className={styles.panelTitle}>{title}</h2>
        {caption !== undefined && <span className={styles.panelCaption}>{caption}</span>}
        {action !== undefined && <div className={styles.panelAction}>{action}</div>}
      </header>
      <div className={styles.panelBody}>{children}</div>
      {note !== undefined && note !== null && <p className={styles.panelNote}>{note}</p>}
    </section>
  );
}

/** Dua huruf pertama nama, untuk bulatan di depan baris orang. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? words[0]?.[1] ?? '')).toUpperCase();
}
