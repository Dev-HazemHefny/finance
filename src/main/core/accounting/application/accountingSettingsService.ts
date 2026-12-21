import type { SettingItem } from '@shared/contracts';
import { NotFoundError, ValidationError } from '../../errors/AppError';
import type { AccountingAudit, AccountingAuthorizer, AccountingTransactions } from './accountingPorts';
import { isJournalNumberFormat } from '../domain/journalNumber';

export interface AccountingSettingsRepository {
  get(key: string): string | undefined;
  list(): Array<{ key: string; value: string }>;
  update(key: string, value: string, timestamp: string): void;
}

function settingType(key: string): 'boolean' | 'string' {
  return key === 'journal.approval_required' || key === 'journal.segregation_of_duties' ? 'boolean' : 'string';
}

export class AccountingSettingsService {
  constructor(
    private readonly repository: AccountingSettingsRepository,
    private readonly transactions: AccountingTransactions,
    private readonly audit: AccountingAudit,
    private readonly authorize: AccountingAuthorizer,
  ) {}

  get(key: string): string {
    const value = this.repository.get(key);
    if (value === undefined) throw new NotFoundError(`Accounting setting ${key}`);
    return value;
  }

  list(): SettingItem[] {
    this.authorize('accounting.settings.manage');
    return this.repository.list().map(({ key, value }) => ({ key, value, type: settingType(key) }));
  }

  update(key: string, value: string): SettingItem {
    const { user } = this.authorize('accounting.settings.manage');
    const type = settingType(key);
    if (type === 'boolean' && value !== 'true' && value !== 'false') {
      throw new ValidationError('Accounting boolean settings must be true or false.');
    }
    if (key === 'accounting.base_currency' && value !== 'EGP') {
      throw new ValidationError('The current accounting currency is fixed to EGP.');
    }
    if (key === 'journal.number_format' && !isJournalNumberFormat(value)) {
      throw new ValidationError('Journal number format must contain one {sequence} or {sequence:6} placeholder.');
    }
    return this.transactions.write(() => {
      const previous = this.get(key);
      const timestamp = new Date().toISOString();
      this.repository.update(key, value, timestamp);
      this.audit(user.id, 'accounting_setting_change', 'accounting', 'accounting_setting', key, { value: previous }, { value });
      return { key, value, type };
    });
  }
}
