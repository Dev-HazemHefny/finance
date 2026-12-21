import type Database from 'better-sqlite3';
import type { PaginatedResult } from '@shared/types';
import type { AccountListRequest, AccountLookupRequest, AccountResult, AccountReportGroup } from '@shared/contracts';
import { NotFoundError } from '../../errors/AppError';
import { toAccount, type AccountRow, type AccountTemplateRow, type ChartOfAccountsRepository } from '../application/chartOfAccountsRepository';

const accountColumns = `id, code, name_ar AS nameAr, name_en AS nameEn, parent_id AS parentId,
             account_type AS accountType, subtype, normal_balance AS normalBalance,
             description, level, is_posting AS isPosting,
             is_control_account AS isControlAccount,
             control_account_category AS controlAccountCategory,
             is_active AS isActive, report_group_id AS reportGroupId,
             created_at AS createdAt, updated_at AS updatedAt`;

function normalizeAccountSearch(value: string): string {
  return value.replace(/[\u0610-\u061a\u064b-\u065f]|\u0640|\u0670/g, '').replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627').replace(/\u0649/g, '\u064a');
}


export class SqliteChartOfAccountsRepository implements ChartOfAccountsRepository {
  constructor(private readonly db: Database.Database) {}

  accountRow(id: string): AccountRow {
    const row = this.db.prepare<[string], AccountRow>(`
      SELECT ${accountColumns} FROM accounts WHERE id = ?
    `).get(id);
    if (!row) throw new NotFoundError('Account');
    return row;
  }


