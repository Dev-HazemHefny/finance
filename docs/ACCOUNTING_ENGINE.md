# Accounting Engine

Phase 2 implements the core accounting domain in a reusable Main-process service. The renderer and IPC layers do not calculate authoritative financial totals.

## Architecture

- `Money` parses exact decimal strings, normalizes Arabic digits and separators, rejects excess precision, and serializes minor units as strings across IPC.
- `AccountingService` owns account, fiscal-period, journal, posting, reversal, audit, and integrity workflows.
- SQLite transactions protect all financial mutations. Posted rows and their lines are immutable through database triggers.
- Zod validates transport payloads; Main session and live role permissions remain the authorization boundary.
- The posted journal ledger is the only financial source for future reports.

```mermaid
flowchart LR
  UI[React accounting screens] --> IPC[Typed IPC + Zod]
  IPC --> Auth[Session and permissions]
  Auth --> Service[AccountingService]
  Service --> Domain[Validation and Money]
  Service --> SQLite[(SQLite transaction)]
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
  Service->>DB: post or approve reversal
  Service->>DB: append audit event
  DB-->>Service: commit
```

The account template is stored as editable seed metadata and initialized explicitly; it never creates financial transactions. Fiscal periods are generated monthly with leap-year and custom-boundary handling. The integrity service is read-only and reports structured remediation without repairing records.
