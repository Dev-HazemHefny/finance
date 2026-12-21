# R4 accounting architecture refactor

R4 starts from the accepted R3 implementation. Migration 0006 remains the latest migration. The refactor changes code ownership and dependency direction while preserving the Phase 2 IPC contracts, accounting rules and persisted format.

| Boundary | Responsibility |
| --- | --- |
| Domain policies | Exact journal lines, historical account eligibility, persisted totals, approval and version checks, effective dates, journal numbering format, chart classification and calendar dates. |
| Application | Draft, approval, posting, reversal, chart, fiscal and settings workflows receive an injected live authorizer. Posting and reversal share one posting transition in `JournalPostingService`. |
| Repository interfaces | Explicit operations for chart, calendar, journal entries and lines, replay storage, number allocation, settings and journal queries. |
| SQLite infrastructure | Prepared statements and row mapping, persisted audit writer, transaction implementation and the integrity reader. |
| Desktop composition | Main startup builds one accounting facade after database initialization. Renderer journal list, editor, details and audit components retain their routes and typed IPC contracts. |

The synchronous SQLite transaction adapter opens immediate write transactions and consistent read transactions. Transaction tests exercise failures in journal mutations, numbering, audit storage and late replay storage. Posting and reversal share the same SQLite connection and transaction as their audit writes.

## Verification

| Command or checkpoint | Result |
| --- | --- |
| Focused domain and SQLite accounting regression | 27 passed, 2 opt-in skips. Typecheck exited 0. |
| IPC, accounting and domain after transaction, audit and authorization injection and journal persistence extraction | 34 passed, 2 opt-in skips. Typecheck exited 0. |
| IPC, accounting, fiscal dates and domain after chart and fiscal persistence extraction | 46 passed, 2 opt-in skips. Typecheck exited 0. |
| Final `npm.cmd test -- --runInBand` | Exit 0. 74 passed, 2 opt-in skips, 11 suites, 46.182 seconds. Includes static dependency checks and the R1–R3 and A–J regressions. |
| Final `npm.cmd run lint` | Exit 0. |
| Final `npm.cmd run build` | Exit 0, including both strict TypeScript projects. |
| Final `npm.cmd run test:smoke` | Exit 0. Production Electron verified R1–R3, SQLite persistence after restart, permissions, sandbox and sender controls on an isolated profile. |

The static tests check that domain policies are independent of Electron and persistence, that application services and renderer files stay outside SQLite infrastructure, and that accounting modules have no local dependency cycles. The isolated database tests cover upgrades, journal identity, approval, posting, reversal, fiscal boundaries and audit rollback.

**Accepted.** The architecture tests, accounting regressions, build and production desktop workflow passed. AR-03 and P2-17 are closed. R5 is the active workstream.
