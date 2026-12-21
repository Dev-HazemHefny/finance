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

## R2 Chart of Accounts

| Decision | Reason |
| --- | --- |
| Reuse account permissions and the existing audit writer | Main applies current role grants and writes before and after values within the account transaction. |
| Page roots and direct children and return ancestor paths for matches | A large chart can be navigated and searched with bounded result pages. |
| Read current account descriptions in historical journals | Stable IDs and original journal amounts are preserved. R6 tracks account code and name snapshots. |
| Leave descendant activation independent of summary activation | Status changes affect only the selected account. New parent assignment and reactivation verify parent eligibility. |
| Record template bindings by stable ID | Template retries preserve compatible metadata and intentional edits to account codes. |

## R4 accounting boundaries

| Decision | Rationale |
| --- | --- |
| Compose one accounting facade during Main startup | Give the IPC handlers an explicit dependency and keep use cases independent of global connection and session imports. |
| Keep one journal posting transition | Ordinary posting and automatic reversals apply the same validation, numbering, persistence and audit behavior. |
| Use a synchronous transaction adapter with immediate writes | Preserve atomic writes and nested SQLite savepoints on the same connection. |
| Extract a focused SQLite integrity reader | Keep scanner implementation changes independent of transactions that create financial records. |

## Historical retention at the database boundary

R6 adds forward-only migration 0007 and applies stricter validation to new journal calendar writes. The migration stops on broken historical fiscal assignment or unresolved foreign keys for review. Valid historical data is retained as stored. Deactivation is available for referenced users and subsidiary records. [R6 report](remediation/R6_DATABASE_INTEGRITY_REPORT.md)
