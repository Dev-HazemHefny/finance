# Accounting Engine

Phase 2 implements the core accounting domain in a reusable Main-process service. The renderer and IPC layers do not calculate authoritative financial totals.

## Architecture

- `Money` parses exact decimal strings, normalizes Arabic digits and separators, rejects excess precision, and can serialize a Money value as a string; current journal IPC fields are safe integer minor-unit numbers.
- `AccountingService` is the composition and compatibility facade. Domain functions implement exact line validation, account eligibility, lifecycle, approval and numbering rules independently of SQLite.
- `JournalPostingService` coordinates the single posting transition used by ordinary journals and automatic reversals. The journal repository persists lines, headers and idempotency records. Numbering and audit writes share the same immediate SQLite transaction.
- SQLite triggers protect posted rows and lines. Chart, calendar and settings use cases have explicit repository interfaces, and integrity queries use a focused SQLite reader.
- Zod validates transport payloads; Main session and live role permissions remain the authorization boundary.
- The posted journal ledger is the only financial source for future reports.

```mermaid
flowchart LR
  UI[React accounting screens] --> IPC[Typed IPC + Zod]
  IPC --> Auth[Session and permissions]
  Auth --> Service[Accounting facade and use cases]
  Service --> Domain[Accounting domain policies]
  Service --> Persistence[Repository and transaction contracts]
  Persistence --> SQLite[(SQLite transaction)]
  SQLite --> Audit[Append-only audit]
  SQLite --> Ledger[Posted journal ledger]
  Ledger --> Integrity[Integrity verification]
```

## Journal lifecycle

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Approved: approve
  Approved --> Draft: return for editing
  Draft --> Posted: approval disabled
  Approved --> Posted: approval enabled
  Posted --> [*]: immutable
  Posted --> Reversal: controlled reversal
  Reversal --> Posted
```

## Posting sequence

```mermaid
sequenceDiagram
  participant UI
  participant IPC
  participant Service
  participant DB
  UI->>IPC: post entry + version/idempotency
  IPC->>Service: authenticated request
  Service->>DB: BEGIN IMMEDIATE
  Service->>DB: load entry, lines, period and accounts
  Service->>Service: validate approval, totals, controls and overflow
  Service->>DB: allocate number and mark Posted
  Service->>DB: append audit event and idempotency result
  DB-->>Service: commit
  Service-->>UI: posted entry
```

## Reversal sequence

```mermaid
sequenceDiagram
  participant User
  participant Service
  participant DB
  User->>Service: original id + reason + effective date
  Service->>DB: BEGIN IMMEDIATE
  Service->>DB: verify posted original and no existing reversal
  Service->>DB: resolve open period
  Service->>DB: create independent entry with swapped lines
  Service->>DB: post reversal or save draft for independent approval
  Service->>DB: append audit event
  DB-->>Service: commit
```

The account template is stored as editable seed metadata and initialized explicitly; it never creates financial transactions. Fiscal periods are generated monthly with leap-year and custom-boundary handling. The integrity service is read-only and reports structured remediation without repairing records.

## Phase 2 audit corrections

Manual posting and direct reversal posting use the same posting transition. With mandatory approval enabled, the reversal command saves an independently reviewable draft and allocates the final number when it posts. Reversal lines come from the original and preserve accounts and subsidiary references, including valid historical inactive accounts. A post or reversal retry resolves idempotency inside its immediate transaction. The integrity service accumulates exact per-entry totals and reports structural problems without repair. See the [accounting verification](audits/PHASE_2_ACCOUNTING_VERIFICATION.md).
## Reviewed versions and integrity scanning

Journal approval checks the reviewed version in the same transaction as its state mutation and audit. A draft changed after the review requires the current version. Integrity scanning uses one ordered SQLite stream and exact integer aggregates in a read-only production worker. [Accounting policies](specifications/ACCOUNTING_POLICIES.md) · [Integrity verification](remediation/R7_INTEGRITY_PERFORMANCE_REPORT.md)
