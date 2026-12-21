# Accounting Business Rules

- The accounting equation is `Assets = Liabilities + Equity`; every posted journal entry must satisfy `Debits = Credits`.
- Money is represented in exact integer minor units. EGP uses two decimals. The maximum individual line is 1,000,000,000,000,000 minor units and aggregate journal values are limited to the JavaScript safe integer range.
- Draft entries may be incomplete and unbalanced. A draft line is persisted only when it contains exactly one positive debit or credit value.
- Posted entries require at least two lines, positive balanced totals, active posting accounts, and an open period in an open fiscal year.
- Account codes are unique. Hierarchies are acyclic, type-consistent, leaf-postable, and cannot be reclassified unsafely after financial history exists.
- Summary accounts cannot receive postings. Ordinary Phase 2 journals cannot post to AR or AP control accounts. A reversal retains the historical subsidiary references of its original.
- Posted headers and lines are immutable. Corrections are separate reversal entries; the original remains in the ledger.
- The reversal entry swaps debit and credit amounts, preserves line/account references, uses an open period on or after the original effective date, and is unique per original.
- Entry date identifies the document date. Accounting effective date determines the fiscal period. Posted timestamp is the actual system time.
- Approval is disabled by default. If enabled, balanced entries require approval before posting. Segregation blocks creator approval and approver posting. A reversal requiring approval starts as a draft and its creator cannot approve it.
- Journal numbers are allocated inside the posting transaction from a fiscal-year sequence. A rolled-back transaction rolls back sequence allocation. Existing posted numbers remain stable and collisions skip occupied numbers. No statutory gapless numbering guarantee was evaluated.
- Source-document references are unique when posted. Repeated posting with the same idempotency key returns the original result; a conflicting key is rejected.
- Period locking and closing prevent posting. Unlocking or reopening requires an explicit reason and permission.
- Local SQLite audit logs are append-only at the application database layer, but are not tamper-proof against a privileged operating-system user.

## Chart of Accounts

- Account codes are text identifiers and may contain leading zeros. Journal lines reference the stable account ID. Code, names and description may be edited after posting. Journal details join to the current code and name, and successful edit audits retain previous and new metadata. Historical display snapshots remain in R6.
- Type, subtype, normal balance, report group, parent, posting eligibility and control classification carry accounting meaning. Existing journal references protect financially significant changes. Posted history also protects ancestors against moves or classification changes that affect the historical subtree.
- Report groups match the account type through group section and statement metadata. Contra assets retain the asset type with a credit normal balance. Contra revenue retains the revenue type with a debit normal balance. Eligible accounts can receive transactions on either side.
- Legacy accounts with an unassigned subtype retain it during descriptive edits and eligible reactivation. Creating an account or changing its classification requires an assigned subtype.
- A new parent must be an active summary of the same type and free of financial references. Deactivating a summary preserves its descendants' individual statuses and ordinary posting eligibility. An inactive account is excluded from ordinary posting. Reactivation rechecks the immediate parent and account classification. The historical reversal policy remains in effect.
- Unused childless accounts can be deleted. Children, journal lines, counterparties, cashboxes and bank accounts protect referenced accounts from deletion. The current accounting settings store no account IDs.
- Template initialization links known template codes to stable account IDs. Compatible legacy accounts are adopted, and structural code conflicts roll back initialization. Bound accounts can retain user-edited codes. Template initialization creates only chart records and their audit event.
## Journal calendar and actor retention

Draft and posted journal calendar assignments use the accounting effective date. The document date is recorded separately. The assigned period and year must both cover the effective date. Deactivation preserves stored journal, fiscal and subsidiary references. A missing historical actor is never inferred from current user or role data.
