'use client';

/**
 * Dashboard sales (P26-06, docs/PROSPECT_5A.md §4): prospek yang ditugaskan, ringkasan percakapan,
 * status, dan transkrip baca-saja. Angka dan produk dari baris terstruktur API; paragraf konteks dari
 * model sudah lolos pagar angka di server. Komponen ini tidak menilai apa pun.
 */
import { useCallback, useEffect, useState } from 'react';

import { useLocale } from '../locale';
import {
  fetchLead,
  fetchMyLeads,
  fetchTranscript,
  refreshLeadContext,
  setLeadStatus,
  type LeadDetail,
  type LeadProject,
  type LeadStatus,
  type Loaded,
  type ProspectItem,
  type TranscriptLine,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import {
  ChatIcon,
  FlagIcon,
  MailIcon,
  PersonIcon,
  PhoneIcon,
  PipeIcon,
  ScaleIcon,
  StageIcon,
  WhatsAppIcon,
} from './dashboard-icons';
import css from './crm.module.css';
import styles from './dashboard.module.css';
import { Panel } from './panel';
import panel from './panel.module.css';
import { initialsOf } from './prospect-dashboard';
import { relativeTime } from './relative-time';
import { LeadFollowUp } from './lead-followup';
import { salesCopy } from './sales-copy';
import { EmptyState } from './empty-state';

const STATUSES: readonly LeadStatus[] = ['new', 'contacted', 'quoted', 'won', 'lost'];
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Nomor Indonesia ke format wa.me ("0812…" → "62812…"); selain itu tanpa tautan WhatsApp. */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return null;
}

