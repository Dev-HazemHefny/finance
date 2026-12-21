# Phase 2 execution progress

## Starting point

Branch `phase-2-core-accounting-engine`, commit `d48ff7ab81772ded20b21e23d9883dd1833959d6`. The working tree contained the R1 and R2 implementation and reports, including migrations 0005 and 0006. Those changes form the baseline. The workspace has no `docs/specifications` directory.

On Windows 10 x64 with Node 24.12.0 and npm 11.6.2, `npm.cmd test -- --runInBand` exited 0 in 27.03 seconds of Jest time. Eight suites passed with 63 passing tests, one opt-in skip, and zero failures. PowerShell policy blocked the `npm.ps1` shim. Verification uses `npm.cmd`.

## Acceptance status

| Workstream | State |
| --- | --- |
| R1 | Accepted in its existing report. Baseline regression suite passed. |
| R2 | Accepted in its existing report. Baseline regression suite passed. |
| R3 | Accepted. [R3 report](R3_JOURNAL_ENTRIES_REPORT.md) |
| R4 | Accepted. [R4 report](R4_ARCHITECTURE_REFACTOR_REPORT.md) |
| R5 | Accepted. [R5 report](R5_AUTHORIZATION_SECURITY_REPORT.md) |
| R6 | Database acceptance passed. [R6 report](R6_DATABASE_INTEGRITY_REPORT.md) |
| R7 | Accepted. [R7 report](R7_INTEGRITY_PERFORMANCE_REPORT.md) |
| R8 | Accepted. [R8 report](R8_ACCESSIBILITY_LOCALIZATION_REPORT.md) |
| R9 | Feasible checks completed. Installed-system lifecycle unverified. [R9 report](R9_SECURITY_RELEASE_REPORT.md) |
| R10 | Completed with rejection. [Final acceptance](PHASE_2_FINAL_ACCEPTANCE.md) |
| Phase 2 | Rejected. 61 of 68 requirements verified, 90.75 weighted points. |

## R3 checkpoint

- The original R3 through R10 master brief is available in the original chat attachment, `1944aa97-32f7-4ec6-829d-453b80c1bf4b/Pasted text.txt`. The resume brief is `bb4eb87a-ca84-4cb3-9aca-60954e660f4f/Pasted text.txt`.
- Implemented journal query and audit reads in `src/main/core/accounting/journalQueryService.ts`, through the typed Main Process IPC and preload allowlist. Posting timestamp filters support precise millisecond ranges and inclusive UTC dates.
- Implemented transaction-scoped journal audit snapshots and draft updates that retain line IDs in `src/main/core/accounting/accountingService.ts`. The renderer has separate editor, filters, list and targeted audit timeline components.
- The latest migration is `0006__chart_of_accounts_integrity.sql`. R3 uses the existing SQLite schema and indexes.
- The latest full regression passed 69 tests across nine suites, with one opt-in benchmark skipped. Jest recorded 41.039 seconds and exited 0. This includes timestamp boundary cases, audit authorization and the independent R3 reconciliation. The production build, standalone typecheck and lint exited 0.
- Production Electron smoke exited 0 after correcting test locators for the date editor and audit panel. The run passed English and Arabic journal queries, effects on the SQLite ledger, reversal links, retained history, R1/R2 workflows and restart checks.
- Both opt-in representative benchmarks exited 0. The initial service-seeded workload found a 1,193.85 ms rare-search p95. The final native SQLite query with page IDs selected before metadata joins measured 128.58 ms rare-search p95, 138.11 ms English account-search p95, 190.93 ms Arabic account-search p95, and 1.03 ms audit-page p95 on the second 1,000 / 10,000 / 100,000 fixture. The R3 report records both methods and timings.
- The final production build with embedded typecheck, lint, full regression and Electron smoke all exited 0. The final Jest run passed 69 tests across nine suites, two opt-in skips, 42.179 seconds of Jest time. The post-optimization desktop run verified R1–R3, including persisted state after restart. No owner action is pending.

## R4 checkpoint

R3 is the verified behavioral baseline for the refactor. Migration 0006 remains current.

