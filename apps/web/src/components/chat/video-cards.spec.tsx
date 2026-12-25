import { fireEvent, render, screen } from '@testing-library/react';
import type { VideoCardItem } from '@snouty/shared-types';
import { describe, expect, it } from 'vitest';
import { CHAT_COPY, CHAT_COPY_EN } from './chat-copy';
import { VideoCards, isInstagramLink, isOwnOriginImage } from './video-cards';

const VIDEO: VideoCardItem = {
  id: 'v1',
  permalink: 'https://www.instagram.com/reel/abc/',
  thumbnailUrl: null,
  title: 'Cara menyambung pipa dengan lem',
  topic: 'installation',
};

describe('VideoCards', () => {
  it('kartunya tautan ke Instagram di tab baru — noopener noreferrer, bukan sematan', () => {
    const { container } = render(<VideoCards videos={[VIDEO]} />);

    const link = screen.getByRole('link', { name: /Cara menyambung pipa dengan lem/ });
    expect(link.getAttribute('href')).toBe('https://www.instagram.com/reel/abc/');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.querySelector('iframe, script, video, blockquote')).toBeNull();
  });

  it('menampilkan judul, topik dengan kata biasa, dan ajakan yang menyebut Instagram', () => {
    render(<VideoCards videos={[VIDEO]} />);

    expect(screen.getByText('Cara menyambung pipa dengan lem')).toBeTruthy();
    expect(screen.getByText('Cara pasang')).toBeTruthy();
    expect(screen.getByText(/Tonton di Instagram/)).toBeTruthy();
    // Nama aksesibel menyebut bahwa tautannya membuka tab baru.
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain('dibuka di tab baru');
    expect(screen.getByRole('region', { name: 'Video dari Pralon' })).toBeTruthy();
  });

  it('tanpa judul dari caption → judul umum per topik, bukan kartu kosong', () => {
    render(<VideoCards videos={[{ ...VIDEO, title: null, topic: 'usage' }]} />);
    expect(screen.getByText('Video pemakaian pipa Pralon')).toBeTruthy();
    expect(screen.getByText('Cara pakai')).toBeTruthy();
  });

  it('tanpa cuplikan → ubin netral, tanpa <img>', () => {
    const { container } = render(<VideoCards videos={[VIDEO]} />);
    expect(screen.getByTestId('video-tile')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('cuplikan dari host luar (CDN Instagram) tidak dimuat — ubin netral', () => {
    const { container } = render(
      <VideoCards
        videos={[{ ...VIDEO, thumbnailUrl: 'https://scontent.cdninstagram.com/v/t51/abc.jpg' }]}
      />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('video-tile')).toBeTruthy();
  });

  it('cuplikan di origin sendiri dirender dengan alt; yang gagal dimuat (kedaluwarsa) jadi ubin netral', () => {
    const { container } = render(
      <VideoCards videos={[{ ...VIDEO, thumbnailUrl: '/api/v1/videos/v1/thumbnail' }]} />,
    );
    const image = container.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('/api/v1/videos/v1/thumbnail');
    expect(image.getAttribute('alt')).toBe('Cuplikan video: Cara menyambung pipa dengan lem');
    expect(screen.queryByTestId('video-tile')).toBeNull();

    fireEvent.error(image);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('video-tile')).toBeTruthy();
  });

  it('tautan yang bukan https ke instagram.com tidak dirender; tanpa video yang sah tidak ada apa pun', () => {
    const { container } = render(
      <VideoCards
        videos={[
          { ...VIDEO, id: 'js', permalink: 'javascript:alert(1)' },
          { ...VIDEO, id: 'other', permalink: 'https://example.com/reel/abc/' },
        ]}
      />,
    );
    expect(container.innerHTML).toBe('');

    const empty = render(<VideoCards videos={[]} />);
    expect(empty.container.innerHTML).toBe('');
  });

  it('dua video → dua tautan yang bisa dicapai keyboard', () => {
    render(
      <VideoCards
        videos={[VIDEO, { ...VIDEO, id: 'v2', title: 'Memasang rubber ring', topic: 'product' }]}
      />,
    );
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    for (const link of links) expect(link.getAttribute('tabindex')).toBeNull();
  });
});

describe('pagar tautan dan cuplikan', () => {
  it('isInstagramLink', () => {
    expect(isInstagramLink('https://instagram.com/p/abc/')).toBe(true);
    expect(isInstagramLink('http://www.instagram.com/p/abc/')).toBe(false);
    expect(isInstagramLink('https://instagram.com.evil.example/p/abc/')).toBe(false);
  });

  it('isOwnOriginImage', () => {
    expect(isOwnOriginImage('/media/a.jpg')).toBe(true);
    expect(isOwnOriginImage('//cdn.example/a.jpg')).toBe(false);
    expect(isOwnOriginImage('https://cdn.example/a.jpg')).toBe(false);
    expect(isOwnOriginImage(null)).toBe(false);
  });
});

describe('teks kartu video', () => {
  it('tanpa pembuka basa-basi dan tanpa kata tentang AI atau rekomendasi otomatis', () => {
    for (const copy of [CHAT_COPY.videoCards, CHAT_COPY_EN.videoCards]) {
      const text = JSON.stringify(copy) + copy.thumbnailAlt('x');
      expect(text).not.toMatch(/berikut|tentu|rekomendasi|recommend|\bAI\b|here (is|are)/i);
    }
  });
});
