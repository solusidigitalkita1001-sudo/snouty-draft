/**
 * Back-office katalog — `/internal/catalog/*`, peran `catalog_admin`
 * (docs/BACKOFFICE.md §4.1).
 *
 * Unggah berkas (P42-50) selalu berakhir sebagai versi `draft`; yang mengubah jawaban
 * pengguna hanya promosi.
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import { Audited, USER_AUDIT } from '../../../shared/audit/audited.js';
import { INTERNAL_ROLES } from '../../../shared/auth/roles.js';
import { RequestValidationError } from '../../../shared/http/api-errors.js';
import type { WithCorrelationId } from '../../../shared/http/correlation-id.middleware.js';
import {
  auditActorOf,
  InternalRoleGuard,
  RequiresRole,
  type WithInternalActor,
} from '../../../shared/http/internal-role.guard.js';
import { CatalogAdminService } from '../application/catalog-admin.service.js';
import { CatalogPromotionService } from '../application/catalog-promotion.service.js';
import {
  CATALOG_UPLOAD_MAX_BYTES,
  CatalogUploadRejectedError,
  CatalogUploadService,
} from '../application/catalog-upload.service.js';
import { InvalidCatalogQueryError } from '../domain/catalog.errors.js';

const UlidParam = z.object({ id: z.string().length(26) }).strict();

/** Panjangnya mengikuti kolom di `catalog_versions`. */
const UploadDto = z
  .object({
    label: z.string().trim().min(1).max(32),
    sourceDocument: z.string().trim().min(1).max(255),
  })
  .strict();

/** Bentuk berkas dari multer (memoryStorage) yang dipakai di sini. */
interface MultipartFile {
  readonly originalname: string;
  readonly mimetype: string;
  readonly buffer: Buffer;
}

type InternalRequest = Request & WithCorrelationId & WithInternalActor;

@Controller('internal/catalog')
@UseGuards(InternalRoleGuard)
@RequiresRole(INTERNAL_ROLES.catalogAdmin)
export class InternalCatalogController {
  constructor(
    private readonly admin: CatalogAdminService,
    private readonly promotion: CatalogPromotionService,
    private readonly uploads: CatalogUploadService,
  ) {}

  /** Termasuk draft dan yang diarsipkan — justru itu gunanya layar ini. */
  @Get('versions')
  async listVersions() {
    const items = await this.admin.listVersions();
    return { items };
  }

  /**
   * `200` juga untuk berkas yang isinya ditolak: hasilnya laporan galat per baris, dan admin
   * membutuhkannya utuh untuk membetulkan berkasnya.
   */
  @Audited(USER_AUDIT.catalogUpload)
  @Post('imports')
  @HttpCode(200)
  @UseInterceptors(
    // Sedikit di atas batas supaya berkas kebesaran ditolak dengan alasan yang jelas.
    FileInterceptor('file', {
      limits: { fileSize: CATALOG_UPLOAD_MAX_BYTES + 1024 * 1024, files: 1, fields: 4 },
    }),
  )
  async upload(
    @UploadedFile() file: MultipartFile | undefined,
    @Body() body: unknown,
    @Req() request: InternalRequest,
  ) {
    const parsed = UploadDto.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(parsed.error.issues.map((i) => i.path.join('.') || 'body'));
    }
    if (file === undefined) throw new CatalogUploadRejectedError('file_missing');
    return this.uploads.upload({
      ...parsed.data,
      fileName: file.originalname,
      mimeType: file.mimetype,
      bytes: new Uint8Array(file.buffer),
      requestedBy: auditActorOf(request, INTERNAL_ROLES.catalogAdmin).id,
    });
  }

  @Get('imports/:id')
  async findImportRun(@Param() rawParam: unknown) {
    return this.admin.findImportRun(ulidOf(rawParam));
  }

  /**
   * Promosi draft → aktif.
   *
   * Aksi berdampak paling luas di seluruh back-office: ia mengubah apa yang dilihat
   * semua pengguna. Konfirmasinya ada di UI (docs/BACKOFFICE.md §4.1); yang dijamin
   * di sisi server adalah audit dan invalidasi cache, keduanya di dalam
   * `CatalogPromotionService`.
   *
   * `200`, bukan `202`: pekerjaannya sudah selesai saat respons dikirim. Tidak ada
   * job, tidak ada antrean, tidak ada yang perlu ditanyakan ulang.
   */
  @Post('versions/:id/promote')
  @HttpCode(200)
  async promote(@Param() rawParam: unknown, @Req() request: InternalRequest) {
    return this.promotion.promote({
      catalogVersionId: ulidOf(rawParam),
      actor: auditActorOf(request, INTERNAL_ROLES.catalogAdmin),
    });
  }
}

function ulidOf(rawParam: unknown): string {
  const parsed = UlidParam.safeParse(rawParam);
  if (!parsed.success) throw new InvalidCatalogQueryError(['id']);
  return parsed.data.id;
}
