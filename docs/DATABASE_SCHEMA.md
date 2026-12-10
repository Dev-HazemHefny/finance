# Database Schema

SQLite stores the database under Electron's `userData/db/accounting.sqlite`. Each connection enforces foreign keys, WAL, a 5,000 ms busy timeout and `synchronous=FULL`. The migration runner uses the repository migrations directory for source launches and the packaged resources directory for installed builds. It requires the numbered baseline, verifies that the recorded history matches the ordered migration prefix, and applies pending SQL and its history records within one immediate transaction. Applied filenames remain recorded on disk.

The baseline migration defines the company, user/role/permission relationships, chart metadata, fiscal periods, journals, counterparties, cash and bank accounts, settings, and audit logs. The initial SQL had a table-level line constraint before its final column declarations, which SQLite rejects. The correction moves the constraint after the columns and retains its original predicate. A database that already records this filename skips it. Migration 0002 adds reverse lookup indexes for role assignments and permission grants.

Seeding inserts default roles, permissions, the first company and preference defaults in one transaction. Existing company and preference values remain intact. Administrator grants include seeded permission codes. Other default roles can be assigned and have empty grants until a permission policy is specified.

## Accounting schema review

The schema contains the relationships shown in the [ERD](DATABASE_ERD.md). The following require accounting policies or later migrations before ledger use:

- Fiscal year and period foreign keys independently validate the referenced IDs. They do not establish that an entry's period belongs to its selected year. The schema also allows overlapping periods and does not validate calendar dates beyond textual range comparisons.
- Journal headers constrain equal totals and lines constrain one positive side. The schema cannot yet prove that line totals equal header totals, enforce a minimum of two lines, or protect posted entries from edits or deletion. The unconditional header balance check and required posting date need review against incomplete draft behavior.
- SQLite integer affinity allows values outside the application's safe-integer money range. A future migration or use case must enforce storage type and safe range and test aggregate overflow. Journal line ordinals have no uniqueness constraint within an entry.
- Account self-parenting is forbidden, but general hierarchy cycles and posting to non-leaf, inactive, or invalid control accounts require domain validation. Subsidiary references can be cleared by deleting a counterparty, which needs review against retention of posted history.
- Reversal references and sequence columns exist. Reversal linkage, idempotency, numbering across fiscal years, and immutability need explicit accounting rules. Audit logs currently record first-run setup and lack append-only enforcement.
- Several secondary indexes duplicate unique indexes. Query plans and required composite posting/report indexes should be assessed with real use cases and representative data.

These items are documented with the [accounting rules](ACCOUNTING_BUSINESS_RULES.md) and [accounting engine](ACCOUNTING_ENGINE.md). Phase 1 changes the executable foundation and uses additive upgrades for deployed databases.
