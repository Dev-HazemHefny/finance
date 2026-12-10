# Module Dependencies

```mermaid
flowchart TD
  Foundation --> Auth
  Foundation --> Settings
  Auth --> Accounting
  Accounting --> Accounts
  Accounting --> Periods
  Accounts --> Journals
  Periods --> Journals
  Journals --> Posting
  Posting --> Reversal
  Posting --> Audit
  Reversal --> Audit
  Accounting --> Integrity
  Journals --> Ledger
  Ledger --> Reports
  Customers --> Journals
  Suppliers --> Journals
  Periods --> Journals
  Audit --> Auth
  Audit --> Accounting
  Backup --> Foundation
```

Modules depend inward toward shared domain contracts and core infrastructure. Circular module dependencies are prohibited.
