-- Check legacy relationships before enabling new guards. No account data is reclassified.
CREATE TEMP TABLE chart_migration_check (
    valid INTEGER CONSTRAINT chart_requires_accounting_review CHECK (valid = 1)
);
INSERT INTO chart_migration_check
WITH RECURSIVE rooted(id, depth) AS (
    SELECT id, 0 FROM accounts WHERE parent_id IS NULL
    UNION ALL
    SELECT a.id, rooted.depth + 1 FROM accounts a JOIN rooted ON a.parent_id = rooted.id
)
SELECT NOT EXISTS (
    SELECT 1 FROM accounts a
    LEFT JOIN rooted r ON r.id = a.id
    LEFT JOIN accounts p ON p.id = a.parent_id
    LEFT JOIN account_report_groups g ON g.id = a.report_group_id
    WHERE r.id IS NULL
       OR (p.id IS NOT NULL AND (p.is_posting = 1 OR p.account_type <> a.account_type))
       OR (a.report_group_id IS NOT NULL AND (
            g.id IS NULL OR g.section <> a.account_type OR g.statement_type <>
                CASE WHEN a.account_type IN ('assets', 'liabilities', 'equity') THEN 'balance_sheet' ELSE 'income_statement' END))
       OR (a.is_control_account = 1 AND NOT COALESCE(a.is_posting = 1 AND (
            (a.control_account_category = 'accounts_receivable' AND a.account_type = 'assets')
            OR (a.control_account_category = 'accounts_payable' AND a.account_type = 'liabilities')), 0))
       OR (a.is_control_account = 0 AND a.control_account_category IS NOT NULL)
);
DROP TABLE chart_migration_check;

