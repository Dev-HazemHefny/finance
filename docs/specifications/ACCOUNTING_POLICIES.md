# Phase 2 accounting policies

These policies are reconstructed from the accounting business rules, schema migrations, decision log, and the Phase 2 remediation brief. References to earlier standalone prompts remain unverified.

- EGP and two minor-unit digits apply to Phase 2 journals. Amounts are exact integers in storage. Aggregate calculations use exact integer arithmetic and reject unsafe journal amounts.
- An ordinary journal can be General or Adjustment. Each persisted line has one positive debit or credit side. An incomplete or unbalanced draft has no posted balance effect.
- The document date and the accounting effective date are separate from the actual posting timestamp. Effective dates resolve to one period in its fiscal year. Posting requires both the year and the period to be open.
- Posting accounts must be eligible and have no children. Account control classifications are governed by the chart. Ordinary manual entries cannot post into AR or AP control accounts. Historical entries and authorized exact reversal rows retain their references.
- Approval checks the version actually reviewed. Settings govern mandatory approval and segregation of duties. The posting path rechecks state, approval, account eligibility and monetary totals inside the write transaction.
- Posting uses unique numbers, protects the assigned fiscal relationship, and commits the state transition and audit event atomically. Replay is scoped to its authorized operation and request.
- A reversal is a new linked transaction with a reason and an effective date. It preserves the original and uses exact opposite lines. Reversal approval follows the applicable policy and independent actor constraints.
- Posted and legacy reversed records are immutable through application SQLite connections. Deactivation preserves references. Existing unrecorded actors and other historical details are never inferred from current data.
- Audit rows are append-only through application SQLite connections. Local audit provenance has the operating-system trust boundary of the financial database. Integrity scanning observes a read-only snapshot and returns findings for review.

[Accounting business rules](../ACCOUNTING_BUSINESS_RULES.md) · [Accounting engine](../ACCOUNTING_ENGINE.md) · [Decision log](../DECISION_LOG.md)
