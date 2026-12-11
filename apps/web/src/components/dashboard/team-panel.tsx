'use client';

/**
 * Tim sales (P26-05/P26-08): anggota yang menerima prospek, beban masing-masing, dan penambahan lewat
 * email akun terdaftar. Menambah/mencabut hanya `admin` — API yang menegakkannya; layar ini mengikuti.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getCurrentUser } from '../auth/session';
import { useLocale } from '../locale';
import {
  addSalesMember,
  fetchSalesTeam,
  removeSalesMember,
  type SalesMember,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { EmptyState } from './empty-state';
import { TeamIcon } from './dashboard-icons';
import styles from './dashboard.module.css';
import { Panel, initials } from './panel';
import panel from './panel.module.css';

export function TeamPanel() {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const [team, setTeam] = useState<readonly SalesMember[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Anggota yang pencabutannya sedang ditanyakan — pencabutan memindahkan prospek orang lain. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const isAdmin = getCurrentUser()?.roles?.includes('admin') ?? false;

  const load = useCallback(async () => {
    const result = await fetchSalesTeam();
    setTeam(result.kind === 'ok' ? result.value.items : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const errorText = (code: string) => COPY.errors[code] ?? COPY.errors['generic'] ?? '';

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || email.trim() === '') return;
    setBusy(true);
    setError(null);
    const problem = await addSalesMember(email.trim());
    setBusy(false);
    if (problem !== null) {
      setError(errorText(problem));
      return;
    }
    setEmail('');
    await load();
  };

  const remove = async (id: string) => {
    setError(null);
    setConfirming(null);
    const problem = await removeSalesMember(id);
    if (problem !== null) {
      setError(errorText(problem));
      return;
    }
    await load();
  };

  return (
    <>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>{COPY.team.title}</h1>
        <p className={styles.subtitle}>{COPY.team.subtitle}</p>
      </div>

      {error !== null && (
        <p className={styles.rowError} role="alert">
          {error}
        </p>
      )}

      {team === null && <p className={styles.muted}>{COPY.loading}</p>}

      {team !== null && (
        <Panel
          icon={<TeamIcon />}
          title={COPY.team.membersTitle}
          caption={team.length > 0 ? COPY.team.spread(team.length, totalLeads(team)) : undefined}
        >
          {/* Menambah anggota duduk di kartu yang sama dengan daftarnya: hasilnya muncul tepat
              di bawah kolom isiannya. */}
          {isAdmin ? (
            <form className={styles.addForm} onSubmit={(e) => void add(e)}>
              <input
                className={[styles.control, styles.search].join(' ')}
                type="email"
                required
                placeholder={COPY.team.email}
                aria-label={COPY.team.email}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button type="submit" className={styles.primary} disabled={busy}>
                {busy ? COPY.team.adding : COPY.team.add}
              </button>
            </form>
          ) : (
            <p className={panel.quiet}>{COPY.team.adminOnly}</p>
          )}

          {team.length === 0 && <EmptyState mood="confused" text={COPY.team.empty} />}

          {team.length > 0 && (
            <ul className={panel.rows}>
              {team.map((member) => (
                <li key={member.id} className={panel.row}>
                  <span className={panel.avatar} aria-hidden="true">
                    {initials(member.name)}
                  </span>
                  <div className={panel.rowMain}>
                    <span className={panel.rowName}>{member.name}</span>
                    <span className={panel.rowMeta}>{member.email}</span>
                  </div>
                  {/* Batangnya hiasan: angkanya ada di tautan sebelahnya, jadi tidak ada makna
                      yang hanya dibawa panjang batang. */}
                  <span className={styles.loadTrack} aria-hidden="true">
                    <span
                      className={styles.loadFill}
                      style={{ width: `${share(member.openLeads, team)}%` }}
                    />
                  </span>
                  {/* Nol prospek bukan tautan: di balik saringan itu tidak ada apa-apa untuk
                      dibuka, dan tautan yang membuka layar kosong adalah janji yang tidak
                      ditepati (P39-06). */}
                  {member.openLeads === 0 ? (
                    <span className={[panel.rowMeta, styles.loadText].join(' ')}>
                      {COPY.team.noLeads}
                    </span>
                  ) : (
                    <a
                      className={[styles.back, styles.loadText].join(' ')}
                      href={`/internal/prospects?sales=${member.id}`}
                    >
                      {COPY.team.openLeads(member.openLeads)}
                    </a>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => setConfirming(member.id)}
                    >
                      {COPY.team.remove}
                    </button>
                  )}
                  {/* Pencabutan menyentuh prospek yang sedang dikerjakan orang, jadi ia
                      mengatakan akibatnya lebih dulu — di layar, bukan di dialog peramban. */}
                  {confirming === member.id && (
                    <p className={styles.confirmRow} role="group">
                      <span>
                        {COPY.team.confirmRemove(member.name)}{' '}
                        {COPY.team.confirmReturn(member.openLeads)}
                      </span>
                      <button
                        type="button"
                        className={styles.primary}
                        onClick={() => void remove(member.id)}
                      >
                        {COPY.team.confirmYes}
                      </button>
                      <button
                        type="button"
                        className={styles.secondary}
                        onClick={() => setConfirming(null)}
                      >
                        {COPY.team.confirmNo}
                      </button>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </>
  );
}

/** Jumlah prospek yang sedang berjalan di seluruh tim. */
function totalLeads(team: readonly SalesMember[]): number {
  return team.reduce((sum, member) => sum + member.openLeads, 0);
}

/** Panjang batang beban, relatif terhadap anggota yang paling sibuk. */
function share(openLeads: number, team: readonly SalesMember[]): number {
  const busiest = Math.max(...team.map((member) => member.openLeads), 1);
  return Math.round((openLeads / busiest) * 100);
}
