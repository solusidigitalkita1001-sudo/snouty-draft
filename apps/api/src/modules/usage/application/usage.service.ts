import {
  FIRST_TARGET_MONTH,
  monthOf,
  monthWindow,
  targetResults,
  type TargetResult,
  type UsageReader,
} from '../domain/usage.js';

export interface UsageReport {
  readonly month: string;
  readonly currentMonth: string;
  /** Bulan sebelum target berlaku: angkanya masih memuat percakapan uji. */
  readonly beforeTargets: boolean;
  readonly targets: readonly TargetResult[];
}

export class UsageService {
  constructor(
    private readonly reader: UsageReader,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** `null` bila bulannya tidak sah atau belum datang. */
  async report(requested?: string): Promise<UsageReport | null> {
    const currentMonth = monthOf(this.now());
    const month = requested ?? currentMonth;
    const window = monthWindow(month);
    if (window === null || month > currentMonth) return null;
    return {
      month,
      currentMonth,
      beforeTargets: month < FIRST_TARGET_MONTH,
      targets: targetResults(month, await this.reader.count(window.from, window.to)),
    };
  }
}
