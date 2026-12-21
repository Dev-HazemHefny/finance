import type {
  JournalAuditEvent, JournalAuditListRequest, JournalDetails, JournalEntryListRequest, JournalQueryOptions, JournalSummary,
} from '@shared/contracts/types';
import type { PaginatedResult } from '@shared/types';
import type { AccountingAuthorizer } from './application/accountingPorts';

export interface JournalReadRepository {
  get(id: string): JournalDetails;
  list(request: JournalEntryListRequest): PaginatedResult<JournalSummary>;
  options(): JournalQueryOptions;
  auditHistory(request: JournalAuditListRequest): PaginatedResult<JournalAuditEvent>;
}

export class JournalQueryService implements JournalReadRepository {
  constructor(private readonly repository: JournalReadRepository, private readonly authorize: AccountingAuthorizer) {}

  get(id: string): JournalDetails {
    this.authorize('journal_entries.view');
    return this.repository.get(id);
  }

  list(request: JournalEntryListRequest): PaginatedResult<JournalSummary> {
    this.authorize('journal_entries.view');
    return this.repository.list(request);
  }

  options(): JournalQueryOptions {
    this.authorize('journal_entries.view');
    return this.repository.options();
  }

  auditHistory(request: JournalAuditListRequest): PaginatedResult<JournalAuditEvent> {
    this.authorize('audit_logs.view');
    return this.repository.auditHistory(request);
  }
}
