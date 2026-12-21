# Database ERD

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : has
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : includes
  ACCOUNTS |o--o{ ACCOUNTS : parent
  ACCOUNT_REPORT_GROUPS |o--o{ ACCOUNTS : classifies
  FISCAL_YEARS ||--o{ FISCAL_PERIODS : contains
  FISCAL_YEARS ||--o{ JOURNAL_ENTRIES : includes
  FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : includes
  JOURNAL_ENTRIES ||--o{ JOURNAL_ENTRY_LINES : contains
  ACCOUNTS ||--o{ JOURNAL_ENTRY_LINES : receives
  ACCOUNTS ||--o| ACCOUNT_TEMPLATE_ASSIGNMENTS : binds
  ACCOUNT_TEMPLATES ||--o| ACCOUNT_TEMPLATE_ASSIGNMENTS : supplies
  ACCOUNTS ||--o{ CUSTOMERS : receivable_control
  ACCOUNTS ||--o{ SUPPLIERS : payable_control
  ACCOUNTS ||--o{ CASHBOXES : referenced_by
  ACCOUNTS ||--o{ BANK_ACCOUNTS : referenced_by
  CUSTOMERS ||--o{ JOURNAL_ENTRY_LINES : references
  SUPPLIERS ||--o{ JOURNAL_ENTRY_LINES : references
  JOURNAL_ENTRIES ||--o| JOURNAL_ENTRIES : reverses
  JOURNAL_ENTRIES ||--o{ ACCOUNTING_IDEMPOTENCY : identifies
  USERS ||--o{ AUDIT_LOGS : acts
  FISCAL_YEARS ||--o{ JOURNAL_ENTRY_SEQUENCES : numbers
```

## Phase 2 audit relationships

A posted reversal points to its original journal via the unique reversal relationship. The posting guard compares both sets of lines by line number, account, swapped minor-unit amounts and historical subsidiary references. Each dated journal also constrains future edits to its assigned fiscal period. The nullable request metadata on `accounting_idempotency` records parameters for new replay checks.

Chart report groups are optional. Template assignments associate a template code with a stable account ID. The relationship begins during initialization and survives account-code edits. The account side of the assignment is a database foreign key.
## Retained historical relationships

Journal lines retain posted subsidiary references through their immutable parent journal. Fiscal actor references and stored journal approval and posting actors prevent hard deletion of the referenced user. Audit actor references are covered by append-only audit triggers. [R6 database integrity report](remediation/R6_DATABASE_INTEGRITY_REPORT.md)
