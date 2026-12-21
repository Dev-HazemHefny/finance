# R2 Chart of Accounts and Account Lookup

Verification date is 12 December 2026. R2 is accepted within its remediation scope. Phase 2 overall remains rejected.

## Baseline

The workspace was on `phase-2-core-accounting-engine` at `d48ff7ab81772ded20b21e23d9883dd1833959d6` with the R1 implementation and evidence in the working tree, including migration 0005. The initial Jest run passed 53 tests across seven suites with one opt-in benchmark skipped. The R2 work used temporary SQLite files and Electron profiles.

The chart, parent picker and journal selector were based on the first page of accounts. Tree rendering inferred child relationships from that page. Classification and retention protections existed in Main and SQLite, with gaps in parent history checks, report group validation, level maintenance and template conflict handling.

## Implementation

- The chart has paged roots and child branches, a paged table with search, filters and sorting, and a details panel with permission-gated actions. Search results include ancestor context.
- The reusable Account Lookup serves journal lines, the parent editor and the chart parent filter. It uses stable IDs, backend eligibility, ranked code and bilingual name search, debouncing, stale-response protection and accessible keyboard controls. Selected display information loads by ID when reopening a draft or editing an account.
- The focused chart service owns account queries and mutations. The existing Main authorization and audit infrastructure supports it. Successful changes, including reparenting and classification edits, record authenticated actor and state within the same immediate SQLite transaction as the mutation.
- Migration 0006 validates legacy chart relationships, derives hierarchy levels, verifies report group and control compatibility, and indexes journal references used by chart history checks. It adds bilingual report groups and stable template bindings. The SQLite upgrade fixture preserved IDs, names, valid financial classifications and posted journal values.
- Summary activation applies to the selected summary. Descendant posting eligibility follows each account's own status. New parent relations and reactivation verify the immediate parent. Code and descriptive names remain editable after posting under the existing policy. Journal details show current metadata by ID, and account edit audits retain previous values. R6 tracks historical display snapshots.

## Accounting verification

The isolated scenario used the posting engine for the four transactions and independently queried persisted journal lines. All amounts below are EGP.

| Measure | Observed |
| --- | ---: |
| Cash | 90,000 debit |
| Equipment | 20,000 debit |
| Accumulated depreciation | 2,000 credit |
| Net equipment | 18,000 |
| Assets | 108,000 |
| Liabilities | 0 |
| Capital | 100,000 credit |
| Service revenue | 10,000 credit |
| Depreciation expense | 2,000 debit |
| Profit | 8,000 |
| Equity including current profit | 108,000 |
| Debit and credit movements | 132,000 each |
| Debit and credit account balances | 112,000 each |

Assets of 108,000 equaled liabilities of 0 plus equity of 108,000. The tests verified protected deletion and reclassification, rejected adding children beneath a posted account, blocked ordinary posting while revenue was inactive and restored eligibility after reactivation. Persisted posted movements remained equal to the independent snapshot throughout the status changes. The prior A–J accounting scenarios and R1 regressions passed.

## Verification runs

| Command | Exit | Passed | Failed | Skipped | Jest suites |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline `npm.cmd test -- --runInBand` | 0 | 53 | 0 | 1 | 7 |
| `npm.cmd run typecheck` | 0 | — | — | — | — |
| `npm.cmd run lint` | 0 | — | — | — | — |
| `npm.cmd run build` | 0 | — | — | — | — |
| `npm.cmd test -- --runInBand` | 0 | 63 | 0 | 1 | 8 |
| `ACCOUNTING_AUDIT_BENCHMARK=1` with `npm.cmd test -- --runInBand tests/accounting/accounting-engine.test.ts` | 0 | 22 | 0 | 0 | 1 |
| `npm.cmd run test:smoke` | 0 | — | — | — | — |

The Windows PowerShell execution policy blocked `npm.ps1`, so verification used `npm.cmd`. The sandboxed build failed on a parent directory read and the sandboxed Electron launch stalled. Both commands passed outside the workspace sandbox with the production build and temporary profiles. Earlier desktop attempts exposed smoke-test locator and preference assertions that were corrected before the passing run.

## Large chart performance

Test host was Windows 10 x64 build 19045 on an Intel Core i7-4600U. Jest used Node 24.12.0, npm 11.6.2 and SQLite 3.54.1. Desktop verification used Electron 44.12.2 with embedded Node 24.23.0.

| Measurement | Dataset and samples | Median | p95 |
| --- | --- | ---: | ---: |
| SQLite service search with result enrichment | 1,076 accounts, 45 repeated code, English and Arabic searches in the final regression run | 18.88 ms | 43.83 ms |
| Serialized result JSON | Same samples, up to 15 records per lookup response | 11,912 bytes | 11,912 bytes |
| Production Electron parent lookup | 1,038 accounts, nine searches from input fill to visible results | 231.69 ms | 278.55 ms |

The desktop measurement includes the 150 ms debounce, IPC, rendering and Playwright wait overhead. JSON sizes measure the result body, excluding Electron's transport framing. The existing opt-in workload separately exercised 1,000 accounts, 10,000 entries and 100,000 lines. It recorded 6.00 ms for the tree read, 6.40 ms for posting, 893.36 ms for an integrity scan and 339.03 ms for the reversal. Jest emitted a delayed-exit diagnostic after all 22 tests passed and the process exited with code 0.

