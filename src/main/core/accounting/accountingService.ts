import crypto from 'node:crypto';
import { EntrySource } from '@shared/enums';
import type Database from 'better-sqlite3';
import type {
  CalendarNameAndDates,
  JournalEntry,
  JournalEntryDraftInput,
} from '@shared/types';
import { ChartOfAccountsService, type AccountCreateInput, type AccountUpdateInput } from './chartOfAccountsService';
import type { AccountListRequest } from '@shared/contracts';
import type { IntegrityResult, JournalDetails, JournalEntryListRequest } from '@shared/contracts/types';
import { JournalQueryService } from './journalQueryService';
import { createSqliteAccountingAudit } from './infrastructure/sqliteAccountingAudit';
import { SqliteAccountingTransactions } from './infrastructure/sqliteAccountingTransactions';
import { SqliteJournalRepository } from './infrastructure/sqliteJournalRepository';
import type { JournalRecord, JournalRepository } from './application/journalRepository';
import { JournalPostingService, type JournalPostInput, type JournalReverseInput } from './application/journalPostingService';
import { journalSnapshot, toJournalEntry } from './application/journalPresentation';
import { AccountingSettingsService } from './application/accountingSettingsService';
import { JournalNumberService } from './application/journalNumberService';
import { SqliteAccountingSettingsRepository } from './infrastructure/sqliteAccountingSettingsRepository';
import { SqliteJournalNumberRepository } from './infrastructure/sqliteJournalNumberRepository';
import { SqliteFiscalCalendarRepository } from './infrastructure/sqliteFiscalCalendarRepository';
import { SqliteChartOfAccountsRepository } from './infrastructure/sqliteChartOfAccountsRepository';
import { SqliteJournalQueries } from './infrastructure/sqliteJournalQueries';
import { scanAccountingIntegrity } from './infrastructure/sqliteAccountingIntegrity';
import { assertApprovalActor, assertExpectedVersion, assertIsoDate, assertManualEntryType,
  validateJournalLines, validateStoredJournal, type PostingAccount,
} from './domain/journalPolicy';
import { FiscalCalendarService, type PeriodActionInput } from './fiscalCalendarService';
import type { AccountingAuthorizer, AccountingTransactions, AccountingAudit } from './application/accountingPorts';
import {
  AccountingError,
  AppError,
  UnbalancedEntryError,
  ValidationError,
} from '../errors/AppError';

function now(): string {
  return new Date().toISOString();
}

export class AccountingService {
  readonly accounts: ChartOfAccountsService;
  readonly calendar: FiscalCalendarService;
  readonly journals: JournalQueryService;

  private readonly transactions: AccountingTransactions;
  private readonly audit: AccountingAudit;
  private readonly journalRepository: JournalRepository;

  private readonly settings: AccountingSettingsService;
  private readonly posting: JournalPostingService;
  private readonly scanIntegrity: () => IntegrityResult[];

  constructor(db: Database.Database, private readonly authorize: AccountingAuthorizer) {
    this.transactions = new SqliteAccountingTransactions(db);
    this.audit = createSqliteAccountingAudit(db);
    this.journalRepository = new SqliteJournalRepository(db);
    this.accounts = new ChartOfAccountsService(new SqliteChartOfAccountsRepository(db), this.audit, this.transactions, authorize);
    this.calendar = new FiscalCalendarService(new SqliteFiscalCalendarRepository(db), this.audit, this.transactions, authorize);
    const settingsRepository = new SqliteAccountingSettingsRepository(db);
    this.settings = new AccountingSettingsService(settingsRepository, this.transactions, this.audit, authorize);
    const numbers = new JournalNumberService(new SqliteJournalNumberRepository(db), () => this.settings.get('journal.number_format'));
    this.posting = new JournalPostingService(
      this.journalRepository, this.calendar, this.settings, numbers, this.postingAccount,
      this.transactions, authorize, this.audit,
    );
    this.journals = new JournalQueryService(new SqliteJournalQueries(db, this.transactions, settingsRepository), authorize);
    this.scanIntegrity = () => scanAccountingIntegrity(db);
  }

  listFiscalYears() { return this.calendar.listFiscalYears(); }
  getFiscalYear(id: string) { return this.calendar.getFiscalYear(id); }
  createFiscalYear(input: CalendarNameAndDates) { return this.calendar.createFiscalYear(input); }
  updateFiscalYear(id: string, patch: Partial<CalendarNameAndDates>) { return this.calendar.updateFiscalYear(id, patch); }
  listFiscalPeriods(fiscalYearId?: string) { return this.calendar.listFiscalPeriods(fiscalYearId); }
  generateFiscalPeriods(fiscalYearId: string) { return this.calendar.generateFiscalPeriods(fiscalYearId); }
  updatePeriodStatus(input: PeriodActionInput, target: 'open' | 'locked' | 'closed') {
    return this.calendar.updatePeriodStatus(input, target);
  }

