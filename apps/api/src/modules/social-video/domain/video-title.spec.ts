import { describe, expect, it } from 'vitest';
import { MAX_VIDEO_TITLE_LENGTH, isInstagramPermalink, videoTitle } from './video-title.js';

describe('videoTitle', () => {
  it('baris pertama caption, tanpa tagar, sebutan akun, tautan, dan emoji', () => {
    expect(
      videoTitle('🔧 Cara menyambung pipa dengan lem @pralon.id #pralon #pipapvc\nBaris kedua'),
    ).toBe('Cara menyambung pipa dengan lem');
    expect(videoTitle('Tips penyimpanan pipa di gudang https://pralon.co.id/tips')).toBe(
      'Tips penyimpanan pipa di gudang',
    );
  });

  it('baris pertama yang hanya tagar dilewati', () => {
    expect(videoTitle('#pralon #pipa\n\nMemasang rubber ring dengan benar')).toBe(
      'Memasang rubber ring dengan benar',
    );
  });

  it('judul yang memuat angka dibuang — kartu video tidak pernah menampilkan nilai', () => {
    expect(videoTitle('Pipa PVC AW tahan tekanan 10 bar!')).toBeNull();
    expect(videoTitle('Diskon 20% minggu ini')).toBeNull();
  });

  it('caption kosong atau hanya penanda → tanpa judul', () => {
    expect(videoTitle('')).toBeNull();
    expect(videoTitle('#pralon @pralon.id 🔥')).toBeNull();
  });

  it('dipotong di batas kata dengan elipsis', () => {
    const long =
      'Langkah demi langkah memasang sambungan pipa supaya tidak bocor di kemudian hari nanti';
    const title = videoTitle(long)!;
    expect(title.endsWith('…')).toBe(true);
    expect(title.length).toBeLessThanOrEqual(MAX_VIDEO_TITLE_LENGTH + 1);
    expect(long.startsWith(title.slice(0, -1))).toBe(true);
    expect(long.charAt(title.length - 1)).toBe(' ');
  });
});

describe('isInstagramPermalink', () => {
  it('hanya https ke instagram.com', () => {
    expect(isInstagramPermalink('https://www.instagram.com/reel/abc/')).toBe(true);
    expect(isInstagramPermalink('https://instagram.com/p/abc/')).toBe(true);
    expect(isInstagramPermalink('http://www.instagram.com/reel/abc/')).toBe(false);
    expect(isInstagramPermalink('https://instagram.com.evil.example/reel/abc/')).toBe(false);
    expect(isInstagramPermalink('javascript:alert(1)')).toBe(false);
    expect(isInstagramPermalink('bukan tautan')).toBe(false);
  });
});
