/**
 * Typed IPC request/response contracts.
 * Every channel maps to a specific request and response shape.
 * Used by both the preload (typed invoke/send) and the main process (typed handlers).
 */

import type {
  Account,
  JournalEntry,
  JournalEntryDraftInput,
  FiscalYear,
  FiscalPeriod,
  FiscalYearCoverage,
  CalendarNameAndDates,
  Customer,
  Supplier,
  User,
  Role,
  Permission,
  AuditLog,
  GeneralLedgerLine,
  TrialBalanceRow,
  PaginatedResult,
} from '@shared/types';
import { IPC_CHANNELS } from './channels';
import type { ChannelName } from './channels';
import type { z } from 'zod';
import type { JournalAuditListSchema, JournalEntryListSchema } from './schemas';

/** Standardized IPC response envelope. */
export interface IPCResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  errorCode?: string;
  timestamp: string;
}

/** Base request with actor context injected by the IPC layer. */
export interface IPCRequest<Payload = unknown> {
  payload: Payload;
  actorUserId?: string;
  timestamp: string;
}

/** -------------------------------------------------------------------------- */
/* Auth contracts                                                             */
/* -------------------------------------------------------------------------- */

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  user: Omit<User, 'passwordHash' | 'salt'>;
}

export interface MeResponse {
  user: Omit<User, 'passwordHash' | 'salt'>;
  permissions: string[];
}

export interface AuthStatusResponse {
  configured: boolean;
}

export interface FirstRunSetupRequest {
  username: string;
  password: string;
  fullName?: string;
  companyNameAr: string;
  companyNameEn: string;
}

/** -------------------------------------------------------------------------- */
/* Generic list contracts                                                     */
/* -------------------------------------------------------------------------- */

