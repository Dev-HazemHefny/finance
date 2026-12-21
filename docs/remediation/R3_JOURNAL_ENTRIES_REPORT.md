# R3 journal entries and audit history

## Scope and baseline

R3 began on `phase-2-core-accounting-engine` at `d48ff7ab81772ded20b21e23d9883dd1833959d6`, with the accepted R1 and R2 work in the working tree. The baseline passed 63 tests across eight suites. R3 uses migrations through `0006__chart_of_accounts_integrity.sql`.

## Implementation

- Main returns journal summaries and an exact matching count through a single SQLite read transaction. The list can filter by entry, effective and creation dates, posting time, calendar assignment, status, type, the related account, actor, reversal state and exact debit and credit totals. Details and audit history are fetched on demand.
- Literal, parameterized search covers original journal numbers, draft identifiers, references, descriptions, journal line narratives, account codes and both account names. A correlated subquery prevents duplicate matches from lines. The search matches normalized Arabic and case-folded text and keeps stored names and descriptions intact.
- All sort choices are allowlisted. Posting times sort with missing values last. Creation timestamp and ID resolve ties. Pagination uses up to 100 summaries per page. Offset pages can shift when journals change between requests.
- The renderer preserves R2 Account Lookup and provides journal search, filters, reset, sort, first/previous/next/last navigation, localized status and type, and a read-only detail view. Reversal links distinguish draft, approved and posted reversals. The original journal remains in posted history.
- Draft edits send an expected version and retained persisted line IDs. Main checks those IDs against the original draft. Duplication creates new IDs and clears lifecycle information and header references, because the existing posting policy also uses a manual header reference as a source uniqueness key. The editor preserves values after a failed save and warns when closing an edited form or unloading the page.
- New audit events store versioned persisted snapshots. Audit access is separate from journal viewing. Creation, edit, duplication, deletion, approval, return, post and reversal events support paged history. Operational approvals, posting or reversal rejections for existing journals are recorded with reasons. Legacy payloads are preserved and the timeline identifies missing historical details.

## Verification

| Command | Exit | Evidence |
| --- | ---: | --- |
| `npm.cmd run typecheck` | 0 | Renderer and Main passed. The production build also ran both checks. |
| `npm.cmd run lint` | 0 | ESLint passed. |
| `npm.cmd run build` | 0 | Production renderer, Main and preload built with the posting timestamp filter. The sandboxed esbuild attempt was denied a parent-directory read. The approved rebuild passed. |
| `npm.cmd test -- --runInBand` | 0 | Final source passed 69 tests across 9 suites, 2 opt-in skips, 0 failures, 42.179 seconds of Jest time. |
| `npm.cmd run test:smoke` | 0 | Source production Electron passed on an isolated profile, including startup, restart and read-only SQLite checks. |
| `ACCOUNTING_AUDIT_BENCHMARK=1`, Jest test named `measures a representative` | 0 | 1 passed, 25 filtered out, one suite, 293.408 seconds of Jest time. Used the actual posting service on the 1,000 / 10,000 / 100,000 workload before the query optimization. |
| `ACCOUNTING_JOURNAL_QUERY_BENCHMARK=1`, Jest test named `measures bilingual journal` | 0 | 1 passed, 26 filtered out, one suite, 20.680 seconds of Jest time. Ran final queries on a separately seeded and checked 1,000 / 10,000 / 100,000 workload with 20,000 journal audit events. |

Windows 10 x64 build 19045, Intel Core i7-4600U, Node 24.12.0, npm 11.6.2, SQLite 3.54.1, and Electron 44.12.2 with embedded Node 24.23.0. PowerShell policy blocks the `npm.ps1` shim, so verification uses `npm.cmd`. Two early smoke attempts reached the journal workflows and exposed ambiguous test locators. The passing run targets the editor form and specific audit event. The final smoke run measured the existing R2 Electron lookup at 221.34 ms median and 253.59 ms p95, including debounce.

