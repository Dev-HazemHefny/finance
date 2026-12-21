import { ACCOUNT_SUBTYPES, ACCOUNT_TYPE_NORMAL_BALANCE } from '@shared/types/accountClassifications';
import { ValidationError } from '../../errors/AppError';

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

export function validateAccountInput(
  input: Omit<AccountCreateInput, 'subtype'> & { subtype?: string },
  parent: { accountType: AccountCreateInput['accountType']; isPosting: number } | undefined,
  reportGroupMatches: (id: string, type: AccountCreateInput['accountType'], statement: 'balance_sheet' | 'income_statement') => boolean,
): void {
  if (!input.code.trim() || !input.nameAr.trim() || !input.nameEn.trim()) {
    throw new ValidationError('Account code and both names are required.');
  }
  if (input.subtype !== undefined) {
    if (!ACCOUNT_SUBTYPES[input.accountType]?.includes(input.subtype)) {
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
    const requiredType = input.controlAccountCategory === 'accounts_receivable' ? 'assets' : 'liabilities';
    if (input.accountType !== requiredType) throw new ValidationError('Control category does not match the account type.');
    if (input.isPosting !== true) {
      throw new ValidationError('Control accounts must be posting accounts.');
    }
  } else if (input.controlAccountCategory) {
    throw new ValidationError('A control category requires a control account.');
  }
  if (input.reportGroupId && !reportGroupMatches(input.reportGroupId, input.accountType, ['assets', 'liabilities', 'equity'].includes(input.accountType) ? 'balance_sheet' : 'income_statement')) {
    throw new ValidationError('Report group does not match the account type.');
  }
}

