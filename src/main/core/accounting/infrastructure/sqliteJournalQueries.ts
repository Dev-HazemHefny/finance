import type Database from 'better-sqlite3';
import type {
  JournalAuditEvent, JournalAuditListRequest, JournalDetails, JournalEntryListRequest, JournalQueryOptions, JournalSummary,
} from '@shared/contracts/types';
import { journalPostingBound } from '@shared/contracts/schemas';
import type { PaginatedResult } from '@shared/types';
import type { AccountingTransactions } from '../application/accountingPorts';
import type { AccountingSettingsRepository } from '../application/accountingSettingsService';
import { NotFoundError } from '../../errors/AppError';
import type { JournalReadRepository } from '../journalQueryService';

const postingTimestamp = "strftime('%Y-%m-%dT%H:%M:%fZ', j.posted_at)";
const sortColumns = {
  entryNumber: 'j.entry_number COLLATE NOCASE',
  entryDate: 'j.entry_date',
  accountingEffectiveDate: 'j.effective_date',
  createdAt: "strftime('%Y-%m-%dT%H:%M:%fZ', j.created_at)",
  postedAt: postingTimestamp,
  totalDebit: 'j.total_debit',
  totalCredit: 'j.total_credit',
  status: 'j.status',
  entryType: 'j.entry_type',
} as const;

const reversalConditions = {
  none: 'j.reversal_of_id IS NULL AND r.id IS NULL',
  original: 'r.id IS NOT NULL',
  pending: "COALESCE(r.status, CASE WHEN j.reversal_of_id IS NOT NULL THEN j.status END) = 'draft'",
  awaitingPosting: "COALESCE(r.status, CASE WHEN j.reversal_of_id IS NOT NULL THEN j.status END) = 'approved'",
  effective: "COALESCE(r.status, CASE WHEN j.reversal_of_id IS NOT NULL THEN j.status END) IN ('posted', 'reversed')",
} as const;

const journalColumns = `
  j.id, j.entry_number AS entryNumber, j.entry_date AS entryDate,
  j.effective_date AS accountingEffectiveDate, j.fiscal_year_id AS fiscalYearId,
  j.fiscal_period_id AS fiscalPeriodId, j.entry_type AS entryType,
  j.reference_number AS referenceNumber, j.description, j.status, j.source,
  j.source_reference AS sourceReference, j.created_by_id AS createdById,
  j.created_at AS createdAt, j.approved_by_id AS approvedById,
  j.approved_at AS approvedAt, j.posted_by_id AS postedById, j.posted_at AS postedAt,
  j.reversal_of_id AS reversalOfId, j.total_debit AS totalDebit,
  j.total_credit AS totalCredit, j.version, j.currency, j.updated_at AS updatedAt,
  COALESCE(y.name, j.fiscal_year_id) AS fiscalYearName,
  COALESCE(p.name, j.fiscal_period_id) AS fiscalPeriodName,
  COALESCE(c.full_name, c.username, j.created_by_id) AS creatorName,
  COALESCE(a.full_name, a.username) AS approverName, COALESCE(u.full_name, u.username) AS posterName,
  o.entry_number AS originalNumber, r.id AS reversalId, r.entry_number AS reversalNumber,
  r.status AS reversalStatus
`;

const journalRelations = `
  LEFT JOIN fiscal_years y ON y.id = j.fiscal_year_id
  LEFT JOIN fiscal_periods p ON p.id = j.fiscal_period_id
  LEFT JOIN users c ON c.id = j.created_by_id
  LEFT JOIN users a ON a.id = j.approved_by_id
  LEFT JOIN users u ON u.id = j.posted_by_id
  LEFT JOIN journal_entries o ON o.id = j.reversal_of_id
`;

const reversalJoin = 'LEFT JOIN journal_entries r ON r.reversal_of_id = j.id';

function normalize(value: string): string {
  return value.toLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f]|\u0640|\u0670/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064a');
}

