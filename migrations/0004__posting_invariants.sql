-- Add forward-only integrity protections. Existing financial rows are preserved.
ALTER TABLE accounting_idempotency ADD COLUMN request_json TEXT;

CREATE TRIGGER journal_lines_protect_posted_destination
BEFORE UPDATE OF journal_entry_id ON journal_entry_lines
WHEN EXISTS (
    SELECT 1 FROM journal_entries
    WHERE id = NEW.journal_entry_id AND status IN ('posted', 'reversed')
)
BEGIN
    SELECT RAISE(ABORT, 'Posted journal lines are immutable.');
END;

CREATE TRIGGER fiscal_periods_protect_journal_dates
BEFORE UPDATE OF fiscal_year_id, start_date, end_date ON fiscal_periods
WHEN EXISTS (
    SELECT 1 FROM journal_entries
    WHERE fiscal_period_id = OLD.id
      AND (fiscal_year_id <> NEW.fiscal_year_id OR effective_date NOT BETWEEN NEW.start_date AND NEW.end_date)
)
BEGIN
    SELECT RAISE(ABORT, 'Journal dates must remain inside the assigned fiscal period.');
END;

CREATE TRIGGER accounts_protect_historical_control_classification
BEFORE UPDATE OF is_control_account, control_account_category ON accounts
WHEN (NEW.is_control_account IS NOT OLD.is_control_account
   OR NEW.control_account_category IS NOT OLD.control_account_category)
 AND EXISTS (SELECT 1 FROM journal_entry_lines WHERE account_id = OLD.id)
BEGIN
    SELECT RAISE(ABORT, 'Financial history prevents changing control account classification.');
END;

CREATE TRIGGER accounts_protect_historical_subtree
BEFORE UPDATE OF parent_id, account_type, subtype, normal_balance, report_group_id ON accounts
WHEN (NEW.parent_id IS NOT OLD.parent_id
   OR NEW.account_type IS NOT OLD.account_type
   OR NEW.subtype IS NOT OLD.subtype
   OR NEW.normal_balance IS NOT OLD.normal_balance
   OR NEW.report_group_id IS NOT OLD.report_group_id)
 AND EXISTS (
    WITH RECURSIVE descendants(id) AS (
        SELECT id FROM accounts WHERE parent_id = OLD.id
        UNION
        SELECT a.id FROM accounts a JOIN descendants d ON a.parent_id = d.id
    )
    SELECT 1 FROM journal_entry_lines l
    JOIN descendants d ON d.id = l.account_id
    JOIN journal_entries j ON j.id = l.journal_entry_id
    WHERE j.status IN ('posted', 'reversed')
 )
BEGIN
    SELECT RAISE(ABORT, 'Financial history prevents reclassifying or moving this account subtree.');
END;

CREATE TRIGGER journal_entries_validate_posting_policy
BEFORE UPDATE OF status ON journal_entries
WHEN NEW.status = 'posted' AND (
    date(NEW.entry_date, '+0 days') IS NOT NEW.entry_date
    OR date(NEW.effective_date, '+0 days') IS NOT NEW.effective_date
    OR NOT EXISTS (
        SELECT 1 FROM fiscal_years
        WHERE id = NEW.fiscal_year_id AND status = 'open'
          AND NEW.effective_date BETWEEN start_date AND end_date
    )
    OR (NEW.reversal_of_id IS NULL AND (
        NEW.source <> 'manual' OR NEW.entry_type NOT IN ('general', 'adjustment')
        OR EXISTS (
            SELECT 1 FROM journal_entry_lines l JOIN accounts a ON a.id = l.account_id
            WHERE l.journal_entry_id = NEW.id
              AND (a.is_posting <> 1 OR a.is_active <> 1 OR a.is_control_account = 1
                   OR l.customer_id IS NOT NULL OR l.supplier_id IS NOT NULL)
        )
    ))
    OR (NEW.reversal_of_id IS NOT NULL AND (
        NEW.source <> 'system' OR NEW.entry_type <> 'reversal'
        OR NOT EXISTS (
            SELECT 1 FROM journal_entries original
            WHERE original.id = NEW.reversal_of_id AND original.id <> NEW.id
              AND original.status = 'posted' AND original.currency = NEW.currency
              AND original.effective_date <= NEW.effective_date
              AND original.total_debit = NEW.total_credit AND original.total_credit = NEW.total_debit
        )
        OR (SELECT COUNT(*) FROM journal_entry_lines WHERE journal_entry_id = NEW.id)
           <> (SELECT COUNT(*) FROM journal_entry_lines WHERE journal_entry_id = NEW.reversal_of_id)
        OR EXISTS (
            SELECT 1 FROM journal_entry_lines l
            LEFT JOIN journal_entry_lines o
              ON o.journal_entry_id = NEW.reversal_of_id AND o.line_number = l.line_number
            WHERE l.journal_entry_id = NEW.id AND (
                o.id IS NULL OR l.account_id <> o.account_id
                OR l.debit_amount <> o.credit_amount OR l.credit_amount <> o.debit_amount
                OR l.customer_id IS NOT o.customer_id OR l.supplier_id IS NOT o.supplier_id
                OR l.reference IS NOT o.reference OR l.description IS NOT o.description
            )
        )
    ))
)
BEGIN
    SELECT RAISE(ABORT, 'Journal posting violates the fiscal, account or reversal policy.');
END;

CREATE INDEX idx_journal_entries_list_dates
ON journal_entries(entry_date DESC, created_at DESC);
CREATE INDEX idx_journal_entries_status_list_dates
ON journal_entries(status, entry_date DESC, created_at DESC);