INSERT INTO account_report_groups (id, code, name_ar, name_en, statement_type, section, sort_order, created_at, updated_at)
VALUES
    ('chart-assets', 'ASSETS', 'الأصول', 'Assets', 'balance_sheet', 'assets', 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('chart-liabilities', 'LIABILITIES', 'الالتزامات', 'Liabilities', 'balance_sheet', 'liabilities', 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('chart-equity', 'EQUITY', 'حقوق الملكية', 'Equity', 'balance_sheet', 'equity', 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('chart-revenue', 'REVENUE', 'الإيرادات', 'Revenue', 'income_statement', 'revenue', 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('chart-expenses', 'EXPENSES', 'المصروفات', 'Expenses', 'income_statement', 'expenses', 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

CREATE TABLE account_template_assignments (
    template_code TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX idx_journal_lines_account_history ON journal_entry_lines(account_id, journal_entry_id);

WITH RECURSIVE rooted(id, depth) AS (
    SELECT id, 0 FROM accounts WHERE parent_id IS NULL
    UNION ALL
    SELECT a.id, rooted.depth + 1 FROM accounts a JOIN rooted ON a.parent_id = rooted.id
)
UPDATE accounts SET level = rooted.depth FROM rooted WHERE accounts.id = rooted.id AND accounts.level <> rooted.depth;

DROP TRIGGER accounts_prevent_parent_cycle;
CREATE TRIGGER accounts_prevent_parent_cycle
BEFORE UPDATE OF parent_id ON accounts
WHEN NEW.parent_id IS NOT OLD.parent_id AND NEW.parent_id IS NOT NULL
 AND NOT EXISTS (
    WITH RECURSIVE ancestors(id, parent_id) AS (
        SELECT id, parent_id FROM accounts WHERE id = NEW.parent_id AND id <> NEW.id
        UNION
        SELECT a.id, a.parent_id FROM accounts a JOIN ancestors p ON a.id = p.parent_id WHERE a.id <> NEW.id
    )
    SELECT 1 FROM ancestors WHERE parent_id IS NULL
 )
BEGIN
    SELECT RAISE(ABORT, 'Circular account hierarchy is not allowed.');
END;

CREATE TRIGGER accounts_validate_new_parent_history
BEFORE UPDATE OF parent_id ON accounts
WHEN NEW.parent_id IS NOT OLD.parent_id
 AND EXISTS (SELECT 1 FROM journal_entry_lines WHERE account_id = NEW.parent_id)
BEGIN
    SELECT RAISE(ABORT, 'Cannot add children beneath an account with financial history.');
END;

CREATE TRIGGER accounts_validate_active_parent_insert
BEFORE INSERT ON accounts
WHEN EXISTS (SELECT 1 FROM accounts WHERE id = NEW.parent_id AND is_active = 0)
BEGIN
    SELECT RAISE(ABORT, 'Choose an active parent account.');
END;

CREATE TRIGGER accounts_validate_active_parent_update
BEFORE UPDATE OF parent_id, is_active ON accounts
WHEN (NEW.parent_id IS NOT OLD.parent_id OR (OLD.is_active = 0 AND NEW.is_active = 1))
 AND EXISTS (SELECT 1 FROM accounts WHERE id = NEW.parent_id AND is_active = 0)
BEGIN
    SELECT RAISE(ABORT, 'Choose an active parent account.');
END;

CREATE TRIGGER accounts_validate_child_types
BEFORE UPDATE OF account_type ON accounts
WHEN NEW.account_type <> OLD.account_type
 AND EXISTS (SELECT 1 FROM accounts WHERE parent_id = OLD.id AND account_type <> NEW.account_type)
BEGIN
    SELECT RAISE(ABORT, 'Child account type must match its parent.');
END;

CREATE TRIGGER accounts_validate_control_insert
BEFORE INSERT ON accounts
WHEN NOT COALESCE(
    (NEW.is_control_account = 0 AND NEW.control_account_category IS NULL)
    OR (NEW.is_control_account = 1 AND NEW.is_posting = 1 AND (
        (NEW.control_account_category = 'accounts_receivable' AND NEW.account_type = 'assets')
        OR (NEW.control_account_category = 'accounts_payable' AND NEW.account_type = 'liabilities'))), 0)
BEGIN
    SELECT RAISE(ABORT, 'Control category does not match the account type or posting classification.');
END;

CREATE TRIGGER accounts_validate_control_update
BEFORE UPDATE OF is_control_account, control_account_category, is_posting, account_type ON accounts
WHEN NOT COALESCE(
    (NEW.is_control_account = 0 AND NEW.control_account_category IS NULL)
    OR (NEW.is_control_account = 1 AND NEW.is_posting = 1 AND (
        (NEW.control_account_category = 'accounts_receivable' AND NEW.account_type = 'assets')
        OR (NEW.control_account_category = 'accounts_payable' AND NEW.account_type = 'liabilities'))), 0)
BEGIN
    SELECT RAISE(ABORT, 'Control category does not match the account type or posting classification.');
END;

CREATE TRIGGER accounts_validate_reporting_insert
BEFORE INSERT ON accounts
WHEN NEW.report_group_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM account_report_groups g WHERE g.id = NEW.report_group_id AND g.section = NEW.account_type
      AND g.statement_type = CASE WHEN NEW.account_type IN ('assets', 'liabilities', 'equity') THEN 'balance_sheet' ELSE 'income_statement' END
)
BEGIN
    SELECT RAISE(ABORT, 'Report group does not match the account type.');
END;

CREATE TRIGGER accounts_validate_reporting_update
BEFORE UPDATE OF report_group_id, account_type ON accounts
WHEN NEW.report_group_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM account_report_groups g WHERE g.id = NEW.report_group_id AND g.section = NEW.account_type
      AND g.statement_type = CASE WHEN NEW.account_type IN ('assets', 'liabilities', 'equity') THEN 'balance_sheet' ELSE 'income_statement' END
)
BEGIN
    SELECT RAISE(ABORT, 'Report group does not match the account type.');
END;

CREATE TRIGGER account_report_groups_protect_assigned_classification
BEFORE UPDATE OF section, statement_type ON account_report_groups
WHEN (NEW.section <> OLD.section OR NEW.statement_type <> OLD.statement_type)
 AND EXISTS (SELECT 1 FROM accounts WHERE report_group_id = OLD.id)
BEGIN
    SELECT RAISE(ABORT, 'Assigned report group classification cannot change.');
END;

CREATE TRIGGER accounts_derive_insert_level
AFTER INSERT ON accounts
BEGIN
    UPDATE accounts SET level = COALESCE((SELECT level + 1 FROM accounts WHERE id = NEW.parent_id), 0) WHERE id = NEW.id;
END;

CREATE TRIGGER accounts_derive_moved_levels
AFTER UPDATE OF parent_id ON accounts
WHEN NEW.parent_id IS NOT OLD.parent_id
BEGIN
    UPDATE accounts
    SET level = level + COALESCE((SELECT p.level + 1 FROM accounts p WHERE p.id = NEW.parent_id), 0) - OLD.level,
        updated_at = NEW.updated_at
    WHERE id IN (
        WITH RECURSIVE subtree(id) AS (
            SELECT NEW.id
            UNION
            SELECT a.id FROM accounts a JOIN subtree s ON a.parent_id = s.id
        )
        SELECT id FROM subtree
    );
END;
