import type { Account, PaginatedResult } from '@shared/types';
import type { AccountCreateInput } from '../domain/chartOfAccountsPolicy';
export type { AccountCreateInput, AccountUpdateInput } from '../domain/chartOfAccountsPolicy';
import type { AccountListRequest, AccountLookupRequest, AccountResult, AccountReportGroup } from '@shared/contracts';

export interface AccountRow {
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

export function toAccount(row: AccountRow): Account {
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

export interface AccountTemplateRow {
  code: string;
  nameAr: string;
  nameEn: string;
  parentCode: string | null;
  accountType: Account['accountType'];
  subtype: string;
  normalBalance: Account['normalBalance'];
  isPosting: number;
  controlAccountCategory: AccountCreateInput['controlAccountCategory'] | null;
}

export interface ChartOfAccountsRepository {
  accountRow(id: string): AccountRow;
  allAccounts(): AccountRow[];
  result(row: AccountRow): AccountResult;
  query(request: AccountListRequest, lookup?: AccountLookupRequest): PaginatedResult<AccountResult>;
  hasChildren(id: string): boolean;
  hasHistory(id: string): boolean;
  reportGroups(): AccountReportGroup[];
  reportGroupMatches(id: string, type: AccountRow['accountType'], statement: 'balance_sheet' | 'income_statement'): boolean;
  idByCode(code: string): string | undefined;
  templateAccountId(code: string): string | undefined;
  bindTemplateAccount(code: string, id: string): void;
  activeTemplates(): AccountTemplateRow[];
  insert(row: AccountRow): void;
  update(row: AccountRow, timestamp: string): void;
  setActive(id: string, active: boolean, timestamp: string): void;
  delete(id: string): void;
}
