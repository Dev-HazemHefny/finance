# Application Architecture

The approved architecture is an offline-first modular monolith using Electron, React, TypeScript, Vite, Redux Toolkit, and SQLite.

```mermaid
flowchart LR
  UI[React / Redux / HashRouter] --> P[Sandboxed Preload]
  P --> I[Typed IPC and sender checks]
  I --> A[Main-process foundation handlers]
  A --> S[Session and password verification]
  A --> D[SQLite connection]
  D --> F[(Profile database)]
```

Electron Main acquires the single-instance lock, opens the profile database, applies migrations, seeds defaults, registers IPC and opens the window in that order. The preload exposes a shared allowlist through the Context Bridge. Main uses prepared statements and transaction boundaries for initialization and identity writes. The renderer owns navigation and view state, and uses Main for authoritative session and preferences.

Dedicated accounting domain use cases and repositories are future architecture. Current code contains a money value object, shared accounting types, schema tables, and planned IPC contract definitions. Accounting screens, posting use cases, ledger calculation, backup/restore and export execution remain in the roadmap.