  result(row: AccountRow): AccountResult {
    const parents = this.db.prepare<[string], {
      id: string; parentId: string | null; code: string; nameAr: string; nameEn: string;
    }>(`
      WITH RECURSIVE ancestors(id) AS (
        SELECT parent_id FROM accounts WHERE id = ?
        UNION
        SELECT a.parent_id FROM accounts a JOIN ancestors p ON a.id = p.id
      )
      SELECT a.id, a.parent_id AS parentId, a.code, a.name_ar AS nameAr, a.name_en AS nameEn
      FROM accounts a JOIN ancestors p ON a.id = p.id
    `).all(row.id);
    const byId = new Map(parents.map((parent) => [parent.id, parent]));
    const ancestors: AccountResult['ancestors'] = [];
    const seen = new Set([row.id]);
    let parent = row.parentId ? byId.get(row.parentId) : undefined;
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);
      ancestors.push({ id: parent.id, code: parent.code, nameAr: parent.nameAr, nameEn: parent.nameEn });
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return { ...toAccount(row), hasChildren: this.hasChildren(row.id), ancestors: ancestors.reverse() };
  }

  hasChildren(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM accounts WHERE parent_id = ? LIMIT 1').get(id));
  }

  allAccounts(): AccountRow[] {
    return this.db.prepare<[], AccountRow>(`SELECT ${accountColumns} FROM accounts ORDER BY code`).all();
  }

  hasHistory(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM journal_entry_lines WHERE account_id = ? LIMIT 1').get(id));
  }

  reportGroups(): AccountReportGroup[] {
    return this.db.prepare<[], AccountReportGroup>(`
      SELECT id, name_ar AS nameAr, name_en AS nameEn, section, statement_type AS statementType
      FROM account_report_groups ORDER BY sort_order, code
    `).all();
  }

  reportGroupMatches(id: string, type: AccountRow['accountType'], statement: 'balance_sheet' | 'income_statement'): boolean {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM account_report_groups WHERE id = ? AND section = ? AND statement_type = ?
    `).get(id, type, statement));
  }

  idByCode(code: string): string | undefined {
    return this.db.prepare<[string], string>('SELECT id FROM accounts WHERE code = ?').pluck().get(code);
  }

  templateAccountId(code: string): string | undefined {
    return this.db.prepare<[string], string>('SELECT account_id FROM account_template_assignments WHERE template_code = ?').pluck().get(code);
  }

  bindTemplateAccount(code: string, id: string): void {
    this.db.prepare('INSERT INTO account_template_assignments (template_code, account_id) VALUES (?, ?)').run(code, id);
  }

  activeTemplates(): AccountTemplateRow[] {
    return this.db.prepare<[], AccountTemplateRow>(`
      SELECT code, name_ar AS nameAr, name_en AS nameEn, parent_code AS parentCode,
             account_type AS accountType, subtype, normal_balance AS normalBalance,
             is_posting AS isPosting, control_account_category AS controlAccountCategory
      FROM account_templates WHERE is_active = 1 ORDER BY sort_order
    `).all();
  }

  insert(row: AccountRow): void {
    this.db.prepare(`
      INSERT INTO accounts (
        id, code, name_ar, name_en, parent_id, account_type, subtype, normal_balance, description,
        level, is_posting, is_control_account, control_account_category, is_active, report_group_id,
        created_at, updated_at
      ) VALUES (
        @id, @code, @nameAr, @nameEn, @parentId, @accountType, @subtype, @normalBalance, @description,
        @level, @isPosting, @isControlAccount, @controlAccountCategory, @isActive, @reportGroupId,
        @createdAt, @updatedAt
      )
    `).run(row);
  }

  update(row: AccountRow, timestamp: string): void {
    this.db.prepare(`
      UPDATE accounts SET code = @code, name_ar = @nameAr, name_en = @nameEn, parent_id = @parentId,
        account_type = @accountType, subtype = @subtype, normal_balance = @normalBalance, description = @description,
        is_posting = @isPosting, is_control_account = @isControlAccount, control_account_category = @controlAccountCategory,
        is_active = @isActive, report_group_id = @reportGroupId, updated_at = @updatedAt
      WHERE id = @id
    `).run({ ...row, updatedAt: timestamp });
  }

  setActive(id: string, active: boolean, timestamp: string): void {
    this.db.prepare('UPDATE accounts SET is_active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, timestamp, id);
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  }

  query(request: AccountListRequest, lookup?: AccountLookupRequest): PaginatedResult<AccountResult> {
    const page = request.page ?? 1;
    const pageSize = request.pageSize ?? 50;
    const clauses = ['1 = 1'];
    const params: Record<string, string | number> = { limit: pageSize, offset: (page - 1) * pageSize };
    const search = request.search?.trim();
    if (search) {
      this.db.function('account_search_name', { deterministic: true }, normalizeAccountSearch);
      params.search = search.toLowerCase();
      params.nameSearch = normalizeAccountSearch(search);
      clauses.push(`(instr(lower(a.code), @search) > 0 OR instr(lower(a.name_en), @search) > 0
        OR (@nameSearch <> '' AND instr(account_search_name(a.name_ar), @nameSearch) > 0))`);
    }
    if (request.accountType) {
      clauses.push('a.account_type = @accountType');
      params.accountType = request.accountType;
    }
    if (request.parentId === null) clauses.push('a.parent_id IS NULL');
    if (request.parentId) {
      clauses.push('a.parent_id = @parentId');
      params.parentId = request.parentId;
    }
    if (request.active !== undefined) {
      clauses.push('a.is_active = @active');
      params.active = Number(request.active);
    }
    if (request.posting !== undefined) {
      clauses.push('a.is_posting = @posting');
      params.posting = Number(request.posting);
    }
    if (request.control === 'none') clauses.push('a.is_control_account = 0');
    else if (request.control) {
      clauses.push('a.control_account_category = @control');
      params.control = request.control;
    }
    if (lookup?.context === 'manual-journal') {
      clauses.push('a.is_active = 1 AND a.is_posting = 1 AND a.is_control_account = 0');
      clauses.push('NOT EXISTS (SELECT 1 FROM accounts child WHERE child.parent_id = a.id)');
    }
    if (lookup?.context === 'parent-account') {
      clauses.push('a.is_active = 1 AND a.is_posting = 0 AND a.is_control_account = 0');
      clauses.push(`NOT EXISTS (
        SELECT 1 FROM journal_entry_lines l
        WHERE l.account_id = a.id
      )`);
      if (lookup.excludeId) {
        params.excludeId = lookup.excludeId;
        clauses.push(`EXISTS (
          WITH RECURSIVE subtree(id) AS (
            SELECT @excludeId
            UNION
            SELECT child.id FROM accounts child JOIN subtree s ON child.parent_id = s.id
          )
          SELECT 1
          WHERE a.id NOT IN (SELECT id FROM subtree)
            AND (a.id = (SELECT parent_id FROM accounts WHERE id = @excludeId) OR NOT EXISTS (
              SELECT 1 FROM subtree s JOIN journal_entry_lines l ON l.account_id = s.id
              JOIN journal_entries j ON j.id = l.journal_entry_id
              WHERE s.id = @excludeId OR j.status IN ('posted', 'reversed')
            ))
        )`);
      }
    }
    const where = clauses.join(' AND ');
    const sorts = { code: 'a.code', nameEn: 'a.name_en COLLATE NOCASE', nameAr: 'a.name_ar', accountType: 'a.account_type', level: 'a.level' };
    const field = sorts[request.sortBy ?? 'code'] ?? sorts.code;
    const direction = request.sortDir === 'desc' ? 'DESC' : 'ASC';
    const rank = lookup && search ? 'CASE WHEN lower(a.code) = @search THEN 0 WHEN instr(lower(a.code), @search) = 1 THEN 1 ELSE 2 END,' : '';
    const total = this.db.prepare(`SELECT COUNT(*) FROM accounts a WHERE ${where}`).pluck().get(params) as number;
    const rows = this.db.prepare<[typeof params], AccountRow>(`
      SELECT ${accountColumns} FROM accounts a WHERE ${where}
      ORDER BY ${rank} ${field} ${direction}, a.code ASC, a.id ASC LIMIT @limit OFFSET @offset
    `).all(params);
    return { data: rows.map((row) => this.result(row)), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }


}
