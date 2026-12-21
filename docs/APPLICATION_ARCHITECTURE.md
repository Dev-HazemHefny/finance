# Application Architecture

The approved architecture is an offline-first modular monolith using Electron, React, TypeScript, Vite, Redux Toolkit, and SQLite.

```mermaid
flowchart LR
  UI[React / Redux / HashRouter] --> P[Sandboxed Preload]
  P --> I[Typed IPC and sender checks]
  I --> A[Main handlers and accounting facade]
  A --> S[Session and live permissions]
  A --> U[Accounting application services]
  U --> R[Accounting domain policies]
  U --> Q[Repository and transaction contracts]
  Q --> D[SQLite implementations]
  D --> F[(Profile database)]
```

Electron Main acquires the single-instance lock, opens the profile database, applies migrations, seeds defaults, registers IPC and opens the window in that order. The preload exposes a shared allowlist through the Context Bridge. Main uses prepared statements and transaction boundaries for initialization and identity writes. The renderer owns navigation and view state, and uses Main for authoritative session and preferences.

After migrations and seeding, startup composes one accounting facade and supplies it to IPC. Application services receive explicit persistence, authorization, transaction and audit dependencies. Domain policies cover journal validation, approval, reversal, numbering, chart classification and calendar rules. Repository implementations own SQL and row mapping. Successful financial writes and their audit records share one transaction. The integrity queries run in a read transaction.
## Main Process session and integrity worker

Main verifies the renderer frame, window identity, session lifetime and live grants. The accounting integrity operation runs in a dedicated bundled Node worker with a read-only SQLite connection and one deferred read transaction. Main permits one scan, supports cancellation and rechecks authorization before delivering results. [R5 report](remediation/R5_AUTHORIZATION_SECURITY_REPORT.md) · [R7 report](remediation/R7_INTEGRITY_PERFORMANCE_REPORT.md)
