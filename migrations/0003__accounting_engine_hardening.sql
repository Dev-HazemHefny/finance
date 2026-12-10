PRAGMA foreign_keys = ON;

ALTER TABLE accounts ADD COLUMN control_account_category TEXT;

ALTER TABLE fiscal_years ADD COLUMN created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE fiscal_periods ADD COLUMN sequence INTEGER;
ALTER TABLE fiscal_periods ADD COLUMN locked_by_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE fiscal_periods ADD COLUMN locked_at TEXT;
ALTER TABLE fiscal_periods ADD COLUMN lock_reason TEXT;
ALTER TABLE fiscal_periods ADD COLUMN closed_by_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE fiscal_periods ADD COLUMN closed_at TEXT;
ALTER TABLE fiscal_periods ADD COLUMN reopened_by_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE fiscal_periods ADD COLUMN reopened_at TEXT;
ALTER TABLE fiscal_periods ADD COLUMN reopen_reason TEXT;

ALTER TABLE audit_logs ADD COLUMN reason TEXT;

UPDATE fiscal_periods
SET sequence = (
  SELECT COUNT(*) FROM fiscal_periods earlier
  WHERE earlier.fiscal_year_id = fiscal_periods.fiscal_year_id
    AND (earlier.start_date < fiscal_periods.start_date OR
         (earlier.start_date = fiscal_periods.start_date AND earlier.id < fiscal_periods.id))
) + 1
WHERE sequence IS NULL;

