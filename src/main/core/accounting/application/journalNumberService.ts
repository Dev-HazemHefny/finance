import { AccountingError, NotFoundError } from '../../errors/AppError';
import { formatJournalNumber, isJournalNumberFormat } from '../domain/journalNumber';

export interface JournalNumberRepository {
  yearStartDate(id: string): string | undefined;
  nextSequence(prefix: string, yearId: string, timestamp: string): bigint | undefined;
  inUse(number: string): boolean;
}

export class JournalNumberService {
  constructor(private readonly repository: JournalNumberRepository, private readonly readFormat: () => string) {}

  allocate(fiscalYearId: string): string {
    const startDate = this.repository.yearStartDate(fiscalYearId);
    if (!startDate) throw new NotFoundError('Fiscal year');
    const format = this.readFormat();
    if (!isJournalNumberFormat(format)) throw new AccountingError('Correct the journal number format before posting.');
    const prefix = format.split('{')[0] ?? 'JV-';
    const timestamp = new Date().toISOString();
    const year = startDate.slice(0, 4);
    for (;;) {
      const sequence = this.repository.nextSequence(prefix, fiscalYearId, timestamp);
      if (sequence === undefined) throw new AccountingError('Journal sequence is exhausted.');
      const number = formatJournalNumber(format, year, sequence);
      if (!this.repository.inUse(number)) return number;
    }
  }
}
