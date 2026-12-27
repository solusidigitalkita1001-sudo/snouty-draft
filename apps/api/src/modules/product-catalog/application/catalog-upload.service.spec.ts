/**
 * P42-50 — unggah katalog dari layar internal, terhadap MySQL sungguhan: berkasnya menjadi draft,
 * berkas yang salah dijelaskan per baris, dan impor yang putus tidak meninggalkan draft kosong.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  catalogImportRuns,
  catalogVersions,
  products,
} from '../../../infrastructure/mysql/schema/catalog.js';
import { createTestDatabase, testId, type TestDatabase } from '../../../../test/mysql.js';
import type { CatalogRepository } from '../domain/catalog.repository.js';
import { MysqlCatalogWriter } from '../infrastructure/catalog.mysql.writer.js';
import { CsvCatalogImportAdapter } from '../infrastructure/csv-catalog-import.adapter.js';
import { CatalogIngestService } from './catalog-ingest.service.js';
import { CatalogUploadService, type CatalogUploadCommand } from './catalog-upload.service.js';

const ADMIN = testId('ADMIN');
const CSV = 'sku,name,family,category,source_page,sizes\nAW-A,Pipa AW,PVC AW,PIPA,14,3/4; 1\n';

let fixture: TestDatabase;
let writer: MysqlCatalogWriter;

beforeAll(async () => {
  fixture = await createTestDatabase('catupload');
  writer = new MysqlCatalogWriter({ db: fixture.db });
});
afterAll(async () => {
  await fixture.close();
});
beforeEach(async () => {
  await fixture.clear();
});

function serviceWith(target: MysqlCatalogWriter = writer): CatalogUploadService {
  const versions = {
    listVersions: () => fixture.db.select().from(catalogVersions),
  } as unknown as CatalogRepository;
  return new CatalogUploadService(
    versions,
    target,
    new CsvCatalogImportAdapter(),
    new CatalogIngestService(target),
  );
}

const command = (
  text: string | Uint8Array,
  over: Partial<CatalogUploadCommand> = {},
): CatalogUploadCommand => ({
  label: 'Katalog 2027',
  sourceDocument: 'Ekspor ERP Januari 2027',
  fileName: 'katalog.csv',
  mimeType: 'text/csv',
  bytes: typeof text === 'string' ? new TextEncoder().encode(text) : text,
  requestedBy: ADMIN,
  ...over,
});

describe('unggah katalog', () => {
  it('berkas yang benar menjadi draft, tidak langsung dipakai', async () => {
    const outcome = await serviceWith().upload(command(CSV));

    expect(outcome).toMatchObject({ rowsAccepted: 1, rowsRejected: 0, issues: [] });
    const [version] = await fixture.db.select().from(catalogVersions);
    expect(version).toMatchObject({
      id: outcome.catalogVersionId,
      label: 'Katalog 2027',
      status: 'draft',
      kind: 'pralon',
      importedBy: ADMIN,
    });
    expect(await fixture.db.select().from(products)).toHaveLength(1);
  });

  it('CSV bertitik koma dari Excel berbahasa Indonesia terbaca sama', async () => {
    const outcome = await serviceWith().upload(
      command(
        'sku;name;family;category;source_page;sizes\r\nAW-A;Pipa AW;PVC AW;PIPA;14;"3/4; 1"\r\n',
      ),
    );
    expect(outcome).toMatchObject({ rowsAccepted: 1, issues: [] });
  });

  it('baris yang salah dilaporkan dengan nomornya, dan tidak ada versi yang dibuat', async () => {
    const outcome = await serviceWith().upload(command(`${CSV},Tanpa kode,PVC D,PIPA,15,2\n`));

    expect(outcome.catalogVersionId).toBeNull();
    expect(outcome.issues[0]).toMatchObject({ rowNumber: 3, column: 'sku' });
    expect(await fixture.db.select().from(catalogVersions)).toHaveLength(0);
  });

  it.each([
    ['file_missing', command('')],
    ['file_empty', command('sku,name,family,category,source_page\n')],
    ['file_not_csv', command(CSV, { fileName: 'katalog.xlsx', mimeType: 'application/zip' })],
    ['file_unreadable', command(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))],
    ['file_too_large', command(new Uint8Array(10 * 1024 * 1024 + 1))],
  ])('ditolak sebelum menyentuh database: %s', async (reason, bad) => {
    await expect(serviceWith().upload(bad)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { reason },
    });
    expect(await fixture.db.select().from(catalogImportRuns)).toHaveLength(0);
  });

  it('kutip yang tidak ditutup disebut barisnya', async () => {
    await expect(serviceWith().upload(command(`${CSV}"AW-B,Pipa`))).rejects.toMatchObject({
      details: { reason: 'file_unreadable', line: 3 },
    });
  });

  it('nama versi yang sudah dipakai ditolak, tanpa membedakan huruf besar', async () => {
    await serviceWith().upload(command(CSV));
    await expect(
      serviceWith().upload(command(CSV, { label: 'katalog 2027' })),
    ).rejects.toMatchObject({ details: { reason: 'label_taken' } });
  });

  it('impor yang putus tidak meninggalkan draft kosong yang bisa dipakai', async () => {
    class BrokenWriter extends MysqlCatalogWriter {
      override async insertRows(): Promise<void> {
        throw new Error('koneksi putus');
      }
    }
    await expect(
      serviceWith(new BrokenWriter({ db: fixture.db })).upload(command(CSV)),
    ).rejects.toThrow('koneksi putus');

    expect(await fixture.db.select().from(catalogVersions)).toHaveLength(0);
    const [run] = await fixture.db.select().from(catalogImportRuns);
    expect(run).toMatchObject({ status: 'failed', catalogVersionId: null });
    // Nama yang sama bisa dicoba lagi.
    expect(await serviceWith().upload(command(CSV))).toMatchObject({ rowsAccepted: 1 });
  });
});