function searchMatch(ascii: boolean, fields: string[]): string {
  if (ascii) {
    // The bound term contains no control characters, so it cannot span fields.
    return `instr(lower(concat_ws(char(31), ${fields.join(', ')})), @search) > 0`;
  }
  return `journal_contains(@search, ${fields.join(', ')}) = 1`;
}

function pagination(request: { page?: number; pageSize?: number }, total: number) {
  const pageSize = request.pageSize ?? 50;
  const totalPages = Math.ceil(total / pageSize);
  const page = Math.min(request.page ?? 1, Math.max(1, totalPages));
  return { total, page, pageSize, totalPages };
}

const searchRegistered = new WeakSet<Database.Database>();

export class SqliteJournalQueries implements JournalReadRepository {
  constructor(
    private readonly db: Database.Database,
    private readonly transactions: AccountingTransactions,
    private readonly settings: Pick<AccountingSettingsRepository, 'get'>,
  ) {
    if (!searchRegistered.has(db)) {
      db.function('journal_contains', { deterministic: true, varargs: true },
        (term: string, ...values: (string | null)[]) => values.some((value) => value !== null && normalize(value).includes(term)) ? 1 : 0);
      searchRegistered.add(db);
    }
  }

  get(id: string): JournalDetails {
    const result = this.db.prepare<[string], JournalDetails>(`
      SELECT ${journalColumns}, (
        SELECT l.reason FROM audit_logs l
        WHERE l.entity_type = 'journal_entry' AND l.entity_id = COALESCE(r.id, j.id)
          AND l.action = 'journal_reverse' AND l.result = 'success'
        ORDER BY l.timestamp DESC, l.rowid DESC LIMIT 1
      ) AS reversalReason FROM journal_entries j
      ${reversalJoin} ${journalRelations} WHERE j.id = ?
    `).get(id);
    if (!result) throw new NotFoundError('Journal entry');
    return result;
  }

  options(): JournalQueryOptions {
    const actors = this.db.prepare<[], JournalQueryOptions['actors'][number]>(`
      WITH actors(id) AS (
        SELECT created_by_id FROM journal_entries
        UNION SELECT approved_by_id FROM journal_entries
        UNION SELECT posted_by_id FROM journal_entries
      )
      SELECT actors.id, COALESCE(u.full_name, u.username, actors.id) AS name
      FROM actors LEFT JOIN users u ON u.id = actors.id
      WHERE actors.id IS NOT NULL
      ORDER BY name COLLATE NOCASE, actors.id
    `).all();
    return {
      actors,
      approvalRequired: this.settings.get('journal.approval_required') === 'true',
      segregationOfDuties: this.settings.get('journal.segregation_of_duties') === 'true',
    };
  }

