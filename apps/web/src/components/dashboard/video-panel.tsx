'use client';

/**
 * Video Instagram Pralon (P41-02): antrean video yang ditarik dari akun resmi, dan keputusan orang
 * atasnya.
 *
 * Tidak ada video yang disarankan SNOUTY kepada pengguna sebelum seseorang menyetujuinya di sini.
 * Tag yang sudah terpilih di video yang menunggu hanyalah saran dari keterangannya — tombol
 * setujui yang menjadikannya tag sungguhan.
 *
 * Selama akun Instagram belum disambungkan layar ini mengatakannya apa adanya: yang ditunggu
 * orang, bukan pekerjaan, jadi tidak ada daftar contoh yang berpura-pura.
 */
import { useCallback, useEffect, useState } from 'react';
import { getCurrentUser } from '../auth/session';
import { useLocale } from '../locale';
import {
  fetchVideoBoard,
  reviewVideo,
  syncVideos,
  type Loaded,
  type VideoBoard,
  type VideoCard,
  type VideoStatus,
  type VideoTags,
  type VideoTopic,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import { VideoIcon } from './dashboard-icons';
import { EmptyState } from './empty-state';
import { Panel } from './panel';
import { relativeTime } from './relative-time';
import crm from './crm.module.css';
import styles from './dashboard.module.css';
import panel from './panel.module.css';
import css from './video.module.css';

const STATUSES: readonly VideoStatus[] = ['pending', 'approved', 'hidden'];
const TOPICS: readonly VideoTopic[] = ['product', 'installation', 'usage'];
/** Sekian baris dulu; sisanya dibuka dengan satu tombol supaya layar tidak memuat ratusan sampul. */
const PAGE = 20;

type AppLocale = ReturnType<typeof useLocale>['locale'];

export function VideoPanel() {
  const { locale } = useLocale();
  const BOARD = dashboardCopy(locale);
  const COPY = BOARD.videos;
  const [status, setStatus] = useState<VideoStatus>('pending');
  const [board, setBoard] = useState<Loaded<VideoBoard> | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const load = useCallback(async (next: VideoStatus) => {
    setBoard(await fetchVideoBoard(next));
  }, []);

  useEffect(() => {
    void load(status);
  }, [load, status]);

  const pick = (next: VideoStatus) => {
    setShown(PAGE);
    setStatus(next);
  };

  const sync = async () => {
    setSyncing(true);
    setSyncNote(null);
    const outcome = await syncVideos();
    setSyncing(false);
    if (outcome === null) setSyncNote(COPY.syncFailed);
    else if (outcome.kind === 'ok') setSyncNote(COPY.syncAdded(outcome.added));
    else if (outcome.kind === 'busy') setSyncNote(COPY.syncBusy);
    else if (outcome.kind === 'failed') setSyncNote(COPY.failure[outcome.reason]);
    else setSyncNote(COPY.notConnected);
    await load(status);
  };

  if (board === null) return <p className={styles.muted}>{BOARD.loading}</p>;
  if (board.kind === 'forbidden') {
    return (
      <div className={styles.notice}>
        <p>{BOARD.forbidden}</p>
        <a className={styles.primary} href="/login">
          {BOARD.signIn}
        </a>
      </div>
    );
  }
  if (board.kind === 'failed') {
    return (
      <div className={styles.notice} role="alert">
        <p>{BOARD.failed}</p>
        <button type="button" className={styles.secondary} onClick={() => void load(status)}>
          {BOARD.retry}
        </button>
      </div>
    );
  }

  const { connected, counts, families, lastSync, videos } = board.value;
  const total = counts.pending + counts.approved + counts.hidden;
  // Menarik sekarang memanggil Instagram; API hanya menerimanya dari admin, jadi tombolnya pun.
  const mayPull = (getCurrentUser()?.roles ?? []).includes('admin');

  const title = (
    <div className={styles.titleRow}>
      <h1 className={styles.title}>{COPY.title}</h1>
      <p className={styles.subtitle}>{COPY.subtitle}</p>
    </div>
  );

  // Belum tersambung dan belum pernah ada video: tidak ada antrean untuk ditampilkan.
  if (!connected && total === 0) {
    return (
      <>
        {title}
        <EmptyState mood="sleep" text={COPY.notConnected} />
      </>
    );
  }

  const failure = lastSync?.outcome === 'failed' ? lastSync.failure : null;

  return (
    <>
      {title}
      <div className={panel.stack}>
        {failure !== null && (
          <div className={styles.notice} role="status">
            <p>{COPY.failure[failure]}</p>
          </div>
        )}

        <div className={css.tools}>
          <div className={crm.segmented} role="group" aria-label={COPY.title}>
            {STATUSES.map((key) => (
              <button
                key={key}
                type="button"
                className={crm.segment}
                aria-pressed={status === key}
                onClick={() => pick(key)}
              >
                {COPY.status[key]}
                <span className={crm.segmentCount}>{counts[key]}</span>
              </button>
            ))}
          </div>
          <div className={css.sync}>
            <span className={panel.quiet} role="status">
              {syncNote ??
                (lastSync !== null
                  ? COPY.lastSync(relativeTime(lastSync.at, new Date(), locale))
                  : '')}
            </span>
            {mayPull && connected && (
              <button
                type="button"
                className={styles.secondary}
                disabled={syncing}
                onClick={() => void sync()}
              >
                {syncing ? COPY.syncing : COPY.syncNow}
              </button>
            )}
          </div>
        </div>

        <Panel icon={<VideoIcon />} title={COPY.status[status]} caption={String(counts[status])}>
          {videos.length === 0 ? (
            <p className={panel.quiet}>{COPY.empty[status]}</p>
          ) : (
            <ul className={panel.rows}>
              {videos.slice(0, shown).map((video) => (
                <li key={video.id} className={[panel.row, css.row].join(' ')}>
                  <VideoRow
                    video={video}
                    families={families}
                    locale={locale}
                    onSaved={() => void load(status)}
                  />
                </li>
              ))}
            </ul>
          )}
          {videos.length > shown && (
            <button
              type="button"
              className={[styles.secondary, css.more].join(' ')}
              onClick={() => setShown(shown + PAGE)}
            >
              {COPY.more(videos.length - shown)}
            </button>
          )}
        </Panel>
      </div>
    </>
  );
}

/** Tag yang tampil terpilih: keputusan orang bila sudah ada, saran dari keterangan bila belum. */
function startingTags(video: VideoCard): VideoTags {
  if (video.status === 'pending' && video.suggested !== null) return video.suggested;
  return video.tags;
}

function toggled<T>(list: readonly T[], item: T): readonly T[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item];
}