- Extracted independent journal money, account eligibility, version, posting, approval and reversal policies into `src/main/core/accounting/domain/journalPolicy.ts`. Added two policy unit tests. Typecheck and the focused domain/accounting runs exited 0 with 27 passing tests and two opt-in skips.
- Introduced the shared synchronous SQLite transaction adapter and audit writer. Journal, chart and fiscal use cases now receive an authorizer and transaction interface. Startup constructs one accounting service and passes it to the IPC handlers. Typecheck and the IPC, accounting and domain suites exited 0 with 34 passing tests and two opt-in skips.
- Extracted journal headers, lines, lifecycle writes, source/reversal checks and replay persistence into `JournalRepository`. Accounting settings and numbering now have separate application services and SQLite repositories. The integrity read and SQL live in a focused SQLite implementation. Typecheck and the IPC, accounting and journal policy suites exited 0 with 34 passing tests and two opt-in skips after this group of changes.
- Chart and fiscal mutations and reads use repository contracts. Journal posting and reversal share a single application service and posting method. Journal query and audit authorization are outside SQLite. The static tests verify the dependency graph and domain separation.
- Final full regression exited 0 with 74 passing tests, 11 suites and two opt-in skips, in 46.182 seconds of Jest time. Lint, the production build including typecheck, and isolated production Electron smoke exited 0. The architecture diagrams, requirements matrix and defect register link the R4 evidence.

## R5 checkpoint

- Recovered the original master brief from the prior chat attachment. R4 remains the last accepted workstream.
- Implemented owner-bound sessions and configurable idle expiry in Main, with a 30-minute default. Native keyboard and mouse activity can renew the idle window. Invokes and renderer refreshes cannot. Successful password changes and top-level document replacement invalidate the session.
- The focused IPC run passed all 10 tests, including valid fixtures for all 56 protected channels, five default roles, combined and revoked grants, and signed-out, invalid, inactive and expired sessions. Denied fixtures verified unchanged SQLite write counts. The first sandboxed production build was blocked by esbuild path resolution. The standard production build succeeded after automatic approval allowed the command outside the sandbox.
- The first full regression exposed a timestamp fixture that moved the system clock backward after login. It now establishes its test session after entering fake time and restores the real-time session when finished.
- Added a production desktop exercise for idle locking, live revocation, unsaved journal recovery and ledger preservation. Next, run the desktop test and full regression against the final R5 code. Migration 0006 remains current.
- Full regression passed 77 tests in 11 suites, with two opt-in tests skipped (48.577 seconds). R5 desktop setup now uses a distinct test user. The subsequent run hit the harness's native before-unload dialog during cleanup. The smoke case now leaves the editor after asserting recovery, so closing the test window does not trigger that unrelated dialog.
- The final production desktop run exited 0 with role navigation, live grant revocation, idle expiry, reauthentication, unsaved journal recovery and ledger preservation. It also passed the existing financial workflows and restart checks.

## R6 checkpoint

Reviewed migrations 0001–0006 and existing SQL protections. Remaining implementation targets journal calendar writes outside posting, protection of surviving fiscal actor references, review of legacy integrity at upgrade, and atomic audit of sensitive role assignment. Migration 0006 is the last accepted schema.

- Added forward-only migration 0007 for journal calendar assignment, fiscal and journal actor retention, and posted subsidiary control-account relationships. The preflight aborts on unresolved foreign keys or invalid posted fiscal assignment. The migration does not rewrite financial history. User creation and role assignment now append their actor and grants to the audit inside the same transaction.
- Added staged upgrade, exact preservation, migration rollback, actor deactivation, append-only audit, isolated writer termination, and failed-commit tests. Verification is in progress.
- The full regression passed 86 tests across 11 suites with two opt-in skips. All 16 database integration tests passed, including historical subsidiary retention. Lint and the production build passed. The isolated production desktop regression is running on migration 0007.
- An isolated Electron run reached the successful financial restart assertions and stalled in harness shutdown. The harness now bounds shutdown of the owned child process. The subsequent R7 production smoke ran the R6 migration and financial workflows plus the R5 session case and exited 0.

## R7 checkpoint

The synchronous R4 scanner runs on Main and opens a separate cursor for every posted journal. The next milestone is a consolidated exact-money scan in a dedicated read-only worker, then detector fixtures and measured desktop responsiveness.

- Replaced per-journal cursors with one ordered stream and exact BigInt totals, expanded calendar, actor, classification and reversal detectors, and added deterministic structured findings. The focused accounting and IPC suites passed 37 tests, including a deliberate corruption fixture with overflow beyond SQLite's 64-bit integer range. Added a separately bundled read-only worker, duplicate and cancellation controls, and a desktop scan interface. Production worker verification and the representative benchmarks are in progress.
- The production build and full production Electron smoke exited 0, including the new clean worker scan. The SQLite benchmark passed and exported the isolated equivalent desktop fixture. Its initial integrity median was 1,049.36 ms over 100,000 lines. The desktop responsiveness, packaged worker and final full regression remain pending.
- The production desktop benchmark passed all 16 scan-overlap probes. On 100,000 lines, the scan measured 634.80 ms median and 1,061.30 ms p95. Concurrent Main IPC measured 2.50 ms median and 5.90 ms p95, below the 250 ms target. Duplicate scan rejection and cancellation also passed. Packaged worker verification and the final regression are running.
- Full regression passed 88 tests across 11 suites with two opt-in skips (63.16 seconds). A second persisted-fixture run measured 4.75 ms median posting, 8.50 ms median reversal and 709.98 ms median SQLite integrity scanning.
- The Windows x64 directory package contained the worker inside the ASAR and passed the complete packaged smoke suite with a fresh profile. A separate attempt to run the packaged benchmark from a reused profile did not reach the login heading. The production representative benchmark and the fresh packaged worker scan provide the distinct performance and package evidence.

