# Database ERD

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : has
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : includes
  ACCOUNTS ||--o{ ACCOUNTS : parent
  FISCAL_YEARS ||--o{ FISCAL_PERIODS : contains
  FISCAL_YEARS ||--o{ JOURNAL_ENTRIES : includes
  FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : includes
  JOURNAL_ENTRIES ||--o{ JOURNAL_ENTRY_LINES : contains
  ACCOUNTS ||--o{ JOURNAL_ENTRY_LINES : receives
  ACCOUNTS ||--o{ ACCOUNT_TEMPLATES : initializes
  CUSTOMERS ||--o{ JOURNAL_ENTRY_LINES : references
  SUPPLIERS ||--o{ JOURNAL_ENTRY_LINES : references
  JOURNAL_ENTRIES ||--o| JOURNAL_ENTRIES : reverses
  JOURNAL_ENTRIES ||--o{ ACCOUNTING_IDEMPOTENCY : identifies
  USERS ||--o{ AUDIT_LOGS : acts
  FISCAL_YEARS ||--o{ JOURNAL_ENTRY_SEQUENCES : numbers
```

## Phase 2 audit relationships

A posted reversal points to its original journal via the unique reversal relationship. The posting guard compares both sets of lines by line number, account, swapped minor-unit amounts and historical subsidiary references. Each dated journal also constrains future edits to its assigned fiscal period. The nullable request metadata on `accounting_idempotency` records parameters for new replay checks.
