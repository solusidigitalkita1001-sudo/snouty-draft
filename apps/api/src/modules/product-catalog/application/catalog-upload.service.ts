/**
 * Unggah katalog dari back-office (P42-50, P1-10c): berkas CSV → run impor → versi `draft`.
 *
 * Tidak pernah mempromosikan: mengganti katalog yang menjawab pengguna tetap satu keputusan
 * tersendiri di layar yang sama. Jalurnya sama dengan skrip impor — adapter, validator, dan
 * `CatalogIngestService` — jadi berkas yang diterima di sini diterima juga di sana.
 */
import type { CatalogImportResult } from '@snouty/shared-types';
import type {
  CatalogImportAdapter,
  CatalogImportSource,
} from '../domain/catalog-import.contract.js';
import type { CatalogWriter } from '../domain/catalog-writer.repository.js';
import type { CatalogRepository } from '../domain/catalog.repository.js';
import type { CatalogIngestService } from './catalog-ingest.service.js';

/** Katalog lengkap 2026 sekitar 1,5 MB; nginx memotong di 12 MB. */
export const CATALOG_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export type CatalogUploadRejection =
  | 'file_missing'
  | 'file_too_large'
  | 'file_not_csv'
  | 'file_unreadable'
  | 'file_empty'
  | 'label_taken';

const MESSAGE: Readonly<Record<CatalogUploadRejection, string>> = {
  file_missing: 'Pilih berkas katalognya dulu.',
  file_too_large: 'Berkasnya lebih dari 10 MB.',
  file_not_csv: 'Berkasnya harus CSV.',
  file_unreadable: 'Berkasnya tidak bisa dibaca sebagai CSV.',
  file_empty: 'Berkasnya tidak memuat satu produk pun.',
  label_taken: 'Nama versi itu sudah dipakai.',
};

export class CatalogUploadRejectedError extends Error {
  readonly code = 'VALIDATION_FAILED' as const;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    readonly reason: CatalogUploadRejection,
    /** Baris berkas yang bermasalah, bila pembacanya tahu. */
    line?: number,
  ) {
    super(MESSAGE[reason]);
    this.name = 'CatalogUploadRejectedError';
    this.details = { reason, ...(line === undefined ? {} : { line }) };
  }
}

export interface CatalogUploadCommand {
  readonly label: string;
  readonly sourceDocument: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly requestedBy: string;
}

export interface CatalogUploadOutcome extends CatalogImportResult {
  /** Id run impornya; laporan yang sama bisa dibaca ulang di `GET imports/:id`. */
  readonly id: string;
}

export class CatalogUploadService {
  constructor(
    private readonly versions: CatalogRepository,
    private readonly writer: CatalogWriter,
    private readonly adapter: CatalogImportAdapter,
    private readonly ingest: CatalogIngestService,
  ) {}

  async upload(command: CatalogUploadCommand): Promise<CatalogUploadOutcome> {
    if (command.bytes.length === 0) throw new CatalogUploadRejectedError('file_missing');
    if (command.bytes.length > CATALOG_UPLOAD_MAX_BYTES) {
      throw new CatalogUploadRejectedError('file_too_large');
    }
    if (!this.adapter.supports(command.fileName, command.mimeType)) {
      throw new CatalogUploadRejectedError('file_not_csv');
    }
    const source = await this.read(command);
    if (source.rows.length === 0) throw new CatalogUploadRejectedError('file_empty');
    const taken = (await this.versions.listVersions()).some(
      (version) => version.label.toLowerCase() === command.label.toLowerCase(),
    );
    if (taken) throw new CatalogUploadRejectedError('label_taken');

    const importRunId = await this.writer.createImportRun({
      label: command.label,
      sourceDocument: command.sourceDocument,
      requestedBy: command.requestedBy,
    });
    try {
      return { id: importRunId, ...(await this.ingest.ingest({ importRunId, source })) };
    } catch (error) {
      // Barisnya ditulis dalam satu transaksi, jadi yang tertinggal hanya draft kosong —
      // dan draft kosong yang dipakai berarti katalog tanpa produk.
      await this.writer.abandonRun(importRunId);
      throw error;
    }
  }

  private async read(command: CatalogUploadCommand): Promise<CatalogImportSource> {
    try {
      return await this.adapter.read(command);
    } catch (error) {
      const line = (error as { line?: unknown }).line;
      throw new CatalogUploadRejectedError(
        'file_unreadable',
        typeof line === 'number' ? line : undefined,
      );
    }
  }
}