## R8 checkpoint

Inspected the implemented screens, renderer layout, keyboard controls, journal confirmation, and the existing Arabic/English catalogs. The next milestone is localized accounting diagnostics and exact money presentation, accessible shell navigation and feedback, and a small-window desktop keyboard regression.

- Added localized session, audit and integrity feedback, Arabic Gregorian date and exact decimal rendering, and fixed the generic money formatter at the safe-integer limit. Added visible keyboard focus, skip navigation, labelled scroll regions, editor entry focus, and a discard guard on workspace navigation. The added desktop case exercises accessibility landmarks, a 900 × 640 window at 125% content zoom, Arabic numeric input, posting and reversal. Verification is in progress.
- Typecheck, production build and lint passed. Full regression passed 90 tests in 11 suites with two opt-in skips. The first desktop run found an existing locator still looking for a table cell where R8 now renders a journal number as a semantic row header. The locator is corrected and the desktop rerun is pending.
- Subsequent desktop runs passed the earlier financial and session scenarios. The new Arabic keyboard case reached the editor before exposing mismatched localized locators. The case now uses the accessible Arabic form and combobox names, and has a focused desktop mode for faster diagnosis.
- Approval now requires the reviewed journal version at IPC and inside its write transaction. The focused accounting and IPC rerun passed 38 tests and verified that a draft changed after review cannot be approved at the stale version.
- The focused production Electron accessibility run exited 0. It verified keyboard focus, accessibility landmarks, the small window with 125% content zoom, a mixed-language account name, and a large exact Arabic-draft posting and reversal. The release regression additionally exercises independent approval in the same workflow.

## R9 preflight evidence

The registry reported zero production findings and 37 full-tree dependency findings, including one high package finding for transitive build-time tar 7.5.24 and 36 moderate package findings. An isolated source copy began with neither dependencies nor build output. Pinned npm 11.21.3 generated a candidate lockfile with tar 8.1.8 and patched minimatch resolution, and `npm ci` exited 0 with 983 packages added. Build, release and advisory verification are next. Windows Sandbox is absent and Hyper-V enumeration is denied by the host authorization policy, including outside the Codex sandbox.

- Candidate lint and full regression passed 90 tests. Registry results on the patched lockfile showed zero production, high or critical findings. The full tree still reports 34 moderate package findings tracing to one direct development glob advisory. The verified manifest and lockfile are now in the main working tree.
- Release packaging, clean-source production and development smoke, and final coverage are running. Actual installed-system lifecycle remains unavailable on this host.
- The clean source production smoke exited 0 and verified Arabic independent approval, posting and reversal, plus the concurrent duplicate and both post-versus-lock IPC orderings. Coverage exited 0 with 90 tests and recorded 63.50% statements, 48.38% branches, 57.58% functions and 66.66% lines. The host dependency tree now also resolves tar 8.1.8.
- The final Vite development and unpacked Windows production smoke suites exited 0. The Windows x64 package and NSIS installer built successfully. The NSIS archive passed 7-Zip integrity testing. The extracted executable, ASAR, native x64 SQLite binding and seven SQL migrations matched the release build by SHA-256. The installer is unsigned and its digest is recorded in the R9 report.

## R10 checkpoint

- Reassessed all 68 original requirement IDs against the final fixtures and source. The original verified count was 44 at 67.98 weighted points. The final count is 61 at 90.75 weighted points. Missing standalone source prompts were addressed with explicitly labelled reconstructed specifications.
- Development, source production and unpacked Windows verification ran against isolated profiles. Both representative opt-in fixture benchmarks passed separately. The final regression and coverage suites each passed 90 tests.
- Final acceptance is rejected because the newly built installer still needs lifecycle verification in an isolated Windows environment. The high build dependency exposure was resolved. The remaining moderate development advisory and other incomplete matrix rows retain their own dispositions.
- Resume at installation, upgrade, uninstall, retention and reinstallation verification in a disposable Windows environment. The assembler and archive checks are complete. [Final acceptance](PHASE_2_FINAL_ACCEPTANCE.md) · [Remediation report](PHASE_2_REMEDIATION_REPORT.md)
