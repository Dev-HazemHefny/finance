import crypto from 'node:crypto';
import type { Account, AccountNode, PaginatedResult } from '@shared/types';
import type { AccountListRequest, AccountLookupRequest, AccountResult, AccountReportGroup } from '@shared/contracts';
import { validateAccountInput } from './domain/chartOfAccountsPolicy';
import type { AccountingAuthorizer, AccountingTransactions, AccountingAudit } from './application/accountingPorts';
import { AccountingError, AlreadyExistsError, ValidationError } from '../errors/AppError';
import { toAccount, type AccountCreateInput, type AccountRow, type AccountUpdateInput, type ChartOfAccountsRepository } from './application/chartOfAccountsRepository';
export type { AccountCreateInput, AccountUpdateInput } from './application/chartOfAccountsRepository';

const now = () => new Date().toISOString();

export class ChartOfAccountsService {
  constructor(
    private readonly repository: ChartOfAccountsRepository,
    private readonly audit: AccountingAudit,
    private readonly transactions: AccountingTransactions,
    private readonly authorize: AccountingAuthorizer,
  ) {}

  accountRow(id: string): AccountRow { return this.repository.accountRow(id); }

  private validateAccountInput(input: Omit<AccountCreateInput, 'subtype'> & { subtype?: string }, parent?: AccountRow): void {
    validateAccountInput(input, parent, (id, type, statement) => this.repository.reportGroupMatches(id, type, statement));
  }

  private validateNewParent(parent?: AccountRow): void {
    if (!parent) return;
    if (!parent.isActive) throw new ValidationError('Choose an active parent account.');
    if (this.repository.hasHistory(parent.id)) {
      throw new AccountingError('Cannot add children beneath an account with financial history.');
    }
  }

  hasChildren(id: string): boolean { return this.repository.hasChildren(id); }

  listAccounts(request: AccountListRequest): PaginatedResult<AccountResult> {
    this.authorize('accounts.view');
    return this.repository.query(request);
  }

  lookup(request: AccountLookupRequest): PaginatedResult<AccountResult> {
    this.authorize('accounts.view');
    return this.repository.query(request, request);
  }

  treePage(request: AccountListRequest): PaginatedResult<AccountResult> {
    this.authorize('accounts.view');
    return this.repository.query(request.search ? request : { parentId: null, ...request });
  }

  reportGroups(): AccountReportGroup[] {
    this.authorize('accounts.view');
    return this.repository.reportGroups();
  }

  getAccount(id: string): AccountResult {
    this.authorize('accounts.view');
    return this.repository.result(this.accountRow(id));
  }

  accountTree(): AccountNode[] {
    this.authorize('accounts.view');
    const rows = this.repository.allAccounts();
    const byId = new Map(rows.map((row) => [row.id, { ...toAccount(row), children: [] as AccountNode[] }]));
    const roots: AccountNode[] = [];
    for (const node of byId.values()) {
      if (node.parentId) byId.get(node.parentId)?.children.push(node);
      else roots.push(node);
    }
    return roots;
  }

  createAccount(input: AccountCreateInput): Account {
    const { user } = this.authorize('accounts.create');
    return this.transactions.write(() => {
      if (this.repository.idByCode(input.code) !== undefined) {
        throw new AlreadyExistsError('Account code');
      }
      const parent = input.parentId ? this.accountRow(input.parentId) : undefined;
      this.validateNewParent(parent);
      this.validateAccountInput(input, parent);
      const id = crypto.randomUUID();
      const timestamp = now();
      const level = parent ? parent.level + 1 : 0;
      this.repository.insert({
        id, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn, parentId: input.parentId ?? null,
        accountType: input.accountType, subtype: input.subtype, normalBalance: input.normalBalance,
        description: input.description ?? null, level, isPosting: Number(input.isPosting),
        isControlAccount: Number(input.isControlAccount), controlAccountCategory: input.controlAccountCategory ?? null,
        isActive: Number(input.isActive), reportGroupId: input.reportGroupId ?? null, createdAt: timestamp, updatedAt: timestamp,
      });
      const created = toAccount(this.accountRow(id));
      this.audit(user.id, 'account_create', 'accounts', 'account', id, undefined, created);
      return created;
    });
  }

