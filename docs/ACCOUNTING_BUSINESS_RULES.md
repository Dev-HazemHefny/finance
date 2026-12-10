# Accounting Business Rules

- The accounting equation is `Assets = Liabilities + Equity`; every posted journal entry must satisfy `Debits = Credits`.
- Money is represented in exact integer minor units. EGP uses two decimals. The maximum individual line is 1,000,000,000,000,000 minor units and aggregate journal values are limited to the JavaScript safe integer range.
- Draft entries may be incomplete and unbalanced. A draft line is persisted only when it contains exactly one positive debit or credit value.
- Posted entries require at least two lines, positive balanced totals, active posting accounts, and a valid open period.
- Account codes are unique. Hierarchies are acyclic, type-consistent, leaf-postable, and cannot be reclassified unsafely after financial history exists.
- Summary accounts cannot receive postings. Control accounts require their subsidiary reference: Accounts Receivable requires a customer reference; Accounts Payable requires a supplier reference.
- Posted headers and lines are immutable. Corrections are separate reversal entries; the original remains in the ledger.
- The reversal entry swaps debit and credit amounts, preserves line/account references, uses an open period on or after the original effective date, and is unique per original.
- Entry date identifies the document date. Accounting effective date determines the fiscal period. Posted timestamp is the actual system time.
- Approval is disabled by default. If enabled, only balanced entries can be approved; segregation of duties prevents self-approval and self-posting.
- Journal numbers are allocated inside the posting transaction from a fiscal-year sequence. A failed transaction can leave an unused sequence value; numbers are never reused for a posted entry.
- Source-document references are unique when posted. Repeated posting with the same idempotency key returns the original result; a conflicting key is rejected.
- Period locking and closing prevent posting. Unlocking or reopening requires an explicit reason and permission.
- Local SQLite audit logs are append-only at the application database layer, but are not tamper-proof against a privileged operating-system user.
