# Database Schema

SQLite stores the database under Electron's `userData/db/accounting.sqlite`. Each connection enforces foreign keys, WAL, a 5,000 ms busy timeout and `synchronous=FULL`. The migration runner uses the repository migrations directory for source launches and the packaged resources directory for installed builds. It requires the numbered baseline, verifies that the recorded history matches the ordered migration prefix, and applies pending SQL and its history records within one immediate transaction. Applied filenames remain recorded on disk.

The baseline migration defines the company, user/role/permission relationships, chart metadata, fiscal periods, journals, counterparties, cash and bank accounts, settings, and audit logs. The initial SQL had a table-level line constraint before its final column declarations, which SQLite rejects. The correction moves the constraint after the columns and retains its original predicate. A database that already records this filename skips it. Migration 0002 adds reverse lookup indexes for role assignments and permission grants. Migration 0003 hardens accounting invariants, rebuilds journal headers so drafts may be unbalanced, adds fiscal-period metadata and idempotency tables, and adds append-only/immutability triggers.

Seeding inserts default roles, permissions, the first company and preference defaults in one transaction. Existing company and preference values remain intact. Administrator grants include seeded permission codes. Other default roles can be assigned and have empty grants until a permission policy is specified.

## Phase 2 schema guarantees

- Fiscal years and periods reject overlap and periods must remain within their year.
- Account hierarchy triggers reject self-parenting, cycles, invalid parent types, posting parents, and unsafe reclassification with history.
- Journal line numbers are unique per entry. Monetary columns require integer storage and exactly one positive side.
- Posted journal headers and lines are immutable; direct posted inserts are rejected.
- Posting requires balanced totals, at least two lines, matching line totals, an open period within an open fiscal year, and a valid accounting date inside the period.
- Source-document and reversal uniqueness are enforced by partial unique indexes.
- Audit rows are append-only. Failed migrations roll back all schema changes.
- `accounting_idempotency` persists posting/reversal results. `account_templates` stores the editable default account metadata. `accounting_settings` stores approval, segregation, numbering, and currency policy.

The migration first detects invalid posted history and aborts without modifying financial values. Valid historical rows are copied into the rebuilt journal tables. Existing `posting_date` values become the accounting effective date for migration compatibility.

## Phase 2 audit migration

Migration 0004 adds nullable request metadata for new idempotency records, strengthens destination-line immutability, protects journal-effective dates from fiscal period boundary changes, and protects historical account classifications. It checks open fiscal years, ordinary posting eligibility and exact reversal relationships at posting. Two indexes support ordered journal lists. Existing journal, line and audit records are preserved. The application connection enables recursive triggers to apply registered trigger protections to implicit operations on supported connections.

## Migration 0006

The chart migration checks legacy hierarchy, report group assignments and control account compatibility before applying changes. Unrooted, cyclic or incompatible legacy configurations require accounting review. The migration derives stored levels from valid parent links and preserves account IDs, account classifications, journal references and financial values.

Triggers derive insert and moved-subtree levels, check reporting and control metadata, and reject invalid new parent relationships. The existing deletion guard protects journal, counterparty, cash and bank references. An index on `journal_entry_lines(account_id, journal_entry_id)` supports account-linked history checks. Template bindings reference stable account IDs and are removed on eligible account deletion. The migration adds five bilingual default report groups without overwriting existing groups.

Audit scope, remaining integrity gaps and isolated verification are recorded in the [Phase 2 audit](audits/PHASE_2_AUDIT_REPORT.md).
## Historical reference retention

Migration `0007__historical_reference_retention.sql` rejects upgrades with unresolved foreign keys or invalid posted fiscal assignment. It changes neither amounts nor historical references. Journal inserts and calendar edits require valid calendar dates and an effective date in the assigned year and period. Fiscal and journal actor references and posted subsidiary control-account assignments survive deactivation. [R6 database integrity report](remediation/R6_DATABASE_INTEGRITY_REPORT.md)