  updateAccount(id: string, patch: AccountUpdateInput): Account {
    return this.transactions.write(() => {
      const { user } = this.authorize('accounts.update');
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
      if (next.code !== current.code && this.repository.idByCode(next.code) !== undefined) {
        throw new AlreadyExistsError('Account code');
      }
      if (next.parentId === id) throw new AccountingError('Circular account hierarchy is not allowed.');
      if (next.isPosting && this.hasChildren(id)) throw new AccountingError('A summary account with children cannot receive postings.');
      const hasHistory = this.repository.hasHistory(id);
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
      if (next.parentId !== current.parentId) this.validateNewParent(parent);
      const classificationChanged = next.parentId !== current.parentId || next.accountType !== current.accountType
        || next.subtype !== current.subtype || next.normalBalance !== current.normalBalance
        || next.reportGroupId !== current.reportGroupId || next.isPosting !== current.isPosting
        || next.isControlAccount !== current.isControlAccount || next.controlAccountCategory !== current.controlAccountCategory;
      if (classificationChanged) {
        this.validateAccountInput({ ...toAccount(next), subtype: next.subtype ?? '' }, parent);
      } else if (!next.code.trim() || !next.nameAr.trim() || !next.nameEn.trim()) {
        throw new ValidationError('Account code and both names are required.');
      }
      const timestamp = now();
      this.repository.update(next, timestamp);
      const updated = toAccount(this.accountRow(id));
      const action = next.parentId !== current.parentId ? 'account_reparent' : 'account_update';
      this.audit(user.id, action, 'accounts', 'account', id, toAccount(current), updated);
      return updated;
    });
  }

  setAccountActive(id: string, active: boolean): Account {
    const permission = active ? 'accounts.reactivate' : 'accounts.deactivate';
    const { user } = this.authorize(permission);
    return this.transactions.write(() => {
      const current = this.accountRow(id);
      if (Boolean(current.isActive) === active) return toAccount(current);
      if (active) {
        const parent = current.parentId ? this.accountRow(current.parentId) : undefined;
        this.validateNewParent(parent);
        this.validateAccountInput(toAccount(current), parent);
        if (current.isPosting && this.hasChildren(id)) throw new AccountingError('A summary account with children cannot receive postings.');
      }
      const timestamp = now();
      this.repository.setActive(id, active, timestamp);
      this.audit(user.id, active ? 'account_reactivate' : 'account_deactivate', 'accounts', 'account', id, current, { isActive: active });
      return toAccount(this.accountRow(id));
    });
  }

  deleteAccount(id: string): void {
    const { user } = this.authorize('accounts.delete');
    this.transactions.write(() => {
      const current = this.accountRow(id);
      this.repository.delete(id);
      this.audit(user.id, 'account_delete', 'accounts', 'account', id, current, undefined);
    });
  }

  initializeAccountTemplate(): { created: number } {
    const { user } = this.authorize('accounts.create');
    const timestamp = now();
    const templates = this.repository.activeTemplates();
    let created = 0;
    this.transactions.write(() => {
      const codeToId = new Map<string, string>();
      for (const template of templates) {
        const parentId = template.parentCode ? codeToId.get(template.parentCode) : undefined;
        if (template.parentCode && !parentId) throw new AccountingError('Account template parent was not initialized.');
        const existingId = this.repository.idByCode(template.code);
        const boundId = this.repository.templateAccountId(template.code);
        if (boundId) {
          if (existingId && existingId !== boundId) throw new AlreadyExistsError('Conflicting account code ' + template.code);
          codeToId.set(template.code, boundId);
          continue;
        }
        if (existingId) {
          const account = this.accountRow(existingId);
          if (account.accountType !== template.accountType || account.parentId !== (parentId ?? null)
            || account.isPosting !== template.isPosting || account.controlAccountCategory !== template.controlAccountCategory) {
            throw new AlreadyExistsError('Conflicting account code ' + template.code);
          }
          this.repository.bindTemplateAccount(template.code, existingId);
          codeToId.set(template.code, existingId);
          continue;
        }
        this.validateNewParent(parentId ? this.accountRow(parentId) : undefined);
        const id = crypto.randomUUID();
        const level = parentId ? this.accountRow(parentId).level + 1 : 0;
        this.repository.insert({
          id, code: template.code, nameAr: template.nameAr, nameEn: template.nameEn, parentId: parentId ?? null,
          accountType: template.accountType, subtype: template.subtype, normalBalance: template.normalBalance,
          level, isPosting: template.isPosting, isControlAccount: template.controlAccountCategory ? 1 : 0,
          controlAccountCategory: template.controlAccountCategory ?? null, isActive: 1, description: null,
          reportGroupId: null, createdAt: timestamp, updatedAt: timestamp,
        });
        this.repository.bindTemplateAccount(template.code, id);
        codeToId.set(template.code, id);
        created += 1;
      }
      this.audit(user.id, 'account_template_initialize', 'accounts', 'account_template', 'default', undefined, { created });
    });
    return { created };
  }

}