  list(request: JournalEntryListRequest): PaginatedResult<JournalSummary> {
    const clauses: string[] = [];
    const params: Record<string, string | number> = {};
    const condition = (column: string, operator: string, key: keyof JournalEntryListRequest) => {
      const value = request[key];
      if (value === undefined) return;
      clauses.push(`${column} ${operator} @${key}`);
      params[key] = value;
    };
    condition('j.entry_date', '>=', 'fromDate');
    condition('j.entry_date', '<=', 'toDate');
    condition('j.effective_date', '>=', 'effectiveFrom');
    condition('j.effective_date', '<=', 'effectiveTo');
    condition('substr(j.created_at, 1, 10)', '>=', 'createdFrom');
    condition('substr(j.created_at, 1, 10)', '<=', 'createdTo');
    if (request.postedFrom) {
      clauses.push(`${postingTimestamp} >= @postedFrom`);
      params.postedFrom = journalPostingBound(request.postedFrom, 'start');
    }
    if (request.postedTo) {
      clauses.push(`${postingTimestamp} <= @postedTo`);
      params.postedTo = journalPostingBound(request.postedTo, 'end');
    }
    condition('j.fiscal_year_id', '=', 'fiscalYearId');
    condition('j.fiscal_period_id', '=', 'fiscalPeriodId');
    condition('j.status', '=', 'status');
    condition('j.entry_type', '=', 'entryType');
    condition('j.created_by_id', '=', 'createdById');
    condition('j.approved_by_id', '=', 'approvedById');
    condition('j.posted_by_id', '=', 'postedById');
    condition('j.total_debit', '>=', 'minDebit');
    condition('j.total_debit', '<=', 'maxDebit');
    condition('j.total_credit', '>=', 'minCredit');
    condition('j.total_credit', '<=', 'maxCredit');
    if (request.reversalState) clauses.push(reversalConditions[request.reversalState]);
    if (request.accountId) {
      clauses.push('EXISTS (SELECT 1 FROM journal_entry_lines l WHERE l.journal_entry_id = j.id AND l.account_id = @accountId)');
      params.accountId = request.accountId;
    }
    const search = request.search && normalize(request.search.trim());
    if (search) {
      params.search = search;
      const ascii = /^[ -~]+$/.test(search);
      clauses.push(`(
        ${searchMatch(ascii, ['j.entry_number', "'DRAFT-' || j.id", 'j.reference_number', 'j.description'])}
        OR EXISTS (
          SELECT 1 FROM journal_entry_lines l
          WHERE l.journal_entry_id = j.id AND (
            l.account_id IN (
              SELECT x.id FROM accounts x
              WHERE ${searchMatch(ascii, ['x.code', 'x.name_ar', 'x.name_en'])}
            )
            OR (l.description IS NOT NULL AND ${searchMatch(ascii, ['l.description'])})
          )
        )
      )`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const order = sortColumns[request.sortBy ?? 'entryDate'];
    const direction = request.sortDir === 'asc' ? 'ASC' : 'DESC';
    const nulls = request.sortBy === 'postedAt' ? `${postingTimestamp} IS NULL ASC, ` : '';
    const orderBy = `ORDER BY ${nulls}${order} ${direction}, j.created_at DESC, j.id DESC`;
    return this.transactions.read(() => {
      const filterJoin = request.reversalState ? reversalJoin : '';
      const total = this.db.prepare<[typeof params], number>(`
        SELECT COUNT(*) FROM journal_entries j ${filterJoin} ${where}
      `).pluck().get(params) ?? 0;
      const paging = pagination(request, total);
      const data = this.db.prepare<[typeof params], JournalSummary>(`
        WITH page_ids AS MATERIALIZED (
          SELECT j.id FROM journal_entries j ${filterJoin} ${where}
          ${orderBy} LIMIT @limit OFFSET @offset
        )
        SELECT ${journalColumns} FROM page_ids page
        JOIN journal_entries j ON j.id = page.id
        ${reversalJoin} ${journalRelations}
        ${orderBy}
      `).all({ ...params, limit: paging.pageSize, offset: (paging.page - 1) * paging.pageSize });
      return { ...paging, data };
    });
  }

  auditHistory(request: JournalAuditListRequest): PaginatedResult<JournalAuditEvent> {
    return this.transactions.read(() => {
      const where = "WHERE l.entity_type = 'journal_entry' AND l.entity_id = ?";
      const total = this.db.prepare<[string], number>(`
        SELECT COUNT(*) FROM audit_logs l ${where}
      `).pluck().get(request.id) ?? 0;
      const paging = pagination(request, total);
      const data = this.db.prepare<[string, number, number], JournalAuditEvent>(`
        SELECT l.id, l.user_id AS userId, COALESCE(u.full_name, u.username) AS actorName,
               l.action, l.module, l.entity_type AS entityType, l.entity_id AS entityId,
               l.previous_values AS previousValues, l.new_values AS newValues,
               l.timestamp, l.result, l.reason
        FROM audit_logs l LEFT JOIN users u ON u.id = l.user_id
        ${where}
        ORDER BY l.timestamp DESC, l.rowid DESC LIMIT ? OFFSET ?
      `).all(request.id, paging.pageSize, (paging.page - 1) * paging.pageSize);
      return { ...paging, data };
    });
  }
}
