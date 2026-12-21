-- Forward-only calendar safeguards. Existing records and migration files are preserved.
CREATE INDEX IF NOT EXISTS idx_journal_entries_period ON journal_entries(fiscal_period_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_year ON journal_entries(fiscal_year_id);

CREATE TRIGGER fiscal_years_validate_dates_insert
BEFORE INSERT ON fiscal_years
WHEN date(NEW.start_date, '+0 days') IS NOT NEW.start_date
  OR date(NEW.end_date, '+0 days') IS NOT NEW.end_date
BEGIN
    SELECT RAISE(ABORT, 'Fiscal year dates must be valid ISO calendar dates.');
END;

CREATE TRIGGER fiscal_years_validate_dates_update
BEFORE UPDATE OF start_date, end_date ON fiscal_years
WHEN date(NEW.start_date, '+0 days') IS NOT NEW.start_date
  OR date(NEW.end_date, '+0 days') IS NOT NEW.end_date
BEGIN
    SELECT RAISE(ABORT, 'Fiscal year dates must be valid ISO calendar dates.');
END;

CREATE TRIGGER fiscal_periods_validate_dates_insert
BEFORE INSERT ON fiscal_periods
WHEN date(NEW.start_date, '+0 days') IS NOT NEW.start_date
  OR date(NEW.end_date, '+0 days') IS NOT NEW.end_date
BEGIN
    SELECT RAISE(ABORT, 'Accounting period dates must be valid ISO calendar dates.');
END;

CREATE TRIGGER fiscal_periods_validate_dates_update
BEFORE UPDATE OF start_date, end_date ON fiscal_periods
WHEN date(NEW.start_date, '+0 days') IS NOT NEW.start_date
  OR date(NEW.end_date, '+0 days') IS NOT NEW.end_date
BEGIN
    SELECT RAISE(ABORT, 'Accounting period dates must be valid ISO calendar dates.');
END;

CREATE TRIGGER fiscal_periods_protect_posted_boundaries
BEFORE UPDATE OF fiscal_year_id, start_date, end_date ON fiscal_periods
WHEN (NEW.fiscal_year_id IS NOT OLD.fiscal_year_id
    OR NEW.start_date IS NOT OLD.start_date OR NEW.end_date IS NOT OLD.end_date)
  AND EXISTS (
    SELECT 1 FROM journal_entries
    WHERE fiscal_period_id = OLD.id AND status IN ('posted', 'reversed')
  )
BEGIN
    SELECT RAISE(ABORT, 'Accounting period boundaries cannot change after financial history is posted.');
END;