export interface ListRequest {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

/** -------------------------------------------------------------------------- */
/* Chart of accounts                                                          */
/* -------------------------------------------------------------------------- */

export interface AccountResult extends Account {
  hasChildren: boolean;
  ancestors: Pick<Account, 'id' | 'code' | 'nameAr' | 'nameEn'>[];
}

export interface AccountReportGroup {
  id: string;
  nameAr: string;
  nameEn: string;
  section: string;
  statementType: 'balance_sheet' | 'income_statement';
}

export interface AccountLookupRequest extends AccountListRequest {
  context: 'manual-journal' | 'parent-account' | 'general';
  excludeId?: string;
}

export interface AccountCreateRequest {
  code: string;
  nameAr: string;
  nameEn: string;
  parentId?: string;
  accountType: Account['accountType'];
  subtype: string;
  normalBalance: Account['normalBalance'];
  description?: string;
  isPosting: boolean;
  isControlAccount: boolean;
  controlAccountCategory?: Account['controlAccountCategory'];
  isActive: boolean;
  reportGroupId?: string;
}

export interface AccountUpdateRequest {
  id: string;
  patch: Partial<Omit<AccountCreateRequest, 'parentId' | 'controlAccountCategory' | 'reportGroupId'>> & {
    parentId?: string | null;
    controlAccountCategory?: AccountCreateRequest['controlAccountCategory'] | null;
    reportGroupId?: string | null;
  };
}

export interface AccountListRequest extends ListRequest {
  sortBy?: 'code' | 'nameEn' | 'nameAr' | 'accountType' | 'level';
  parentId?: string | null;
  control?: Account['controlAccountCategory'] | 'none';
  accountType?: `${Account['accountType']}`;
  active?: boolean;
  posting?: boolean;
}

export interface IntegrityResult {
  check: string;
  severity: 'error' | 'warning';
  entityType: 'journal_entry' | 'journal_line' | 'fiscal_year' | 'fiscal_period' | 'account' | 'source_document' | 'database';
  affectedEntity: string;
  description: string;
  remediation: string;
  details?: Record<string, string>;
}

/** -------------------------------------------------------------------------- */
/* Journal entry                                                              */
/* -------------------------------------------------------------------------- */

export interface JournalEntryCreateRequest {
  entry: JournalEntryDraftInput;
}

export interface JournalEntryResponse {
  entry: JournalEntry;
}

export interface JournalEntryValidateResponse {
  valid: boolean;
  errors: string[];
  difference: number; // debit - credit in minor units
}

export interface JournalEntryPostResponse {
  entry: JournalEntry;
  postedAt: string;
}

export interface JournalEntryReverseResponse {
  reversalEntry: JournalEntry;
  originalEntry: JournalEntry;
}

export type JournalEntryListRequest = z.input<typeof JournalEntryListSchema>;
export type JournalAuditListRequest = z.input<typeof JournalAuditListSchema>;

export interface JournalSummary extends Omit<JournalEntry, 'lines'> {
  fiscalYearName: string;
  fiscalPeriodName: string;
  creatorName: string;
  approverName?: string;
  posterName?: string;
  originalNumber?: string;
  reversalId?: string;
  reversalNumber?: string;
  reversalStatus?: JournalEntry['status'];
}

export type JournalDetails = JournalSummary & Pick<JournalEntry, 'lines'> & { reversalReason?: string };
export type JournalAuditEvent = AuditLog & { actorName?: string; reason?: string };

export interface JournalQueryOptions {
  actors: { id: string; name: string }[];
  approvalRequired: boolean;
  segregationOfDuties: boolean;
}

export interface JournalEntryPostRequest {
  id: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export interface JournalEntryReverseRequest {
  id: string;
  effectiveDate: string;
  reason: string;
  idempotencyKey?: string;
}

/** -------------------------------------------------------------------------- */
/* General ledger / trial balance                                             */
/* -------------------------------------------------------------------------- */

export interface LedgerQueryRequest {
  accountId?: string;
  fromDate?: string;
  toDate?: string;
  fiscalYearId?: string;
  fiscalPeriodId?: string;
  page?: number;
  pageSize?: number;
}

export interface LedgerQueryResponse {
  lines: GeneralLedgerLine[];
  total: number;
  openingBalance: number;
  closingBalance: number;
}

export interface TrialBalanceQueryRequest {
  fromDate?: string;
  toDate?: string;
  fiscalYearId?: string;
  fiscalPeriodId?: string;
  accountType?: string;
  level?: number;
  hideZero?: boolean;
}

export interface TrialBalanceQueryResponse {
  rows: TrialBalanceRow[];
  totalOpeningDebit: number;
  totalOpeningCredit: number;
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalClosingDebit: number;
  totalClosingCredit: number;
  balanced: boolean;
}

/** -------------------------------------------------------------------------- */
/* Customers / suppliers                                                      */
/* -------------------------------------------------------------------------- */

export interface CustomerStatementRequest {
  customerId: string;
  fromDate?: string;
  toDate?: string;
}

export interface CustomerStatementResponse {
  customer: Customer;
  openingBalance: number;
  lines: GeneralLedgerLine[];
  closingBalance: number;
}

/** -------------------------------------------------------------------------- */
/* Reports                                                                    */
/* -------------------------------------------------------------------------- */

export interface IncomeStatementRequest {
  fromDate: string;
  toDate: string;
  comparePrevious?: boolean;
}

export interface BalanceSheetRequest {
  asOfDate: string;
}

export interface DashboardRequest {
  fiscalYearId?: string;
  fromDate?: string;
  toDate?: string;
}

/** -------------------------------------------------------------------------- */
/* Backup / restore                                                           */
/* -------------------------------------------------------------------------- */

export interface BackupCreateRequest {
  destinationPath?: string;
}

export interface BackupCreateResponse {
  backupPath: string;
  size: number;
  checksum: string;
  createdAt: string;
}

export interface BackupListItem {
  fileName: string;
  path: string;
  size: number;
  createdAt: string;
  checksum: string;
  verified: boolean;
}

export interface BackupRestoreRequest {
  backupPath: string;
}

export interface BackupRestoreResponse {
  restored: boolean;
  databasePath: string;
  integrityVerified: boolean;
}

/** -------------------------------------------------------------------------- */
/* Settings                                                                   */
/* -------------------------------------------------------------------------- */

export interface SettingItem {
  key: string;
  value: string;
  type: string;
}

/** -------------------------------------------------------------------------- */
/* Map channel -> request/response types                                      */
/* -------------------------------------------------------------------------- */

export type IPCContracts = {
  [IPC_CHANNELS.AUTH_LOGIN]: { req: LoginRequest; res: LoginResponse };
  [IPC_CHANNELS.AUTH_STATUS]: { req: never; res: AuthStatusResponse };
  [IPC_CHANNELS.AUTH_SETUP]: { req: FirstRunSetupRequest; res: LoginResponse };
  [IPC_CHANNELS.AUTH_LOGOUT]: { req: never; res: { ok: boolean } };
  [IPC_CHANNELS.AUTH_ME]: { req: never; res: MeResponse };
  [IPC_CHANNELS.AUTH_CHANGE_PASSWORD]: { req: { oldPassword: string; newPassword: string }; res: { ok: boolean } };

  [IPC_CHANNELS.USERS_LIST]: { req: ListRequest; res: PaginatedResult<Omit<User, 'passwordHash' | 'salt'>> };
  [IPC_CHANNELS.USERS_GET]: { req: { id: string }; res: Omit<User, 'passwordHash' | 'salt'> };
  [IPC_CHANNELS.USERS_CREATE]: { req: { username: string; email?: string; fullName?: string; password: string; roleIds: string[] }; res: Omit<User, 'passwordHash' | 'salt'> };
  [IPC_CHANNELS.USERS_UPDATE]: { req: { id: string; username?: string; email?: string; fullName?: string; status?: string; roleIds?: string[] }; res: Omit<User, 'passwordHash' | 'salt'> };
  [IPC_CHANNELS.USERS_DELETE]: { req: { id: string }; res: { ok: boolean } };

  [IPC_CHANNELS.ROLES_LIST]: { req: never; res: Role[] };
  [IPC_CHANNELS.PERMISSIONS_LIST]: { req: never; res: Permission[] };

  [IPC_CHANNELS.ACCOUNTS_LIST]: { req: AccountListRequest; res: PaginatedResult<AccountResult> };
  [IPC_CHANNELS.ACCOUNTS_GET]: { req: { id: string }; res: AccountResult };
  [IPC_CHANNELS.ACCOUNTS_TREE]: { req: AccountListRequest; res: PaginatedResult<AccountResult> };
  [IPC_CHANNELS.ACCOUNTS_LOOKUP]: { req: AccountLookupRequest; res: PaginatedResult<AccountResult> };
  [IPC_CHANNELS.ACCOUNTS_REPORT_GROUPS]: { req: never; res: AccountReportGroup[] };
  [IPC_CHANNELS.ACCOUNTS_CREATE]: { req: AccountCreateRequest; res: Account };
  [IPC_CHANNELS.ACCOUNTS_UPDATE]: { req: AccountUpdateRequest; res: Account };
  [IPC_CHANNELS.ACCOUNTS_DELETE]: { req: { id: string }; res: { ok: boolean } };
  [IPC_CHANNELS.ACCOUNTS_DEACTIVATE]: { req: { id: string }; res: { ok: boolean } };
  [IPC_CHANNELS.ACCOUNTS_REACTIVATE]: { req: { id: string }; res: { ok: boolean } };
  [IPC_CHANNELS.ACCOUNTS_TEMPLATE_INIT]: { req: never; res: { created: number } };

  [IPC_CHANNELS.FISCAL_YEARS_LIST]: { req: never; res: FiscalYear[] };
  [IPC_CHANNELS.FISCAL_YEARS_GET]: { req: { id: string }; res: FiscalYear };
  [IPC_CHANNELS.FISCAL_YEARS_CREATE]: { req: { name: string; startDate: string; endDate: string }; res: FiscalYear };
  [IPC_CHANNELS.FISCAL_YEARS_UPDATE]: { req: { id: string; name?: string; startDate?: string; endDate?: string }; res: FiscalYear };
  [IPC_CHANNELS.FISCAL_YEARS_CLOSE]: { req: { id: string }; res: FiscalYear };
  [IPC_CHANNELS.FISCAL_PERIODS_LIST]: { req: { fiscalYearId?: string }; res: FiscalPeriod[] };
  [IPC_CHANNELS.FISCAL_PERIODS_CREATE]: { req: CalendarNameAndDates & { fiscalYearId: string }; res: FiscalPeriod };
  [IPC_CHANNELS.FISCAL_PERIODS_UPDATE]: { req: Partial<CalendarNameAndDates> & { id: string }; res: FiscalPeriod };
  [IPC_CHANNELS.FISCAL_PERIODS_DELETE]: { req: { id: string }; res: { ok: true } };
  [IPC_CHANNELS.FISCAL_PERIODS_COVERAGE]: { req: { fiscalYearId: string }; res: FiscalYearCoverage };
  [IPC_CHANNELS.FISCAL_PERIODS_GENERATE]: { req: { fiscalYearId: string }; res: FiscalPeriod[] };
  [IPC_CHANNELS.FISCAL_PERIODS_OPEN]: { req: { id: string }; res: FiscalPeriod };
  [IPC_CHANNELS.FISCAL_PERIODS_LOCK]: { req: { id: string; reason?: string }; res: FiscalPeriod };
  [IPC_CHANNELS.FISCAL_PERIODS_CLOSE]: { req: { id: string; reason?: string }; res: FiscalPeriod };
  [IPC_CHANNELS.FISCAL_PERIODS_REOPEN]: { req: { id: string; reason?: string }; res: FiscalPeriod };
  [IPC_CHANNELS.FISCAL_PERIODS_UNLOCK]: { req: { id: string; reason?: string }; res: FiscalPeriod };

  [IPC_CHANNELS.JOURNAL_ENTRIES_LIST]: { req: JournalEntryListRequest; res: PaginatedResult<JournalSummary> };
  [IPC_CHANNELS.JOURNAL_ENTRIES_GET]: { req: { id: string }; res: JournalDetails };
  [IPC_CHANNELS.JOURNAL_ENTRIES_AUDIT]: { req: JournalAuditListRequest; res: PaginatedResult<JournalAuditEvent> };
  [IPC_CHANNELS.JOURNAL_ENTRIES_OPTIONS]: { req: never; res: JournalQueryOptions };
  [IPC_CHANNELS.JOURNAL_ENTRIES_CREATE_DRAFT]: { req: JournalEntryCreateRequest; res: JournalEntryResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_UPDATE_DRAFT]: { req: { id: string; expectedVersion: number; entry: JournalEntryDraftInput }; res: JournalEntryResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_DELETE_DRAFT]: { req: { id: string }; res: { ok: boolean } };
  [IPC_CHANNELS.JOURNAL_ENTRIES_DUPLICATE]: { req: { id: string }; res: JournalEntryResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_VALIDATE]: { req: { id: string }; res: JournalEntryValidateResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_APPROVE]: { req: { id: string; expectedVersion: number }; res: JournalEntryResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_RETURN_FOR_EDITING]: { req: { id: string }; res: JournalEntryResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_POST]: { req: JournalEntryPostRequest; res: JournalEntryPostResponse };
  [IPC_CHANNELS.JOURNAL_ENTRIES_REVERSE]: { req: JournalEntryReverseRequest; res: JournalEntryReverseResponse };
  [IPC_CHANNELS.ACCOUNTING_INTEGRITY_CHECK]: { req: never; res: IntegrityResult[] };
  [IPC_CHANNELS.ACCOUNTING_INTEGRITY_CANCEL]: { req: never; res: { cancelled: boolean } };
  [IPC_CHANNELS.ACCOUNTING_SETTINGS_LIST]: { req: never; res: SettingItem[] };
  [IPC_CHANNELS.ACCOUNTING_SETTINGS_SET]: { req: { key: string; value: string }; res: SettingItem };

  [IPC_CHANNELS.GENERAL_LEDGER]: { req: LedgerQueryRequest; res: LedgerQueryResponse };
  [IPC_CHANNELS.TRIAL_BALANCE]: { req: TrialBalanceQueryRequest; res: TrialBalanceQueryResponse };

  [IPC_CHANNELS.CUSTOMERS_LIST]: { req: ListRequest; res: PaginatedResult<Customer> };
  [IPC_CHANNELS.CUSTOMERS_GET]: { req: { id: string }; res: Customer };
  [IPC_CHANNELS.CUSTOMERS_CREATE]: { req: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>; res: Customer };
  [IPC_CHANNELS.CUSTOMERS_UPDATE]: { req: { id: string; patch: Partial<Customer> }; res: Customer };
  [IPC_CHANNELS.CUSTOMERS_STATEMENT]: { req: CustomerStatementRequest; res: CustomerStatementResponse };

  [IPC_CHANNELS.SUPPLIERS_LIST]: { req: ListRequest; res: PaginatedResult<Supplier> };
  [IPC_CHANNELS.SUPPLIERS_GET]: { req: { id: string }; res: Supplier };
  [IPC_CHANNELS.SUPPLIERS_CREATE]: { req: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>; res: Supplier };
  [IPC_CHANNELS.SUPPLIERS_UPDATE]: { req: { id: string; patch: Partial<Supplier> }; res: Supplier };

  [IPC_CHANNELS.CASHBOXES_LIST]: { req: never; res: Array<{ id: string; name: string; balance: number; accountId: string }> };
  [IPC_CHANNELS.BANK_ACCOUNTS_LIST]: { req: never; res: Array<{ id: string; name: string; balance: number; accountId: string }> };

  [IPC_CHANNELS.INCOME_STATEMENT]: { req: IncomeStatementRequest; res: unknown };
  [IPC_CHANNELS.BALANCE_SHEET]: { req: BalanceSheetRequest; res: unknown };
  [IPC_CHANNELS.DASHBOARD]: { req: DashboardRequest; res: unknown };

  [IPC_CHANNELS.SETTINGS_GET]: { req: { key: string }; res: { value: string } };
  [IPC_CHANNELS.SETTINGS_SET]: { req: { key: string; value: string }; res: { ok: boolean } };
  [IPC_CHANNELS.SETTINGS_LIST]: { req: never; res: SettingItem[] };

  [IPC_CHANNELS.BACKUP_CREATE]: { req: BackupCreateRequest; res: BackupCreateResponse };
  [IPC_CHANNELS.BACKUP_LIST]: { req: never; res: BackupListItem[] };
  [IPC_CHANNELS.BACKUP_RESTORE]: { req: BackupRestoreRequest; res: BackupRestoreResponse };
  [IPC_CHANNELS.BACKUP_VERIFY]: { req: { backupPath: string }; res: { verified: boolean } };

  [IPC_CHANNELS.AUDIT_LOGS_LIST]: { req: ListRequest; res: PaginatedResult<AuditLog> };

  [IPC_CHANNELS.APP_INFO]: { req: never; res: { version: string; platform: string; userDataPath: string } };
  [IPC_CHANNELS.APP_QUIT]: { req: never; res: { ok: boolean } };
  [IPC_CHANNELS.APP_RESTART]: { req: never; res: { ok: boolean } };
  [IPC_CHANNELS.APP_PREFERENCES]: { req: never; res: { locale: 'en' | 'ar'; theme: 'light' | 'dark' } };
  [IPC_CHANNELS.APP_LOCALE]: { req: { locale: string }; res: { ok: boolean } };
  [IPC_CHANNELS.APP_THEME]: { req: { theme: string }; res: { ok: boolean } };
  [IPC_CHANNELS.DB_INTEGRITY]: { req: never; res: { ok: boolean; details: string } };
};

export type IPCRequestFor<C extends ChannelName> = IPCContracts[C]['req'];
export type IPCResponseFor<C extends ChannelName> = IPCContracts[C]['res'];

export default IPCContracts;
