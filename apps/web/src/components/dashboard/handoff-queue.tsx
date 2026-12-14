'use client';

/**
 * Antrean teknis (P29-01, dirombak P40-50 atas laporan pemilik 2026-12-10: orang internal belum
 * bisa memakainya untuk bekerja).
 *
 * Layar lama menjawab "ada kasus apa" tetapi tidak "apa yang harus saya lakukan": semua kasus
 * berjajar dalam satu daftar, tombolnya "saya kerjakan" dan "tandai selesai", dan tidak ada tempat
 * menulis apa yang dijawab. Sekarang kasus dipilah menurut siapa yang memegangnya, tiap kasus
 * menunjukkan langkahnya (ambil → hubungi → catat jawaban), kontak pelanggan berupa tombol, dan
 * kasus hanya bisa ditutup dengan jawabannya — yang lalu terbaca oleh siapa pun yang membukanya.
 *
 * Yang dibaca pengguna di kartu "yang sudah saya catat" dan yang dibaca tim teknis di sini adalah
 * salinan yang sama — itulah yang membuat janji "tidak perlu menjelaskan ulang" ditepati.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../locale';
import {
  fetchHandoffQueue,
  setHandoffStatus,
  type HandoffCase,
  type HandoffQueue,
  type HandoffStatus,
  type Loaded,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import {
  ChatIcon,
  CheckIcon,
  InboxIcon,
  MailIcon,
  NoteIcon,
  PersonIcon,
  PhoneIcon,
  TeamIcon,
  WhatsAppIcon,
} from './dashboard-icons';
import { EmptyState } from './empty-state';
import { Panel } from './panel';
import panel from './panel.module.css';
import { initialsOf } from './prospect-dashboard';
import { whatsappNumber } from './sales-dashboard';
import css from './crm.module.css';
import styles from './dashboard.module.css';

/** Label asumsi dan lampiran dibedakan di `captured` lewat awalan ini (HandoffService). */
const ASSUMPTION = 'asumsi:';
const ATTACHMENT = 'lampiran:';

type Tab = 'todo' | 'mine' | 'others' | 'done';
const TABS: readonly Tab[] = ['todo', 'mine', 'others', 'done'];
const TAB_ICON: Readonly<Record<Tab, () => React.ReactNode>> = {
  todo: InboxIcon,
  mine: PersonIcon,
  others: TeamIcon,
  done: CheckIcon,
};
type LocaleCode = ReturnType<typeof useLocale>['locale'];

/** Di tab mana sebuah kasus berada — satu kasus, satu tempat. */
function tabOf(item: HandoffCase): Tab {
  if (item.status === 'QUEUED') return 'todo';
  if (item.status === 'IN_REVIEW') return item.mine ? 'mine' : 'others';
  return 'done';
}