function VideoRow({
  video,
  families,
  locale,
  onSaved,
}: {
  video: VideoCard;
  families: readonly string[];
  locale: AppLocale;
  onSaved: () => void;
}) {
  const BOARD = dashboardCopy(locale);
  const COPY = BOARD.videos;
  const [tags, setTags] = useState<VideoTags>(() => startingTags(video));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  const decide = async (status: VideoStatus) => {
    setBusy(true);
    setError(null);
    const problem = await reviewVideo(video.id, status, tags);
    setBusy(false);
    if (problem !== null) {
      setError(COPY.errors[problem] ?? BOARD.errors['generic'] ?? '');
      return;
    }
    onSaved();
  };

  // Keluarga yang pernah dipilih tetapi sudah keluar dari katalog tetap tampil, supaya bisa dilepas.
  const familyChoices = [...new Set([...families, ...tags.families])];
  // Keterangannya hanya benar bila memang ada tag yang disarankan; video tanpa saran tidak
  // boleh mengaku tag-nya "diambil dari keterangan".
  const suggestedOnly =
    video.status === 'pending' &&
    video.suggested !== null &&
    video.suggested.families.length + video.suggested.topics.length > 0;

  return (
    <>
      {video.thumbnailUrl !== null && !thumbFailed ? (
        // Sampul disajikan origin sendiri (`/api/v1/videos/:id/thumbnail`), bukan CDN Instagram.
        <img
          className={css.thumb}
          src={video.thumbnailUrl}
          alt=""
          loading="lazy"
          onError={() => setThumbFailed(true)}
        />
      ) : (
        <span className={[css.thumb, css.thumbEmpty].join(' ')} aria-hidden="true">
          <VideoIcon />
        </span>
      )}

      <div className={[panel.rowMain, css.body].join(' ')}>
        <p className={[css.caption, video.caption === '' ? css.captionEmpty : ''].join(' ')}>
          {video.caption === '' ? COPY.noCaption : video.caption}
        </p>
        <span className={panel.rowMeta}>
          {day(video.publishedAt, locale)} · {COPY.kind[video.mediaKind]} ·{' '}
          <a className={css.link} href={video.permalink} target="_blank" rel="noopener noreferrer">
            {COPY.open}
          </a>
        </span>
        {video.gone && (
          <span className={[styles.priority, styles['priority_hot'], css.gone].join(' ')}>
            {COPY.gone}
          </span>
        )}

        <TagGroup
          label={COPY.topicsLabel}
          choices={TOPICS}
          selected={tags.topics}
          labelOf={(topic) => COPY.topics[topic]}
          onToggle={(topic) => setTags({ ...tags, topics: toggled(tags.topics, topic) })}
        />
        {familyChoices.length > 0 ? (
          <TagGroup
            label={COPY.familiesLabel}
            choices={familyChoices}
            selected={tags.families}
            labelOf={(family) => family}
            onToggle={(family) => setTags({ ...tags, families: toggled(tags.families, family) })}
          />
        ) : (
          <p className={panel.quiet}>{COPY.noFamilies}</p>
        )}
        {suggestedOnly && <p className={panel.quiet}>{COPY.suggestedHint}</p>}

        {error !== null && (
          <p className={styles.rowError} role="alert">
            {error}
          </p>
        )}

        <p className={[styles.actionRow, css.actions].join(' ')}>
          {video.status !== 'approved' && (
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => void decide('approved')}
            >
              {busy ? COPY.saving : COPY.approve}
            </button>
          )}
          {video.status === 'approved' && (
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => void decide('approved')}
            >
              {busy ? COPY.saving : COPY.save}
            </button>
          )}
          {video.status !== 'hidden' && (
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => void decide('hidden')}
            >
              {COPY.hide}
            </button>
          )}
          {video.status === 'hidden' && (
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => void decide('pending')}
            >
              {COPY.restore}
            </button>
          )}
        </p>
      </div>
    </>
  );
}

function TagGroup<T extends string>({
  label,
  choices,
  selected,
  labelOf,
  onToggle,
}: {
  label: string;
  choices: readonly T[];
  selected: readonly T[];
  labelOf: (choice: T) => string;
  onToggle: (choice: T) => void;
}) {
  return (
    <div className={css.tagGroup} role="group" aria-label={label}>
      <span className={css.tagLabel}>{label}</span>
      {choices.map((choice) => {
        const on = selected.includes(choice);
        return (
          <button
            key={choice}
            type="button"
            className={[panel.chip, on ? panel.chipOn : '', css.tag].join(' ')}
            aria-pressed={on}
            onClick={() => onToggle(choice)}
          >
            {labelOf(choice)}
          </button>
        );
      })}
    </div>
  );
}

/** Tanggal yang dibaca orang, bukan stempel waktu ISO. */
function day(iso: string, locale: AppLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(locale === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