export function SalesDashboard() {
  const { locale } = useLocale();
  const COPY = salesCopy(locale);
  const BOARD = dashboardCopy(locale);
  const [list, setList] = useState<Loaded<{ readonly items: readonly ProspectItem[] }> | null>(
    null,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Loaded<LeadDetail> | null>(null);
  /**
   * Ringkasan yang dibuka dari papan prospek. Judul "Prospek saya — ditugaskan ke Anda" di atas
   * prospek milik sales lain adalah judul yang berbohong, dan tidak ada jalan kembali ke papan
   * yang baru saja ditinggalkan (P39-08).
   */
  const [openedFromBoard, setOpenedFromBoard] = useState(false);

  useEffect(() => {
    // Admin membuka ringkasan dari papan prospek: `?u=<id pengguna>`.
    const fromBoard = new URLSearchParams(window.location.search).get('u');
    if (fromBoard !== null && ULID.test(fromBoard)) {
      setSelected(fromBoard);
      setOpenedFromBoard(true);
    }
  }, []);

  const loadList = useCallback(async () => {
    setList(await fetchMyLeads());
  }, []);

  const loadDetail = useCallback(async (userId: string) => {
    setDetail(null);
    setDetail(await fetchLead(userId));
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selected !== null) void loadDetail(selected);
  }, [selected, loadDetail]);

  /**
   * Prospek teratas terbuka sendiri.
   *
   * Daftarnya sudah urut prioritas, jadi "pilih prospek untuk melihat ringkasannya" di sebelah
   * satu-satunya prospek yang ada hanyalah satu klik yang jawabannya sudah pasti — dan sales yang
   * membuka layar ini pagi-pagi memang mau melihat yang teratas (P38; cacat yang sama pernah
   * diperbaiki di antrean teknis, P31-81).
   */
  useEffect(() => {
    if (selected !== null || list?.kind !== 'ok') return;
    const first = list.value.items[0];
    if (first !== undefined) setSelected(first.userId);
  }, [list, selected]);

  /** Ringkasan satu orang dari papan: bukan daftar prospek sendiri, jadi judulnya pun bukan itu. */
  const summaryOnly =
    openedFromBoard &&
    list?.kind === 'ok' &&
    !list.value.items.some((item) => item.userId === selected);

  return (
    <>
      {list === null && <p className={styles.muted}>{BOARD.loading}</p>}
      {list?.kind === 'forbidden' && (
        <div className={styles.notice}>
          <p>{BOARD.forbidden}</p>
          <a className={styles.primary} href="/login">
            {BOARD.signIn}
          </a>
        </div>
      )}
      {list?.kind === 'failed' && (
        <div className={styles.notice} role="alert">
          <p>{BOARD.failed}</p>
          <button type="button" className={styles.secondary} onClick={() => void loadList()}>
            {BOARD.retry}
          </button>
        </div>
      )}

      {list?.kind === 'ok' && (
        <>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{summaryOnly ? COPY.summaryTitle : COPY.title}</h1>
            <p className={styles.subtitle}>{summaryOnly ? COPY.summarySubtitle : COPY.subtitle}</p>
            {summaryOnly && (
              <a className={styles.back} href="/internal/prospects">
                {COPY.backToBoard}
              </a>
            )}
          </div>
          {/* Tanpa satu pun prospek, dua panel tidak punya guna: kalimat "pilih prospek"
              menunggu pilihan yang tidak ada. Satu blok kosong selebar layar (P31-78).
              Kecuali satu ringkasan memang sedang dibuka: admin datang ke sini dari papan
              prospek lewat `?u=`, dan daftar "prospek saya" miliknya memang kosong — dulu ia
              mendapat "belum ada prospek yang ditugaskan" alih-alih ringkasan yang diklik (P38). */}
          {list.value.items.length === 0 && selected === null && (
            <EmptyState mood="confused" text={COPY.empty} />
          )}

          {(list.value.items.length > 0 || selected !== null) && (
            <div className={list.value.items.length > 0 ? styles.leadLayout : styles.leadSolo}>
              {list.value.items.length > 0 && (
                <ul className={styles.leadList} aria-label={COPY.title}>
                  {list.value.items.map((item) => (
                    <li key={item.userId}>
                      <button
                        type="button"
                        className={[
                          styles.leadItem,
                          selected === item.userId ? styles.leadItemOn : '',
                        ].join(' ')}
                        aria-pressed={selected === item.userId}
                        onClick={() => setSelected(item.userId)}
                      >
                        <span className={css.leadRow}>
                          <span
                            className={[css.avatar, css[`stage_${item.stage}`]].join(' ')}
                            aria-hidden="true"
                          >
                            {initialsOf(item.name)}
                          </span>
                          <span className={css.leadRowText}>
                            <span className={css.personName}>{item.name}</span>
                            <span className={css.personMeta}>
                              {relativeTime(item.lastActivityAt, new Date(), locale)}
                            </span>
                          </span>
                          {item.lead && (
                            <span
                              className={[css.leadState, css[`leadState_${item.lead.status}`]].join(
                                ' ',
                              )}
                            >
                              {BOARD.leadStatus[item.lead.status]}
                            </span>
                          )}
                        </span>
                        <span className={styles.leadTags}>
                          <span className={[css.stagePill, css[`stage_${item.stage}`]].join(' ')}>
                            <StageIcon stage={item.stage} />
                            {BOARD.stages[item.stage].name}
                          </span>
                          <span className={css.priorityPill}>
                            <i
                              className={[css.dot, css[`dot_${item.priority}`]].join(' ')}
                              aria-hidden="true"
                            />
                            {BOARD.priority[item.priority]}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <section className={styles.leadDetail} aria-live="polite">
                {selected === null && <p className={styles.muted}>{COPY.pick}</p>}
                {selected !== null && detail === null && (
                  <p className={styles.muted}>{BOARD.loading}</p>
                )}
                {selected !== null && detail !== null && detail.kind !== 'ok' && (
                  <p className={styles.muted}>{BOARD.failed}</p>
                )}
                {selected !== null && detail?.kind === 'ok' && (
                  <LeadView
                    key={selected}
                    userId={selected}
                    detail={detail.value}
                    onChanged={() => void Promise.all([loadList(), loadDetail(selected)])}
                  />
                )}
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}

function LeadView({
  userId,
  detail,
  onChanged,
}: {
  userId: string;
  detail: LeadDetail;
  onChanged: () => void;
}) {
  const { locale } = useLocale();
  const COPY = salesCopy(locale);
  const BOARD = dashboardCopy(locale);
  const [status, setStatus] = useState<LeadStatus>(detail.status);
  const [lostReason, setLostReason] = useState(detail.lostReason ?? '');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState(detail.context);
  const [writing, setWriting] = useState(false);
  const person = detail.prospect;
  const wa = person?.phone ? whatsappNumber(person.phone) : null;

  const saveStatus = async () => {
    if (status === 'lost' && lostReason.trim() === '') {
      setNotice({ ok: false, text: COPY.lostReasonRequired });
      return;
    }
    setBusy(true);
    setNotice(null);
    const problem = await setLeadStatus(
      userId,
      status,
      status === 'lost' ? lostReason.trim() : undefined,
    );
    setBusy(false);
    if (problem !== null) {
      setNotice({ ok: false, text: COPY.failed });
      return;
    }
    setNotice({ ok: true, text: COPY.saved });
    onChanged();
  };

  const rewrite = async () => {
    setWriting(true);
    const result = await refreshLeadContext(userId);
    setWriting(false);
    if (result !== 'failed') setContext(result);
  };

  return (
    <div className={styles.leadBody}>
      {person && (
        <div className={[css.hero, css[`stage_${person.stage}`]].join(' ')}>
          <div className={css.heroTop}>
            <span className={[css.avatar, css.avatarLarge].join(' ')} aria-hidden="true">
              {initialsOf(person.name)}
            </span>
            <div className={css.heroText}>
              <h2 className={styles.leadName}>{person.name}</h2>
              <div className={styles.leadTags}>
                <span className={css.stagePill}>
                  <StageIcon stage={person.stage} />
                  {BOARD.stages[person.stage].name} · {BOARD.stages[person.stage].meaning}
                </span>
                <span className={css.priorityPill}>
                  <i
                    className={[css.dot, css[`dot_${person.priority}`]].join(' ')}
                    aria-hidden="true"
                  />
                  {BOARD.priority[person.priority]}
                </span>
                <span className={css.iconText}>
                  <ScaleIcon scale={person.scale} />
                  {BOARD.scale[person.scale]}
                </span>
              </div>
            </div>
          </div>
          {/* Cara menghubunginya adalah hal pertama yang dicari sales: tombol, bukan baris teks. */}
          <div className={css.contactActions}>
            {wa && (
              <a
                className={[css.contactAction, css.contactWhatsApp].join(' ')}
                href={`https://wa.me/${wa}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon />
                <span className={css.contactActionText}>
                  <span className={css.contactActionLabel}>{COPY.contact.whatsapp}</span>
                  <span>{person.phone}</span>
                </span>
              </a>
            )}
            {person.phone && (
              <a className={css.contactAction} href={`tel:${person.phone}`}>
                <PhoneIcon />
                <span className={css.contactActionText}>
                  <span className={css.contactActionLabel}>{COPY.contact.phone}</span>
                  <span>{person.phone}</span>
                </span>
              </a>
            )}
            <a className={css.contactAction} href={`mailto:${person.email}`}>
              <MailIcon />
              <span className={css.contactActionText}>
                <span className={css.contactActionLabel}>{COPY.contact.email}</span>
                <span>{person.email}</span>
              </span>
            </a>
          </div>
          {(detail.facts.salesRequest !== null ||
            detail.facts.reports > 0 ||
            detail.facts.shares > 0) && (
            <ul className={css.signals} aria-label={COPY.activity}>
              {detail.facts.salesRequest && (
                <li className={css.signalStrong}>
                  {COPY.requested(detail.facts.salesRequest.source)}
                </li>
              )}
              {detail.facts.reports > 0 && <li>{COPY.reports(detail.facts.reports)}</li>}
              {detail.facts.shares > 0 && <li>{COPY.shares(detail.facts.shares)}</li>}
            </ul>
          )}
        </div>
      )}

      <Panel icon={<FlagIcon />} title={COPY.status}>
        {/* Status sebagai jalur yang ditekan: di mana prospek ini sekarang terlihat tanpa membuka
            daftar pilihan, dan langkah berikutnya ada di sebelahnya. */}
        <div className={css.pipeline} role="group" aria-label={COPY.status}>
          {STATUSES.map((s, index) => (
            <button
              key={s}
              type="button"
              className={[
                css.pipeStep,
                css[`pipe_${s}`],
                s === status ? css.pipeOn : '',
                s !== 'lost' && status !== 'lost' && index < STATUSES.indexOf(status)
                  ? css.pipeDone
                  : '',
              ].join(' ')}
              aria-pressed={s === status}
              onClick={() => setStatus(s)}
            >
              <span className={css.pipeDot} aria-hidden="true" />
              {BOARD.leadStatus[s]}
            </button>
          ))}
        </div>
        {(status === 'lost' || status !== detail.status) && (
          <div className={styles.addForm}>
            {status === 'lost' && (
              <input
                className={[styles.control, styles.search].join(' ')}
                aria-label={COPY.lostReason}
                placeholder={COPY.lostReasonPlaceholder}
                maxLength={255}
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value)}
              />
            )}
            {/* Tombol simpan hanya ada bila ada yang berubah: tombol merah yang selalu menyala
              di bawah status yang sudah benar mengundang klik yang tidak perlu. */}
            {(status !== detail.status ||
              (status === 'lost' && lostReason.trim() !== (detail.lostReason ?? ''))) && (
              <button
                type="button"
                className={styles.primary}
                disabled={busy}
                onClick={() => void saveStatus()}
              >
                {busy ? COPY.saving : COPY.saveStatus}
              </button>
            )}
          </div>
        )}
        {notice && (
          <p className={notice.ok ? styles.muted : styles.rowError} role="status">
            {notice.text}
          </p>
        )}
      </Panel>

      <Panel
        className={panel.span7}
        icon={<PersonIcon />}
        title={COPY.context.title}
        action={
          <button
            type="button"
            className={styles.secondary}
            disabled={writing}
            onClick={() => void rewrite()}
          >
            {writing ? COPY.context.refreshing : COPY.context.refresh}
          </button>
        }
      >
        <p className={context ? styles.contextText : styles.muted}>
          {context ? context.text : COPY.context.none}
        </p>
      </Panel>

      {/* Tindak lanjut: jadwal menengok, catatan, dan jejaknya (P27-09). */}
      <LeadFollowUp userId={userId} followUpAt={detail.followUpAt} onChanged={onChanged} />

      <Panel icon={<PipeIcon />} title={COPY.projects}>
        {detail.facts.projects.map((project, index) => (
          <ProjectCard
            key={project.conversationId}
            userId={userId}
            project={project}
            latest={index === 0}
          />
        ))}
      </Panel>

      {detail.facts.quotes.length > 0 && (
        <Panel icon={<ChatIcon />} title={COPY.quotes}>
          <ul className={styles.quoteList}>
            {detail.facts.quotes.map((quote, index) => (
              <li key={index}>“{quote.text}”</li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/**
 * Produk yang sama dipakai di beberapa jalur muncul sekali dengan jumlahnya: daftar yang mengulang
 * "Pipa AW 1/2 inci" dua kali terbaca sebagai salah ketik, bukan sebagai dua jalur.
 */
export function groupedProducts(
  products: readonly { readonly name: string }[],
): readonly { readonly name: string; readonly count: number }[] {
  const counts = new Map<string, number>();
  for (const product of products) counts.set(product.name, (counts.get(product.name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count }));
}

/**
 * Satu konsultasi.
 *
 * `latest` dibuka utuh; yang lebih lama mulai terlipat. Pelanggan yang kembali dengan proyek
 * serupa menghasilkan kartu yang nyaris sama persis, dan sebelumnya kedelapan-delapannya tergelar
 * penuh tanpa satu pun tanggal — tiga blok identik yang tidak bisa dibedakan mana yang terakhir
 * (P38). Tanggalnya sekarang selalu terbaca, dan tidak ada yang hilang: rinciannya satu klik.
 */
function ProjectCard({
  userId,
  project,
  latest,
}: {
  userId: string;
  project: LeadProject;
  latest: boolean;
}) {
  const { locale } = useLocale();
  const COPY = salesCopy(locale);
  const [lines, setLines] = useState<readonly TranscriptLine[] | null>(null);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(latest);
  const day = new Date(project.updatedAt).toLocaleDateString(locale === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (lines === null) {
      const result = await fetchTranscript(userId, project.conversationId);
      setLines(result.kind === 'ok' ? result.value.items : []);
    }
  };

  const rows: [string, string | null][] = [
    [COPY.fields.case, project.caseId ? (COPY.cases[project.caseId] ?? null) : null],
    [
      COPY.fields.building,
      project.buildingType ? (COPY.buildingTypes[project.buildingType] ?? null) : null,
    ],
    [COPY.fields.floors, project.floors !== null ? String(project.floors) : null],
    [COPY.fields.bathrooms, project.bathrooms !== null ? String(project.bathrooms) : null],
    [
      COPY.fields.water,
      project.waterSource ? (COPY.waterSources[project.waterSource] ?? null) : null,
    ],
    [COPY.fields.result, project.headline],
    [COPY.fields.mainSize, project.mainSize],
  ];

  return (
    <div className={styles.projectCard}>
      <div className={styles.projectHead}>
        <span className={styles.name}>{project.title ?? COPY.untitled}</span>
        <span className={styles.meta}>{day}</span>
      </div>
      {!shown && (
        <button type="button" className={styles.linkButton} onClick={() => setShown(true)}>
          {COPY.showDetail}
        </button>
      )}
      {shown && (
        <>
          <dl className={styles.factGrid}>
            {rows
              .filter((row): row is [string, string] => row[1] !== null)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          {project.products.length > 0 && (
            <div>
              <span className={styles.meta}>{COPY.fields.products}</span>
              <ul className={css.productChips}>
                {groupedProducts(project.products).map((product) => (
                  <li key={product.name}>
                    {product.name}
                    {product.count > 1 && (
                      <span className={css.productCount}>×{product.count}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            className={styles.linkButton}
            aria-expanded={open}
            onClick={() => void toggle()}
          >
            {open ? COPY.hideTranscript : COPY.showTranscript}
          </button>
          {open && lines !== null && (
            <ol className={styles.transcript}>
              {lines.map((line, index) => (
                <li key={index} className={line.role === 'user' ? styles.lineUser : styles.lineBot}>
                  <span className={styles.meta}>
                    {line.role === 'user' ? COPY.you : COPY.snouty}
                  </span>
                  <p>{line.text}</p>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
