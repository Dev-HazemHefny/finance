# Testing Strategy

| Check | Command | Evidence |
|---|---|---|
| Strict types | `npm.cmd run typecheck` | Main, Preload, Renderer, Vite config, shared contracts and TypeScript tests. |
| ESLint | `npm.cmd run lint` | Source, tests and Vite config. |
| Unit and SQLite integration | `npm.cmd test -- --runInBand` | Money, credentials, validation, error mapping, native SQLite, migration ordering/history/rollback, seed rollback, role grants, session and persistence. |
| Desktop production smoke | `npm.cmd run test:smoke -- production` | Built UI, secure window, actual Preload, IPC, native SQLite, first-run setup, route protection, login and restart. |
| Desktop development smoke | `npm.cmd run test:smoke -- development` | The same desktop scenario using a separate loopback Vite port. |
| Windows unpacked smoke | `npm.cmd run test:smoke -- packaged '.\release\win-unpacked\Financial Accounting System.exe'` | Launch from outside the repository with packaged ASAR, native bindings and migration resources. |

Playwright launches actual Electron desktop processes. It uses a newly generated temporary user-data directory and removes it after both launches close. Jest integration tests use separate temporary SQLite files. IPC integration replaces the Electron transport while running the actual registration, schemas, permission lookups and handlers. The desktop smoke exercises the actual transport.

Phase 2 tests cover exact Money parsing/serialization, migration upgrade and SQL constraints, account hierarchy and immutable postings, fiscal-period overlap and locking, atomic posting, duplicate idempotency, reversal preservation, and the deterministic capital/revenue/rent/utilities regression.

## Verification on 10 December 2026

- Windows 10 x64 build 19045, Node 24.12.0, npm 11.21.3, Electron 44.12.2 and SQLite 3.54.1 through better-sqlite3 13.2.0.
- Fresh lockfile-driven installation passed in an empty directory without compiled files. Strict TypeScript, ESLint, and the Main, Preload and Renderer builds passed.
- Five Jest suites and 19 tests passed. The renderer tests cover loading, startup failure and retry. Database tests preserve existing company settings and journal lines across a versioned upgrade and reconnection.
- Phase 2 currently has six Jest suites and 23 tests, including direct SQL-level accounting enforcement and the mandatory accounting regression.
- Desktop smoke passed for Vite development, source production, the unpacked application and the executable extracted from the NSIS payload. Each smoke runs the application twice against the same temporary database, checks the real Context Bridge, and verifies denial of an IPC call from a second window.
- The x64 NSIS build completed. Its application matched the unpacked executable by SHA-256, and the packaged migrations matched the source files. Installer UI, installation, uninstall and upgrade flows were not exercised.
- The production dependency audit reported zero advisories. The full audit reported 36 moderate findings and one high finding in the development tooling tree. The high finding is in the transitive `tar` package used by build tools.

## Audit verification on 11 December 2026

The independent suite queries persisted ledger rows for scenarios A?J, injects test-only posting and reversal failures, checks permissions and seeding, and tests independent SQLite writer contention. The opt-in 1,000-account / 10,000-entry / 100,000-line benchmark uses `ACCOUNTING_AUDIT_BENCHMARK=1`. Desktop smoke runs the accounting path through UI and IPC using a fresh temporary profile and repeats authentication after restart. Actual results are in the [audit test record](audits/PHASE_2_TEST_RESULTS.md).

## R2 verification

The default suite includes a 1,076-account SQLite fixture, the capital/equipment/service/depreciation scenario, direct SQL invariants, rollback on failed account audits and live permission checks. Lookup renderer tests cover keyboard selection, clearing, stable-ID recovery and stale replies. Production Electron smoke runs against a separate chart of over 1,000 accounts. It covers chart edits, tree and table navigation, journal selection, bilingual keyboard workflows and persistence after restart. Query timing and payload estimates come from SQLite and serialized JSON. Desktop measurements include the search debounce, IPC, renderer updates and test-harness overhead. [R2 report](remediation/R2_CHART_OF_ACCOUNTS_REPORT.md)
## Phase 2 remediation evidence

Use the pinned npm version for a clean dependency install, then run typecheck, lint, build, Jest, coverage and Electron smoke in development, production and packaged modes. The two opt-in performance cases and representative Electron integrity benchmark run separately. Installer lifecycle tests require an isolated Windows install environment with disposable financial data. [Final command results](audits/PHASE_2_TEST_RESULTS.md) · [Release evidence](remediation/R9_SECURITY_RELEASE_REPORT.md)
