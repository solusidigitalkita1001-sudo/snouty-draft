/**
 * `GET /videos/:id/thumbnail` — gambar sampul video dari penyimpanan sendiri (P41-02).
 *
 * Tanpa guard, dan itu disengaja: isinya satu bingkai dari video yang Pralon unggah sendiri ke
 * akun Instagram publiknya, dan `<img>` tidak bisa membawa header `Authorization`. Yang dijaga
 * adalah apa yang BISA keluar dari sini: hanya berkas yang oleh server sendiri sudah dipastikan
 * gambar, dengan nama yang dibangkitkan, dan dengan jenis yang dicatat saat disimpan.
 */
import { createReadStream } from 'node:fs';
import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  SOCIAL_VIDEO_REPOSITORY,
  type SocialVideoRepository,
} from '../domain/social-video.repository.js';
import { THUMBNAIL_STORE, type ThumbnailStore } from '../domain/thumbnail-store.port.js';

const IdParam = z.object({ id: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/) }).strict();

@Controller('videos')
export class VideoThumbnailController {
  constructor(
    @Inject(SOCIAL_VIDEO_REPOSITORY) private readonly videos: SocialVideoRepository,
    @Inject(THUMBNAIL_STORE) private readonly thumbnails: ThumbnailStore,
  ) {}

  @Get(':id/thumbnail')
  async thumbnail(
    @Param() params: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const parsed = IdParam.safeParse(params);
    if (!parsed.success) throw new NotFoundException();
    const video = await this.videos.find(parsed.data.id);
    if (video === null || video.thumbnailMime === null) throw new NotFoundException();
    res.set({
      'content-type': video.thumbnailMime,
      'x-content-type-options': 'nosniff',
      // Sampul sebuah video tidak berubah; sehari cukup supaya daftar tidak mengunduh ulang.
      'cache-control': 'public, max-age=86400',
    });
    const stream = createReadStream(this.thumbnails.pathOf(video.id));
    return new StreamableFile(stream);
  }
}
