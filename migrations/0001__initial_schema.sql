-- ============================================================================
-- Migration 0001__initial_schema.sql
-- Initial normalized relational schema for the Financial Accounting System.
-- All monetary amounts are stored as integer minor currency units.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Companies (single-company architecture, extensible to multi-company)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    tax_id TEXT,
    commercial_register TEXT,
    address TEXT,
    phone TEXT,
    email TEXT,
    base_currency TEXT NOT NULL DEFAULT 'EGP',
    date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
    number_format TEXT NOT NULL DEFAULT 'en-EG',
    fiscal_year_start_month INTEGER NOT NULL DEFAULT 1 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
    logo_path TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS permissions (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    description TEXT,
    module TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE,
    email TEXT UNIQUE,
    full_name TEXT,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- User <-> Role (many-to-many)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_roles (
    user_id TEXT NOT NULL,
    role_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, role_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Role <-> Permission (many-to-many)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS role_permissions (
    role_id TEXT NOT NULL,
    permission_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Account report groups (metadata for financial statement classification)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_report_groups (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    statement_type TEXT NOT NULL CHECK (statement_type IN ('balance_sheet', 'income_statement')),
    section TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Accounts (Chart of Accounts - hierarchical, unlimited levels)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    parent_id TEXT,
    account_type TEXT NOT NULL CHECK (account_type IN ('assets', 'liabilities', 'equity', 'revenue', 'expenses')),
    subtype TEXT,
    normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
    description TEXT,
    level INTEGER NOT NULL DEFAULT 0 CHECK (level >= 0),
    is_posting INTEGER NOT NULL DEFAULT 1 CHECK (is_posting IN (0, 1)),
    is_control_account INTEGER NOT NULL DEFAULT 0 CHECK (is_control_account IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    report_group_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (parent_id) REFERENCES accounts(id) ON DELETE SET NULL,
    FOREIGN KEY (report_group_id) REFERENCES account_report_groups(id) ON DELETE SET NULL,
    -- Prevent an account being its own parent (circular check at app level too)
    CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX IF NOT EXISTS idx_accounts_parent_id ON accounts(parent_id);
CREATE INDEX IF NOT EXISTS idx_accounts_code ON accounts(code);
CREATE INDEX IF NOT EXISTS idx_accounts_type ON accounts(account_type);
CREATE INDEX IF NOT EXISTS idx_accounts_posting ON accounts(is_posting);
CREATE INDEX IF NOT EXISTS idx_accounts_active ON accounts(is_active);

-- ---------------------------------------------------------------------------
-- Fiscal years
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fiscal_years (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    closed_by_id TEXT,
    closed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (end_date >= start_date),
    FOREIGN KEY (closed_by_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_fiscal_years_status ON fiscal_years(status);

-- ---------------------------------------------------------------------------
-- Fiscal periods
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fiscal_periods (
    id TEXT PRIMARY KEY NOT NULL,
    fiscal_year_id TEXT NOT NULL,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'locked', 'closed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (end_date >= start_date),
    FOREIGN KEY (fiscal_year_id) REFERENCES fiscal_years(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fiscal_periods_year ON fiscal_periods(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_fiscal_periods_status ON fiscal_periods(status);

-- ---------------------------------------------------------------------------
-- Journal entry number sequences
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS journal_entry_sequences (
    id TEXT PRIMARY KEY NOT NULL,
    prefix TEXT NOT NULL,
    fiscal_year_id TEXT NOT NULL,
    last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (fiscal_year_id) REFERENCES fiscal_years(id) ON DELETE CASCADE,
    UNIQUE (prefix, fiscal_year_id)
);

-- ---------------------------------------------------------------------------
-- Journal entries (header)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS journal_entries (
    id TEXT PRIMARY KEY NOT NULL,
    entry_number TEXT NOT NULL UNIQUE,
    entry_date TEXT NOT NULL,
    posting_date TEXT NOT NULL,
    fiscal_year_id TEXT NOT NULL,
    fiscal_period_id TEXT NOT NULL,
    entry_type TEXT NOT NULL,
    reference_number TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'posted', 'reversed')),
    source TEXT NOT NULL DEFAULT 'manual',
    source_reference TEXT,
    created_by_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    approved_by_id TEXT,
    approved_at TEXT,
    posted_by_id TEXT,
    posted_at TEXT,
    reversal_reference TEXT,
    total_debit INTEGER NOT NULL DEFAULT 0 CHECK (total_debit >= 0),
    total_credit INTEGER NOT NULL DEFAULT 0 CHECK (total_credit >= 0),
    -- Row-level balance check. Cross-row line-to-header consistency is enforced
    -- by the transactional posting service in the application layer.
    CHECK (total_debit = total_credit),
    FOREIGN KEY (fiscal_year_id) REFERENCES fiscal_years(id),
    FOREIGN KEY (fiscal_period_id) REFERENCES fiscal_periods(id),
    FOREIGN KEY (created_by_id) REFERENCES users(id),
    FOREIGN KEY (approved_by_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (posted_by_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (reversal_reference) REFERENCES journal_entries(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_journal_entries_status ON journal_entries(status);
CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON journal_entries(entry_date);
CREATE INDEX IF NOT EXISTS idx_journal_entries_posting_date ON journal_entries(posting_date);
CREATE INDEX IF NOT EXISTS idx_journal_entries_period ON journal_entries(fiscal_period_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_type ON journal_entries(entry_type);
CREATE INDEX IF NOT EXISTS idx_journal_entries_reversal ON journal_entries(reversal_reference);

-- ---------------------------------------------------------------------------
-- Journal entry lines
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS journal_entry_lines (
    id TEXT PRIMARY KEY NOT NULL,
    journal_entry_id TEXT NOT NULL,
    line_number INTEGER NOT NULL CHECK (line_number >= 0),
    account_id TEXT NOT NULL,
    description TEXT,
    debit_amount INTEGER NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
    credit_amount INTEGER NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
    -- A line must have EITHER a debit OR a credit, never both, never zero.
    CHECK (
        (debit_amount > 0 AND credit_amount = 0)
        OR (debit_amount = 0 AND credit_amount > 0)
    ),
    customer_id TEXT,
    supplier_id TEXT,
    reference TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES accounts(id),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_entry ON journal_entry_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_account ON journal_entry_lines(account_id);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_customer ON journal_entry_lines(customer_id);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_supplier ON journal_entry_lines(supplier_id);

-- ---------------------------------------------------------------------------
-- Customers (Accounts Receivable subsidiary)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    tax_id TEXT,
    credit_limit INTEGER CHECK (credit_limit >= 0),
    payment_terms TEXT,
    receivable_control_account_id TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (receivable_control_account_id) REFERENCES accounts(id)
);

CREATE INDEX IF NOT EXISTS idx_customers_code ON customers(code);
CREATE INDEX IF NOT EXISTS idx_customers_active ON customers(is_active);

-- ---------------------------------------------------------------------------
-- Suppliers (Accounts Payable subsidiary)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    tax_id TEXT,
    credit_limit INTEGER CHECK (credit_limit >= 0),
    payment_terms TEXT,
    payable_control_account_id TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (payable_control_account_id) REFERENCES accounts(id)
);

CREATE INDEX IF NOT EXISTS idx_suppliers_code ON suppliers(code);
CREATE INDEX IF NOT EXISTS idx_suppliers_active ON suppliers(is_active);

-- ---------------------------------------------------------------------------
-- Cashboxes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cashboxes (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    account_id TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id)
);

-- ---------------------------------------------------------------------------
-- Bank accounts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bank_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    account_id TEXT NOT NULL,
    bank_name TEXT,
    account_number TEXT,
    iban TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id)
);

-- ---------------------------------------------------------------------------
-- Application settings (key-value configuration)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
    id TEXT PRIMARY KEY NOT NULL,
    key TEXT NOT NULL UNIQUE,
    value TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'string' CHECK (type IN ('string', 'number', 'boolean', 'json')),
    updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Audit logs (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT,
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    previous_values TEXT,
    new_values TEXT,
    timestamp TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('success', 'failure')),
    ip_address TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- ============================================================================
-- End of initial schema
-- ============================================================================