  listAccounts(request: AccountListRequest) { return this.accounts.listAccounts(request); }
  getAccount(id: string) { return this.accounts.getAccount(id); }
  accountTree() { return this.accounts.accountTree(); }
  createAccount(input: AccountCreateInput) { return this.accounts.createAccount(input); }
  updateAccount(id: string, patch: AccountUpdateInput) { return this.accounts.updateAccount(id, patch); }
  setAccountActive(id: string, active: boolean) { return this.accounts.setAccountActive(id, active); }
  deleteAccount(id: string) { return this.accounts.deleteAccount(id); }
  initializeAccountTemplate() { return this.accounts.initializeAccountTemplate(); }

  getJournalEntry(id: string): JournalEntry {
    this.authorize('journal_entries.view');
    return toJournalEntry(this.journalRepository.get(id), this.journalRepository.lines(id));
  }

  getJournalDetails(id: string): JournalDetails {
    return this.transactions.read(() => ({ ...this.journals.get(id), lines: this.journalRepository.lines(id) }));
  }

  listJournalEntries(request: JournalEntryListRequest) {
    return this.journals.list(request);
  }

  private postingAccount = (id: string): PostingAccount => {
    const account = this.accounts.accountRow(id);
    return {
      isPosting: account.isPosting === 1,
      isActive: Boolean(account.isActive),
      isControlAccount: account.isControlAccount === 1,
      hasChildren: account.isPosting === 1 && this.accounts.hasChildren(id),
    };
  };

