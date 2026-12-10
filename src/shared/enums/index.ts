/**
 * Shared accounting enums.
 * Central source of truth for domain enumerations used across main and renderer processes.
 */

export enum AccountType {
  ASSETS = 'assets',
  LIABILITIES = 'liabilities',
  EQUITY = 'equity',
  REVENUE = 'revenue',
  EXPENSES = 'expenses',
}

export enum NormalBalance {
  DEBIT = 'debit',
  CREDIT = 'credit',
}

export enum JournalEntryStatus {
  DRAFT = 'draft',
  APPROVED = 'approved',
  POSTED = 'posted',
  REVERSED = 'reversed',
}

export enum JournalEntryType {
  GENERAL = 'general',
  OPENING = 'opening',
  SALES = 'sales',
  PURCHASE = 'purchase',
  RECEIPT = 'receipt',
  PAYMENT = 'payment',
  ADJUSTMENT = 'adjustment',
  TRANSFER = 'transfer',
  CLOSING = 'closing',
  REVERSAL = 'reversal',
}

export enum FiscalYearStatus {
  OPEN = 'open',
  CLOSED = 'closed',
}

export enum PeriodStatus {
  OPEN = 'open',
  LOCKED = 'locked',
  CLOSED = 'closed',
}

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

export enum Language {
  ARABIC = 'ar',
  ENGLISH = 'en',
}

export enum Theme {
  LIGHT = 'light',
  DARK = 'dark',
}

export enum ReportFormat {
  PDF = 'pdf',
  EXCEL = 'xlsx',
}

export enum AuditAction {
  LOGIN = 'login',
  LOGOUT = 'logout',
  LOGIN_FAILED = 'login_failed',
  ACCOUNT_CREATE = 'account_create',
  ACCOUNT_UPDATE = 'account_update',
  ACCOUNT_DEACTIVATE = 'account_deactivate',
  JOURNAL_CREATE = 'journal_create',
  JOURNAL_APPROVE = 'journal_approve',
  JOURNAL_POST = 'journal_post',
  JOURNAL_REVERSE = 'journal_reverse',
  JOURNAL_DELETE = 'journal_delete',
  PERIOD_OPEN = 'period_open',
  PERIOD_LOCK = 'period_lock',
  PERIOD_CLOSE = 'period_close',
  PERIOD_REOPEN = 'period_reopen',
  USER_CREATE = 'user_create',
  USER_UPDATE = 'user_update',
  PERMISSION_CHANGE = 'permission_change',
  SETTING_CHANGE = 'setting_change',
  BACKUP_CREATE = 'backup_create',
  BACKUP_RESTORE = 'backup_restore',
}

export enum EntrySource {
  MANUAL = 'manual',
  SYSTEM = 'system',
}

export enum Direction {
  DEBIT = 'debit',
  CREDIT = 'credit',
}

export enum BalanceSheetSection {
  ASSETS = 'assets',
  LIABILITIES = 'liabilities',
  EQUITY = 'equity',
}

export enum IncomeStatementSection {
  REVENUE = 'revenue',
  COST_OF_GOODS_SOLD = 'cogs',
  GROSS_PROFIT = 'gross_profit',
  OPERATING_EXPENSES = 'operating_expenses',
  OPERATING_PROFIT = 'operating_profit',
  OTHER_INCOME = 'other_income',
  OTHER_EXPENSES = 'other_expenses',
  PROFIT_BEFORE_TAX = 'profit_before_tax',
  INCOME_TAX = 'income_tax',
  NET_PROFIT_LOSS = 'net_profit_loss',
}

export default {
  AccountType,
  NormalBalance,
  JournalEntryStatus,
  JournalEntryType,
  FiscalYearStatus,
  PeriodStatus,
  UserStatus,
  Language,
  Theme,
  ReportFormat,
  AuditAction,
  EntrySource,
  Direction,
  BalanceSheetSection,
  IncomeStatementSection,
};