export function HandoffQueuePanel() {
  const { locale } = useLocale();
  const BOARD = dashboardCopy(locale);
  const COPY = BOARD.queue;
  const [queue, setQueue] = useState<Loaded<HandoffQueue> | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setQueue(await fetchHandoffQueue());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const all = queue?.kind === 'ok' ? [...queue.value.open, ...queue.value.closed] : [];

  // Layar terbuka di pekerjaan yang paling mendesak bagi pembukanya: kasus miliknya sendiri,
  // lalu yang belum diambil siapa pun. Tab kosong sebagai layar pertama hanya menambah satu klik.
  useEffect(() => {
    if (tab !== null || queue?.kind !== 'ok') return;
    const cases = [...queue.value.open, ...queue.value.closed];
    const order: readonly Tab[] = ['mine', 'todo', 'others', 'done'];
    setTab(order.find((key) => cases.some((item) => tabOf(item) === key)) ?? 'todo');
  }, [queue, tab]);

  const inTab = tab === null ? [] : all.filter((item) => tabOf(item) === tab);
  const current = inTab.find((item) => item.id === selected) ?? inTab[0] ?? null;

  const move = async (item: HandoffCase, status: HandoffStatus, note?: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const problem =
      note === undefined
        ? await setHandoffStatus(item.id, status)
        : await setHandoffStatus(item.id, status, note);
    setBusy(false);
    if (problem !== null) {
      setError(problem === 'note_required' ? COPY.answerRequired : (BOARD.errors['generic'] ?? ''));
      return;
    }
    // Kasusnya ikut pindah tab; layar mengikutinya supaya orangnya tidak kehilangan jejak.
    setSelected(item.id);
    setTab(status === 'QUEUED' ? 'todo' : status === 'IN_REVIEW' ? 'mine' : 'done');
    await load();
  };

  if (queue === null) return <p className={styles.muted}>{BOARD.loading}</p>;
  if (queue.kind === 'forbidden') {
    return (
      <div className={styles.notice}>
        <p>{BOARD.forbidden}</p>
        <a className={styles.primary} href="/login">
          {BOARD.signIn}
        </a>
      </div>
    );
  }
  if (queue.kind === 'failed') {
    return (
      <div className={styles.notice} role="alert">
        <p>{BOARD.failed}</p>
        <button type="button" className={styles.secondary} onClick={() => void load()}>
          {BOARD.retry}
        </button>
      </div>
    );
  }

  return (
    <div className={css.board}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>{COPY.title}</h1>
        <p className={styles.subtitle}>{COPY.subtitle}</p>
      </div>

      {error !== null && (
        <p className={styles.rowError} role="alert">
          {error}
        </p>
      )}

      {all.length === 0 && <EmptyState mood="confused" text={COPY.empty} />}

      {all.length > 0 && tab !== null && (
        <>
          {/* Empat kotak ini sekaligus ringkasan dan tab: angka yang dibaca adalah daftar yang dibuka. */}
          <div className={css.queueTabs} role="tablist" aria-label={COPY.title}>
            {TABS.map((key) => {
              const cases = all.filter((item) => tabOf(item) === key);
              const late = key === 'done' ? 0 : cases.filter((item) => item.overdue).length;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  className={[
                    css.queueTab,
                    css[`queueTab_${key}`],
                    tab === key ? css.queueTabOn : '',
                  ].join(' ')}
                  onClick={() => {
                    setTab(key);
                    setSelected(null);
                  }}
                >
                  <span className={css.queueTabName}>{COPY.tabs[key]}</span>
                  <span className={css.queueTabIcon} aria-hidden="true">
                    {TAB_ICON[key]()}
                  </span>
                  <span className={css.queueTabCount}>{cases.length}</span>
                  <span className={css.queueTabHint}>
                    {late > 0 ? (
                      <span className={css.queueLate}>{COPY.late(late)}</span>
                    ) : (
                      COPY.tabHint[key]
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {inTab.length === 0 ? (
            <p className={css.queueEmpty}>{COPY.emptyTab[tab]}</p>
          ) : (
            <div className={styles.leadLayout}>
              <ul className={styles.leadList} aria-label={COPY.tabs[tab]}>
                {inTab.map((item) => (
                  <li key={item.id}>
                    <CaseButton
                      item={item}
                      locale={locale}
                      selected={current?.id === item.id}
                      onPick={() => setSelected(item.id)}
                    />
                  </li>
                ))}
              </ul>

              <section className={styles.leadDetail} aria-live="polite">
                {current !== null && (
                  <CaseDetail
                    key={current.id}
                    item={current}
                    locale={locale}
                    busy={busy}
                    onMove={(status, note) => void move(current, status, note)}
                  />
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CaseButton({
  item,
  locale,
  selected,
  onPick,
}: {
  item: HandoffCase;
  locale: LocaleCode;
  selected: boolean;
  onPick: () => void;
}) {
  const COPY = dashboardCopy(locale).queue;
  const name = item.submitter?.name ?? COPY.anonymous;
  return (
    <button
      type="button"
      className={[styles.leadItem, selected ? styles.leadItemOn : ''].join(' ')}
      aria-pressed={selected}
      onClick={onPick}
    >
      <span className={css.leadRow}>
        <span className={[css.avatar, css.avatarPlain].join(' ')} aria-hidden="true">
          {initialsOf(name)}
        </span>
        <span className={css.leadRowText}>
          <span className={css.personName}>{name}</span>
          {/* Status saja tidak cukup: "sedang dikerjakan" tanpa nama membuat orang kedua tidak
              tahu apakah kasus ini sudah ada yang pegang (P39-03). */}
          <span className={css.personMeta}>{statusLabel(item, locale)}</span>
        </span>
      </span>
      {/* Perkaranya, dalam kalimat pengguna sendiri: tanpa ini daftarnya hanya deretan
          nama, dan tidak ada cara memilih mana yang dikerjakan lebih dulu. */}
      <span className={styles.caseReason}>{item.reason}</span>
      <span className={[css.agePill, item.overdue ? css.ageLate : ''].join(' ')}>
        {age(item, locale)}
      </span>
    </button>
  );
}

function CaseDetail({
  item,
  locale,
  busy,
  onMove,
}: {
  item: HandoffCase;
  locale: LocaleCode;
  busy: boolean;
  onMove: (status: HandoffStatus, note?: string) => void;
}) {
  const COPY = dashboardCopy(locale).queue;
  const [answer, setAnswer] = useState('');
  const [missing, setMissing] = useState(false);
  const where = tabOf(item);
  const stated = item.captured.filter(
    (kv) => !kv.label.startsWith(ASSUMPTION) && !kv.label.startsWith(ATTACHMENT),
  );
  const assumptions = item.captured.filter((kv) => kv.label.startsWith(ASSUMPTION));
  const attachments = item.captured.filter((kv) => kv.label.startsWith(ATTACHMENT));
  const wa = item.submitter?.phone ? whatsappNumber(item.submitter.phone) : null;
  // Langkah yang sudah dilewati: 0 = belum diambil, 1 = sedang dikerjakan, 3 = sudah dijawab.
  // Kasus yang ditutup sebelum jawaban wajib dicatat (atau ditutup tanpa dijawab) tidak mengaku
  // sudah menjawab: langkah ketiganya tetap terbuka.
  const answered = where === 'done' && item.resolutionNote !== null;
  const done = where === 'todo' ? 0 : answered ? 3 : where === 'done' ? 2 : 1;
  const steps = [COPY.steps.take, COPY.steps.contact, COPY.steps.answer];

  const close = () => {
    if (answer.trim() === '') {
      setMissing(true);
      return;
    }
    onMove('RESOLVED', answer.trim());
  };

  return (
    <div className={styles.leadBody}>
      <div className={[panel.panel, css.caseHead].join(' ')}>
        <div className={styles.leadHead}>
          <span className={styles.leadName}>{item.submitter?.name ?? COPY.guest}</span>
          <span className={styles.leadTags}>
            <span className={css.caseStatus}>{statusLabel(item, locale)}</span>
            <span className={[css.agePill, item.overdue ? css.ageLate : ''].join(' ')}>
              {age(item, locale)}
            </span>
          </span>
        </div>

        {/* Tiga langkah yang sama untuk setiap kasus: orang baru tidak perlu diajari alurnya. */}
        <ol className={css.workSteps}>
          {steps.map((label, index) => (
            <li
              key={label}
              className={[
                css.workStep,
                index < done ? css.workStepDone : '',
                index === done ? css.workStepNow : '',
              ].join(' ')}
              aria-current={index === done ? 'step' : undefined}
            >
              <span className={css.workStepNumber}>{index < done ? '✓' : index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        <p className={css.workGuide}>
          {where === 'others'
            ? COPY.guide.others(item.assignee?.name ?? '')
            : where === 'done'
              ? answered
                ? COPY.guide.done
                : COPY.guide.closedUnanswered
              : COPY.guide[where]}
        </p>

        {/* Tombol langkah pertama duduk di bawah langkahnya, bukan di dasar layar setelah semua
            isi kasus: yang membuka kasus baru langsung melihat apa yang ditekan. */}
        {where === 'todo' && (
          <p className={styles.actionRow}>
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => onMove('IN_REVIEW')}
            >
              {COPY.take}
            </button>
          </p>
        )}
        {where === 'done' && (
          <p className={styles.actionRow}>
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => onMove('QUEUED')}
            >
              {COPY.reopen}
            </button>
          </p>
        )}
      </div>

      {item.resolutionNote !== null && (
        <Panel
          className={css.answerPanel}
          icon={<CheckIcon />}
          title={where === 'done' ? COPY.answered : COPY.earlierAnswer}
          note={
            where === 'done' && item.assignee !== null
              ? COPY.answeredBy(item.assignee.name)
              : undefined
          }
        >
          <p className={css.answerText}>{item.resolutionNote}</p>
        </Panel>
      )}

      <Panel icon={<PhoneIcon />} title={COPY.contactTitle}>
        {item.submitter !== null ? (
          <div className={css.contactActions}>
            {wa !== null && (
              <a
                className={[css.contactAction, css.contactWhatsApp].join(' ')}
                href={`https://wa.me/${wa}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon />
                <span className={css.contactActionText}>
                  <span className={css.contactActionLabel}>{COPY.whatsapp}</span>
                  <span>{item.submitter.phone}</span>
                </span>
              </a>
            )}
            {item.submitter.phone !== null && (
              <a className={css.contactAction} href={`tel:${item.submitter.phone}`}>
                <PhoneIcon />
                <span className={css.contactActionText}>
                  <span className={css.contactActionLabel}>{COPY.phone}</span>
                  <span>{item.submitter.phone}</span>
                </span>
              </a>
            )}
            <a className={css.contactAction} href={`mailto:${item.submitter.email}`}>
              <MailIcon />
              <span className={css.contactActionText}>
                <span className={css.contactActionLabel}>{COPY.email}</span>
                <span>{item.submitter.email}</span>
              </span>
            </a>
          </div>
        ) : (
          <p className={styles.muted}>{COPY.guest}</p>
        )}
      </Panel>

      {/* Satu kartu untuk seluruh kebutuhannya: perkaranya, kalimat pelanggan, dan angka yang
          terbaca darinya adalah satu pokok — empat kartu terpisah hanya memanjangkan layar. */}
      <Panel icon={<ChatIcon />} title={COPY.asked}>
        <p className={css.askedText}>{item.reason}</p>

        {/* Kalimat pelanggan sendiri, sebelum apa pun yang dibaca sistem: kasus yang tidak
          menghasilkan satu pun fakta terstruktur dulu mengaku "belum menceritakan apa pun",
          padahal yang diketiknya tersimpan utuh (P39-04). */}
        {item.said.length > 0 && (
          <section className={panel.part}>
            <h3 className={panel.partTitle}>{COPY.said}</h3>
            <ul className={css.saidList}>
              {item.said.map((line, index) => (
                <li key={index}>“{line}”</li>
              ))}
            </ul>
          </section>
        )}

        <section className={panel.part}>
          <h3 className={panel.partTitle}>{COPY.captured}</h3>
          {stated.length === 0 ? (
            <p className={styles.muted}>{item.said.length > 0 ? COPY.noValues : COPY.noCaptured}</p>
          ) : (
            <dl className={css.factTiles}>
              {stated.map((kv) => (
                <div key={kv.label}>
                  <dt>{kv.label}</dt>
                  <dd>{kv.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        {assumptions.length > 0 && (
          <section className={panel.part}>
            <h3 className={panel.partTitle}>{COPY.assumption}</h3>
            <ul className={styles.factList}>
              {assumptions.map((kv) => (
                <li key={kv.label}>{kv.value}</li>
              ))}
            </ul>
          </section>
        )}

        {attachments.length > 0 && (
          <section className={panel.part}>
            <h3 className={panel.partTitle}>{COPY.attachment}</h3>
            <ul className={styles.factList}>
              {attachments.map((kv) => (
                <li key={kv.label}>{kv.value}</li>
              ))}
            </ul>
          </section>
        )}
      </Panel>

      {(where === 'mine' || where === 'others') && (
        <Panel icon={<NoteIcon />} title={COPY.answerTitle}>
          <p className={css.hint}>{COPY.answerHint}</p>
          <textarea
            className={[styles.control, css.ruleNote].join(' ')}
            aria-label={COPY.answerTitle}
            rows={4}
            maxLength={2000}
            placeholder={COPY.answerPlaceholder}
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value);
              setMissing(false);
            }}
          />
          {missing && (
            <p className={styles.rowError} role="alert">
              {COPY.answerRequired}
            </p>
          )}
          <p className={styles.actionRow}>
            <button type="button" className={css.approve} disabled={busy} onClick={close}>
              {COPY.resolve}
            </button>
            {where === 'others' ? (
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                onClick={() => onMove('IN_REVIEW')}
              >
                {COPY.takeOver}
              </button>
            ) : (
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                onClick={() => onMove('QUEUED')}
              >
                {COPY.release}
              </button>
            )}
          </p>
        </Panel>
      )}
    </div>
  );
}

/** Status kasus, dengan nama pengerjanya bila sudah ada yang mengambilnya. */
function statusLabel(item: HandoffCase, locale: LocaleCode): string {
  const COPY = dashboardCopy(locale).queue;
  if (item.status === 'IN_REVIEW' && item.assignee !== null)
    return COPY.workedBy(item.assignee.name);
  return COPY.status[item.status] ?? item.status;
}

/**
 * Umur kasus dalam bahasa biasa. Yang terbuka dihitung sampai sekarang, yang tertutup
 * sampai saat ditutup — "menunggu 40 hari" untuk kasus yang selesai minggu lalu adalah
 * angka yang benar secara aritmetika dan salah secara makna.
 */
function age(item: HandoffCase, locale: LocaleCode): string {
  const COPY = dashboardCopy(locale).queue;
  const from = new Date(item.createdAt).getTime();
  const until = item.resolvedAt !== null ? new Date(item.resolvedAt).getTime() : Date.now();
  const span = COPY.span(Math.max(0, Math.floor((until - from) / 60_000)));
  if (item.resolvedAt !== null) return COPY.closedAfter(span);
  if (item.overdue) {
    const late = Math.floor((Date.now() - new Date(item.dueAt).getTime()) / 60_000);
    return COPY.overdue(COPY.span(Math.max(0, late)));
  }
  // Kasus yang sudah diambil tidak lagi "menunggu": yang ditunggu pengirimnya, bukan antreannya.
  if (item.status === 'IN_REVIEW') return COPY.inReview(span);
  return COPY.waiting(span);
}