  auditJournalRejection<T>(action: 'approve' | 'post' | 'reverse', id: string, operation: () => T): T {
    const { user } = this.authorize(`journal_entries.${action}`);
    try {
      return operation();
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500
        && this.journalRepository.exists(id)) {
        this.audit(user.id, `journal_${action}`, 'journal_entries', 'journal_entry', id,
          undefined, undefined, 'failure', error.message);
      }
      throw error;
    }
  }

  createJournalDraft(input: JournalEntryDraftInput): JournalEntry {
    return this.transactions.write(() => {
      const { user } = this.authorize('journal_entries.create');
      assertManualEntryType(input.entryType);
      assertIsoDate(input.entryDate, 'Entry date');
      const period = this.calendar.resolvePeriod(input.accountingEffectiveDate);
      if (period.fiscalYearId !== input.fiscalYearId || period.id !== input.fiscalPeriodId) {
        throw new ValidationError('Fiscal year and period do not match the accounting effective date.');
      }
      const totals = validateJournalLines(input.lines, this.postingAccount, { allowIncomplete: true, historical: false });
      const timestamp = now();
      const id = crypto.randomUUID();
      const entryNumber = `DRAFT-${id}`;
      this.journalRepository.create({
        id, entryNumber, entryDate: input.entryDate, effectiveDate: input.accountingEffectiveDate,
        fiscalYearId: input.fiscalYearId, fiscalPeriodId: input.fiscalPeriodId, entryType: input.entryType,
        referenceNumber: input.referenceNumber ?? null, description: input.description ?? null, source: EntrySource.MANUAL,
        sourceReference: input.referenceNumber ?? null, createdById: user.id, createdAt: timestamp,
        reversalOfId: null, totalDebit: Number(totals.debit), totalCredit: Number(totals.credit), currency: 'EGP',
      });
      this.journalRepository.createLines(id, input.lines);
      const snapshot = journalSnapshot(this.journalRepository, this.journalRepository.get(id));
      this.audit(user.id, 'journal_create', 'journal_entries', 'journal_entry', id, undefined, snapshot);
      return toJournalEntry(snapshot.header, snapshot.lines);
    });
  }

  updateJournalDraft(id: string, input: JournalEntryDraftInput, expectedVersion?: number): JournalEntry {
    const { user } = this.authorize('journal_entries.update');
    assertManualEntryType(input.entryType);
    return this.transactions.write(() => {
      const current = this.journalRepository.get(id);
      if (current.source !== 'manual' || current.reversalOfId) {
        throw new AccountingError('System-generated journals cannot be edited manually.');
      }
      assertExpectedVersion(current.version, expectedVersion);
      if (current.status !== 'draft' && current.status !== 'approved') {
        throw new AccountingError('Only draft or approved entries can be edited.');
      }
      assertIsoDate(input.entryDate, 'Entry date');
      const period = this.calendar.resolvePeriod(input.accountingEffectiveDate);
      if (period.fiscalYearId !== input.fiscalYearId || period.id !== input.fiscalPeriodId) {
        throw new ValidationError('Fiscal year and period do not match the accounting effective date.');
      }
      const totals = validateJournalLines(input.lines, this.postingAccount, { allowIncomplete: true, historical: false });
      const before = journalSnapshot(this.journalRepository, current);
      const timestamp = now();
      this.journalRepository.update({
        id, entryDate: input.entryDate, effectiveDate: input.accountingEffectiveDate,
        fiscalYearId: input.fiscalYearId, fiscalPeriodId: input.fiscalPeriodId, entryType: input.entryType,
        referenceNumber: input.referenceNumber ?? null, description: input.description ?? null,
        totalDebit: Number(totals.debit), totalCredit: Number(totals.credit), updatedAt: timestamp,
      });
      this.journalRepository.replaceLines(id, input.lines, before.lines);
      const after = journalSnapshot(this.journalRepository, this.journalRepository.get(id));
      this.audit(user.id, 'journal_update', 'journal_entries', 'journal_entry', id, before, after);
      return toJournalEntry(after.header, after.lines);
    });
  }

  deleteJournalDraft(id: string): void {
    this.transactions.write(() => {
      const { user } = this.authorize('journal_entries.delete');
      const current = this.journalRepository.get(id);
      if (current.status !== 'draft') throw new AccountingError('Only draft entries can be deleted.');
      const before = journalSnapshot(this.journalRepository, current);
      this.journalRepository.delete(id);
      this.audit(user.id, 'journal_delete', 'journal_entries', 'journal_entry', id, before, undefined);
    });
  }

  duplicateJournalEntry(id: string): JournalEntry {
    const { user } = this.authorize('journal_entries.create');
    return this.transactions.write(() => {
      const original = this.journalRepository.get(id);
      if (original.source !== 'manual' || original.reversalOfId) {
        throw new AccountingError('Only manual journals can be duplicated as drafts.');
      }
      const input: JournalEntryDraftInput = {
        entryDate: original.entryDate,
        accountingEffectiveDate: original.effectiveDate,
        fiscalYearId: original.fiscalYearId,
        fiscalPeriodId: original.fiscalPeriodId,
        entryType: original.entryType,
        ...(original.description ? { description: original.description } : {}),
        lines: this.journalRepository.lines(id).map((line) => ({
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
      this.audit(user.id, 'journal_duplicate', 'journal_entries', 'journal_entry', duplicate.id, undefined,
        { ...journalSnapshot(this.journalRepository, this.journalRepository.get(duplicate.id), duplicate.lines), sourceId: id });
      return duplicate;
    });
  }

  validateJournalEntry(id: string): { valid: boolean; errors: string[]; difference: number } {
    this.authorize('journal_entries.view');
    return this.validateStoredJournal(this.journalRepository.get(id));
  }

  private validateStoredJournal(entry: JournalRecord): { valid: boolean; errors: string[]; difference: number } {
    return validateStoredJournal(entry, this.journalRepository.lines(entry.id), this.postingAccount);
  }

  approveJournalEntry(id: string, expectedVersion: number): JournalEntry {
    return this.transactions.write(() => {
      const { user } = this.authorize('journal_entries.approve');
      const current = this.journalRepository.get(id);
      if (current.status !== 'draft') throw new AccountingError('Only draft entries can be approved.');
      assertExpectedVersion(current.version, expectedVersion);
      const validation = this.validateStoredJournal(current);
      if (!validation.valid) throw new UnbalancedEntryError(validation.difference);
      const segregated = current.reversalOfId === null && this.settings.get('journal.segregation_of_duties') === 'true';
      assertApprovalActor(current, user.id, segregated);
      const timestamp = now();
      this.journalRepository.approve(id, user.id, timestamp);
      const after = journalSnapshot(this.journalRepository, this.journalRepository.get(id));
      this.audit(user.id, 'journal_approve', 'journal_entries', 'journal_entry', id, journalSnapshot(this.journalRepository, current, after.lines), after);
      return toJournalEntry(after.header, after.lines);
    });
  }

  returnJournalForEditing(id: string): JournalEntry {
    return this.transactions.write(() => {
      const { user } = this.authorize('journal_entries.return_for_editing');
      const current = this.journalRepository.get(id);
      if (current.status !== 'approved') throw new AccountingError('Only approved entries can be returned for editing.');
      const timestamp = now();
      this.journalRepository.returnForEditing(id, timestamp);
      const after = journalSnapshot(this.journalRepository, this.journalRepository.get(id));
      this.audit(user.id, 'journal_return_for_editing', 'journal_entries', 'journal_entry', id, journalSnapshot(this.journalRepository, current, after.lines), after);
      return toJournalEntry(after.header, after.lines);
    });
  }

  listAccountingSettings() { return this.settings.list(); }
  updateAccountingSetting(key: string, value: string) { return this.settings.update(key, value); }

  postJournalEntry(input: JournalPostInput): JournalEntry { return this.posting.postJournalEntry(input); }
  reverseJournalEntry(input: JournalReverseInput): JournalEntry { return this.posting.reverseJournalEntry(input); }

  integrityCheck(): IntegrityResult[] {
    this.authorize('accounting.integrity.view');
    return this.transactions.read(this.scanIntegrity);
  }
}
