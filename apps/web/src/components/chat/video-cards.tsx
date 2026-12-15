'use client';

/**
 * Kartu video Pralon di bawah jawaban (`AssistantCard` kind `video`, P41-03).
 *
 * Tidak ada di prototipe — dibangun minimal dari token yang ada, menunggu desain. Tiga hal yang
 * tetap benar apa pun desainnya nanti:
 *
 *   - Kartunya TAUTAN ke Instagram di tab baru, bukan pemutar: tidak ada sematan, tidak ada skrip
 *     Instagram, tidak ada putar otomatis (privasi + CSP).
 *   - Cuplikan hanya dirender bila alamatnya di origin kita sendiri. `img-src` produksi adalah
 *     `'self'`, dan memuat gambar langsung dari CDN Instagram berarti memberi tahu pihak ketiga
 *     siapa yang sedang membuka percakapan. Selain itu — juga saat gambarnya gagal dimuat — yang
 *     tampil ubin netral.
 *   - Tautan yang bukan https ke instagram.com tidak dirender sama sekali.
 */

import { useState } from 'react';
import type { VideoCardItem } from '@snouty/shared-types';

import { useLocale } from '../locale';
import { chatCopy } from './chat-copy';
import styles from './video-cards.module.css';

const INSTAGRAM_HOSTS: ReadonlySet<string> = new Set(['instagram.com', 'www.instagram.com']);

export function isInstagramLink(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && INSTAGRAM_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Jalur di origin sendiri ("/media/…"); "//host/…" adalah host lain. */
export function isOwnOriginImage(src: string | null): src is string {
  return src !== null && src.startsWith('/') && !src.startsWith('//');
}

export function VideoCards({ videos }: { videos: readonly VideoCardItem[] }) {
  const COPY = chatCopy(useLocale().locale).videoCards;
  const playable = videos.filter((video) => isInstagramLink(video.permalink));
  if (playable.length === 0) return null;
  return (
    <section className={styles.videos} data-needs-design="true" aria-label={COPY.title}>
      <span className={styles.title}>{COPY.title}</span>
      <ul className={styles.list}>
        {playable.map((video) => (
          <li key={video.id}>
            <VideoCard video={video} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function VideoCard({ video }: { video: VideoCardItem }) {
  const COPY = chatCopy(useLocale().locale).videoCards;
  const [broken, setBroken] = useState(false);
  const title = video.title ?? COPY.untitled[video.topic];
  const topic = COPY.topic[video.topic];
  return (
    <a
      className={styles.card}
      href={video.permalink}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${title}. ${topic}. ${COPY.open}, ${COPY.newTab}`}
    >
      {isOwnOriginImage(video.thumbnailUrl) && !broken ? (
        <img
          className={styles.thumb}
          src={video.thumbnailUrl}
          alt={COPY.thumbnailAlt(title)}
          width={208}
          height={117}
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className={styles.tile} data-testid="video-tile" aria-hidden="true">
          <span className={styles.play} />
        </span>
      )}
      <span className={styles.topic}>{topic}</span>
      <span className={styles.name}>{title}</span>
      <span className={styles.open}>{COPY.open} ↗</span>
    </a>
  );
}
