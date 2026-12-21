/**
 * Shared domain types for the accounting system.
 * These types describe the core accounting domain and are used across
 * the main process (domain/application/infrastructure) and the renderer process.
 */

import type {
  AccountType,
  NormalBalance,
  JournalEntryStatus,
  JournalEntryType,
  FiscalYearStatus,
  PeriodStatus,
  UserStatus,
  AuditAction,
  EntrySource,
} from '@shared/enums';
import type { CurrencyCode } from '@shared/types/money';

export type Id = string;
export type Timestamp = string; // ISO 8601 UTC
export type AccountCode = string;
export type CustomerCode = string;
export type SupplierCode = string;
export type JournalEntryNumber = string;

/** Minimal account representation shared across layers. */
export interface Account {
  id: Id;
  code: AccountCode;
  nameAr: string;
  nameEn: string;
  parentId?: Id;
  accountType: AccountType;
  subtype?: string;
  normalBalance: NormalBalance;
  description?: string;
  level: number;
  isPosting: boolean;
  isControlAccount: boolean;
  controlAccountCategory?: 'accounts_receivable' | 'accounts_payable';
  isActive: boolean;
  reportGroupId?: Id;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Account with computed children/parent info for tree views. */
export interface AccountNode extends Account {
  children?: AccountNode[];
  path?: string[];
}

/** Journal entry line (unposted or posted). */
export interface JournalEntryLine {
  id: Id;
  journalEntryId: Id;
  lineNumber: number;
  accountId: Id;
  accountCode?: AccountCode;
  accountName?: string;
  description?: string;
  debitAmount: number; // minor units
  creditAmount: number; // minor units
  customerId?: Id;
  supplierId?: Id;
  reference?: string;
  createdAt: Timestamp;
}

/** Journal entry header. */
export interface JournalEntry {
  id: Id;
  entryNumber: JournalEntryNumber;
  entryDate: string; // local date YYYY-MM-DD
  accountingEffectiveDate: string;
  fiscalYearId: Id;
  fiscalPeriodId: Id;
  entryType: JournalEntryType;
  referenceNumber?: string;
  description?: string;
  status: JournalEntryStatus;
  source: EntrySource;
  sourceReference?: string;
  createdById: Id;
  createdAt: Timestamp;
  approvedById?: Id;
  approvedAt?: Timestamp;
  postedById?: Id;
  postedAt?: Timestamp;
  reversalOfId?: Id;
  totalDebit: number; // minor units
  totalCredit: number; // minor units
  version: number;
  currency: CurrencyCode;
  updatedAt: Timestamp;
  lines?: JournalEntryLine[];
}

/** Create/update payload for a draft journal entry. */
export interface JournalEntryDraftInput {
  entryDate: string;
  accountingEffectiveDate: string;
  fiscalYearId: Id;
  fiscalPeriodId: Id;
  entryType: 'general' | 'opening' | 'sales' | 'purchase' | 'receipt' | 'payment' | 'adjustment' | 'transfer' | 'closing' | 'reversal';
  referenceNumber?: string;
  description?: string;
  lines: Array<Omit<JournalEntryLine, 'id' | 'journalEntryId' | 'createdAt'> & { id?: Id }>;
}

/** Fiscal year. */
export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface CalendarNameAndDates extends DateRange {
  name: string;
}

export interface FiscalYear {
  id: Id;
  name: string;
  startDate: string;
  endDate: string;
  status: FiscalYearStatus;
  createdById?: Id;
  closedById?: Id;
  closedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Accounting period within a fiscal year. */
export interface FiscalPeriod {
  id: Id;
  fiscalYearId: Id;
  name: string;
  startDate: string;
  endDate: string;
  status: PeriodStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface FiscalCalendarPeriod extends FiscalPeriod {
  sequence: number;
  durationDays: number;
  hasPostedHistory: boolean;
  deletionBlock?: 'journals' | 'lifecycle';
}

export interface FiscalYearCoverage extends DateRange {
  totalDays: number;
  coveredDays: number;
  uncoveredDays: number;
  coveragePercentage: number;
  periods: FiscalCalendarPeriod[];
  missingRanges: DateRange[];
  status: 'COMPLETE' | 'INCOMPLETE';
}

/** Customer. */
export interface Customer {
  id: Id;
  code: CustomerCode;
  name: string;
  type?: string;
  phone?: string;
  email?: string;
  address?: string;
  taxId?: string;
  creditLimit?: number; // minor units
  paymentTerms?: string;
  receivableControlAccountId: Id;
  isActive: boolean;
  notes?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Supplier. */
export interface Supplier {
  id: Id;
  code: SupplierCode;
  name: string;
  type?: string;
  phone?: string;
  email?: string;
  address?: string;
  taxId?: string;
  creditLimit?: number; // minor units
  paymentTerms?: string;
  payableControlAccountId: Id;
  isActive: boolean;
  notes?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** User. */
export interface User {
  id: Id;
  username: string;
  email?: string;
  fullName?: string;
  passwordHash?: string; // only in main process, never exposed to renderer
  salt?: string;
  status: UserStatus;
  roleIds: Id[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Role. */
export interface Role {
  id: Id;
  name: string;
  description?: string;
  isSystem: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Permission. */
export interface Permission {
  id: Id;
  code: string; // e.g. "journal_entries.post"
  description?: string;
  module: string;
  createdAt: Timestamp;
}

/** Application settings. */
export interface AppSetting {
  id: Id;
  key: string;
  value: string;
  type: 'string' | 'number' | 'boolean' | 'json';
  updatedAt: Timestamp;
}

/** Company information. */
export interface Company {
  id: Id;
  nameAr: string;
  nameEn: string;
  taxId?: string;
  commercialRegister?: string;
  address?: string;
  phone?: string;
  email?: string;
  baseCurrency: CurrencyCode;
  dateFormat: string;
  numberFormat: string;
  fiscalYearStartMonth: number; // 1-12
  logoPath?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Audit log entry. */
export interface AuditLog {
  id: Id;
  userId?: Id;
  action: AuditAction;
  module: string;
  entityType: string;
  entityId?: Id;
  previousValues?: string; // JSON
  newValues?: string; // JSON
  timestamp: Timestamp;
  result: 'success' | 'failure';
  ipAddress?: string;
}

/** General ledger line (derived view). */
export interface GeneralLedgerLine {
  accountId: Id;
  accountCode: AccountCode;
  accountName: string;
  openingBalance: number; // minor units, signed (debit positive)
  date: string;
  journalEntryNumber: JournalEntryNumber;
  reference?: string;
  description?: string;
  debit: number;
  credit: number;
  runningBalance: number;
  closingBalance: number;
  isDebitBalance: boolean;
}

/** Trial balance row. */
export interface TrialBalanceRow {
  accountId: Id;
  accountCode: AccountCode;
  accountName: string;
  accountType: AccountType;
  level: number;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
}

/** Balance sheet section. */
export interface BalanceSheetSection {
  section: string;
  sectionName: string;
  total: number;
  accounts: Array<{
    accountCode: AccountCode;
    accountName: string;
    balance: number;
  }>;
}

/** Result envelope for use cases. */
export interface UseCaseResult<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly error?: string;
  readonly errorCode?: string;
}

/** Paginated result. */
export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

