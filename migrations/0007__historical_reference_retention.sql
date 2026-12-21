-- Existing financial values are never rewritten by this migration.
CREATE TEMP TABLE historical_reference_review (
    valid INTEGER CONSTRAINT financial_history_requires_review CHECK (valid = 1)
);

INSERT INTO historical_reference_review
SELECT NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check)
   AND NOT EXISTS (
      SELECT 1
      FROM journal_entries j
      LEFT JOIN fiscal_years y ON y.id = j.fiscal_year_id
      LEFT JOIN fiscal_periods p ON p.id = j.fiscal_period_id
      WHERE j.status IN ('posted', 'reversed')
        AND (
          y.id IS NULL OR p.id IS NULL OR p.fiscal_year_id IS NOT y.id
          OR date(j.entry_date, '+0 days') IS NOT j.entry_date
          OR date(j.effective_date, '+0 days') IS NOT j.effective_date
          OR j.effective_date NOT BETWEEN y.start_date AND y.end_date
          OR j.effective_date NOT BETWEEN p.start_date AND p.end_date
        )
   );

DROP TABLE historical_reference_review;

CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_customer ON journal_entry_lines(customer_id);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_supplier ON journal_entry_lines(supplier_id);

CREATE TRIGGER journal_entries_validate_calendar_insert
BEFORE INSERT ON journal_entries
WHEN date(NEW.entry_date, '+0 days') IS NOT NEW.entry_date
  OR date(NEW.posting_date, '+0 days') IS NOT NEW.posting_date
  OR date(NEW.effective_date, '+0 days') IS NOT NEW.effective_date
  OR NOT EXISTS (
    SELECT 1
    FROM fiscal_periods p
    JOIN fiscal_years y ON y.id = p.fiscal_year_id
    WHERE p.id = NEW.fiscal_period_id AND y.id = NEW.fiscal_year_id
      AND NEW.effective_date BETWEEN p.start_date AND p.end_date
      AND NEW.effective_date BETWEEN y.start_date AND y.end_date
  )
BEGIN
    SELECT RAISE(ABORT, 'Journal dates must be valid and the effective date must belong to its fiscal year and period.');
END;

CREATE TRIGGER journal_entries_validate_calendar_update
BEFORE UPDATE OF entry_date, posting_date, effective_date, fiscal_year_id, fiscal_period_id ON journal_entries
WHEN date(NEW.entry_date, '+0 days') IS NOT NEW.entry_date
  OR date(NEW.posting_date, '+0 days') IS NOT NEW.posting_date
  OR date(NEW.effective_date, '+0 days') IS NOT NEW.effective_date
  OR NOT EXISTS (
    SELECT 1
    FROM fiscal_periods p
    JOIN fiscal_years y ON y.id = p.fiscal_year_id
    WHERE p.id = NEW.fiscal_period_id AND y.id = NEW.fiscal_year_id
      AND NEW.effective_date BETWEEN p.start_date AND p.end_date
      AND NEW.effective_date BETWEEN y.start_date AND y.end_date
  )
BEGIN
    SELECT RAISE(ABORT, 'Journal dates must be valid and the effective date must belong to its fiscal year and period.');
END;

CREATE TRIGGER users_preserve_financial_actor
BEFORE DELETE ON users
WHEN EXISTS (SELECT 1 FROM fiscal_years WHERE created_by_id = OLD.id OR closed_by_id = OLD.id)
  OR EXISTS (
    SELECT 1 FROM fiscal_periods
    WHERE locked_by_id = OLD.id OR closed_by_id = OLD.id OR reopened_by_id = OLD.id
  )
  OR EXISTS (SELECT 1 FROM journal_entries WHERE approved_by_id = OLD.id OR posted_by_id = OLD.id)
BEGIN
    SELECT RAISE(ABORT, 'Users referenced by financial records must be retained.');
END;

CREATE TRIGGER customers_preserve_posted_control_assignment
BEFORE UPDATE OF receivable_control_account_id ON customers
WHEN NEW.receivable_control_account_id IS NOT OLD.receivable_control_account_id
  AND EXISTS (
    SELECT 1
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
    WHERE l.customer_id = OLD.id AND l.account_id = OLD.receivable_control_account_id
      AND j.status IN ('posted', 'reversed')
  )
BEGIN
    SELECT RAISE(ABORT, 'Posted customer control account assignments must be retained.');
END;

CREATE TRIGGER suppliers_preserve_posted_control_assignment
BEFORE UPDATE OF payable_control_account_id ON suppliers
WHEN NEW.payable_control_account_id IS NOT OLD.payable_control_account_id
  AND EXISTS (
    SELECT 1
    FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
    WHERE l.supplier_id = OLD.id AND l.account_id = OLD.payable_control_account_id
      AND j.status IN ('posted', 'reversed')
  )
BEGIN
    SELECT RAISE(ABORT, 'Posted supplier control account assignments must be retained.');
END;
