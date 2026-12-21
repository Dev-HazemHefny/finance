/**
 * Zod runtime validation schemas for IPC requests.
 * Every request received by the main process is validated against these
 * schemas before reaching application use cases.
 */

import { z } from 'zod';

/** Shared reusable schemas. */
export const IdSchema = z.string().uuid().optional().or(z.string().min(1));
export const NonEmptyString = z.string().trim().min(1);
export const PositiveInteger = z.number().int().nonnegative();
export const MoneyMinorUnits = z.number().int().refine(
  (n) => Math.abs(n) <= Number.MAX_SAFE_INTEGER,
  'Amount exceeds safe integer range',
);
export const DateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

/** Pagination / list request. */
export const ListRequestSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(50),
  search: z.string().optional(),
  sortBy: z.string().optional(),
  sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
});

/** Auth */
const Username = NonEmptyString.max(128);
const Password = z.string().min(1).max(1024);
export const LoginRequestSchema = z.object({
  username: Username,
  password: Password,
});

export const ChangePasswordSchema = z.object({
  oldPassword: Password,
  newPassword: Password.min(8),
});

export const FirstRunSetupSchema = z.object({
  username: Username,
  password: Password.min(8),
  fullName: z.string().trim().min(1).optional(),
  companyNameAr: z.string().trim().min(1),
  companyNameEn: z.string().trim().min(1),
});

/** Users */
export const UserCreateSchema = z.object({
  username: Username,
  email: z.string().email().optional(),
  fullName: z.string().optional(),
  password: Password.min(8),
  roleIds: z.array(z.string().uuid()).min(1, 'At least one role is required').max(50),
});

export const UserUpdateSchema = z.object({
  id: NonEmptyString,
  username: NonEmptyString.optional(),
  email: z.string().email().optional(),
  fullName: z.string().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  roleIds: z.array(z.string()).optional(),
});

export const UserDeleteSchema = z.object({
  id: NonEmptyString,
});

/** Chart of Accounts */
export const AccountCreateSchema = z.strictObject({
  code: NonEmptyString.max(128),
  nameAr: NonEmptyString.max(256),
  nameEn: NonEmptyString.max(256),
  parentId: NonEmptyString.max(128).optional(),
  accountType: z.enum(['assets', 'liabilities', 'equity', 'revenue', 'expenses']),
  subtype: z.string().trim().min(1),
  normalBalance: z.enum(['debit', 'credit']),
  description: z.string().max(4000).optional(),
  isPosting: z.boolean().default(true),
  isControlAccount: z.boolean().default(false),
  controlAccountCategory: z.enum(['accounts_receivable', 'accounts_payable']).optional(),
  isActive: z.boolean().default(true),
  reportGroupId: NonEmptyString.max(128).optional(),
});

export const AccountUpdateSchema = z.strictObject({
  id: NonEmptyString,
  patch: z.strictObject({
    code: NonEmptyString.max(128).optional(),
    nameAr: NonEmptyString.max(256).optional(),
    nameEn: NonEmptyString.max(256).optional(),
    parentId: NonEmptyString.max(128).optional().nullable(),
    accountType: z.enum(['assets', 'liabilities', 'equity', 'revenue', 'expenses']).optional(),
    subtype: z.string().optional(),
    normalBalance: z.enum(['debit', 'credit']).optional(),
    description: z.string().max(4000).optional(),
    isPosting: z.boolean().optional(),
    isControlAccount: z.boolean().optional(),
    controlAccountCategory: z.enum(['accounts_receivable', 'accounts_payable']).optional().nullable(),
    isActive: z.boolean().optional(),
    reportGroupId: NonEmptyString.max(128).optional().nullable(),
  }),
});

export const AccountDeactivateSchema = z.strictObject({
  id: NonEmptyString,
});

