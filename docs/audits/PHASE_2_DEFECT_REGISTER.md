# Phase 2 defect register

Locations are shown in the post-audit tree. Verification scope is detailed in the test results and requirements matrix.

## P2-01 · CRITICAL · Reversal approval

Creation marked requested reversals approved under the requesting actor. Required approval was recorded before independent review. [src/main/core/accounting/accountingService.ts:1408](../../src/main/core/accounting/accountingService.ts#L1408)

- Recommended correction. Create a draft; require a separate approver; share posting gates.
- Implemented correction. Create a draft; require a separate approver; share posting gates.
- Status and evidence. Resolved. Scenario J and authorization tests.

## P2-02 · CRITICAL · Posted financial history

Posted-line update protection only considered the line's former journal. Posted entries could lose header-to-line consistency. [migrations/0004__posting_invariants.sql:4](../../migrations/0004__posting_invariants.sql#L4)

- Recommended correction. Guard both journal associations and enable recursive triggers on app connections.
- Implemented correction. Guard both journal associations and enable recursive triggers on app connections.
- Status and evidence. Resolved. SQL immutability integration and trigger inspection.

## P2-03 · HIGH · Posting policy

Manual forms allowed reserved types and ordinary postings to control accounts with any stored subsidiary reference. The posted ledger could contain unsupported workflow entries. [src/main/core/accounting/accountingService.ts:1076](../../src/main/core/accounting/accountingService.ts#L1076), [src/shared/contracts/schemas.ts:158](../../src/shared/contracts/schemas.ts#L158), [migrations/0004__posting_invariants.sql:56](../../migrations/0004__posting_invariants.sql#L56)

- Recommended correction. Limit manual types to General/Adjustment and gate ordinary control movements in service/SQLite.
- Implemented correction. Limit manual types to General/Adjustment and gate ordinary control movements in service/SQLite.
- Status and evidence. Resolved. Scenario passes, transport restrictions and SQL trigger review.

## P2-04 · HIGH · Fiscal integrity

Posting only checked period status and period boundary edits could detach dates from their history. Journals could enter closed fiscal years or fall outside their assigned periods. [src/main/core/accounting/accountingService.ts:1352](../../src/main/core/accounting/accountingService.ts#L1352), [migrations/0004__posting_invariants.sql:14](../../migrations/0004__posting_invariants.sql#L14)

- Recommended correction. Require open year and period and protect referenced dates.
- Implemented correction. Require open year and period and protect referenced dates.
- Status and evidence. Resolved. Scenario G, new DB guard inspection and existing overlap tests.

## P2-05 · HIGH · Reversal integrity

Reversal and ordinary posting followed separate financial mutation paths. Generated drafts could enter the generic editor. Pending reversal data could diverge from the original. Inactive historical accounts blocked the approved reversal path. [src/main/core/accounting/accountingService.ts:1359](../../src/main/core/accounting/accountingService.ts#L1359), [migrations/0004__posting_invariants.sql:56](../../migrations/0004__posting_invariants.sql#L56)

- Recommended correction. Share posting; require exact opposite original rows at the database boundary; keep generated lines out of the generic editor.
- Implemented correction. Share posting; require exact opposite original rows at the database boundary; keep generated lines out of the generic editor.
- Status and evidence. Resolved. Scenarios A–H and J.

## P2-06 · HIGH · Authorization

Seed reinserted removed grants. The account edit patch accepted activation changes. Saved role customization and separated account lifecycle grants could be undermined. [src/main/bootstrap/seed.ts:124](../../src/main/bootstrap/seed.ts#L124), [src/main/core/accounting/accountingService.ts:508](../../src/main/core/accounting/accountingService.ts#L508)

- Recommended correction. Seed defaults for new roles or permissions and route activation exclusively through its permission-checked service.
- Implemented correction. Seed defaults for new roles or permissions and route activation exclusively through its permission-checked service.
- Status and evidence. Resolved. Grant persistence regression, role matrix, existing IPC tests and inspection.

## P2-07 · HIGH · Journal concurrency

Draft edits ignored versions; approval and delete rechecked state before acquiring the transaction. Concurrent writes could overwrite drafts or operate on stale state. [src/main/core/accounting/accountingService.ts:1082](../../src/main/core/accounting/accountingService.ts#L1082), [src/main/ipc/ipcManager.ts:241](../../src/main/ipc/ipcManager.ts#L241)

- Recommended correction. Require expected version in IPC and read mutable draft state inside immediate transactions.
- Implemented correction. Require expected version in IPC and read mutable draft state inside immediate transactions.
- Status and evidence. Resolved. Stale version and independent writer contention regression.

## P2-08 · HIGH · Desktop workflow

Period and reversal workflows depended on browser prompt calls unsupported in Electron. Users could not submit required reasons through the desktop. [src/renderer/features/accounting/AccountingPages.tsx:378](../../src/renderer/features/accounting/AccountingPages.tsx#L378), [src/renderer/features/accounting/AccountingPages.tsx:618](../../src/renderer/features/accounting/AccountingPages.tsx#L618)

- Recommended correction. Replace prompts with inline forms and required inputs.
- Implemented correction. Replace prompts with inline forms and required inputs.
- Status and evidence. Resolved. Extended Electron smoke.

## P2-09 · HIGH · Financial transaction atomicity

Duplicate-specific audit ran after the draft committed. Reversal IPC fetched original details after committing. A failed ancillary operation could leave a successful financial action behind. [src/main/core/accounting/accountingService.ts:1136](../../src/main/core/accounting/accountingService.ts#L1136), [src/main/ipc/ipcManager.ts:254](../../src/main/ipc/ipcManager.ts#L254)

- Recommended correction. Keep duplicate audit inside the outer transaction and resolve the original before reversal IPC performs the mutation.
- Implemented correction. Keep duplicate audit inside the outer transaction and resolve the original before reversal IPC performs the mutation.
- Status and evidence. Resolved. Transaction source inspection and scenario H.

## P2-10 · HIGH · Journal numbering

Format checks admitted incomplete tokens and sequence collisions left retries stuck on the same candidate. Valid postings could be blocked across fiscal years or format changes. [src/main/core/accounting/accountingService.ts:1285](../../src/main/core/accounting/accountingService.ts#L1285)

- Recommended correction. Validate tokens, allocate exact SQLite integers and skip numbers already used.
- Implemented correction. Validate tokens, allocate exact SQLite integers and skip numbers already used.
- Status and evidence. Resolved. Format, rollback, representative numbering and collision logic inspection.

## P2-11 · HIGH · Accounting integrity

Integrity used SQL SUM and Number for potentially corrupted aggregates and missed disconnected hierarchies. A scan could fail on unsafe data or miss a material hierarchy issue. [src/main/core/accounting/accountingService.ts:1458](../../src/main/core/accounting/accountingService.ts#L1458)

- Recommended correction. Accumulate exact per-entry totals, check no-root accounts, validate lines and references.
- Implemented correction. Accumulate exact per-entry totals, check no-root accounts, validate lines and references.
- Status and evidence. Resolved. Scenario I and fixture verifying incorrect metadata remains unchanged.

## P2-12 · MEDIUM · Journal presentation

Draft totals truncated cents and blank placeholders were sent to the backend. Displayed information could mislead data entry and draft saving failed with blank rows. [src/renderer/features/accounting/AccountingPages.tsx:20](../../src/renderer/features/accounting/AccountingPages.tsx#L20)

- Recommended correction. Use exact formatting and omit fully blank rows.
- Implemented correction. Use exact formatting and omit fully blank rows.
- Status and evidence. Resolved. Desktop draft difference and edit tests.

## P2-13 · MEDIUM · Idempotency

Replay read outside the write transaction and reversal retries did not match date or reason. Conflicts could return an unrelated request result or race with posting. [src/main/core/accounting/accountingService.ts:1315](../../src/main/core/accounting/accountingService.ts#L1315), [migrations/0004__posting_invariants.sql:2](../../migrations/0004__posting_invariants.sql#L2)

- Recommended correction. Serialize read/write, bind new reversal replay to date/reason, preserve old snapshots.
- Implemented correction. Serialize read/write, bind new reversal replay to date/reason, preserve old snapshots.
- Status and evidence. Resolved. Scenarios H and J, retry and contention tests.

## P2-14 · MEDIUM · Custom fiscal periods

Bespoke fiscal calendars and fiscal year editing were absent from the desktop.

- Implemented correction. The fiscal calendar screen supports fiscal year edits, custom period creation and eligible edits and deletion, along with gaps and coverage. The Main Process validates each mutation and protects journal history.
- Status and evidence. Closed in R1. SQLite integration and the production Electron workflow verified the custom calendar. [R1 report](../remediation/R1_FISCAL_CALENDAR_REPORT.md)

## P2-15 · MEDIUM · Journal UX

The journal list lacks full search and sorting, and journal detail lacks entry-specific audit history. The prior account selector was limited to the first page.

- Recommended correction. Add paged account lookup and journal search/sort and event filtering.
- Implemented correction. R2 added a paged manual-journal Account Lookup. R3 added database-backed journal search, filters and sorting and the entry-specific audit timeline.
- Status and evidence. Closed. Production Electron verified the journal controls and audit, and SQLite verified full-dataset matching and exact filters. [R2 report](../remediation/R2_CHART_OF_ACCOUNTS_REPORT.md) · [R3 report](../remediation/R3_JOURNAL_ENTRIES_REPORT.md)

## P2-16 · MEDIUM · Integrity and audit evidence

Several corruption classes lack fixtures. Audit snapshots omit full line-by-line draft edits. Incomplete assurance and forensic reconstruction. [src/main/core/accounting/accountingService.ts:1458](../../src/main/core/accounting/accountingService.ts#L1458), [src/main/core/accounting/accountingService.ts:324](../../src/main/core/accounting/accountingService.ts#L324)

- Recommended correction. Add corruption cases and structured journal change histories.
- Implemented correction. R3 added and verified complete persisted line snapshots for new edits, with an atomic rollback fixture and explicit treatment of legacy partial events.
- Status and evidence. Resolved for the recorded scope. R3 verified transaction-bound journal audit snapshots and R7 verified independent corruption fixtures and the read-only scanner. [R3 report](../remediation/R3_JOURNAL_ENTRIES_REPORT.md) · [R7 report](../remediation/R7_INTEGRITY_PERFORMANCE_REPORT.md)

## P2-17 · MEDIUM · Architecture

A Main service combines persistence, business rules, audit and scans. Changes have a large shared failure surface and policy tests need SQLite. [src/main/core/accounting/accountingService.ts:321](../../src/main/core/accounting/accountingService.ts#L321)

- Recommended correction. Extract narrow repositories and pure rules in a follow-up design change.
- Implemented correction. R4 separated domain policies, posting, transaction ownership, audit, SQLite repositories and application orchestration. Main composes the accounting facade at startup.
- Status and evidence. Resolved in R4. The dependency and domain-boundary tests, production build and desktop smoke passed. [R4 report](../remediation/R4_ARCHITECTURE_REFACTOR_REPORT.md)

## P2-18 · MEDIUM · Development dependency exposure

The lockfile contains a dev-only vulnerable tar dependency. Registry reports one high upstream package finding. Archive processing in the build chain remains exposed to upstream advisory conditions. [package-lock.json:4866](../../package-lock.json#L4866)

- Recommended correction. Review compatible builder/tar changes and rerun clean packaging.
- Implemented correction. The refreshed lockfile resolves tar to 8.1.8 and vulnerable modern minimatch versions to 11.0.13.
- Status and evidence. High-severity tar exposure resolved. The full audit still reports one moderate glob advisory propagated through 34 development package findings. Production audit is clear. [R9 report](../remediation/R9_SECURITY_RELEASE_REPORT.md)

## P2-19 · MEDIUM · Session policy

Sessions expire at lifecycle events; time-based expiry has no implementation or documented duration. An idle unlocked desktop session remains active. [src/main/ipc/session.ts:5](../../src/main/ipc/session.ts#L5)

- Recommended correction. Define idle/absolute policy and verify in Electron.
- Implemented correction. Main enforces owner-bound idle expiry, with a configurable 30-minute default, and invalidates sessions on credential or window lifecycle changes.
- Status and evidence. Resolved in R5. Controlled-clock IPC tests and production Electron verified expiry and reauthentication. [R5 report](../remediation/R5_AUTHORIZATION_SECURITY_REPORT.md)

## P2-20 · MEDIUM · Calendar validation outside posting

Year and period columns previously relied on date ordering, range and overlap constraints at the database layer.

- Implemented correction. The fiscal calendar applies reusable ISO date validation in the service. Migration 0005 adds SQLite date checks for inserts and boundary updates and leaves prior rows intact. Coverage validates existing calendar dates before reporting totals.
- Status and evidence. Closed for fiscal year and period validation in R1. The SQLite upgrade test preserved a legacy impossible date and verified rejection of new impossible dates while accepting leap day. [Migration 0005](../../migrations/0005__fiscal_calendar_protections.sql) · [R1 report](../remediation/R1_FISCAL_CALENDAR_REPORT.md)

## P2-21 · LOW · Desktop localization

Journal statuses, entry types and some errors remain English in Arabic mode. Incomplete domain translation and screen-reader labeling. [src/renderer/features/accounting/AccountingPages.tsx:33](../../src/renderer/features/accounting/AccountingPages.tsx#L33)

- Recommended correction. Complete translations and exercise keyboard/small-window cases.
- Implemented correction. R2 localized the chart and account lookup. R8 added localized financial and session feedback, Arabic date and money presentation, and labelled keyboard navigation.
- Status and evidence. Resolved for the reported accounting and locale workflows. Production Electron verified the Arabic financial flow and small-window keyboard navigation. Manual assistive-technology coverage is recorded separately. [R8 report](../remediation/R8_ACCESSIBILITY_LOCALIZATION_REPORT.md)

## P2-22 · LOW · Settings and integrity UX

A text field used a controlled value without a change handler; pristine integrity screen displayed a clean result before running a scan. Numbering settings appeared uneditable and scan status could mislead users. [src/renderer/features/accounting/AccountingPages.tsx:706](../../src/renderer/features/accounting/AccountingPages.tsx#L706)

- Recommended correction. Use an editable number-format field and distinguish initial state from a completed scan.
- Implemented correction. Use an editable number-format field and distinguish initial state from a completed scan.
- Status and evidence. Resolved. React warning eliminated by field binding; desktop retest recorded separately.

## P2-23 · MEDIUM · Integrity scan responsiveness

The synchronous scan evaluates the ledger from Main and reads lines per entry. At the representative fixture size it occupied its caller for an observed median of 10.7 seconds. [AccountingService](../../src/main/core/accounting/accountingService.ts#L1458), [benchmark](PHASE_2_TEST_RESULTS.md)

- Recommended correction. Reduce repeated statement work and evaluate a consistent read snapshot off the desktop main thread.
- Implemented correction. Streamed exact accounting checks in a dedicated read-only worker with one SQLite snapshot.
- Status and evidence. Resolved in R7. Production and packaged smoke verified the worker. The 100,000-line benchmark measured 634.80 ms median scan time and 5.90 ms p95 concurrent IPC. [Performance report](../remediation/PHASE_2_PERFORMANCE_REPORT.md)

## P2-24 · LOW · Coverage instrumentation

The Main glob used single-item brace expansion and the old configuration excluded shared contracts and renderer application modules. The report omitted key source files, including AccountingService. [Jest configuration](../../jest.config.js#L16), [test results](PHASE_2_TEST_RESULTS.md)

- Recommended correction. Collect coverage for all TypeScript and TSX source modules.
- Implemented correction. Updated the Jest coverage pattern to include source modules and exclude declaration-only files.
- Status and evidence. Resolved in configuration. Coverage execution results are in the test record.

## P2-25 · LOW · Generic money presentation

The shared Money.format method converts minor units to a Number in major units before formatting. At the supported safe-integer boundary, Intl displayed EGP 90,071,992,547,409.90 for 9,007,199,254,740,991 minor units. That helper is outside the Phase 2 journal display paths and has no database effect. [Money](../../src/shared/types/money.ts#L174)

- Recommended correction. Supply an exact decimal value to localized formatting while preserving caller formatting options.
- Implemented correction. The shared formatter supplies the exact minor-unit decimal to the runtime's locale formatter. Arabic grouped input preserves the exact stored value.
- Status and evidence. Resolved in R8. Unit and renderer tests verify both signs at the safe-integer boundary and the Arabic decimal round trip. [R8 report](../remediation/R8_ACCESSIBILITY_LOCALIZATION_REPORT.md)