| Requirement | Evidence |
| --- | --- |
| Full-dataset journal search and sorting | SQLite fixture places the target outside the first page and matches it via journal identifiers, references, literal wildcard characters, line description and account code and bilingual names. Multiple matching lines produce one summary with exact unchanged totals. Renderer stale-response test and Electron search and pagination passed. |
| Combined filters and exact amounts | SQLite tests cover fiscal scope, dates, actor ID, account, status, type, debit and credit thresholds. Tests check inclusive posting dates, millisecond boundaries, offset normalization, and null placement in both sort directions. Electron exercised exact Arabic-Indic and ASCII amount filters together. |
| Draft lifecycle and versioning | SQLite and Electron exercised incomplete and unbalanced drafts, save, edit, post and rejection. Accounting tests cover duplication, deletion, approval, return, idempotency and stale versions. |
| Reversal relationship | SQLite reconciled the R3 scenario and independently checked both date cutoffs. Production UI navigated from reversal to original and back. Existing tests cover pending approval and historical inactive accounts. |
| Snapshot completeness and atomicity | SQLite checked the original and updated line identities, versions and exact values. An injected audit failure rolled back the edit. Existing posting and reversal rollback tests passed. |
| Targeted and retained audit | SQLite read deleted-draft audit pages after closing and reopening the database. IPC denied a journal reader without audit permission and showed an auditor the preserved original payload for a deleted legacy draft. Renderer presented line-level changes and unavailable legacy evidence. Production Electron showed the audit diff and retained history. |
| R1 and R2 regressions | The full suite passed. Production Electron verified the chart workflow and custom fiscal calendar assignments and reload, including the locked period. |

## Independent accounting reconciliation

The SQLite scenario posted 100,000 EGP of capital, changed the unposted revenue draft from 8,000 to 10,000 EGP, posted it, and paid 2,000 EGP in rent. Persisted movements before reversal yield cash and net assets of 108,000 EGP, no liabilities, capital of 100,000 EGP, revenue of 10,000 EGP, expenses of 2,000 EGP, profit of 8,000 EGP and total equity of 108,000 EGP. Debit and credit balances are 110,000 EGP per side and movements 112,000 EGP per side.

Reversing rent in the next accounting period leaves the earlier figures intact. On the reversal date, cash and net assets are 110,000 EGP, rent expense is zero, profit is 10,000 EGP and equity is 110,000 EGP. Debit and credit balances are 110,000 EGP per side and movements 114,000 EGP per side. The test compares persisted line sums against independently derived BigInt values.

## Representative database timings

The initial service-seeded workload measured rare journal search at 757.22 ms median and 1,193.85 ms p95. The final query uses SQLite's native string matching for Basic Latin, resolves account-name matches outside the per-line check, and joins display metadata after selecting the page IDs. The repeated query test used a separate, trigger-validated SQLite fixture with the same account, journal and line counts, so the measurements are representative observations across two fixtures. They exclude IPC, renderer and debounce.

| Final operation | Median | p95 |
| --- | ---: | ---: |
| Rare header search | 114.04 ms | 128.58 ms |
| English account search | 104.65 ms | 138.11 ms |
| Arabic account search | 160.21 ms | 190.93 ms |
| First journal page | 7.25 ms | 10.11 ms |
| Journal page 200 | 17.13 ms | 21.88 ms |
| Status and date filter | 6.84 ms | 12.50 ms |
| Journal audit history page | 0.68 ms | 1.03 ms |

The first workload also measured posting at 6.03 ms median, a reversal at 26.09 ms, and the synchronous integrity scan at 846.46 ms median and 4,420.05 ms p95. The process reported 2,656 MiB RSS during the workload and Jest emitted a delayed-exit diagnostic before returning exit 0. R7 retains scan responsiveness and memory verification.

## Acceptance

**Accepted.** The representative benchmarks, production build, lint, full regression and final production smoke passed. UX-03 and UX-05 are verified and P2-15 is closed. P2-16 remains open for the integrity fixtures in R7. R4 is the active workstream. Phase 2 acceptance remains pending R4–R10.