export const AccountListSchema = z.strictObject({
  page: z.number().int().min(1).max(1_000_000).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(128).optional(),
  sortBy: z.enum(['code', 'nameEn', 'nameAr', 'accountType', 'level']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
  parentId: NonEmptyString.max(128).nullable().optional(),
  control: z.enum(['none', 'accounts_receivable', 'accounts_payable']).optional(),
  accountType: z.enum(['assets', 'liabilities', 'equity', 'revenue', 'expenses']).optional(),
  active: z.boolean().optional(),
  posting: z.boolean().optional(),
});

export const AccountLookupSchema = AccountListSchema.extend({
  context: z.enum(['manual-journal', 'parent-account', 'general']),
  excludeId: NonEmptyString.max(128).optional(),
});

/** Fiscal years & periods */
export const FiscalYearCreateSchema = z.strictObject({
  name: NonEmptyString,
  startDate: DateString,
  endDate: DateString,
});

export const FiscalYearUpdateSchema = z.strictObject({
  id: NonEmptyString,
  name: NonEmptyString.optional(),
  startDate: DateString.optional(),
  endDate: DateString.optional(),
});

export const FiscalPeriodIdSchema = z.strictObject({
  id: NonEmptyString,
});

export const FiscalPeriodGenerateSchema = z.strictObject({
  fiscalYearId: NonEmptyString,
});

export const FiscalPeriodsListSchema = z.strictObject({
  fiscalYearId: NonEmptyString.optional(),
});

export const FiscalPeriodCreateSchema = FiscalYearCreateSchema.extend({ fiscalYearId: NonEmptyString });
export const FiscalPeriodUpdateSchema = FiscalYearUpdateSchema;

export const FiscalPeriodActionSchema = z.strictObject({
  id: NonEmptyString,
  reason: z.string().trim().min(1).max(500).optional(),
});

/** Journal entry line */
export const JournalEntryLineInputSchema = z.strictObject({
  id: z.string().min(1).max(128).optional(),
  lineNumber: z.coerce.number().int().nonnegative(),
  accountId: NonEmptyString,
  description: z.string().optional(),
  debitAmount: MoneyMinorUnits.default(0),
  creditAmount: MoneyMinorUnits.default(0),
  customerId: z.string().optional(),
  supplierId: z.string().optional(),
  reference: z.string().optional(),
});

export const JournalEntryDraftInputSchema = z.strictObject({
  entryDate: DateString,
  accountingEffectiveDate: DateString,
  fiscalYearId: NonEmptyString,
  fiscalPeriodId: NonEmptyString,
  entryType: z.enum(['general', 'adjustment']),
  referenceNumber: z.string().optional(),
  description: z.string().optional(),
  lines: z.array(JournalEntryLineInputSchema),
});

export const JournalEntryCreateRequestSchema = z.strictObject({
  entry: JournalEntryDraftInputSchema,
});

export const JournalEntryIdSchema = z.object({
  id: NonEmptyString,
});

export const JournalEntryApprovalSchema = JournalEntryIdSchema.extend({
  expectedVersion: z.number().int().positive(),
}).strict();

export const journalStatuses = ['draft', 'approved', 'posted', 'reversed'] as const;
export const journalTypes = ['general', 'opening', 'sales', 'purchase', 'receipt', 'payment',
  'adjustment', 'transfer', 'closing', 'reversal'] as const;
export const journalSortFields = ['entryNumber', 'entryDate', 'accountingEffectiveDate',
  'createdAt', 'postedAt', 'totalDebit', 'totalCredit', 'status', 'entryType'] as const;
export const journalReversalStates = ['none', 'original', 'pending', 'awaitingPosting', 'effective'] as const;

const JournalQueryDate = z.iso.date();
const JournalPostingBound = z.union([JournalQueryDate, z.iso.datetime({ offset: true, precision: 3 })]);
const JournalQueryAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const JournalQueryId = NonEmptyString.max(128);
const JournalPage = {
  page: z.number().int().min(1).max(100_000_000).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
};
const journalRanges = [
  ['fromDate', 'toDate'], ['effectiveFrom', 'effectiveTo'],
  ['createdFrom', 'createdTo'],
  ['minDebit', 'maxDebit'], ['minCredit', 'maxCredit'],
] as const;

export const JournalEntryListSchema = z.strictObject({
  ...JournalPage,
  search: z.string().trim().max(200).refine((value) => !/\p{Cc}/u.test(value), 'Search cannot contain control characters').optional(),
  sortBy: z.enum(journalSortFields).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
  status: z.enum(journalStatuses).optional(),
  entryType: z.enum(journalTypes).optional(),
  fromDate: JournalQueryDate.optional(),
  toDate: JournalQueryDate.optional(),
  effectiveFrom: JournalQueryDate.optional(),
  effectiveTo: JournalQueryDate.optional(),
  createdFrom: JournalQueryDate.optional(),
  createdTo: JournalQueryDate.optional(),
  postedFrom: JournalPostingBound.optional(),
  postedTo: JournalPostingBound.optional(),
  fiscalYearId: JournalQueryId.optional(),
  fiscalPeriodId: JournalQueryId.optional(),
  accountId: JournalQueryId.optional(),
  createdById: JournalQueryId.optional(),
  approvedById: JournalQueryId.optional(),
  postedById: JournalQueryId.optional(),
  reversalState: z.enum(journalReversalStates).optional(),
  minDebit: JournalQueryAmount.optional(),
  maxDebit: JournalQueryAmount.optional(),
  minCredit: JournalQueryAmount.optional(),
  maxCredit: JournalQueryAmount.optional(),
}).superRefine((query, context) => {
  for (const [first, last] of journalRanges) {
    const start = query[first];
    const end = query[last];
    if (start !== undefined && end !== undefined && start > end) {
      context.addIssue({ code: 'custom', path: [last], message: 'End must be at or after start' });
    }
  }
  if (query.postedFrom && query.postedTo
    && journalPostingBound(query.postedFrom, 'start') > journalPostingBound(query.postedTo, 'end')) {
    context.addIssue({ code: 'custom', path: ['postedTo'], message: 'End must be at or after start' });
  }
});

export function journalPostingBound(value: string, direction: 'start' | 'end'): string {
  if (value.length === 10) return `${value}T${direction === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`;
  return new Date(value).toISOString();
}

export const JournalAuditListSchema = z.strictObject({ ...JournalPage, id: JournalQueryId });

export const JournalEntryPostSchema = z.strictObject({
  id: NonEmptyString,
  expectedVersion: z.number().int().positive().optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

export const JournalEntryReverseSchema = z.strictObject({
  id: NonEmptyString,
  effectiveDate: DateString,
  reason: NonEmptyString.max(500),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

export const AccountingSettingSetSchema = z.object({
  key: z.enum([
    'journal.approval_required',
    'journal.segregation_of_duties',
    'journal.number_format',
    'accounting.base_currency',
  ]),
  value: z.string().trim().min(1).max(128),
});

/** General ledger query */
export const LedgerQuerySchema = z.object({
  accountId: z.string().optional(),
  fromDate: DateString.optional(),
  toDate: DateString.optional(),
  fiscalYearId: z.string().optional(),
  fiscalPeriodId: z.string().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(100),
});

/** Trial balance query */
export const TrialBalanceQuerySchema = z.object({
  fromDate: DateString.optional(),
  toDate: DateString.optional(),
  fiscalYearId: z.string().optional(),
  fiscalPeriodId: z.string().optional(),
  accountType: z.string().optional(),
  level: z.coerce.number().int().nonnegative().optional(),
  hideZero: z.coerce.boolean().optional().default(true),
});

/** Customers / suppliers */
export const CustomerCreateSchema = z.object({
  code: NonEmptyString,
  name: NonEmptyString,
  type: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  taxId: z.string().optional(),
  creditLimit: MoneyMinorUnits.optional(),
  paymentTerms: z.string().optional(),
  receivableControlAccountId: NonEmptyString,
  isActive: z.coerce.boolean().default(true),
  notes: z.string().optional(),
});

export const CustomerUpdateSchema = z.object({
  id: NonEmptyString,
  patch: z.object({
    code: NonEmptyString.optional(),
    name: NonEmptyString.optional(),
    receivableControlAccountId: NonEmptyString.optional(),
    isActive: z.coerce.boolean().optional(),
  }),
});

export const CustomerStatementSchema = z.object({
  customerId: NonEmptyString,
  fromDate: DateString.optional(),
  toDate: DateString.optional(),
});

export const SupplierCreateSchema = z.object({
  code: NonEmptyString,
  name: NonEmptyString,
  type: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  taxId: z.string().optional(),
  creditLimit: MoneyMinorUnits.optional(),
  paymentTerms: z.string().optional(),
  payableControlAccountId: NonEmptyString,
  isActive: z.coerce.boolean().default(true),
  notes: z.string().optional(),
});

export const SupplierUpdateSchema = z.object({
  id: NonEmptyString,
  patch: z.object({
    code: NonEmptyString.optional(),
    name: NonEmptyString.optional(),
    payableControlAccountId: NonEmptyString.optional(),
    isActive: z.coerce.boolean().optional(),
  }),
});

/** Reports */
export const IncomeStatementSchema = z.object({
  fromDate: DateString,
  toDate: DateString,
  comparePrevious: z.coerce.boolean().optional().default(false),
});

export const BalanceSheetSchema = z.object({
  asOfDate: DateString,
});

export const DashboardSchema = z.object({
  fiscalYearId: z.string().optional(),
  fromDate: DateString.optional(),
  toDate: DateString.optional(),
});

/** Settings */
export const SettingGetSchema = z.object({
  key: NonEmptyString,
});

export const SettingSetSchema = z.object({
  key: NonEmptyString,
  value: z.string(),
});

/** Backup / restore */
export const BackupCreateSchema = z.object({
  destinationPath: z.string().optional(),
});

export const BackupRestoreSchema = z.object({
  backupPath: NonEmptyString,
});

export const BackupVerifySchema = z.object({
  backupPath: NonEmptyString,
});

/** App */
export const LocaleSchema = z.object({
  locale: z.enum(['ar', 'en']),
});

export const ThemeSchema = z.object({
  theme: z.enum(['light', 'dark']),
});

/** ------------------------------------------------------------------ */
/* Validation helper                                                  */
/* ------------------------------------------------------------------ */

/**
 * Validate a payload against a zod schema.
 * Returns { ok, value } or { ok: false, error }.
 */
export function validate<I, T>(
  schema: z.ZodType<T, I>,
  input: unknown,
): { ok: true; value: T } | { ok: false; error: string } {
  const result = schema.safeParse(input);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  const issues = result.error.issues
    .map((i) => `${i.path.join('.')}: ${i.message}`)
    .join('; ');
  return { ok: false, error: issues || 'Validation failed' };
}

export default {
  validate,
  ListRequestSchema,
  LoginRequestSchema,
  ChangePasswordSchema,
  FirstRunSetupSchema,
  UserCreateSchema,
  UserUpdateSchema,
  UserDeleteSchema,
  AccountCreateSchema,
  AccountUpdateSchema,
  AccountDeactivateSchema,
  FiscalYearCreateSchema,
  FiscalPeriodIdSchema,
  JournalEntryDraftInputSchema,
  JournalEntryCreateRequestSchema,
  JournalEntryIdSchema,
  LedgerQuerySchema,
  TrialBalanceQuerySchema,
  CustomerCreateSchema,
  CustomerUpdateSchema,
  CustomerStatementSchema,
  SupplierCreateSchema,
  SupplierUpdateSchema,
  IncomeStatementSchema,
  BalanceSheetSchema,
  DashboardSchema,
  SettingGetSchema,
  SettingSetSchema,
  BackupCreateSchema,
  BackupRestoreSchema,
  BackupVerifySchema,
  LocaleSchema,
  ThemeSchema,
};
