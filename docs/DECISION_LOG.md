# Decision Log

| Decision | Rationale |
|---|---|
| Integer minor units | Avoid floating-point monetary errors. |
| SQLite with WAL | Local, transaction-safe, offline-first storage. |
| Modular monolith | Maintains one deployable desktop product while isolating modules. |
| First-run setup | Prevents an application with no active administrator. |
| Separate immutable postings | Preserves an auditable accounting history. |
| EGP default, 2-decimal convention | Matches the requested initial release while retaining configuration points. |
| Migration 0003 rebuilds journal headers | Removes the unconditional header balance check so drafts may be unbalanced while preserving valid existing rows. |
| Database triggers plus application services | SQL protects direct operations; services own authorization, domain rules, numbering, idempotency and audit sequencing. |
| Exact decimal strings with integer storage | Avoids floating-point precision loss and provides an explicit IPC serialization contract. |
| Reversal is a separate posted entry | Preserves immutable historical records and makes reversal effects effective from its own period. |
| Append-only local audit | Provides durable application-level history without claiming OS-level tamper evidence. |

## Phase 1 stabilization decisions

| Decision | Rationale |
|---|---|
| Node 24, npm 11.21.3, Electron 44.12.2, better-sqlite3 13.2.0 | Keeps the existing stack on a supported Electron line and uses a Node-API SQLite prebuild in both the host tests and the Electron Main Process. |
| Package-scoped npm lifecycle policy | Avoids npm's implicit better-sqlite3 compilation while preserving the authorized dependency scripts. Install and archive construction are independent of one another. |
| Bundle Main and sandboxed Preload explicitly | Resolves TypeScript aliases at build time and leaves Preload with Electron as its only runtime import. TypeScript still checks all source targets before production builds. |
| Versioned in-place schema updates and durable WAL | Startup uses app-owned migration paths, validates history, and maintains existing rows. Foreign keys and a five-second busy timeout apply to each connection. |
| Main-owned, live session permissions | A session stores the user ID in Main. Each protected request rechecks active status and effective permissions through role joins. |
| Hash routing and stored preferences | Hash URLs work on Vite and local files. Theme and locale survive restart in the SQLite profile. |
| Surface only implemented IPC and defer unused export packages | Future accounting contracts stay available to developers. Runtime channels and packaged functionality cover the Phase 1 foundation. |
| Windows x64 NSIS target with ASAR integrity and unpacked native addons | The normal install needs no local C++ toolchain. The executable loads the packaged ASAR and migrations ship as application resources. |

## Phase 2 audit decisions

| Decision | Reason |
|---|---|
| Use migration 0004 for forward protections | Preserve recorded migrations and historical financial rows. |
| Use one financial posting transition | Synchronize validity, numbering, idempotency and audit behavior across ordinary entries and reversals. |
| Route a reversal requiring approval through a draft | Preserve independent approval and retain exact historical line/account references. |
| Treat General and Adjustment as the manual Phase 2 types | These are the existing manual editor types. Specialized workflow types are reserved. |
| Keep default grants stable after first seeding | Retain custom grants and revocations across restarts. |
