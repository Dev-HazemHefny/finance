import { NormalBalance } from '../enums';
import type { Account } from './domain';

export const ACCOUNT_SUBTYPES: Readonly<Record<Account['accountType'], readonly string[]>> = {
  assets: ['current_assets', 'non_current_assets', 'cash', 'accounts_receivable', 'inventory', 'prepaid_expenses', 'fixed_assets', 'contra_assets'],
  liabilities: ['current_liabilities', 'non_current_liabilities', 'accounts_payable', 'accrued_liabilities', 'deferred_revenue', 'loans'],
  equity: ['capital', 'retained_earnings', 'other_equity'],
  revenue: ['operating_revenue', 'other_income', 'contra_revenue'],
  expenses: ['cost_of_goods_sold', 'operating_expenses', 'other_expenses', 'tax_expenses'],
};

export const ACCOUNT_TYPE_NORMAL_BALANCE: Readonly<Record<Account['accountType'], Account['normalBalance']>> = {
  assets: NormalBalance.DEBIT,
  liabilities: NormalBalance.CREDIT,
  equity: NormalBalance.CREDIT,
  revenue: NormalBalance.CREDIT,
  expenses: NormalBalance.DEBIT,
};

