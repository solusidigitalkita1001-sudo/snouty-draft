/**
 * Lalu lintas uji (P42-52). Uji rutin sesudah rilis bertanya ke situs yang sama dengan pelanggan;
 * tanpa tanda ini ribuan percakapannya ikut terhitung di target pemakaian, data pasar, dan
 * pertanyaan tak terjawab.
 *
 * Tandanya hanya membuat permintaan TIDAK dicatat sebagai pemakaian. Jawaban, batas pesan, dan
 * hak akses tidak berubah, jadi orang luar yang mengirimnya tidak memperoleh apa pun.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const CHECK_TRAFFIC_HEADER = 'x-snouty-check';

const traffic = new AsyncLocalStorage<true>();

export function isCheckTraffic(): boolean {
  return traffic.getStore() === true;
}

export function asCheckTraffic<T>(work: () => T): T {
  return traffic.run(true, work);
}

@Injectable()
export class CheckTrafficMiddleware implements NestMiddleware {
  use(request: Request, _response: Response, next: NextFunction): void {
    if (request.headers[CHECK_TRAFFIC_HEADER] === '1') asCheckTraffic(next);
    else next();
  }
}
