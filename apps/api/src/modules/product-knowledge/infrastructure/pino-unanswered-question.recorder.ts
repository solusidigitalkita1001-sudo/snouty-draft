/**
 * Pencatat pertanyaan tak terjawab, ke log terstruktur — bukan ke tabel.
 *
 * Kalimat pengguna tidak dibutuhkan untuk memutuskan ambang 10% di kriteria adopsi
 * RAG, dan log tidak punya masa simpan yang bisa dijanjikan — jadi kalimatnya tidak
 * pernah ditulis di sini. Kalimat tak terjawab punya tempatnya sendiri sejak P41-01:
 * modul `unanswered`, tanpa identitas dan dihapus setelah sembilan puluh hari
 * (docs/PRIVACY.md §5).
 *
 * Yang dicatat hanya empat field, dan `catalogVersionId` ikut karena ia yang
 * menjelaskan kenapa rasionya berubah: kolom yang terisi di versi berikutnya
 * seharusnya menurunkan angkanya.
 */
import { Injectable } from '@nestjs/common';
import type { Logger } from 'pino';
import { LoggerService } from '../../../shared/logging/logger.service.js';
import {
  UNANSWERED_QUESTION_RECORDER,
  type UnansweredQuestion,
  type UnansweredQuestionRecorder,
} from '../domain/unanswered-question.port.js';

/** Satu nama peristiwa, supaya rasionya bisa dihitung dengan satu filter log. */
const EVENT = 'product_question.unanswered';

@Injectable()
export class PinoUnansweredQuestionRecorder implements UnansweredQuestionRecorder {
  private readonly log: Logger;

  constructor(logger: LoggerService) {
    this.log = logger.child({ module: 'product-knowledge' });
  }

  record(question: UnansweredQuestion): void {
    // `info`, bukan `warn`: kolom katalog yang kosong adalah keadaan yang sudah
    // diperkirakan dan ditangani, bukan kegagalan. Mencatatnya sebagai peringatan
    // akan membuat peringatan berhenti berarti apa pun.
    this.log.info(
      {
        event: EVENT,
        productId: question.productId,
        aspect: question.aspect,
        hasDocuments: question.hasDocuments,
        catalogVersionId: question.catalogVersionId,
      },
      'pertanyaan produk tidak terjawab katalog',
    );
  }
}

export const unansweredQuestionRecorderProvider = {
  provide: UNANSWERED_QUESTION_RECORDER,
  inject: [LoggerService],
  useFactory: (logger: LoggerService): UnansweredQuestionRecorder =>
    new PinoUnansweredQuestionRecorder(logger),
};