## Desktop evidence

The production smoke exercised authentication, template initialization, root/summary/posting/contra creation, branch expansion and collapse, the last page of a wide branch, Arabic and English search, activity filtering, table pagination, editing, reparenting, deactivation, reactivation and eligible deletion. A circular move and a historical classification change were rejected through the real application's Main Process IPC. The desktop UI rejected deletion of a journal-referenced account and hid deletion for a role without that grant.

Keyboard selection picked a parent and a journal account beyond the first 100 eligible results. The smoke saved and reopened the draft, posted it, ran the existing reversal and fiscal-calendar workflows, reopened Electron and verified the account and the posted line by ID. It exercised the chart in Arabic RTL/dark and English LTR/light.

## R2 acceptance criteria

| # | Criterion | Result | Evidence |
| ---: | --- | --- | --- |
| 1 | Account creation | PASSED | Desktop root, summary, posting and contra, plus classification and control integration. |
| 2 | Eligible account editing | PASSED | Desktop edit and reparent, SQLite descriptive edits. |
| 3 | Activation and deactivation | PASSED | Desktop transitions and SQLite eligibility checks. |
| 4 | Safe deletion | PASSED | Desktop unused and journal-referenced cases, service and raw SQL protection tests. |
| 5 | Multi-level hierarchy | PASSED | SQLite depth changes and desktop descendant after reparent. |
| 6 | Circularity prevention | PASSED | Direct and indirect cycle tests and production IPC rejection. |
| 7 | Historical account protection | PASSED | Independent journal snapshot, move and reclassification rejection. |
| 8 | Financial classifications | PASSED | Five types, report grouping, metadata validation and legacy upgrade tests. |
| 9 | Contra account behavior | PASSED | Credit-normal asset, debit-normal revenue and the four-transaction reconciliation. |
| 10 | Control accounts | PASSED | AR/AP validation and journal eligibility regression tests. |
| 11 | Safe template | PASSED | Desktop initialization and SQLite repeat, conflict and rollback tests. |
| 12 | Tree navigation | PASSED | Desktop expansion, wide-branch pagination and deep search with context. |
| 13 | Table pagination | PASSED | Desktop pagination and SQLite enumeration of all 1,076 records. |
| 14 | Arabic and English search | PASSED | Normalization tests and production bilingual search. |
| 15 | Reusable Account Lookup | PASSED | Renderer tests and both desktop selection workflows. |
| 16 | Account selection beyond 100 | PASSED | Desktop journal selection and persisted account ID. |
| 17 | Parent selection beyond 100 | PASSED | Desktop keyboard selection of a later summary and verified parent ID. |
| 18 | Journal editor integration | PASSED | Production draft save, reopen, posting and reversal. |
| 19 | Historical inactive display | PASSED | SQLite journal read retained original account reference and display during deactivation. |
| 20 | Main Process authorization | PASSED | IPC permission, sender, malformed request and authenticated actor tests. |
| 21 | Atomic audit events | PASSED | Injected audit failure rolled back create, edit, activation change, deletion and template. |
| 22 | Accounting scenario | PASSED | Reconciled four posted transactions and verified unchanged amounts during status changes. |
| 23 | Large chart performance | PASSED | SQLite and production Electron timings and serialized response size. |
| 24 | Prior regressions | PASSED | Baseline tests retained, A–J and R1 smoke passed. |
| 25 | Production Electron | PASSED | Secure renderer, real SQLite, restarts, bilingual and themed workflows. |
| 26 | Traceability and documentation | PASSED | Requirements, defects, design, schema, IPC and testing docs updated. |

## Traceability and follow-up

AC-10 and UX-01 are closed. Evidence was added to AC-05, AC-06, DB-04 and UX-04. The account-selection portion of P2-15 is resolved. P2-15 remains open for R3 journal search, sorting and entry-specific audit. P2-17 and P2-21 remain open for the broader R4 and R8 work. R5 tracks broader authorization and session policy. R6 retains historical display snapshots and further retention review. R7 retains broader performance and integrity scanning. R9 retains installer verification. The next remediation workstream is R3 Journal UI and Audit History.

## Files

| Area | Created or changed |
| --- | --- |
| SQLite | `migrations/0006__chart_of_accounts_integrity.sql` |
| Main | `src/main/core/accounting/chartOfAccountsService.ts`, `src/main/core/accounting/accountingService.ts`, `src/main/ipc/ipcManager.ts` |
| Shared | `src/shared/types/accountClassifications.ts`, `src/shared/contracts/channels.ts`, `index.ts`, `schemas.ts`, `types.ts` |
| Renderer | `src/renderer/components/accounting/AccountLookup.tsx`, `src/renderer/features/accounting/AccountsPage.tsx`, `AccountingPages.tsx` |
| Verification | `tests/accounting/accounting-engine.test.ts`, `tests/integration/database.test.ts`, `tests/integration/ipc.test.ts`, `tests/renderer/account-lookup.test.tsx`, `tests/runtime/electron-smoke.cjs` |
| Documentation | This report, the remediation plan, requirements matrix, defect register, accounting business rules, database schema and ERD, IPC contracts, testing strategy and decision log. |
