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
  CUSTOMERS ||--o{ JOURNAL_ENTRY_LINES : references
  SUPPLIERS ||--o{ JOURNAL_ENTRY_LINES : references
```