CREATE TABLE IF NOT EXISTS accounting_idempotency (
    request_key TEXT PRIMARY KEY NOT NULL,
    operation TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_templates (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    parent_code TEXT,
    account_type TEXT NOT NULL CHECK (account_type IN ('assets', 'liabilities', 'equity', 'revenue', 'expenses')),
    subtype TEXT NOT NULL,
    normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
    is_posting INTEGER NOT NULL DEFAULT 1 CHECK (is_posting IN (0, 1)),
    control_account_category TEXT CHECK (
        control_account_category IS NULL
        OR control_account_category IN ('accounts_receivable', 'accounts_payable')
    ),
    sort_order INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (parent_code) REFERENCES account_templates(code) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS accounting_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fiscal_periods_sequence
ON fiscal_periods(fiscal_year_id, sequence);

CREATE TABLE migration_integrity_guard (
    ok INTEGER NOT NULL CHECK (ok = 1)
);

INSERT INTO migration_integrity_guard(ok)
SELECT 1
WHERE NOT EXISTS (
    SELECT 1 FROM journal_entries
    WHERE status = 'posted'
      AND (
        typeof(total_debit) <> 'integer' OR typeof(total_credit) <> 'integer'
        OR total_debit < 0 OR total_credit < 0 OR total_debit <> total_credit
        OR total_debit = 0
        OR (SELECT COUNT(*) FROM journal_entry_lines WHERE journal_entry_id = journal_entries.id) < 2
        OR (SELECT SUM(debit_amount) FROM journal_entry_lines WHERE journal_entry_id = journal_entries.id)
          <> total_debit
        OR (SELECT SUM(credit_amount) FROM journal_entry_lines WHERE journal_entry_id = journal_entries.id)
          <> total_credit
      )
);

INSERT INTO migration_integrity_guard(ok)
SELECT 1
WHERE NOT EXISTS (
    SELECT 1 FROM fiscal_years a
    JOIN fiscal_years b ON a.id < b.id
    WHERE a.start_date <= b.end_date AND b.start_date <= a.end_date
);

INSERT INTO migration_integrity_guard(ok)
SELECT 1
WHERE NOT EXISTS (
    SELECT 1 FROM fiscal_periods a
    JOIN fiscal_periods b ON a.fiscal_year_id = b.fiscal_year_id AND a.id < b.id
    WHERE a.start_date <= b.end_date AND b.start_date <= a.end_date
);

INSERT INTO migration_integrity_guard(ok)
SELECT 1
WHERE NOT EXISTS (
    SELECT 1 FROM journal_entry_lines
    WHERE typeof(debit_amount) <> 'integer' OR typeof(credit_amount) <> 'integer'
       OR debit_amount < 0 OR credit_amount < 0
       OR NOT ((debit_amount > 0 AND credit_amount = 0)
            OR (debit_amount = 0 AND credit_amount > 0))
);

INSERT INTO migration_integrity_guard(ok)
SELECT 1
WHERE NOT EXISTS (
    SELECT 1 FROM journal_entries
    WHERE status = 'posted'
      AND (posting_date IS NULL OR posting_date NOT BETWEEN
           (SELECT start_date FROM fiscal_periods WHERE id = fiscal_period_id)
           AND (SELECT end_date FROM fiscal_periods WHERE id = fiscal_period_id))
);

INSERT INTO migration_integrity_guard(ok)
SELECT 1
WHERE NOT EXISTS (
    WITH RECURSIVE ancestors(account_id, ancestor_id) AS (
        SELECT id, parent_id FROM accounts WHERE parent_id IS NOT NULL
        UNION ALL
        SELECT ancestors.account_id, accounts.parent_id
        FROM ancestors
        JOIN accounts ON accounts.id = ancestors.ancestor_id
        WHERE accounts.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE account_id = ancestor_id
);

DROP TABLE migration_integrity_guard;

DROP INDEX IF EXISTS idx_journal_entries_status;
DROP INDEX IF EXISTS idx_journal_entries_date;
DROP INDEX IF EXISTS idx_journal_entries_posting_date;
DROP INDEX IF EXISTS idx_journal_entries_period;
DROP INDEX IF EXISTS idx_journal_entries_type;
DROP INDEX IF EXISTS idx_journal_entries_reversal;
DROP INDEX IF EXISTS idx_journal_entry_lines_entry;
DROP INDEX IF EXISTS idx_journal_entry_lines_account;
DROP INDEX IF EXISTS idx_journal_entry_lines_customer;
DROP INDEX IF EXISTS idx_journal_entry_lines_supplier;

ALTER TABLE journal_entries RENAME TO journal_entries_legacy;
ALTER TABLE journal_entry_lines RENAME TO journal_entry_lines_legacy;

CREATE TABLE journal_entries (
    id TEXT PRIMARY KEY NOT NULL,
    entry_number TEXT NOT NULL UNIQUE,
    entry_date TEXT NOT NULL,
    posting_date TEXT NOT NULL,
    effective_date TEXT NOT NULL,
    fiscal_year_id TEXT NOT NULL,
    fiscal_period_id TEXT NOT NULL,
    entry_type TEXT NOT NULL,
    reference_number TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'posted', 'reversed')),
    source TEXT NOT NULL DEFAULT 'manual',
    source_reference TEXT,
    source_document_key TEXT,
    created_by_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    approved_by_id TEXT,
    approved_at TEXT,
    posted_by_id TEXT,
    posted_at TEXT,
    reversal_reference TEXT,
    reversal_of_id TEXT REFERENCES journal_entries(id) ON DELETE RESTRICT,
    idempotency_key TEXT,
    total_debit INTEGER NOT NULL DEFAULT 0 CHECK (typeof(total_debit) = 'integer' AND total_debit >= 0),
    total_credit INTEGER NOT NULL DEFAULT 0 CHECK (typeof(total_credit) = 'integer' AND total_credit >= 0),
    version INTEGER NOT NULL DEFAULT 1 CHECK (typeof(version) = 'integer' AND version >= 1),
    currency TEXT NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),
    updated_at TEXT NOT NULL,
    FOREIGN KEY (fiscal_year_id) REFERENCES fiscal_years(id),
    FOREIGN KEY (fiscal_period_id) REFERENCES fiscal_periods(id),
    FOREIGN KEY (created_by_id) REFERENCES users(id),
    FOREIGN KEY (approved_by_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (posted_by_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (reversal_reference) REFERENCES journal_entries(id) ON DELETE SET NULL
);

INSERT INTO journal_entries (
    id, entry_number, entry_date, posting_date, effective_date,
    fiscal_year_id, fiscal_period_id, entry_type, reference_number,
    description, status, source, source_reference, source_document_key,
    created_by_id, created_at, approved_by_id, approved_at, posted_by_id,
    posted_at, reversal_reference, reversal_of_id, idempotency_key,
    total_debit, total_credit, version, currency, updated_at
)
SELECT
    id, entry_number, entry_date, posting_date, posting_date,
    fiscal_year_id, fiscal_period_id, entry_type, reference_number,
    description, status, source, source_reference,
    CASE WHEN status = 'posted' THEN source_reference ELSE NULL END,
    created_by_id, created_at, approved_by_id, approved_at, posted_by_id,
    posted_at, reversal_reference, NULL, NULL,
    total_debit, total_credit, 1, 'EGP', created_at
FROM journal_entries_legacy;

CREATE TABLE journal_entry_lines (
    id TEXT PRIMARY KEY NOT NULL,
    journal_entry_id TEXT NOT NULL,
    line_number INTEGER NOT NULL CHECK (typeof(line_number) = 'integer' AND line_number >= 0),
    account_id TEXT NOT NULL,
    description TEXT,
    debit_amount INTEGER NOT NULL DEFAULT 0 CHECK (typeof(debit_amount) = 'integer' AND debit_amount >= 0),
    credit_amount INTEGER NOT NULL DEFAULT 0 CHECK (typeof(credit_amount) = 'integer' AND credit_amount >= 0),
    customer_id TEXT,
    supplier_id TEXT,
    reference TEXT,
    created_at TEXT NOT NULL,
    CHECK (
        (debit_amount > 0 AND credit_amount = 0)
        OR (debit_amount = 0 AND credit_amount > 0)
    ),
    FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES accounts(id),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
);

INSERT INTO journal_entry_lines (
    id, journal_entry_id, line_number, account_id, description,
    debit_amount, credit_amount, customer_id, supplier_id, reference, created_at
)
SELECT
    id, journal_entry_id, line_number, account_id, description,
    debit_amount, credit_amount, customer_id, supplier_id, reference, created_at
FROM journal_entry_lines_legacy;

DROP TABLE journal_entry_lines_legacy;
DROP TABLE journal_entries_legacy;

CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_entry_lines_unique_number
ON journal_entry_lines(journal_entry_id, line_number);

CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_entries_source_document
ON journal_entries(source_document_key)
WHERE source_document_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_entries_reversal
ON journal_entries(reversal_of_id)
WHERE reversal_of_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_journal_entries_effective_date
ON journal_entries(effective_date);

CREATE INDEX IF NOT EXISTS idx_journal_entries_reversal_of
ON journal_entries(reversal_of_id);

CREATE TRIGGER accounts_prevent_self_parent
BEFORE INSERT ON accounts
WHEN NEW.parent_id = NEW.id
BEGIN
    SELECT RAISE(ABORT, 'An account cannot be its own parent.');
END;

CREATE TRIGGER accounts_prevent_self_parent_update
BEFORE UPDATE OF parent_id ON accounts
WHEN NEW.parent_id = NEW.id
BEGIN
    SELECT RAISE(ABORT, 'An account cannot be its own parent.');
END;

CREATE TRIGGER accounts_prevent_parent_cycle
BEFORE UPDATE OF parent_id ON accounts
WHEN NEW.parent_id IS NOT NULL
 AND EXISTS (
    WITH RECURSIVE ancestors(id) AS (
        SELECT NEW.parent_id
        UNION ALL
        SELECT accounts.parent_id FROM accounts JOIN ancestors ON accounts.id = ancestors.id
        WHERE accounts.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
 )
BEGIN
    SELECT RAISE(ABORT, 'Circular account hierarchy is not allowed.');
END;

CREATE TRIGGER accounts_validate_parent
BEFORE INSERT ON accounts
WHEN NEW.parent_id IS NOT NULL
 AND (
    NOT EXISTS (SELECT 1 FROM accounts WHERE id = NEW.parent_id)
    OR EXISTS (
      SELECT 1 FROM accounts
      WHERE id = NEW.parent_id
        AND (account_type <> NEW.account_type OR is_posting = 1)
    )
 )
BEGIN
    SELECT RAISE(ABORT, 'Parent account is invalid or cannot contain children.');
END;

CREATE TRIGGER accounts_validate_parent_update
BEFORE UPDATE OF parent_id, account_type, is_posting ON accounts
WHEN NEW.parent_id IS NOT NULL
 AND (
    NOT EXISTS (SELECT 1 FROM accounts WHERE id = NEW.parent_id)
    OR EXISTS (
      SELECT 1 FROM accounts
      WHERE id = NEW.parent_id
        AND (account_type <> NEW.account_type OR is_posting = 1)
    )
 )
BEGIN
    SELECT RAISE(ABORT, 'Parent account is invalid or cannot contain children.');
END;

CREATE TRIGGER accounts_prevent_posting_with_children
BEFORE UPDATE OF is_posting ON accounts
WHEN NEW.is_posting = 1 AND OLD.is_posting = 0
 AND EXISTS (SELECT 1 FROM accounts WHERE parent_id = NEW.id)
BEGIN
    SELECT RAISE(ABORT, 'A summary account with children cannot receive postings.');
END;

CREATE TRIGGER accounts_prevent_posting_history_reclassification
BEFORE UPDATE OF is_posting ON accounts
WHEN NEW.is_posting = 0 AND OLD.is_posting = 1
 AND EXISTS (SELECT 1 FROM journal_entry_lines WHERE account_id = NEW.id)
BEGIN
    SELECT RAISE(ABORT, 'An account with financial history cannot become a summary account.');
END;

CREATE TRIGGER accounts_prevent_parent_with_history
BEFORE INSERT ON accounts
WHEN NEW.parent_id IS NOT NULL
 AND EXISTS (
    SELECT 1 FROM journal_entry_lines
    WHERE account_id = NEW.parent_id
 )
BEGIN
    SELECT RAISE(ABORT, 'Cannot add children beneath an account with financial history.');
END;

CREATE TRIGGER accounts_protect_financial_history
BEFORE UPDATE OF parent_id, account_type, subtype, normal_balance, report_group_id ON accounts
WHEN EXISTS (SELECT 1 FROM journal_entry_lines WHERE account_id = NEW.id)
 AND (
    NEW.parent_id IS NOT OLD.parent_id
    OR NEW.account_type <> OLD.account_type
    OR NEW.subtype IS NOT OLD.subtype
    OR NEW.normal_balance <> OLD.normal_balance
    OR NEW.report_group_id IS NOT OLD.report_group_id
 )
BEGIN
    SELECT RAISE(ABORT, 'Financial history prevents unsafe account reclassification or reparenting.');
END;

CREATE TRIGGER accounts_protect_referenced_delete
BEFORE DELETE ON accounts
WHEN EXISTS (SELECT 1 FROM accounts WHERE parent_id = OLD.id)
 OR EXISTS (SELECT 1 FROM journal_entry_lines WHERE account_id = OLD.id)
 OR EXISTS (SELECT 1 FROM customers WHERE receivable_control_account_id = OLD.id)
 OR EXISTS (SELECT 1 FROM suppliers WHERE payable_control_account_id = OLD.id)
 OR EXISTS (SELECT 1 FROM cashboxes WHERE account_id = OLD.id)
 OR EXISTS (SELECT 1 FROM bank_accounts WHERE account_id = OLD.id)
BEGIN
    SELECT RAISE(ABORT, 'Referenced accounts cannot be deleted.');
END;

CREATE TRIGGER fiscal_years_prevent_overlap
BEFORE INSERT ON fiscal_years
WHEN EXISTS (
    SELECT 1 FROM fiscal_years
    WHERE NEW.start_date <= end_date AND start_date <= NEW.end_date
)
BEGIN
    SELECT RAISE(ABORT, 'Fiscal years cannot overlap.');
END;

CREATE TRIGGER fiscal_years_prevent_overlap_update
BEFORE UPDATE OF start_date, end_date ON fiscal_years
WHEN EXISTS (
    SELECT 1 FROM fiscal_years
    WHERE id <> NEW.id AND NEW.start_date <= end_date AND start_date <= NEW.end_date
)
BEGIN
    SELECT RAISE(ABORT, 'Fiscal years cannot overlap.');
END;

CREATE TRIGGER fiscal_years_protect_boundaries
BEFORE UPDATE OF start_date, end_date ON fiscal_years
WHEN (
    EXISTS (SELECT 1 FROM journal_entries WHERE fiscal_year_id = NEW.id)
    OR EXISTS (
      SELECT 1 FROM fiscal_periods
      WHERE fiscal_year_id = NEW.id
        AND (start_date < NEW.start_date OR end_date > NEW.end_date)
    )
)
BEGIN
    SELECT RAISE(ABORT, 'Fiscal year boundaries cannot invalidate existing records.');
END;

CREATE TRIGGER fiscal_periods_prevent_overlap
BEFORE INSERT ON fiscal_periods
WHEN EXISTS (
    SELECT 1 FROM fiscal_periods
    WHERE fiscal_year_id = NEW.fiscal_year_id
      AND NEW.start_date <= end_date AND start_date <= NEW.end_date
)
BEGIN
    SELECT RAISE(ABORT, 'Accounting periods cannot overlap.');
END;

CREATE TRIGGER fiscal_periods_validate_boundaries
BEFORE INSERT ON fiscal_periods
WHEN NOT EXISTS (
    SELECT 1 FROM fiscal_years
    WHERE id = NEW.fiscal_year_id
      AND NEW.start_date >= start_date
      AND NEW.end_date <= end_date
)
BEGIN
    SELECT RAISE(ABORT, 'Accounting period is outside its fiscal year.');
END;

CREATE TRIGGER fiscal_periods_prevent_overlap_update
BEFORE UPDATE OF fiscal_year_id, start_date, end_date ON fiscal_periods
WHEN EXISTS (
    SELECT 1 FROM fiscal_periods
    WHERE id <> NEW.id
      AND fiscal_year_id = NEW.fiscal_year_id
      AND NEW.start_date <= end_date AND start_date <= NEW.end_date
)
BEGIN
    SELECT RAISE(ABORT, 'Accounting periods cannot overlap.');
END;

CREATE TRIGGER fiscal_periods_validate_boundaries_update
BEFORE UPDATE OF fiscal_year_id, start_date, end_date ON fiscal_periods
WHEN NOT EXISTS (
    SELECT 1 FROM fiscal_years
    WHERE id = NEW.fiscal_year_id
      AND NEW.start_date >= start_date
      AND NEW.end_date <= end_date
)
BEGIN
    SELECT RAISE(ABORT, 'Accounting period is outside its fiscal year.');
END;

CREATE TRIGGER fiscal_periods_validate_status
BEFORE UPDATE OF status ON fiscal_periods
WHEN NOT (
    (OLD.status = 'open' AND NEW.status IN ('open', 'locked', 'closed'))
    OR (OLD.status = 'locked' AND NEW.status IN ('locked', 'open', 'closed'))
    OR (OLD.status = 'closed' AND NEW.status IN ('closed', 'open'))
)
BEGIN
    SELECT RAISE(ABORT, 'Invalid accounting period status transition.');
END;

CREATE TRIGGER journal_lines_validate_money
BEFORE INSERT ON journal_entry_lines
WHEN typeof(NEW.debit_amount) <> 'integer'
 OR typeof(NEW.credit_amount) <> 'integer'
 OR NEW.debit_amount < 0 OR NEW.credit_amount < 0
 OR NOT ((NEW.debit_amount > 0 AND NEW.credit_amount = 0)
      OR (NEW.debit_amount = 0 AND NEW.credit_amount > 0))
BEGIN
    SELECT RAISE(ABORT, 'Journal line amounts must be non-negative integers with exactly one positive side.');
END;

CREATE TRIGGER journal_lines_validate_money_update
BEFORE UPDATE OF debit_amount, credit_amount ON journal_entry_lines
WHEN typeof(NEW.debit_amount) <> 'integer'
 OR typeof(NEW.credit_amount) <> 'integer'
 OR NEW.debit_amount < 0 OR NEW.credit_amount < 0
 OR NOT ((NEW.debit_amount > 0 AND NEW.credit_amount = 0)
      OR (NEW.debit_amount = 0 AND NEW.credit_amount > 0))
BEGIN
    SELECT RAISE(ABORT, 'Journal line amounts must be non-negative integers with exactly one positive side.');
END;

CREATE TRIGGER journal_lines_protect_posted
BEFORE INSERT ON journal_entry_lines
WHEN EXISTS (
    SELECT 1 FROM journal_entries
    WHERE id = NEW.journal_entry_id AND status IN ('posted', 'reversed')
)
BEGIN
    SELECT RAISE(ABORT, 'Posted journal lines are immutable.');
END;

CREATE TRIGGER journal_lines_protect_posted_update
BEFORE UPDATE ON journal_entry_lines
WHEN EXISTS (
    SELECT 1 FROM journal_entries
    WHERE id = OLD.journal_entry_id AND status IN ('posted', 'reversed')
)
BEGIN
    SELECT RAISE(ABORT, 'Posted journal lines are immutable.');
END;

CREATE TRIGGER journal_lines_protect_posted_delete
BEFORE DELETE ON journal_entry_lines
WHEN EXISTS (
    SELECT 1 FROM journal_entries
    WHERE id = OLD.journal_entry_id AND status IN ('posted', 'reversed')
)
BEGIN
    SELECT RAISE(ABORT, 'Posted journal lines are immutable.');
END;

CREATE TRIGGER journal_entries_validate_status_transition
BEFORE UPDATE OF status ON journal_entries
WHEN NOT (
    (OLD.status = 'draft' AND NEW.status IN ('draft', 'approved', 'posted'))
    OR (OLD.status = 'approved' AND NEW.status IN ('draft', 'approved', 'posted'))
    OR (OLD.status = 'posted' AND NEW.status = 'posted')
    OR (OLD.status = 'reversed' AND NEW.status = 'reversed')
)
BEGIN
    SELECT RAISE(ABORT, 'Invalid journal entry status transition.');
END;

CREATE TRIGGER journal_entries_protect_posted
BEFORE UPDATE ON journal_entries
WHEN OLD.status IN ('posted', 'reversed')
BEGIN
    SELECT RAISE(ABORT, 'Posted journal entries are immutable.');
END;

CREATE TRIGGER journal_entries_protect_posted_delete
BEFORE DELETE ON journal_entries
WHEN OLD.status IN ('posted', 'reversed')
BEGIN
    SELECT RAISE(ABORT, 'Posted journal entries cannot be deleted.');
END;

CREATE TRIGGER journal_entries_validate_posting
BEFORE UPDATE OF status ON journal_entries
WHEN NEW.status = 'posted'
 AND (
    typeof(NEW.total_debit) <> 'integer' OR typeof(NEW.total_credit) <> 'integer'
    OR NEW.total_debit <= 0 OR NEW.total_debit <> NEW.total_credit
    OR (SELECT COUNT(*) FROM journal_entry_lines WHERE journal_entry_id = NEW.id) < 2
    OR (SELECT SUM(debit_amount) FROM journal_entry_lines WHERE journal_entry_id = NEW.id) <> NEW.total_debit
    OR (SELECT SUM(credit_amount) FROM journal_entry_lines WHERE journal_entry_id = NEW.id) <> NEW.total_credit
    OR NOT EXISTS (
      SELECT 1 FROM fiscal_periods
      WHERE id = NEW.fiscal_period_id
        AND fiscal_year_id = NEW.fiscal_year_id
        AND status = 'open'
        AND NEW.effective_date BETWEEN start_date AND end_date
    )
 )
BEGIN
    SELECT RAISE(ABORT, 'Journal entry cannot be posted because it is invalid or its period is not open.');
END;

CREATE TRIGGER journal_entries_validate_posting_insert
BEFORE INSERT ON journal_entries
WHEN NEW.status = 'posted'
BEGIN
    SELECT RAISE(ABORT, 'Posted journal entries must be created through the posting workflow.');
END;

CREATE TRIGGER audit_logs_append_only
BEFORE UPDATE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'Audit logs are append-only.');
END;

CREATE TRIGGER audit_logs_append_only_delete
BEFORE DELETE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'Audit logs are append-only.');
END;
