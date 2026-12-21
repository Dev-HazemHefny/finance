import type Database from 'better-sqlite3';
import type { IntegrityResult } from '@shared/contracts/types';
import { MAX_ACCOUNTING_LINE_AMOUNT } from '@shared/types/money';

const entityTypes: Record<string, IntegrityResult['entityType']> = {
  invalid_journal_line: 'journal_line', orphan_line: 'journal_line', control_reference: 'journal_line',
  fiscal_year_overlap: 'fiscal_year', fiscal_year_calendar: 'fiscal_year',
  period_overlap: 'fiscal_period', period_calendar: 'fiscal_period',
  account_level: 'account', account_hierarchy: 'account', account_classification: 'account',
  summary_account_posting: 'account', duplicate_source: 'source_document', foreign_keys: 'database',
};

export function scanAccountingIntegrity(db: Database.Database): IntegrityResult[] {
  return db.transaction(() => scanSnapshot(db)).deferred();
}

function scanSnapshot(db: Database.Database): IntegrityResult[] {
  const results: IntegrityResult[] = [];
  const add = (check: string, severity: IntegrityResult['severity'], entity: string, description: string, remediation: string,
    details?: IntegrityResult['details'], entityType = entityTypes[check] ?? 'journal_entry') => {
    results.push({ check, severity, entityType, affectedEntity: entity, description, remediation, ...(details && { details }) });
  };
  const maxLine = BigInt(MAX_ACCOUNTING_LINE_AMOUNT);
  const maxTotal = BigInt(Number.MAX_SAFE_INTEGER);
  const preserve = 'Preserve the record and review the original accounting evidence.';
  const posted = db.prepare<[], {
    id: string; totalDebit: bigint | number; totalCredit: bigint | number;
    debit: bigint | number | null; credit: bigint | number | null;
  }>(`
    SELECT j.id, j.total_debit AS totalDebit, j.total_credit AS totalCredit,
           l.debit_amount AS debit, l.credit_amount AS credit
    FROM journal_entries j LEFT JOIN journal_entry_lines l ON l.journal_entry_id = j.id
    WHERE j.status IN ('posted', 'reversed')
    ORDER BY j.id, l.line_number
  `).safeIntegers().iterate();
  let entry: { id: string; totalDebit: bigint | number; totalCredit: bigint | number } | undefined;
  let debit = 0n;
  let credit = 0n;
  let validLines = 0;
  function checkTotals() {
    if (!entry) return;
    const totals = { debit: String(debit), credit: String(credit), headerDebit: String(entry.totalDebit), headerCredit: String(entry.totalCredit) };
    if (validLines < 2) add('posted_minimum_lines', 'error', entry.id, 'Posted entry has fewer than two valid lines.', preserve, { validLines: String(validLines) });
    if (debit > maxTotal || credit > maxTotal) add('posted_aggregate_overflow', 'error', entry.id, 'Posted totals exceed the supported exact aggregate range.', preserve, totals);
    if (debit <= 0n || debit !== credit || debit !== entry.totalDebit || credit !== entry.totalCredit) {
      add('posted_balance', 'error', entry.id, 'Posted entry totals are inconsistent.', preserve, totals);
    }
  }
  for (const row of posted) {
    if (row.id !== entry?.id) {
      checkTotals();
      entry = row;
      debit = 0n;
      credit = 0n;
      validLines = 0;
    }
    if (typeof row.debit !== 'bigint' || typeof row.credit !== 'bigint') continue;
    debit += row.debit;
    credit += row.credit;
    if (row.debit <= maxLine && row.credit <= maxLine
        && ((row.debit > 0n && row.credit === 0n) || (row.credit > 0n && row.debit === 0n))) validLines += 1;
  }
  checkTotals();
  for (const row of db.prepare<[], { id: string }>(`
    SELECT id FROM journal_entry_lines
    WHERE NOT ((debit_amount > 0 AND credit_amount = 0) OR (credit_amount > 0 AND debit_amount = 0))
  `).iterate()) add('invalid_journal_line', 'error', row.id, 'Journal line must have exactly one positive side.', preserve);
  const overlapYears = db.prepare<[], { id: string }>(`
    SELECT a.id FROM fiscal_years a JOIN fiscal_years b
      ON a.id < b.id AND a.start_date <= b.end_date AND b.start_date <= a.end_date
  `).all();
  for (const row of overlapYears) add('fiscal_year_overlap', 'error', row.id, 'Fiscal years overlap.', 'Correct the fiscal year boundaries before further posting.');
  const overlapPeriods = db.prepare<[], { id: string }>(`
    SELECT a.id FROM fiscal_periods a JOIN fiscal_periods b
      ON a.fiscal_year_id = b.fiscal_year_id AND a.id < b.id
     AND a.start_date <= b.end_date AND b.start_date <= a.end_date
  `).all();
  for (const row of overlapPeriods) add('period_overlap', 'error', row.id, 'Accounting periods overlap.', 'Correct period boundaries before further posting.');
  for (const row of db.prepare<[], { id: string }>(`
    SELECT id FROM fiscal_years WHERE date(start_date, '+0 days') IS NOT start_date
      OR date(end_date, '+0 days') IS NOT end_date OR start_date > end_date
  `).iterate()) add('fiscal_year_calendar', 'error', row.id, 'Fiscal year dates are invalid.', preserve);
  for (const row of db.prepare<[], { id: string }>(`
    SELECT p.id FROM fiscal_periods p LEFT JOIN fiscal_years y ON y.id = p.fiscal_year_id
    WHERE y.id IS NULL OR date(p.start_date, '+0 days') IS NOT p.start_date
      OR date(p.end_date, '+0 days') IS NOT p.end_date OR p.start_date > p.end_date
      OR p.start_date < y.start_date OR p.end_date > y.end_date
  `).iterate()) add('period_calendar', 'error', row.id, 'Fiscal period dates or year assignment are invalid.', preserve);
  const invalidPeriod = db.prepare<[], { id: string }>(`
    SELECT j.id FROM journal_entries j
    LEFT JOIN fiscal_periods p ON p.id = j.fiscal_period_id
    LEFT JOIN fiscal_years fy ON fy.id = j.fiscal_year_id
    WHERE (p.id IS NULL OR fy.id IS NULL OR p.fiscal_year_id <> j.fiscal_year_id
        OR j.effective_date NOT BETWEEN p.start_date AND p.end_date
        OR j.effective_date NOT BETWEEN fy.start_date AND fy.end_date
        OR date(j.effective_date, '+0 days') IS NOT j.effective_date
        OR date(j.entry_date, '+0 days') IS NOT j.entry_date
        OR date(j.posting_date, '+0 days') IS NOT j.posting_date)
  `).all();
  for (const row of invalidPeriod) add('journal_period', 'error', row.id, 'Journal dates or fiscal assignment are invalid.', preserve);
  const invalidLevels = db.prepare<[], { id: string }>(`
    WITH RECURSIVE levels(id, level) AS (
      SELECT id, 0 FROM accounts WHERE parent_id IS NULL
      UNION ALL
      SELECT a.id, levels.level + 1
      FROM accounts a JOIN levels ON levels.id = a.parent_id
    )
    SELECT a.id FROM accounts a JOIN levels ON levels.id = a.id
    WHERE a.level <> levels.level
  `).all();
  for (const row of invalidLevels) add('account_level', 'error', row.id, 'Stored account hierarchy level is incorrect.', 'Recalculate levels from the actual hierarchy.');
  const disconnected = db.prepare<[], { id: string }>(`
    WITH RECURSIVE rooted(id) AS (
      SELECT id FROM accounts WHERE parent_id IS NULL
      UNION
      SELECT a.id FROM accounts a JOIN rooted ON rooted.id = a.parent_id
    )
    SELECT id FROM accounts WHERE id NOT IN (SELECT id FROM rooted)
  `).all();
  for (const row of disconnected) add('account_hierarchy', 'error', row.id, 'Account ancestry contains a cycle or a missing parent.', 'Review hierarchy references against the verified chart of accounts.');
  const invalidClassifications = db.prepare<[], { id: string }>(`
    SELECT a.id FROM accounts a LEFT JOIN account_report_groups g ON g.id = a.report_group_id
    WHERE account_type NOT IN ('assets', 'liabilities', 'equity', 'revenue', 'expenses') OR subtype IS NULL
       OR (account_type = 'assets' AND subtype NOT IN (
         'assets', 'current_assets', 'non_current_assets', 'cash', 'accounts_receivable',
         'inventory', 'prepaid_expenses', 'fixed_assets', 'contra_assets'
       ))
       OR (account_type = 'liabilities' AND subtype NOT IN (
         'liabilities', 'current_liabilities', 'non_current_liabilities', 'accounts_payable',
         'accrued_liabilities', 'deferred_revenue', 'loans'
       ))
       OR (account_type = 'equity' AND subtype NOT IN ('equity', 'capital', 'retained_earnings', 'other_equity'))
       OR (account_type = 'revenue' AND subtype NOT IN ('revenue', 'operating_revenue', 'other_income', 'contra_revenue'))
       OR (account_type = 'expenses' AND subtype NOT IN (
         'expenses', 'cost_of_goods_sold', 'operating_expenses', 'other_expenses', 'tax_expenses'
       ))
       OR normal_balance NOT IN ('debit', 'credit')
       OR (CASE
            WHEN subtype IN ('contra_assets', 'liabilities', 'accounts_payable', 'equity') THEN normal_balance <> 'credit'
            WHEN subtype = 'contra_revenue' THEN normal_balance <> 'debit'
            WHEN account_type IN ('assets', 'expenses') THEN normal_balance <> 'debit'
            ELSE normal_balance <> 'credit'
          END)
       OR (is_control_account = 1 AND (is_posting <> 1 OR control_account_category IS NULL
          OR control_account_category NOT IN ('accounts_receivable', 'accounts_payable')
          OR control_account_category <> subtype))
       OR (is_control_account = 0 AND (control_account_category IS NOT NULL OR subtype IN ('accounts_receivable', 'accounts_payable')))
       OR (a.report_group_id IS NOT NULL AND (g.id IS NULL OR g.section IS NOT a.account_type
          OR g.statement_type IS NOT CASE WHEN a.account_type IN ('assets', 'liabilities', 'equity')
             THEN 'balance_sheet' ELSE 'income_statement' END))
       OR EXISTS (SELECT 1 FROM accounts p WHERE p.id = a.parent_id AND (p.account_type <> a.account_type OR p.is_posting = 1))
  `).all();
  for (const row of invalidClassifications) add('account_classification', 'error', row.id, 'Account classification metadata is invalid.', 'Correct the account classification without changing historical postings.');
  const summaryPostings = db.prepare<[], { id: string }>(`
    SELECT DISTINCT l.account_id AS id
    FROM journal_entry_lines l
    JOIN accounts a ON a.id = l.account_id
    JOIN journal_entries j ON j.id = l.journal_entry_id
    WHERE a.is_posting = 0 AND j.status IN ('posted', 'reversed')
  `).all();
  for (const row of summaryPostings) add('summary_account_posting', 'error', row.id, 'A summary account has historical postings.', 'Preserve history and create a corrective journal entry.');
  const missingControlReferences = db.prepare<[], { id: string }>(`
    SELECT l.id FROM journal_entry_lines l
    JOIN accounts a ON a.id = l.account_id
    LEFT JOIN customers c ON c.id = l.customer_id
    LEFT JOIN suppliers s ON s.id = l.supplier_id
    JOIN journal_entries j ON j.id = l.journal_entry_id
    WHERE j.status IN ('posted', 'reversed') AND CASE
      WHEN a.is_control_account = 0 THEN l.customer_id IS NOT NULL OR l.supplier_id IS NOT NULL
      WHEN a.control_account_category = 'accounts_receivable' THEN c.id IS NULL OR l.supplier_id IS NOT NULL
        OR c.receivable_control_account_id IS NOT a.id
      WHEN a.control_account_category = 'accounts_payable' THEN s.id IS NULL OR l.customer_id IS NOT NULL
        OR s.payable_control_account_id IS NOT a.id
      ELSE 1 END
  `).all();
  for (const row of missingControlReferences) add('control_reference', 'error', row.id, 'Journal line has an invalid subsidiary account assignment.', 'Create a corrective journal entry with the required subsidiary reference.');
  const unsafeMoney = db.prepare<[], { id: string; entityType: 'journal_line' | 'journal_entry' }>(`
    SELECT id, 'journal_line' AS entityType FROM journal_entry_lines
    WHERE typeof(debit_amount) <> 'integer' OR typeof(credit_amount) <> 'integer'
       OR debit_amount < 0 OR credit_amount < 0
       OR debit_amount > 1000000000000000 OR credit_amount > 1000000000000000
    UNION ALL
    SELECT id, 'journal_entry' AS entityType FROM journal_entries
    WHERE typeof(total_debit) <> 'integer' OR typeof(total_credit) <> 'integer'
       OR total_debit < 0 OR total_credit < 0
       OR total_debit > 9007199254740991 OR total_credit > 9007199254740991
  `).all();
  for (const row of unsafeMoney) add('unsafe_money', 'error', row.id, 'Monetary value is outside the supported safe range.', preserve, undefined, row.entityType);
  const orphanLines = db.prepare<[], { id: string }>(`
    SELECT l.id FROM journal_entry_lines l
    LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
    WHERE j.id IS NULL
  `).all();
  for (const row of orphanLines) add('orphan_line', 'error', row.id, 'Journal line has no journal header.', 'Restore referential integrity from a verified backup.');
  const duplicateSources = db.prepare<[], { sourceDocumentKey: string }>(`
    SELECT source_document_key AS sourceDocumentKey
    FROM journal_entries
    WHERE source_document_key IS NOT NULL
    GROUP BY source_document_key HAVING COUNT(*) > 1
  `).all();
  for (const row of duplicateSources) add('duplicate_source', 'error', row.sourceDocumentKey, 'A source document was posted more than once.', 'Review and reverse duplicate financial effects.');
  const duplicateReversals = db.prepare<[], { reversalOfId: string }>(`
    SELECT reversal_of_id AS reversalOfId
    FROM journal_entries WHERE reversal_of_id IS NOT NULL
    GROUP BY reversal_of_id HAVING COUNT(*) > 1
  `).all();
  for (const row of duplicateReversals) add('duplicate_reversal', 'error', row.reversalOfId, 'An original entry has multiple reversals.', 'Review and preserve the valid reversal only.');
  const invalidReversals = db.prepare<[], { id: string }>(`
    SELECT r.id FROM journal_entries r
    LEFT JOIN journal_entries o ON o.id = r.reversal_of_id
    WHERE (r.reversal_of_id IS NOT NULL OR (r.entry_type = 'reversal' AND r.reversal_reference IS NULL))
      AND (
        o.id IS NULL OR o.id = r.id OR o.status NOT IN ('posted', 'reversed')
        OR r.effective_date < o.effective_date OR r.currency IS NOT o.currency
        OR r.entry_type <> 'reversal' OR r.source <> 'system'
        OR r.total_debit <> o.total_credit OR r.total_credit <> o.total_debit
        OR (SELECT COUNT(*) FROM journal_entry_lines WHERE journal_entry_id = r.id)
          <> (SELECT COUNT(*) FROM journal_entry_lines WHERE journal_entry_id = o.id)
        OR EXISTS (
          SELECT 1 FROM journal_entry_lines rl
          LEFT JOIN journal_entry_lines ol
            ON ol.journal_entry_id = o.id AND ol.line_number = rl.line_number
          WHERE rl.journal_entry_id = r.id
            AND (
              ol.id IS NULL OR rl.account_id IS NOT ol.account_id
              OR rl.debit_amount IS NOT ol.credit_amount
              OR rl.credit_amount IS NOT ol.debit_amount
              OR rl.customer_id IS NOT ol.customer_id OR rl.supplier_id IS NOT ol.supplier_id
              OR rl.description IS NOT ol.description OR rl.reference IS NOT ol.reference
            )
        )
      )
  `).all();
  for (const row of invalidReversals) add('invalid_reversal', 'error', row.id, 'Reversal amounts or references do not match the original.', 'Preserve the original and review the reversal through an accounting correction.');
  for (const row of db.prepare<[], { id: string; status: string }>(`
    SELECT j.id, j.status FROM journal_entries j
    LEFT JOIN users creator ON creator.id = j.created_by_id
    LEFT JOIN users approver ON approver.id = j.approved_by_id
    LEFT JOIN users poster ON poster.id = j.posted_by_id
    WHERE creator.id IS NULL OR (j.approved_by_id IS NOT NULL AND approver.id IS NULL)
      OR (j.posted_by_id IS NOT NULL AND poster.id IS NULL)
      OR (j.status IN ('draft', 'approved') AND (j.posted_at IS NOT NULL OR j.posted_by_id IS NOT NULL))
      OR (j.status = 'approved' AND (j.approved_by_id IS NULL OR julianday(j.approved_at) IS NULL))
      OR (j.approved_by_id IS NULL) <> (j.approved_at IS NULL)
      OR (j.status IN ('posted', 'reversed') AND ((j.version > 1 AND (j.posted_by_id IS NULL OR j.posted_at IS NULL))
        OR (j.posted_at IS NOT NULL AND julianday(j.posted_at) IS NULL)))
  `).iterate()) add('journal_status_metadata', 'error', row.id, 'Journal status and recorded actor or timing metadata are inconsistent.', preserve, { status: row.status });
  for (const row of db.prepare<[], { id: string }>(`
    SELECT id FROM journal_entries WHERE status IN ('posted', 'reversed') AND version = 1
      AND (posted_by_id IS NULL OR posted_at IS NULL)
  `).iterate()) add('legacy_posted_metadata', 'warning', row.id, 'Historical posting metadata is incomplete.', preserve);
  const foreignKeyViolations = db.prepare<[], { table: string; rowid: number; parent: string; fkid: number }>('PRAGMA foreign_key_check').all();
  if (foreignKeyViolations.length) {
    add('foreign_keys', 'error', 'database', 'Foreign key violations were detected.', 'Restore the referenced records from a verified backup.',
      { count: String(foreignKeyViolations.length), tables: [...new Set(foreignKeyViolations.map((row) => row.table))].sort().join(', ') });
  }
  return results.sort((a, b) => a.check.localeCompare(b.check, 'en')
    || a.entityType.localeCompare(b.entityType, 'en') || a.affectedEntity.localeCompare(b.affectedEntity, 'en'));
}
