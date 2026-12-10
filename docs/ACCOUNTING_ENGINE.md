# Accounting Engine

The accounting engine is under active implementation. Draft validation and posted transaction rules will be enforced by main-process use cases and SQLite transactions.

Phase 1 establishes the database and domain contracts. Critical invariants:
- Safe integer minor-unit calculations.
- Balanced cross-line totals.
- Immutable posted records.
- Period and account eligibility checks.
- Reversal as a separate posted journal entry.
