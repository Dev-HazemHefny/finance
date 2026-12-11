import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  MAX_ACCOUNTING_LINE_AMOUNT,
  type CurrencyCode,
} from '@shared/types/money';
import type {
  Account,
  AccountNode,
  FiscalPeriod,
  FiscalYear,
  JournalEntry,
  JournalEntryDraftInput,
  JournalEntryLine,
  PaginatedResult,
} from '@shared/types';
import { NormalBalance } from '@shared/enums';
import { requireSession } from '../../ipc/session';
import {
  AccountingError,
  AlreadyExistsError,
  DuplicatePostingError,
  NotFoundError,
  PeriodLockedError,
  UnbalancedEntryError,
  ValidationError,
} from '../errors/AppError';

interface AccountRow {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  parentId: string | null;
  accountType: AccountCreateInput['accountType'];
  subtype: string | null;
  normalBalance: AccountCreateInput['normalBalance'];
  description: string | null;
  level: number;
  isPosting: number;
  isControlAccount: number;
  controlAccountCategory: string | null;
  isActive: number;
  reportGroupId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface FiscalYearRow {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: FiscalYear['status'];
  createdById: string | null;
  closedById: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface FiscalPeriodRow {
  id: string;
  fiscalYearId: string;
  name: string;
  sequence: number;
  startDate: string;
  endDate: string;
  status: FiscalPeriod['status'];
  lockedById: string | null;
  lockedAt: string | null;
  lockReason: string | null;
  closedById: string | null;
  closedAt: string | null;
  reopenedById: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  createdAt: string;
  updatedAt: string;
}

interface JournalEntryRow {
  id: string;
  entryNumber: string;
  entryDate: string;
  effectiveDate: string;
  fiscalYearId: string;
  fiscalPeriodId: string;
  entryType: JournalEntry['entryType'];
  referenceNumber: string | null;
  description: string | null;
  status: JournalEntry['status'];
  source: JournalEntry['source'];
  sourceReference: string | null;
  sourceDocumentKey: string | null;
  createdById: string;
  createdAt: string;
  approvedById: string | null;
  approvedAt: string | null;
  postedById: string | null;
  postedAt: string | null;
  reversalOfId: string | null;
  totalDebit: number;
  totalCredit: number;
  version: number;
  currency: CurrencyCode;
  updatedAt: string;
}

interface JournalLineRow {
  id: string;
  journalEntryId: string;
  lineNumber: number;
  accountId: string;
  accountCode: string | null;
  accountName: string | null;
  description: string | null;
  debitAmount: number;
  creditAmount: number;
  customerId: string | null;
  supplierId: string | null;
  reference: string | null;
  createdAt: string;
}

interface IntegrityResult {
  check: string;
  severity: 'error' | 'warning';
  affectedEntity: string;
  description: string;
  remediation: string;
}

export interface AccountCreateInput {
  code: string;
  nameAr: string;
  nameEn: string;
  parentId?: string;
  accountType: 'assets' | 'liabilities' | 'equity' | 'revenue' | 'expenses';
  subtype: string;
  normalBalance: 'debit' | 'credit';
  description?: string;
  isPosting: boolean;
  isControlAccount: boolean;
  controlAccountCategory?: 'accounts_receivable' | 'accounts_payable';
  isActive: boolean;
  reportGroupId?: string;
}

export type AccountUpdateInput = Partial<Omit<AccountCreateInput, 'code' | 'parentId' | 'controlAccountCategory' | 'reportGroupId'>> & {
  code?: string;
  parentId?: string | null;
  controlAccountCategory?: AccountCreateInput['controlAccountCategory'] | null;
  reportGroupId?: string | null;
};

export interface AccountListRequest {
  page?: number;
  pageSize?: number;
  search?: string;
  accountType?: AccountCreateInput['accountType'];
  active?: boolean;
  posting?: boolean;
}

export interface FiscalYearCreateInput {
  name: string;
  startDate: string;
  endDate: string;
}

export interface PeriodActionInput {
  id: string;
  reason?: string;
}

export interface JournalPostInput {
  id: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export interface JournalReverseInput {
  id: string;
  effectiveDate: string;
  reason: string;
  idempotencyKey?: string;
}

const ACCOUNT_SUBTYPES: Readonly<Record<AccountCreateInput['accountType'], readonly string[]>> = {
  assets: ['current_assets', 'non_current_assets', 'cash', 'accounts_receivable', 'inventory', 'prepaid_expenses', 'fixed_assets', 'contra_assets'],
  liabilities: ['current_liabilities', 'non_current_liabilities', 'accounts_payable', 'accrued_liabilities', 'deferred_revenue', 'loans'],
  equity: ['capital', 'retained_earnings', 'other_equity'],
  revenue: ['operating_revenue', 'other_income', 'contra_revenue'],
  expenses: ['cost_of_goods_sold', 'operating_expenses', 'other_expenses', 'tax_expenses'],
};

const ACCOUNT_TYPE_NORMAL_BALANCE: Readonly<Record<AccountCreateInput['accountType'], AccountCreateInput['normalBalance']>> = {
  assets: NormalBalance.DEBIT,
  liabilities: NormalBalance.CREDIT,
  equity: NormalBalance.CREDIT,
  revenue: NormalBalance.CREDIT,
  expenses: NormalBalance.DEBIT,
};

const JOURNAL_NUMBER_FORMAT = /^(?:[^{}]|\{year\})*\{sequence(?::6)?\}(?:[^{}]|\{year\})*$/;

function now(): string {
  return new Date().toISOString();
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function assertIsoDate(value: string, label: string): void {
  if (!isIsoDate(value)) throw new ValidationError(`${label} must be a valid YYYY-MM-DD date.`);
}

function toAccount(row: AccountRow): Account {
  return {
    id: row.id,
    code: row.code,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    ...(row.parentId ? { parentId: row.parentId } : {}),
    accountType: row.accountType as Account['accountType'],
    ...(row.subtype ? { subtype: row.subtype } : {}),
    normalBalance: row.normalBalance as Account['normalBalance'],
    ...(row.description ? { description: row.description } : {}),
    level: row.level,
    isPosting: row.isPosting === 1,
    isControlAccount: row.isControlAccount === 1,
    ...(row.controlAccountCategory ? {
      controlAccountCategory: row.controlAccountCategory as Account['controlAccountCategory'],
    } : {}),
    isActive: row.isActive === 1,
    ...(row.reportGroupId ? { reportGroupId: row.reportGroupId } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toFiscalYear(row: FiscalYearRow): FiscalYear {
  return {
    id: row.id,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
    ...(row.closedById ? { closedById: row.closedById } : {}),
    ...(row.closedAt ? { closedAt: row.closedAt } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toFiscalPeriod(row: FiscalPeriodRow): FiscalPeriod {
  return {
    id: row.id,
    fiscalYearId: row.fiscalYearId,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toJournalLine(row: JournalLineRow): JournalEntryLine {
  return {
    id: row.id,
    journalEntryId: row.journalEntryId,
    lineNumber: row.lineNumber,
    accountId: row.accountId,
    ...(row.accountCode ? { accountCode: row.accountCode } : {}),
    ...(row.accountName ? { accountName: row.accountName } : {}),
    ...(row.description ? { description: row.description } : {}),
    debitAmount: row.debitAmount,
    creditAmount: row.creditAmount,
    ...(row.customerId ? { customerId: row.customerId } : {}),
    ...(row.supplierId ? { supplierId: row.supplierId } : {}),
    ...(row.reference ? { reference: row.reference } : {}),
    createdAt: row.createdAt,
  };
}

function toJournalEntry(row: JournalEntryRow, lines?: JournalEntryLine[]): JournalEntry {
  return {
    id: row.id,
    entryNumber: row.entryNumber,
    entryDate: row.entryDate,
    accountingEffectiveDate: row.effectiveDate,
    fiscalYearId: row.fiscalYearId,
    fiscalPeriodId: row.fiscalPeriodId,
    entryType: row.entryType,
    ...(row.referenceNumber ? { referenceNumber: row.referenceNumber } : {}),
    ...(row.description ? { description: row.description } : {}),
    status: row.status,
    source: row.source,
    ...(row.sourceReference ? { sourceReference: row.sourceReference } : {}),
    createdById: row.createdById,
    createdAt: row.createdAt,
    ...(row.approvedById ? { approvedById: row.approvedById } : {}),
    ...(row.approvedAt ? { approvedAt: row.approvedAt } : {}),
    ...(row.postedById ? { postedById: row.postedById } : {}),
    ...(row.postedAt ? { postedAt: row.postedAt } : {}),
    ...(row.reversalOfId ? { reversalOfId: row.reversalOfId } : {}),
    totalDebit: row.totalDebit,
    totalCredit: row.totalCredit,
    version: row.version,
    currency: row.currency,
    updatedAt: row.updatedAt,
    ...(lines ? { lines } : {}),
  };
}

export class AccountingService {
  constructor(private readonly db: Database.Database) {}

  private audit(
    actorId: string,
    action: string,
    module: string,
    entityType: string,
    entityId: string,
    previousValues: unknown,
    newValues: unknown,
    result: 'success' | 'failure' = 'success',
    reason?: string,
  ): void {
    const timestamp = now();
    this.db.prepare(`
      INSERT INTO audit_logs (
        id, user_id, action, module, entity_type, entity_id,
        previous_values, new_values, timestamp, result, reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(), actorId, action, module, entityType, entityId,
      previousValues === undefined ? null : JSON.stringify(previousValues),
      newValues === undefined ? null : JSON.stringify(newValues),
      timestamp, result, reason ?? null, timestamp,
    );
  }

  private accountRow(id: string): AccountRow {
    const row = this.db.prepare<[string], AccountRow>(`
      SELECT id, code, name_ar AS nameAr, name_en AS nameEn, parent_id AS parentId,
             account_type AS accountType, subtype, normal_balance AS normalBalance,
             description, level, is_posting AS isPosting,
             is_control_account AS isControlAccount,
             control_account_category AS controlAccountCategory,
             is_active AS isActive, report_group_id AS reportGroupId,
             created_at AS createdAt, updated_at AS updatedAt
      FROM accounts WHERE id = ?
    `).get(id);
    if (!row) throw new NotFoundError('Account');
    return row;
  }

  private validateAccountInput(input: AccountCreateInput, parent?: AccountRow): void {
    if (!ACCOUNT_SUBTYPES[input.accountType].includes(input.subtype)) {
      throw new ValidationError(`Unsupported account subtype "${input.subtype}".`);
    }
    const expectedNormalBalance = input.subtype === 'contra_assets'
      ? 'credit'
      : input.subtype === 'contra_revenue'
        ? 'debit'
        : ACCOUNT_TYPE_NORMAL_BALANCE[input.accountType];
    if (input.normalBalance !== expectedNormalBalance) {
      throw new ValidationError(`Normal balance is not valid for ${input.accountType}.`);
    }
    if (parent && parent.accountType !== input.accountType) {
      throw new ValidationError('Child account type must match its parent.');
    }
    if (parent && parent.isPosting === 1) {
      throw new ValidationError('A posting account cannot have children.');
    }
    if (input.isControlAccount) {
      if (!input.controlAccountCategory) {
        throw new ValidationError('Control accounts require a control category.');
      }
      if (input.accountType !== 'assets' && input.accountType !== 'liabilities') {
        throw new ValidationError('Control accounts must be assets or liabilities.');
      }
      if (input.isPosting !== true) {
        throw new ValidationError('Control accounts must be posting accounts.');
      }
    } else if (input.controlAccountCategory) {
      throw new ValidationError('A control category requires a control account.');
    }
  }

  private recalculateAccountLevels(): void {
    const rows = this.db.prepare<[], { id: string; parentId: string | null }>(
      'SELECT id, parent_id AS parentId FROM accounts',
    ).all();
    const byId = new Map(rows.map((row) => [row.id, row]));
    const levelCache = new Map<string, number>();
    const calculate = (id: string, trail: Set<string>): number => {
      const cached = levelCache.get(id);
      if (cached !== undefined) return cached;
      if (trail.has(id)) throw new AccountingError('Circular account hierarchy detected.');
      const row = byId.get(id);
      if (!row) throw new NotFoundError('Parent account');
      const level = row.parentId ? calculate(row.parentId, new Set([...trail, id])) + 1 : 0;
      levelCache.set(id, level);
      return level;
    };
    const update = this.db.prepare('UPDATE accounts SET level = ?, updated_at = ? WHERE id = ?');
    const timestamp = now();
    for (const row of rows) update.run(calculate(row.id, new Set()), timestamp, row.id);
  }

  listAccounts(request: AccountListRequest): PaginatedResult<Account> {
    requireSession('accounts.view');
    const page = request.page ?? 1;
    const pageSize = Math.min(request.pageSize ?? 100, 100);
    const clauses = ['1 = 1'];
    const params: Array<string | number> = [];
    if (request.search) {
      clauses.push('(code LIKE ? OR name_en LIKE ? OR name_ar LIKE ?)');
      const pattern = `%${request.search}%`;
      params.push(pattern, pattern, pattern);
    }
    if (request.accountType) {
      clauses.push('account_type = ?');
      params.push(request.accountType);
    }
    if (request.active !== undefined) {
      clauses.push('is_active = ?');
      params.push(request.active ? 1 : 0);
    }
    if (request.posting !== undefined) {
      clauses.push('is_posting = ?');
      params.push(request.posting ? 1 : 0);
    }
    const where = clauses.join(' AND ');
    const total = this.db.prepare<[...Array<string | number>], number>(
      `SELECT COUNT(*) FROM accounts WHERE ${where}`,
    ).pluck().get(...params) ?? 0;
    const rows = this.db.prepare<[...Array<string | number>], AccountRow>(`
      SELECT id, code, name_ar AS nameAr, name_en AS nameEn, parent_id AS parentId,
             account_type AS accountType, subtype, normal_balance AS normalBalance,
             description, level, is_posting AS isPosting,
             is_control_account AS isControlAccount,
             control_account_category AS controlAccountCategory,
             is_active AS isActive, report_group_id AS reportGroupId,
             created_at AS createdAt, updated_at AS updatedAt
      FROM accounts WHERE ${where}
      ORDER BY code ASC LIMIT ? OFFSET ?
    `).all(...params, pageSize, (page - 1) * pageSize);
    return { data: rows.map(toAccount), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  getAccount(id: string): Account {
    requireSession('accounts.view');
    return toAccount(this.accountRow(id));
  }

  accountTree(): AccountNode[] {
    const accounts = this.listAccounts({ pageSize: 100 }).data;
    const byId = new Map(accounts.map((account) => [account.id, { ...account, children: [] as AccountNode[] }]));
    const roots: AccountNode[] = [];
    for (const account of byId.values()) {
      if (account.parentId) {
        byId.get(account.parentId)?.children?.push(account);
      } else {
        roots.push(account);
      }
    }
    return roots;
  }

  createAccount(input: AccountCreateInput): Account {
    const { user } = requireSession('accounts.create');
    if (this.db.prepare<[string], number>('SELECT EXISTS(SELECT 1 FROM accounts WHERE code = ?)').pluck().get(input.code)) {
      throw new AlreadyExistsError('Account code');
    }
    const parent = input.parentId ? this.accountRow(input.parentId) : undefined;
    this.validateAccountInput(input, parent);
    const id = crypto.randomUUID();
    const timestamp = now();
    const level = parent ? parent.level + 1 : 0;
    const account = this.db.transaction(() => {
      this.db.prepare(`
        INSERT INTO accounts (
          id, code, name_ar, name_en, parent_id, account_type, subtype,
          normal_balance, description, level, is_posting, is_control_account,
          control_account_category, is_active, report_group_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, input.code, input.nameAr, input.nameEn, input.parentId ?? null,
        input.accountType, input.subtype, input.normalBalance, input.description ?? null,
        level, input.isPosting ? 1 : 0, input.isControlAccount ? 1 : 0,
        input.controlAccountCategory ?? null, input.isActive ? 1 : 0,
        input.reportGroupId ?? null, timestamp, timestamp,
      );
      this.audit(user.id, 'account_create', 'accounts', 'account', id, undefined, input);
      return toAccount(this.accountRow(id));
    }).immediate();
    return account;
  }

  updateAccount(id: string, patch: AccountUpdateInput): Account {
    return this.db.transaction(() => {
      const { user } = requireSession('accounts.update');
      const current = this.accountRow(id);
      if (patch.isActive !== undefined && patch.isActive !== (current.isActive === 1)) {
        throw new AccountingError('Use the account activation or deactivation operation.');
      }
      const next: AccountRow = {
        ...current,
        ...(patch.code !== undefined ? { code: patch.code } : {}),
        ...(patch.nameAr !== undefined ? { nameAr: patch.nameAr } : {}),
        ...(patch.nameEn !== undefined ? { nameEn: patch.nameEn } : {}),
        ...(patch.parentId !== undefined ? { parentId: patch.parentId ?? null } : {}),
        ...(patch.accountType !== undefined ? { accountType: patch.accountType } : {}),
        ...(patch.subtype !== undefined ? { subtype: patch.subtype } : {}),
        ...(patch.normalBalance !== undefined ? { normalBalance: patch.normalBalance } : {}),
        ...(patch.description !== undefined ? { description: patch.description ?? null } : {}),
        ...(patch.isPosting !== undefined ? { isPosting: patch.isPosting ? 1 : 0 } : {}),
        ...(patch.isControlAccount !== undefined ? { isControlAccount: patch.isControlAccount ? 1 : 0 } : {}),
        ...(patch.controlAccountCategory !== undefined ? { controlAccountCategory: patch.controlAccountCategory ?? null } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive ? 1 : 0 } : {}),
        ...(patch.reportGroupId !== undefined ? { reportGroupId: patch.reportGroupId ?? null } : {}),
      };
      const hasHistory = this.db.prepare<[string], number>(
        'SELECT EXISTS(SELECT 1 FROM journal_entry_lines WHERE account_id = ?)',
      ).pluck().get(id) === 1;
      if (hasHistory && (
        (patch.accountType && patch.accountType !== current.accountType)
        || (patch.normalBalance && patch.normalBalance !== current.normalBalance)
        || (patch.subtype !== undefined && patch.subtype !== current.subtype)
        || (patch.reportGroupId !== undefined && patch.reportGroupId !== current.reportGroupId)
        || (patch.parentId !== undefined && patch.parentId !== current.parentId)
        || (patch.isPosting !== undefined && patch.isPosting !== (current.isPosting === 1))
      )) {
        throw new AccountingError('Financial history prevents unsafe account reclassification or reparenting.');
      }
      const parent = next.parentId ? this.accountRow(next.parentId) : undefined;
      const input: AccountCreateInput = {
        code: next.code,
        nameAr: next.nameAr,
        nameEn: next.nameEn,
        ...(next.parentId ? { parentId: next.parentId } : {}),
        accountType: next.accountType,
        subtype: next.subtype ?? '',
        normalBalance: next.normalBalance,
        ...(next.description ? { description: next.description } : {}),
        isPosting: next.isPosting === 1,
        isControlAccount: next.isControlAccount === 1,
        ...(next.controlAccountCategory ? { controlAccountCategory: next.controlAccountCategory as AccountCreateInput['controlAccountCategory'] } : {}),
        isActive: next.isActive === 1,
        ...(next.reportGroupId ? { reportGroupId: next.reportGroupId } : {}),
      };
      this.validateAccountInput(input, parent);
      const timestamp = now();
      this.db.prepare(`
        UPDATE accounts SET code = ?, name_ar = ?, name_en = ?, parent_id = ?,
          account_type = ?, subtype = ?, normal_balance = ?, description = ?,
          is_posting = ?, is_control_account = ?, control_account_category = ?,
          is_active = ?, report_group_id = ?, updated_at = ?
        WHERE id = ?
      `).run(
        next.code, next.nameAr, next.nameEn, next.parentId ?? null,
        next.accountType, next.subtype ?? null, next.normalBalance, next.description ?? null,
        next.isPosting, next.isControlAccount, next.controlAccountCategory ?? null,
        next.isActive, next.reportGroupId ?? null, timestamp, id,
      );
      this.recalculateAccountLevels();
      this.audit(user.id, 'account_update', 'accounts', 'account', id, current, next);
      return toAccount(this.accountRow(id));
    }).immediate();
  }

  setAccountActive(id: string, active: boolean): Account {
    const permission = active ? 'accounts.reactivate' : 'accounts.deactivate';
    const { user } = requireSession(permission);
    const current = this.accountRow(id);
    const timestamp = now();
    return this.db.transaction(() => {
      this.db.prepare('UPDATE accounts SET is_active = ?, updated_at = ? WHERE id = ?')
        .run(active ? 1 : 0, timestamp, id);
      this.audit(user.id, active ? 'account_reactivate' : 'account_deactivate', 'accounts', 'account', id, current, { isActive: active });
      return toAccount(this.accountRow(id));
    }).immediate();
  }

  deleteAccount(id: string): void {
    const { user } = requireSession('accounts.delete');
    const current = this.accountRow(id);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
      this.audit(user.id, 'account_delete', 'accounts', 'account', id, current, undefined);
    }).immediate();
  }

  initializeAccountTemplate(): { created: number } {
    const { user } = requireSession('accounts.create');
    const timestamp = now();
    const templates = this.db.prepare<[], {
      code: string;
      nameAr: string;
      nameEn: string;
      parentCode: string | null;
      accountType: Account['accountType'];
      subtype: string;
      normalBalance: Account['normalBalance'];
      isPosting: number;
      controlAccountCategory: AccountCreateInput['controlAccountCategory'] | null;
    }>(`
      SELECT code, name_ar AS nameAr, name_en AS nameEn, parent_code AS parentCode,
             account_type AS accountType, subtype, normal_balance AS normalBalance,
             is_posting AS isPosting,
             control_account_category AS controlAccountCategory
      FROM account_templates WHERE is_active = 1 ORDER BY sort_order
    `).all();
    const existing = this.db.prepare<[string], number>('SELECT EXISTS(SELECT 1 FROM accounts WHERE code = ?)').pluck();
    const insert = this.db.prepare(`
      INSERT INTO accounts (
        id, code, name_ar, name_en, parent_id, account_type, subtype,
        normal_balance, level, is_posting, is_control_account,
        control_account_category, is_active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    let created = 0;
    this.db.transaction(() => {
      const codeToId = new Map<string, string>();
      for (const template of templates) {
        if (existing.get(template.code) === 1) {
          const id = this.db.prepare<[string], string>('SELECT id FROM accounts WHERE code = ?').pluck().get(template.code);
          if (id) codeToId.set(template.code, id);
          continue;
        }
        const parentId = template.parentCode ? codeToId.get(template.parentCode) : undefined;
        if (template.parentCode && !parentId) throw new AccountingError('Account template parent was not initialized.');
        const id = crypto.randomUUID();
        const level = parentId ? this.accountRow(parentId).level + 1 : 0;
        insert.run(
          id, template.code, template.nameAr, template.nameEn, parentId ?? null,
          template.accountType, template.subtype, template.normalBalance,
          level, template.isPosting,
          template.controlAccountCategory ? 1 : 0,
          template.controlAccountCategory, timestamp, timestamp,
        );
        codeToId.set(template.code, id);
        created += 1;
      }
      this.audit(user.id, 'account_template_initialize', 'accounts', 'account_template', 'default', undefined, { created });
    }).immediate();
    return { created };
  }

  listFiscalYears(): FiscalYear[] {
    requireSession('fiscal_years.view');
    return this.db.prepare<[], FiscalYearRow>(`
      SELECT id, name, start_date AS startDate, end_date AS endDate, status,
             created_by_id AS createdById, closed_by_id AS closedById,
             closed_at AS closedAt, created_at AS createdAt, updated_at AS updatedAt
      FROM fiscal_years ORDER BY start_date DESC
    `).all().map(toFiscalYear);
  }

  getFiscalYear(id: string): FiscalYear {
    requireSession('fiscal_years.view');
    const row = this.db.prepare<[string], FiscalYearRow>(`
      SELECT id, name, start_date AS startDate, end_date AS endDate, status,
             created_by_id AS createdById, closed_by_id AS closedById,
             closed_at AS closedAt, created_at AS createdAt, updated_at AS updatedAt
      FROM fiscal_years WHERE id = ?
    `).get(id);
    if (!row) throw new NotFoundError('Fiscal year');
    return toFiscalYear(row);
  }

  createFiscalYear(input: FiscalYearCreateInput): FiscalYear {
    const { user } = requireSession('fiscal_years.create');
    assertIsoDate(input.startDate, 'Start date');
    assertIsoDate(input.endDate, 'End date');
    if (input.startDate > input.endDate) throw new ValidationError('Fiscal year start date must not follow its end date.');
    const timestamp = now();
    const id = crypto.randomUUID();
    return this.db.transaction(() => {
      this.db.prepare(`
        INSERT INTO fiscal_years (
          id, name, start_date, end_date, status, created_by_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'open', ?, ?, ?)
      `).run(id, input.name, input.startDate, input.endDate, user.id, timestamp, timestamp);
      this.audit(user.id, 'fiscal_year_create', 'fiscal_years', 'fiscal_year', id, undefined, input);
      const row = this.db.prepare<[string], FiscalYearRow>(`
        SELECT id, name, start_date AS startDate, end_date AS endDate, status,
               created_by_id AS createdById, closed_by_id AS closedById,
               closed_at AS closedAt, created_at AS createdAt, updated_at AS updatedAt
        FROM fiscal_years WHERE id = ?
      `).get(id);
      if (!row) throw new NotFoundError('Fiscal year');
      return toFiscalYear(row);
    }).immediate();
  }

  updateFiscalYear(id: string, patch: Partial<FiscalYearCreateInput>): FiscalYear {
    const { user } = requireSession('fiscal_years.update');
    const current = this.db.prepare<[string], FiscalYearRow>(`
      SELECT id, name, start_date AS startDate, end_date AS endDate, status,
             created_by_id AS createdById, closed_by_id AS closedById,
             closed_at AS closedAt, created_at AS createdAt, updated_at AS updatedAt
      FROM fiscal_years WHERE id = ?
    `).get(id);
    if (!current) throw new NotFoundError('Fiscal year');
    const next = {
      name: patch.name ?? current.name,
      startDate: patch.startDate ?? current.startDate,
      endDate: patch.endDate ?? current.endDate,
    };
    assertIsoDate(next.startDate, 'Start date');
    assertIsoDate(next.endDate, 'End date');
    if (next.startDate > next.endDate) throw new ValidationError('Fiscal year start date must not follow its end date.');
    if (next.startDate !== current.startDate || next.endDate !== current.endDate) {
      if (this.db.prepare<[string], number>('SELECT EXISTS(SELECT 1 FROM journal_entries WHERE fiscal_year_id = ?)').pluck().get(id)) {
        throw new AccountingError('Fiscal year boundaries cannot be changed after journal entries exist.');
      }
      const invalidPeriods = this.db.prepare<[string, string, string], number>(`
        SELECT EXISTS(
          SELECT 1 FROM fiscal_periods
          WHERE fiscal_year_id = ? AND (start_date < ? OR end_date > ?)
        )
      `).pluck().get(id, next.startDate, next.endDate);
      if (invalidPeriods) throw new AccountingError('Fiscal year boundaries would invalidate existing periods.');
    }
    const timestamp = now();
    return this.db.transaction(() => {
      this.db.prepare(`
        UPDATE fiscal_years SET name = ?, start_date = ?, end_date = ?, updated_at = ?
        WHERE id = ?
      `).run(next.name, next.startDate, next.endDate, timestamp, id);
      this.audit(user.id, 'fiscal_year_update', 'fiscal_years', 'fiscal_year', id, current, next);
      const row = this.db.prepare<[string], FiscalYearRow>(`
        SELECT id, name, start_date AS startDate, end_date AS endDate, status,
               created_by_id AS createdById, closed_by_id AS closedById,
               closed_at AS closedAt, created_at AS createdAt, updated_at AS updatedAt
        FROM fiscal_years WHERE id = ?
      `).get(id);
      if (!row) throw new NotFoundError('Fiscal year');
      return toFiscalYear(row);
    }).immediate();
  }

  listFiscalPeriods(fiscalYearId?: string): FiscalPeriod[] {
    requireSession('periods.view');
    const rows = fiscalYearId
      ? this.db.prepare<[string], FiscalPeriodRow>(`
          SELECT * FROM (
            SELECT id, fiscal_year_id AS fiscalYearId, name, sequence, start_date AS startDate,
                   end_date AS endDate, status, locked_by_id AS lockedById,
                   locked_at AS lockedAt, lock_reason AS lockReason,
                   closed_by_id AS closedById, closed_at AS closedAt,
                   reopened_by_id AS reopenedById, reopened_at AS reopenedAt,
                   reopen_reason AS reopenReason, created_at AS createdAt, updated_at AS updatedAt
            FROM fiscal_periods WHERE fiscal_year_id = ?
          ) ORDER BY sequence
        `,).all(fiscalYearId)
      : this.db.prepare<[], FiscalPeriodRow>(`
          SELECT id, fiscal_year_id AS fiscalYearId, name, sequence, start_date AS startDate,
                 end_date AS endDate, status, locked_by_id AS lockedById,
                 locked_at AS lockedAt, lock_reason AS lockReason,
                 closed_by_id AS closedById, closed_at AS closedAt,
                 reopened_by_id AS reopenedById, reopened_at AS reopenedAt,
                 reopen_reason AS reopenReason, created_at AS createdAt, updated_at AS updatedAt
          FROM fiscal_periods ORDER BY start_date
        `).all();
    return rows.map(toFiscalPeriod);
  }

  generateFiscalPeriods(fiscalYearId: string): FiscalPeriod[] {
    const { user } = requireSession('periods.create');
    const year = this.db.prepare<[string], FiscalYearRow>(`
      SELECT id, name, start_date AS startDate, end_date AS endDate, status,
             created_by_id AS createdById, closed_by_id AS closedById,
             closed_at AS closedAt, created_at AS createdAt, updated_at AS updatedAt
      FROM fiscal_years WHERE id = ?
    `).get(fiscalYearId);
    if (!year) throw new NotFoundError('Fiscal year');
    if (this.db.prepare<[string], number>('SELECT EXISTS(SELECT 1 FROM fiscal_periods WHERE fiscal_year_id = ?)').pluck().get(fiscalYearId)) {
      throw new AlreadyExistsError('Accounting periods');
    }
    const start = new Date(`${year.startDate}T00:00:00Z`);
    const end = new Date(`${year.endDate}T00:00:00Z`);
    const periods: Array<{ id: string; name: string; startDate: string; endDate: string; sequence: number }> = [];
    let cursor = new Date(start);
    let sequence = 1;
    while (cursor <= end) {
      const periodStart = new Date(cursor);
      const nextMonth = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
      const periodEnd = new Date(Math.min(end.valueOf(), nextMonth.valueOf() - 86400000));
      periods.push({
        id: crypto.randomUUID(),
        name: periodStart.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
        startDate: periodStart.toISOString().slice(0, 10),
        endDate: periodEnd.toISOString().slice(0, 10),
        sequence,
      });
      cursor = nextMonth;
      sequence += 1;
    }
    const timestamp = now();
    this.db.transaction(() => {
      const insert = this.db.prepare(`
        INSERT INTO fiscal_periods (
          id, fiscal_year_id, name, sequence, start_date, end_date, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)
      `);
      for (const period of periods) {
        insert.run(period.id, fiscalYearId, period.name, period.sequence, period.startDate, period.endDate, timestamp, timestamp);
      }
      this.audit(user.id, 'period_generate', 'periods', 'fiscal_year', fiscalYearId, undefined, { count: periods.length });
    }).immediate();
    return this.listFiscalPeriods(fiscalYearId);
  }

  updatePeriodStatus(input: PeriodActionInput, target: 'open' | 'locked' | 'closed'): FiscalPeriod {
    return this.db.transaction(() => {
      if (target !== 'open' && !input.reason?.trim()) throw new ValidationError('A reason is required for this period action.');
      if (target === 'open' && !input.reason?.trim()) throw new ValidationError('A reopening reason is required.');
      const row = this.db.prepare<[string], FiscalPeriodRow>(`
        SELECT id, fiscal_year_id AS fiscalYearId, name, sequence, start_date AS startDate,
               end_date AS endDate, status, locked_by_id AS lockedById,
               locked_at AS lockedAt, lock_reason AS lockReason,
               closed_by_id AS closedById, closed_at AS closedAt,
               reopened_by_id AS reopenedById, reopened_at AS reopenedAt,
               reopen_reason AS reopenReason, created_at AS createdAt, updated_at AS updatedAt
        FROM fiscal_periods WHERE id = ?
      `).get(input.id);
      if (!row) throw new NotFoundError('Accounting period');
      const permission = target === 'open'
        ? (row.status === 'closed' ? 'periods.reopen' : 'periods.unlock')
        : target === 'locked' ? 'periods.lock' : 'periods.close';
      const { user } = requireSession(permission);
      if (row.status === target) return toFiscalPeriod(row);
      if (row.status === 'closed' && target !== 'open') throw new AccountingError('Closed periods can only be reopened.');
      const timestamp = now();
      if (target === 'locked') {
        this.db.prepare(`
          UPDATE fiscal_periods SET status = 'locked', locked_by_id = ?, locked_at = ?, lock_reason = ?, updated_at = ?
          WHERE id = ?
        `).run(user.id, timestamp, input.reason, timestamp, input.id);
      } else if (target === 'closed') {
        this.db.prepare(`
          UPDATE fiscal_periods SET status = 'closed', closed_by_id = ?, closed_at = ?, updated_at = ?
          WHERE id = ?
        `).run(user.id, timestamp, timestamp, input.id);
      } else {
        this.db.prepare(`
          UPDATE fiscal_periods SET status = 'open', reopened_by_id = ?, reopened_at = ?, reopen_reason = ?, updated_at = ?
          WHERE id = ?
        `).run(user.id, timestamp, input.reason, timestamp, input.id);
      }
      this.audit(user.id, `period_${target}`, 'periods', 'fiscal_period', input.id, row, { status: target, reason: input.reason }, 'success', input.reason);
      const updated = this.db.prepare<[string], FiscalPeriodRow>(`
        SELECT id, fiscal_year_id AS fiscalYearId, name, sequence, start_date AS startDate,
               end_date AS endDate, status, locked_by_id AS lockedById,
               locked_at AS lockedAt, lock_reason AS lockReason,
               closed_by_id AS closedById, closed_at AS closedAt,
               reopened_by_id AS reopenedById, reopened_at AS reopenedAt,
               reopen_reason AS reopenReason, created_at AS createdAt, updated_at AS updatedAt
        FROM fiscal_periods WHERE id = ?
      `).get(input.id);
      if (!updated) throw new NotFoundError('Accounting period');
      return toFiscalPeriod(updated);
    }).immediate();
  }

  private journalRow(id: string): JournalEntryRow {
    const row = this.db.prepare<[string], JournalEntryRow>(`
      SELECT id, entry_number AS entryNumber, entry_date AS entryDate,
             effective_date AS effectiveDate, fiscal_year_id AS fiscalYearId,
             fiscal_period_id AS fiscalPeriodId, entry_type AS entryType,
             reference_number AS referenceNumber, description, status, source,
             source_reference AS sourceReference, source_document_key AS sourceDocumentKey,
             created_by_id AS createdById, created_at AS createdAt,
             approved_by_id AS approvedById, approved_at AS approvedAt,
             posted_by_id AS postedById, posted_at AS postedAt,
             reversal_of_id AS reversalOfId, total_debit AS totalDebit,
             total_credit AS totalCredit, version, currency, updated_at AS updatedAt
      FROM journal_entries WHERE id = ?
    `).get(id);
    if (!row) throw new NotFoundError('Journal entry');
    return row;
  }

  private journalLines(id: string): JournalEntryLine[] {
    return this.db.prepare<[string], JournalLineRow>(`
      SELECT l.id, l.journal_entry_id AS journalEntryId, l.line_number AS lineNumber,
             l.account_id AS accountId, a.code AS accountCode,
             a.name_en AS accountName, l.description, l.debit_amount AS debitAmount,
             l.credit_amount AS creditAmount, l.customer_id AS customerId,
             l.supplier_id AS supplierId, l.reference, l.created_at AS createdAt
      FROM journal_entry_lines l
      LEFT JOIN accounts a ON a.id = l.account_id
      WHERE l.journal_entry_id = ?
      ORDER BY l.line_number
    `).all(id).map(toJournalLine);
  }

  getJournalEntry(id: string): JournalEntry {
    requireSession('journal_entries.view');
    return toJournalEntry(this.journalRow(id), this.journalLines(id));
  }

  listJournalEntries(request: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: 'draft' | 'approved' | 'posted' | 'reversed';
    entryType?: JournalEntryDraftInput['entryType'];
    fromDate?: string;
    toDate?: string;
  }): PaginatedResult<JournalEntry> {
    requireSession('journal_entries.view');
    const page = request.page ?? 1;
    const pageSize = Math.min(request.pageSize ?? 50, 100);
    const clauses = ['1 = 1'];
    const params: Array<string | number> = [];
    if (request.search) {
      clauses.push('(entry_number LIKE ? OR reference_number LIKE ? OR description LIKE ?)');
      const pattern = `%${request.search}%`;
      params.push(pattern, pattern, pattern);
    }
    if (request.status) {
      clauses.push('status = ?');
      params.push(request.status);
    }
    if (request.entryType) {
      clauses.push('entry_type = ?');
      params.push(request.entryType);
    }
    if (request.fromDate) {
      clauses.push('entry_date >= ?');
      params.push(request.fromDate);
    }
    if (request.toDate) {
      clauses.push('entry_date <= ?');
      params.push(request.toDate);
    }
    const where = clauses.join(' AND ');
    const total = this.db.prepare<[...Array<string | number>], number>(
      `SELECT COUNT(*) FROM journal_entries WHERE ${where}`,
    ).pluck().get(...params) ?? 0;
    const rows = this.db.prepare<[...Array<string | number>], JournalEntryRow>(`
      SELECT id, entry_number AS entryNumber, entry_date AS entryDate,
             effective_date AS effectiveDate, fiscal_year_id AS fiscalYearId,
             fiscal_period_id AS fiscalPeriodId, entry_type AS entryType,
             reference_number AS referenceNumber, description, status, source,
             source_reference AS sourceReference, source_document_key AS sourceDocumentKey,
             created_by_id AS createdById, created_at AS createdAt,
             approved_by_id AS approvedById, approved_at AS approvedAt,
             posted_by_id AS postedById, posted_at AS postedAt,
             reversal_of_id AS reversalOfId, total_debit AS totalDebit,
             total_credit AS totalCredit, version, currency, updated_at AS updatedAt
      FROM journal_entries WHERE ${where}
      ORDER BY entry_date DESC, created_at DESC LIMIT ? OFFSET ?
    `).all(...params, pageSize, (page - 1) * pageSize);
    return { data: rows.map((row) => toJournalEntry(row)), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  private resolvePeriod(effectiveDate: string): FiscalPeriodRow {
    assertIsoDate(effectiveDate, 'Accounting effective date');
    const period = this.db.prepare<[string], FiscalPeriodRow>(`
      SELECT id, fiscal_year_id AS fiscalYearId, name, sequence,
             start_date AS startDate, end_date AS endDate, status,
             locked_by_id AS lockedById, locked_at AS lockedAt, lock_reason AS lockReason,
             closed_by_id AS closedById, closed_at AS closedAt,
             reopened_by_id AS reopenedById, reopened_at AS reopenedAt,
             reopen_reason AS reopenReason, created_at AS createdAt, updated_at AS updatedAt
      FROM fiscal_periods WHERE ? BETWEEN start_date AND end_date
      LIMIT 1
    `).get(effectiveDate);
    if (!period) throw new AccountingError('No accounting period covers the effective date.');
    return period;
  }

  private validateLines(lines: JournalEntryDraftInput['lines'], allowEmpty: boolean, reversal = false): { debit: bigint; credit: bigint } {
    if (!allowEmpty && lines.length < 2) throw new ValidationError('A journal entry requires at least two lines.');
    const lineNumbers = new Set<number>();
    let debit = 0n;
    let credit = 0n;
    for (const line of lines) {
      if (lineNumbers.has(line.lineNumber)) throw new ValidationError(`Duplicate journal line number ${line.lineNumber}.`);
      lineNumbers.add(line.lineNumber);
      if (!Number.isInteger(line.lineNumber) || line.lineNumber < 1) {
        throw new ValidationError('Journal line numbers must be positive integers.');
      }
      if (!Number.isSafeInteger(line.debitAmount) || !Number.isSafeInteger(line.creditAmount)
        || line.debitAmount < 0 || line.creditAmount < 0
        || !((line.debitAmount > 0 && line.creditAmount === 0) || (line.debitAmount === 0 && line.creditAmount > 0))) {
        throw new ValidationError('Each journal line must have exactly one positive debit or credit amount.');
      }
      if (line.debitAmount > MAX_ACCOUNTING_LINE_AMOUNT || line.creditAmount > MAX_ACCOUNTING_LINE_AMOUNT) {
        throw new ValidationError('Journal line amount exceeds the supported maximum.');
      }
      const account = this.accountRow(line.accountId);
      if (account.isPosting !== 1 || (!reversal && !account.isActive)) {
        throw new AccountingError('Every journal line must use an active posting account.');
      }
      if (account.isControlAccount === 1) {
        if (!reversal) throw new AccountingError('Control accounts require a supported subsidiary ledger workflow.');
      } else if (line.customerId || line.supplierId) {
        throw new AccountingError('Customer or supplier references are only valid for control accounts.');
      }
      debit += BigInt(line.debitAmount);
      credit += BigInt(line.creditAmount);
      if (debit > BigInt(Number.MAX_SAFE_INTEGER) || credit > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new AccountingError('Journal total exceeds the supported safe integer range.');
      }
    }
    return { debit, credit };
  }

  private writeLines(entryId: string, lines: JournalEntryDraftInput['lines']): void {
    const insert = this.db.prepare(`
      INSERT INTO journal_entry_lines (
        id, journal_entry_id, line_number, account_id, description,
        debit_amount, credit_amount, customer_id, supplier_id, reference, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const timestamp = now();
    for (const line of lines) {
      insert.run(
        crypto.randomUUID(), entryId, line.lineNumber, line.accountId,
        line.description ?? null, line.debitAmount, line.creditAmount,
        line.customerId ?? null, line.supplierId ?? null, line.reference ?? null, timestamp,
      );
    }
  }

  createJournalDraft(input: JournalEntryDraftInput): JournalEntry {
    return this.db.transaction(() => {
      const { user } = requireSession('journal_entries.create');
      this.assertManualEntryType(input.entryType);
      assertIsoDate(input.entryDate, 'Entry date');
      const period = this.resolvePeriod(input.accountingEffectiveDate);
      if (period.fiscalYearId !== input.fiscalYearId || period.id !== input.fiscalPeriodId) {
        throw new ValidationError('Fiscal year and period do not match the accounting effective date.');
      }
      const totals = this.validateLines(input.lines, true);
      const timestamp = now();
      const id = crypto.randomUUID();
      const entryNumber = `DRAFT-${id}`;
      this.db.prepare(`
        INSERT INTO journal_entries (
          id, entry_number, entry_date, posting_date, effective_date,
          fiscal_year_id, fiscal_period_id, entry_type, reference_number,
          description, status, source, source_reference, source_document_key,
          created_by_id, created_at, total_debit, total_credit, version,
          currency, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'manual', ?, ?, ?, ?, ?, ?, 1, 'EGP', ?)
      `).run(
        id, entryNumber, input.entryDate, input.accountingEffectiveDate,
        input.accountingEffectiveDate, input.fiscalYearId, input.fiscalPeriodId,
        input.entryType, input.referenceNumber ?? null, input.description ?? null,
        input.referenceNumber ?? null, null,
        user.id, timestamp, Number(totals.debit), Number(totals.credit), timestamp,
      );
      this.writeLines(id, input.lines);
      this.audit(user.id, 'journal_create', 'journal_entries', 'journal_entry', id, undefined, {
        entryNumber, status: 'draft', totalDebit: totals.debit.toString(), totalCredit: totals.credit.toString(),
      });
      return toJournalEntry(this.journalRow(id), this.journalLines(id));
    }).immediate();
  }

  private assertManualEntryType(type: JournalEntryDraftInput['entryType']): void {
    if (type !== 'general' && type !== 'adjustment') {
      throw new AccountingError('This entry type requires a dedicated accounting workflow.');
    }
  }

  updateJournalDraft(id: string, input: JournalEntryDraftInput, expectedVersion?: number): JournalEntry {
    const { user } = requireSession('journal_entries.update');
    this.assertManualEntryType(input.entryType);
    return this.db.transaction(() => {
      const current = this.journalRow(id);
      if (current.source !== 'manual' || current.reversalOfId) {
        throw new AccountingError('System-generated journals cannot be edited manually.');
      }
      if (expectedVersion !== undefined && current.version !== expectedVersion) {
        throw new AccountingError('Journal entry changed since it was loaded.');
      }
      if (current.status !== 'draft' && current.status !== 'approved') {
        throw new AccountingError('Only draft or approved entries can be edited.');
      }
      assertIsoDate(input.entryDate, 'Entry date');
      const period = this.resolvePeriod(input.accountingEffectiveDate);
      if (period.fiscalYearId !== input.fiscalYearId || period.id !== input.fiscalPeriodId) {
        throw new ValidationError('Fiscal year and period do not match the accounting effective date.');
      }
      const totals = this.validateLines(input.lines, true);
      const timestamp = now();
      this.db.prepare(`
        UPDATE journal_entries SET entry_date = ?, posting_date = ?, effective_date = ?,
          fiscal_year_id = ?, fiscal_period_id = ?, entry_type = ?, reference_number = ?,
          description = ?, status = 'draft', source_reference = ?, source_document_key = ?,
          approved_by_id = NULL, approved_at = NULL, total_debit = ?, total_credit = ?,
          version = version + 1, updated_at = ?
        WHERE id = ?
      `).run(
        input.entryDate, input.accountingEffectiveDate, input.accountingEffectiveDate,
        input.fiscalYearId, input.fiscalPeriodId, input.entryType,
        input.referenceNumber ?? null, input.description ?? null,
        input.referenceNumber ?? null, null,
        Number(totals.debit), Number(totals.credit), timestamp, id,
      );
      this.db.prepare('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?').run(id);
      this.writeLines(id, input.lines);
      this.audit(user.id, 'journal_update', 'journal_entries', 'journal_entry', id, current, {
        status: 'draft', totalDebit: totals.debit.toString(), totalCredit: totals.credit.toString(),
      });
      return toJournalEntry(this.journalRow(id), this.journalLines(id));
    }).immediate();
  }

  deleteJournalDraft(id: string): void {
    this.db.transaction(() => {
      const { user } = requireSession('journal_entries.delete');
      const current = this.journalRow(id);
      if (current.status !== 'draft') throw new AccountingError('Only draft entries can be deleted.');
      this.db.prepare('DELETE FROM journal_entries WHERE id = ?').run(id);
      this.audit(user.id, 'journal_delete', 'journal_entries', 'journal_entry', id, current, undefined);
    }).immediate();
  }

  duplicateJournalEntry(id: string): JournalEntry {
    const { user } = requireSession('journal_entries.create');
    return this.db.transaction(() => {
      const original = this.journalRow(id);
      const input: JournalEntryDraftInput = {
        entryDate: original.entryDate,
        accountingEffectiveDate: original.effectiveDate,
        fiscalYearId: original.fiscalYearId,
        fiscalPeriodId: original.fiscalPeriodId,
        entryType: original.entryType,
        ...(original.referenceNumber ? { referenceNumber: original.referenceNumber } : {}),
        ...(original.description ? { description: original.description } : {}),
        lines: this.journalLines(id).map((line) => ({
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          ...(line.description ? { description: line.description } : {}),
          debitAmount: line.debitAmount,
          creditAmount: line.creditAmount,
          ...(line.customerId ? { customerId: line.customerId } : {}),
          ...(line.supplierId ? { supplierId: line.supplierId } : {}),
          ...(line.reference ? { reference: line.reference } : {}),
        })),
      };
      const duplicate = this.createJournalDraft(input);
      this.audit(user.id, 'journal_duplicate', 'journal_entries', 'journal_entry', duplicate.id, original, { sourceId: id });
      return duplicate;
    }).immediate();
  }

  validateJournalEntry(id: string): { valid: boolean; errors: string[]; difference: number } {
    requireSession('journal_entries.view');
    return this.validateStoredJournal(this.journalRow(id));
  }

  private validateStoredJournal(entry: JournalEntryRow): { valid: boolean; errors: string[]; difference: number } {
    const lines = this.journalLines(entry.id);
    const errors: string[] = [];
    if (lines.length < 2) errors.push('A journal entry requires at least two lines.');
    try {
      const totals = this.validateLines(lines.map((line) => ({
        lineNumber: line.lineNumber,
        accountId: line.accountId,
        ...(line.description ? { description: line.description } : {}),
        debitAmount: line.debitAmount,
        creditAmount: line.creditAmount,
        ...(line.customerId ? { customerId: line.customerId } : {}),
        ...(line.supplierId ? { supplierId: line.supplierId } : {}),
        ...(line.reference ? { reference: line.reference } : {}),
      })), false, entry.reversalOfId !== null || entry.status === 'posted' || entry.status === 'reversed');
      if (totals.debit !== totals.credit) {
        errors.push('Total debit must equal total credit.');
      }
      if (totals.debit <= 0n) errors.push('Journal totals must be greater than zero.');
      if (Number(totals.debit) !== entry.totalDebit) {
        errors.push('Header debit total does not match journal lines.');
      }
      if (Number(totals.credit) !== entry.totalCredit) {
        errors.push('Header credit total does not match journal lines.');
      }
      return {
        valid: errors.length === 0,
        errors,
        difference: Number(totals.debit - totals.credit),
      };
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Journal entry validation failed.');
      return { valid: false, errors, difference: 0 };
    }
  }

  approveJournalEntry(id: string): JournalEntry {
    return this.db.transaction(() => {
      const { user } = requireSession('journal_entries.approve');
      const current = this.journalRow(id);
      if (current.status !== 'draft') throw new AccountingError('Only draft entries can be approved.');
      const validation = this.validateStoredJournal(current);
      if (!validation.valid) throw new UnbalancedEntryError(validation.difference);
      if ((current.reversalOfId || this.setting('journal.segregation_of_duties') === 'true') && current.createdById === user.id) {
        throw new AccountingError('The journal creator cannot approve their own entry.');
      }
      const timestamp = now();
      this.db.prepare(`
        UPDATE journal_entries SET status = 'approved', approved_by_id = ?, approved_at = ?, version = version + 1, updated_at = ?
        WHERE id = ?
      `).run(user.id, timestamp, timestamp, id);
      this.audit(user.id, 'journal_approve', 'journal_entries', 'journal_entry', id, current, { status: 'approved' });
      return toJournalEntry(this.journalRow(id), this.journalLines(id));
    }).immediate();
  }

  returnJournalForEditing(id: string): JournalEntry {
    return this.db.transaction(() => {
      const { user } = requireSession('journal_entries.return_for_editing');
      const current = this.journalRow(id);
      if (current.status !== 'approved') throw new AccountingError('Only approved entries can be returned for editing.');
      const timestamp = now();
      this.db.prepare(`
        UPDATE journal_entries SET status = 'draft', approved_by_id = NULL, approved_at = NULL, version = version + 1, updated_at = ?
        WHERE id = ?
      `).run(timestamp, id);
      this.audit(user.id, 'journal_return_for_editing', 'journal_entries', 'journal_entry', id, current, { status: 'draft' });
      return toJournalEntry(this.journalRow(id), this.journalLines(id));
    }).immediate();
  }

  private setting(key: string): string {
    const value = this.db.prepare<[string], string>('SELECT value FROM accounting_settings WHERE key = ?').pluck().get(key);
    if (value === undefined) throw new NotFoundError(`Accounting setting ${key}`);
    return value;
  }

  listAccountingSettings(): Array<{ key: string; value: string; type: string }> {
    requireSession('accounting.settings.manage');
    return this.db.prepare<[], { key: string; value: string; type: string }>(`
      SELECT key, value,
             CASE
               WHEN key IN ('journal.approval_required', 'journal.segregation_of_duties') THEN 'boolean'
               ELSE 'string'
             END AS type
      FROM accounting_settings ORDER BY key
    `).all();
  }

  updateAccountingSetting(key: string, value: string): { key: string; value: string; type: string } {
    const { user } = requireSession('accounting.settings.manage');
    if (key === 'journal.approval_required' || key === 'journal.segregation_of_duties') {
      if (value !== 'true' && value !== 'false') throw new ValidationError('Accounting boolean settings must be true or false.');
    }
    if (key === 'accounting.base_currency' && value !== 'EGP') {
      throw new ValidationError('The current accounting currency is fixed to EGP.');
    }
    if (key === 'journal.number_format'
      && !JOURNAL_NUMBER_FORMAT.test(value)) {
      throw new ValidationError('Journal number format must contain one {sequence} or {sequence:6} placeholder.');
    }
    const previous = this.setting(key);
    const timestamp = now();
    this.db.transaction(() => {
      this.db.prepare('UPDATE accounting_settings SET value = ?, updated_at = ? WHERE key = ?')
        .run(value, timestamp, key);
      this.audit(user.id, 'accounting_setting_change', 'accounting', 'accounting_setting', key, { value: previous }, { value });
    }).immediate();
    return {
      key,
      value,
      type: key === 'journal.approval_required' || key === 'journal.segregation_of_duties' ? 'boolean' : 'string',
    };
  }

  private allocateJournalNumber(fiscalYearId: string): string {
    const year = this.db.prepare<[string], { startDate: string }>(
      'SELECT start_date AS startDate FROM fiscal_years WHERE id = ?',
    ).get(fiscalYearId);
    if (!year) throw new NotFoundError('Fiscal year');
    const format = this.setting('journal.number_format');
    if (!JOURNAL_NUMBER_FORMAT.test(format)) throw new AccountingError('Correct the journal number format before posting.');
    const prefix = format.split('{')[0] ?? 'JV-';
    const increment = this.db.prepare<[string, string, string, string, string], { last_number: bigint }>(`
      INSERT INTO journal_entry_sequences (id, prefix, fiscal_year_id, last_number, created_at, updated_at)
      VALUES (?, ?, ?, 1, ?, ?)
      ON CONFLICT(prefix, fiscal_year_id) DO UPDATE SET
        last_number = last_number + 1, updated_at = excluded.updated_at
      WHERE last_number < 9223372036854775807
      RETURNING last_number
    `).safeIntegers();
    const inUse = this.db.prepare<[string], number>('SELECT EXISTS(SELECT 1 FROM journal_entries WHERE entry_number = ?)').pluck();
    const timestamp = now();
    const yearValue = year.startDate.slice(0, 4);
    for (;;) {
      const sequence = increment.get(crypto.randomUUID(), prefix, fiscalYearId, timestamp, timestamp)?.last_number;
      if (sequence === undefined) throw new AccountingError('Journal sequence is exhausted.');
      const candidate = format
        .replace(/\{year\}/g, yearValue)
        .replace('{sequence:6}', sequence.toString().padStart(6, '0'))
        .replace('{sequence}', sequence.toString());
      if (!inUse.get(candidate)) return candidate;
    }
  }

  private replayJournalRequest(key: string | undefined, operation: string, entityId: string, request: string): JournalEntry | undefined {
    if (!key) return undefined;
    const existing = this.db.prepare<[string], { operation: string; entityId: string; requestJson: string | null; responseJson: string }>(`
      SELECT operation, entity_id AS entityId, request_json AS requestJson, response_json AS responseJson
      FROM accounting_idempotency WHERE request_key = ?
    `).get(key);
    if (!existing) return undefined;
    if (existing.operation !== operation || existing.entityId !== entityId
      || (existing.requestJson !== null && existing.requestJson !== request)) {
      throw new DuplicatePostingError('Idempotency key conflicts with another journal request.');
    }
    return JSON.parse(existing.responseJson) as JournalEntry;
  }

  private rememberJournalRequest(key: string | undefined, operation: string, entityId: string, request: string, result: JournalEntry): void {
    if (!key) return;
    this.db.prepare(`
      INSERT INTO accounting_idempotency (request_key, operation, entity_id, request_json, response_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(key, operation, entityId, request, JSON.stringify(result), now());
  }

  postJournalEntry(input: JournalPostInput): JournalEntry {
    return this.db.transaction(() => {
      const { user } = requireSession('journal_entries.post');
      const request = '[]';
      const replay = this.replayJournalRequest(input.idempotencyKey, 'journal_post', input.id, request);
      if (replay) return replay;
      const current = this.journalRow(input.id);
      const result = current.status === 'posted'
        ? toJournalEntry(current, this.journalLines(input.id))
        : this.postDraft(current, user.id, input.expectedVersion);
      this.rememberJournalRequest(input.idempotencyKey, 'journal_post', input.id, request, result);
      return result;
    }).immediate();
  }

  private requireOpenPostingPeriod(effectiveDate: string): FiscalPeriodRow {
    const period = this.resolvePeriod(effectiveDate);
    const year = this.db.prepare<[string], string>('SELECT status FROM fiscal_years WHERE id = ?').pluck().get(period.fiscalYearId);
    if (period.status !== 'open' || year !== 'open') throw new PeriodLockedError(period.name);
    return period;
  }

  private postDraft(current: JournalEntryRow, userId: string, expectedVersion?: number): JournalEntry {
    if (current.status !== 'draft' && current.status !== 'approved') {
      throw new AccountingError('Only draft or approved entries can be posted.');
    }
    if (expectedVersion !== undefined && expectedVersion !== current.version) {
      throw new AccountingError('Journal entry changed since it was loaded.');
    }
    if (!current.reversalOfId) {
      this.assertManualEntryType(current.entryType);
      if (current.source !== 'manual') throw new AccountingError('This entry requires a dedicated posting workflow.');
    }
    assertIsoDate(current.entryDate, 'Entry date');
    const approvalRequired = this.setting('journal.approval_required') === 'true';
    const segregated = this.setting('journal.segregation_of_duties') === 'true';
    if (approvalRequired && (current.status !== 'approved' || !current.approvedById || !current.approvedAt
      || ((segregated || current.reversalOfId !== null) && current.approvedById === current.createdById))) {
      throw new AccountingError('Journal approval is required before posting.');
    }
    if (approvalRequired && segregated && current.approvedById === userId) {
      throw new AccountingError('The approver cannot post their own journal entry.');
    }
    const validation = this.validateStoredJournal(current);
    if (!validation.valid) {
      if (validation.difference !== 0) throw new UnbalancedEntryError(validation.difference);
      throw new AccountingError(validation.errors.join(' '));
    }
    const period = this.requireOpenPostingPeriod(current.effectiveDate);
    if (period.id !== current.fiscalPeriodId || period.fiscalYearId !== current.fiscalYearId) {
      throw new AccountingError('Journal entry has an invalid fiscal period.');
    }
    const sourceKey = current.sourceDocumentKey ?? current.sourceReference;
    if (sourceKey && this.db.prepare<[string, string], number>(`
      SELECT EXISTS(SELECT 1 FROM journal_entries WHERE source_document_key = ? AND id <> ?)
    `).pluck().get(sourceKey, current.id)) {
      throw new DuplicatePostingError('Source document has already been posted.');
    }
    const entryNumber = this.allocateJournalNumber(current.fiscalYearId);
    const timestamp = now();
    this.db.prepare(`
      UPDATE journal_entries SET entry_number = ?, status = 'posted',
        source_document_key = ?, posted_by_id = ?, posted_at = ?, version = version + 1, updated_at = ?
      WHERE id = ?
    `).run(entryNumber, sourceKey, userId, timestamp, timestamp, current.id);
    this.audit(userId, 'journal_post', 'journal_entries', 'journal_entry', current.id, current, {
      status: 'posted', entryNumber, postedAt: timestamp,
    });
    return toJournalEntry(this.journalRow(current.id), this.journalLines(current.id));
  }

  reverseJournalEntry(input: JournalReverseInput): JournalEntry {
    return this.db.transaction(() => {
      const { user } = requireSession('journal_entries.reverse');
      const reason = input.reason.trim();
      if (!reason) throw new ValidationError('A reversal reason is required.');
      assertIsoDate(input.effectiveDate, 'Reversal effective date');
      const request = JSON.stringify([input.effectiveDate, reason]);
      const replay = this.replayJournalRequest(input.idempotencyKey, 'journal_reverse', input.id, request);
      if (replay) return replay;
      const original = this.journalRow(input.id);
      if (original.status !== 'posted') throw new AccountingError('Only posted entries can be reversed.');
      if (input.effectiveDate < original.effectiveDate) {
        throw new AccountingError('Reversal effective date cannot precede the original effective date.');
      }
      if (this.db.prepare<[string], number>('SELECT EXISTS(SELECT 1 FROM journal_entries WHERE reversal_of_id = ?)').pluck().get(input.id)) {
        throw new DuplicatePostingError('This journal entry has already been reversed.');
      }
      const period = this.requireOpenPostingPeriod(input.effectiveDate);
      const reversalId = crypto.randomUUID();
      const timestamp = now();
      this.db.prepare(`
        INSERT INTO journal_entries (
          id, entry_number, entry_date, posting_date, effective_date,
          fiscal_year_id, fiscal_period_id, entry_type, reference_number,
          description, status, source, source_reference, created_by_id, created_at,
          reversal_of_id, total_debit, total_credit, version, currency, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'reversal', ?, ?, 'draft', 'system', ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        reversalId, `DRAFT-${reversalId}`, input.effectiveDate, input.effectiveDate, input.effectiveDate,
        period.fiscalYearId, period.id, `REV-${original.entryNumber}`,
        `Reversal of ${original.entryNumber}: ${reason}`,
        `reversal:${original.id}`, user.id, timestamp,
        original.id, original.totalCredit, original.totalDebit, original.currency, timestamp,
      );
      const lines = this.journalLines(input.id).map((line) => ({
        ...line, debitAmount: line.creditAmount, creditAmount: line.debitAmount,
      }));
      this.writeLines(reversalId, lines);
      const row = this.journalRow(reversalId);
      const reversal = this.setting('journal.approval_required') === 'true'
        ? toJournalEntry(row, this.journalLines(reversalId))
        : this.postDraft(row, user.id);
      this.audit(user.id, 'journal_reverse', 'journal_entries', 'journal_entry', reversalId, original, {
        reversalOfId: original.id, effectiveDate: input.effectiveDate, reason, status: reversal.status,
      }, 'success', reason);
      this.rememberJournalRequest(input.idempotencyKey, 'journal_reverse', input.id, request, reversal);
      return reversal;
    }).immediate();
  }

  integrityCheck(): IntegrityResult[] {
    requireSession('accounting.integrity.view');
    const results: IntegrityResult[] = [];
    const add = (check: string, severity: IntegrityResult['severity'], entity: string, description: string, remediation: string) => {
      results.push({ check, severity, affectedEntity: entity, description, remediation });
    };
    const posted = this.db.prepare<[], { id: string; totalDebit: bigint | number; totalCredit: bigint | number }>(`
      SELECT id, total_debit AS totalDebit, total_credit AS totalCredit
      FROM journal_entries WHERE status IN ('posted', 'reversed')
    `).safeIntegers().iterate();
    const getLines = this.db.prepare<[string], { id: string; debit: bigint | number; credit: bigint | number }>(`
      SELECT id, debit_amount AS debit, credit_amount AS credit
      FROM journal_entry_lines WHERE journal_entry_id = ?
    `).safeIntegers();
    for (const entry of posted) {
      let debit = 0n;
      let credit = 0n;
      let count = 0;
      for (const line of getLines.iterate(entry.id)) {
        count += 1;
        if (typeof line.debit !== 'bigint' || typeof line.credit !== 'bigint') continue;
        debit += line.debit;
        credit += line.credit;
        if (!((line.debit > 0n && line.credit === 0n) || (line.credit > 0n && line.debit === 0n))) {
          add('invalid_journal_line', 'error', line.id, 'Journal line must have exactly one positive side.', 'Preserve the record and review the original accounting evidence.');
        }
      }
      if (count < 2) add('posted_minimum_lines', 'error', entry.id, 'Posted entry has fewer than two lines.', 'Review and preserve the historical record; create a corrective reversal.');
      if (debit <= 0n || debit !== credit || debit !== entry.totalDebit || credit !== entry.totalCredit) {
        add('posted_balance', 'error', entry.id, 'Posted entry totals are inconsistent.', 'Do not modify posted history; create a corrective journal entry.');
      }
    }
    const overlapYears = this.db.prepare<[], { id: string }>(`
      SELECT a.id FROM fiscal_years a JOIN fiscal_years b
        ON a.id < b.id AND a.start_date <= b.end_date AND b.start_date <= a.end_date
    `).all();
    for (const row of overlapYears) add('fiscal_year_overlap', 'error', row.id, 'Fiscal years overlap.', 'Correct the fiscal year boundaries before further posting.');
    const overlapPeriods = this.db.prepare<[], { id: string }>(`
      SELECT a.id FROM fiscal_periods a JOIN fiscal_periods b
        ON a.fiscal_year_id = b.fiscal_year_id AND a.id < b.id
       AND a.start_date <= b.end_date AND b.start_date <= a.end_date
    `).all();
    for (const row of overlapPeriods) add('period_overlap', 'error', row.id, 'Accounting periods overlap.', 'Correct period boundaries before further posting.');
    const invalidPeriod = this.db.prepare<[], { id: string }>(`
      SELECT j.id FROM journal_entries j
      LEFT JOIN fiscal_periods p ON p.id = j.fiscal_period_id
      LEFT JOIN fiscal_years fy ON fy.id = j.fiscal_year_id
      WHERE j.status IN ('posted', 'reversed')
        AND (p.id IS NULL OR fy.id IS NULL OR p.fiscal_year_id <> j.fiscal_year_id
          OR j.effective_date NOT BETWEEN p.start_date AND p.end_date
          OR j.effective_date NOT BETWEEN fy.start_date AND fy.end_date
          OR date(j.effective_date, '+0 days') IS NOT j.effective_date
          OR date(j.entry_date, '+0 days') IS NOT j.entry_date)
    `).all();
    for (const row of invalidPeriod) add('journal_period', 'error', row.id, 'Posted entry is outside its assigned period.', 'Create a corrective journal entry and preserve the original.');
    const invalidLevels = this.db.prepare<[], { id: string }>(`
      WITH RECURSIVE levels(id, level) AS (
        SELECT id, 0 FROM accounts WHERE parent_id IS NULL
        UNION ALL
        SELECT a.id, levels.level + 1
        FROM accounts a JOIN levels ON levels.id = a.parent_id
      )
      SELECT a.id FROM accounts a JOIN levels ON levels.id = a.id
      WHERE a.level <> levels.level
    `).all();
    for (const row of invalidLevels) add('account_level', 'error', row.id, 'Stored account hierarchy level is incorrect.', 'Recalculate levels from the actual hierarchy.');
    const disconnected = this.db.prepare<[], { id: string }>(`
      WITH RECURSIVE rooted(id) AS (
        SELECT id FROM accounts WHERE parent_id IS NULL
        UNION
        SELECT a.id FROM accounts a JOIN rooted ON rooted.id = a.parent_id
      )
      SELECT id FROM accounts WHERE id NOT IN (SELECT id FROM rooted)
    `).all();
    for (const row of disconnected) add('account_hierarchy', 'error', row.id, 'Account ancestry contains a cycle or a missing parent.', 'Review hierarchy references against the verified chart of accounts.');
    const invalidClassifications = this.db.prepare<[], { id: string }>(`
      SELECT id FROM accounts
      WHERE subtype IS NULL
         OR (account_type = 'assets' AND subtype NOT IN (
           'assets', 'current_assets', 'non_current_assets', 'cash', 'accounts_receivable',
           'inventory', 'prepaid_expenses', 'fixed_assets', 'contra_assets'
         ))
         OR (account_type = 'liabilities' AND subtype NOT IN (
           'liabilities', 'current_liabilities', 'non_current_liabilities', 'accounts_payable',
           'accrued_liabilities', 'deferred_revenue', 'loans'
         ))
         OR (account_type = 'equity' AND subtype NOT IN ('equity', 'capital', 'retained_earnings', 'other_equity'))
         OR (account_type = 'revenue' AND subtype NOT IN ('revenue', 'operating_revenue', 'other_income', 'contra_revenue'))
         OR (account_type = 'expenses' AND subtype NOT IN (
           'expenses', 'cost_of_goods_sold', 'operating_expenses', 'other_expenses', 'tax_expenses'
         ))
         OR normal_balance NOT IN ('debit', 'credit')
         OR (is_control_account = 1 AND (control_account_category IS NULL OR control_account_category NOT IN ('accounts_receivable', 'accounts_payable')))
    `).all();
    for (const row of invalidClassifications) add('account_classification', 'error', row.id, 'Account classification metadata is invalid.', 'Correct the account classification without changing historical postings.');
    const summaryPostings = this.db.prepare<[], { id: string }>(`
      SELECT DISTINCT l.account_id AS id
      FROM journal_entry_lines l
      JOIN accounts a ON a.id = l.account_id
      JOIN journal_entries j ON j.id = l.journal_entry_id
      WHERE a.is_posting = 0 AND j.status IN ('posted', 'reversed')
    `).all();
    for (const row of summaryPostings) add('summary_account_posting', 'error', row.id, 'A summary account has historical postings.', 'Preserve history and create a corrective journal entry.');
    const missingControlReferences = this.db.prepare<[], { id: string }>(`
      SELECT l.id FROM journal_entry_lines l
      JOIN accounts a ON a.id = l.account_id
      LEFT JOIN customers c ON c.id = l.customer_id
      LEFT JOIN suppliers s ON s.id = l.supplier_id
      JOIN journal_entries j ON j.id = l.journal_entry_id
      WHERE j.status IN ('posted', 'reversed') AND CASE
        WHEN a.is_control_account = 0 THEN l.customer_id IS NOT NULL OR l.supplier_id IS NOT NULL
        WHEN a.control_account_category = 'accounts_receivable' THEN c.id IS NULL OR l.supplier_id IS NOT NULL
          OR c.receivable_control_account_id IS NOT a.id
        WHEN a.control_account_category = 'accounts_payable' THEN s.id IS NULL OR l.customer_id IS NOT NULL
          OR s.payable_control_account_id IS NOT a.id
        ELSE 1 END
    `).all();
    for (const row of missingControlReferences) add('control_reference', 'error', row.id, 'Journal line has an invalid subsidiary account assignment.', 'Create a corrective journal entry with the required subsidiary reference.');
    const unsafeMoney = this.db.prepare<[], { id: string }>(`
      SELECT id FROM journal_entry_lines
      WHERE typeof(debit_amount) <> 'integer' OR typeof(credit_amount) <> 'integer'
         OR debit_amount < 0 OR credit_amount < 0
         OR debit_amount > 1000000000000000 OR credit_amount > 1000000000000000
      UNION ALL
      SELECT id FROM journal_entries
      WHERE typeof(total_debit) <> 'integer' OR typeof(total_credit) <> 'integer'
         OR total_debit < 0 OR total_credit < 0
         OR total_debit > 9007199254740991 OR total_credit > 9007199254740991
    `).all();
    for (const row of unsafeMoney) add('unsafe_money', 'error', row.id, 'Monetary value is outside the supported safe range.', 'Preserve the record and use a corrective entry after business review.');
    const orphanLines = this.db.prepare<[], { id: string }>(`
      SELECT l.id FROM journal_entry_lines l
      LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
      WHERE j.id IS NULL
    `).all();
    for (const row of orphanLines) add('orphan_line', 'error', row.id, 'Journal line has no journal header.', 'Restore referential integrity from a verified backup.');
    const duplicateSources = this.db.prepare<[], { sourceDocumentKey: string }>(`
      SELECT source_document_key AS sourceDocumentKey
      FROM journal_entries
      WHERE source_document_key IS NOT NULL
      GROUP BY source_document_key HAVING COUNT(*) > 1
    `).all();
    for (const row of duplicateSources) add('duplicate_source', 'error', row.sourceDocumentKey, 'A source document was posted more than once.', 'Review and reverse duplicate financial effects.');
    const duplicateReversals = this.db.prepare<[], { reversalOfId: string }>(`
      SELECT reversal_of_id AS reversalOfId
      FROM journal_entries WHERE reversal_of_id IS NOT NULL
      GROUP BY reversal_of_id HAVING COUNT(*) > 1
    `).all();
    for (const row of duplicateReversals) add('duplicate_reversal', 'error', row.reversalOfId, 'An original entry has multiple reversals.', 'Review and preserve the valid reversal only.');
    const invalidReversals = this.db.prepare<[], { id: string }>(`
      SELECT r.id FROM journal_entries r
      JOIN journal_entries o ON o.id = r.reversal_of_id
      WHERE r.status = 'posted'
        AND (
          r.total_debit <> o.total_credit OR r.total_credit <> o.total_debit
          OR EXISTS (
            SELECT 1 FROM journal_entry_lines rl
            JOIN journal_entry_lines ol
              ON ol.journal_entry_id = o.id AND ol.line_number = rl.line_number
            WHERE rl.journal_entry_id = r.id
              AND (
                rl.account_id <> ol.account_id
                OR rl.debit_amount <> ol.credit_amount
                OR rl.credit_amount <> ol.debit_amount
              )
          )
        )
    `).all();
    for (const row of invalidReversals) add('invalid_reversal', 'error', row.id, 'Reversal amounts or references do not match the original.', 'Preserve the original and review the reversal through an accounting correction.');
    const foreignKeyViolations = this.db.prepare('PRAGMA foreign_key_check').all();
    if (foreignKeyViolations.length) {
      add('foreign_keys', 'error', 'database', 'Foreign key violations were detected.', 'Restore the referenced records from a verified backup.');
    }
    return results;
  }
}
