# Accounting Engine

The Phase 1 implementation provides the SQLite tables, shared accounting types, validation schemas and the money value object. Main-process posting and reversal use cases are future work. The [schema review](DATABASE_SCHEMA.md) records gaps that must be addressed before ledger use.

Accounting engine requirements include:

- Safe integer minor-unit calculations.
- Balanced totals across journal lines.
- Immutable posted records.
- Period and account eligibility checks.
- Reversal as a separate posted journal entry.
