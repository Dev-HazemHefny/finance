# Phase 2 remediation report

Execution resumed at R5 after the accepted R4 architecture checkpoint. The R1–R4 implementation and reports were retained. Recovery used the original R3–R10 master remediation attachment, the live working tree, the execution checkpoint, and recorded test and migration evidence.

The starting commit was `d48ff7ab81772ded20b21e23d9883dd1833959d6` on `phase-2-core-accounting-engine`. The final working tree is on the same commit and branch with uncommitted remediation implementation, evidence, lockfile and migration changes. The clean release inputs were compared against the working tree. Formal acceptance is **REJECTED** and Phase 3 readiness is **NO**. The remaining work is installed-system lifecycle verification and disposition of the residual release and audit gaps.

| Workstream | Implementation | Automated evidence | Runtime evidence | Acceptance |
| --- | --- | --- | --- | --- |
| R1 Fiscal calendar | Fiscal year and custom periods preserved | SQLite and calendar regressions passed | Calendar, coverage and restart passed | Accepted. [R1 report](R1_FISCAL_CALENDAR_REPORT.md) |
| R2 Chart of Accounts | Chart lifecycle and reusable lookup preserved | Lifecycle and benchmark passed | Bilingual paged lookup passed | Accepted. [R2 report](R2_CHART_OF_ACCOUNTS_REPORT.md) |
| R3 Journals and audit | Search, filters, stable line IDs, reversal links and snapshots preserved | Query and accounting regressions passed | Journal and audit workflows passed | Accepted. [R3 report](R3_JOURNAL_ENTRIES_REPORT.md) |
| R4 Architecture | Application, policy, audit and repository boundaries preserved | Dependency and policy tests passed | Standard desktop entry points passed | Accepted. [R4 report](R4_ARCHITECTURE_REFACTOR_REPORT.md) |
| R5 Authorization | Owner-bound idle expiry, revocation and reauthentication | Channel-by-role and clock tests passed | Role navigation, revocation and draft recovery passed | Accepted. [R5 report](R5_AUTHORIZATION_SECURITY_REPORT.md) |
| R6 Database integrity | Migration 0007, history retention and atomic role-assignment audit | Upgrade, rollback, recovery and exact history tests passed | Fresh and reopened SQLite workflows passed | Accepted. [R6 report](R6_DATABASE_INTEGRITY_REPORT.md) |
| R7 Integrity and performance | Consistent read-only worker, structured findings and cancellation | Corruption fixtures and representative benchmarks passed | Desktop responsiveness and packaged worker passed | Accepted. [R7 report](R7_INTEGRITY_PERFORMANCE_REPORT.md) |
| R8 Accessibility | Localized presentation, keyboard support and version-aware approval | Renderer, exact money and stale approval tests passed | Small-window and bilingual financial workflows passed | Accepted within the verified scope. [R8 report](R8_ACCESSIBILITY_LOCALIZATION_REPORT.md) |
| R9 Release | Clean install, transitive updates, Windows package and installer artifact | Full and production advisories recorded, archive checked | Unpacked Windows passed. Installed lifecycle unavailable. | Feasible checks complete. [R9 report](R9_SECURITY_RELEASE_REPORT.md) |
| R10 Acceptance | Traceability reconstruction and separate evidence reassessment | Full and coverage suites passed | Development, production and unpacked Windows passed | Rejected. [Final acceptance](PHASE_2_FINAL_ACCEPTANCE.md) |

## Before and after

| Metric | Original baseline | Final evidence |
| --- | --- | --- |
| Weighted audit score | 67.98% | 90.75% |
| Verified requirements | 44 of 68 | 61 of 68 |
| Outstanding original requirements | 24 | 7 |
| Original open application defects | 10 | 1 original register item has a residual development advisory. The high tar finding in that item was resolved. |
| Automated tests and suites | 63 tests across 8 suites before R3 | 90 tests across 11 suites, plus two opt-in runs |
| Latest migration | 0006 | 0007 |
| SQLite account lookup p95 | 43.83 ms | 30.16 ms on the final instrumented 1,076-account run |
| Electron account lookup p95 | 278.55 ms | 322.29 ms on the final packaged 1,038-account run |
| Integrity scan | About 10.7 s median | 634.80 ms median production worker scan, with 5.90 ms p95 concurrent IPC |
| Production security findings | 0 at R9 preflight | 0 |
| Development security findings | 36 moderate package findings and 1 high at R9 preflight | 34 moderate package findings from one direct advisory, with 0 high or critical |
| Phase 2 acceptance | Rejected | Rejected |
| Phase 3 readiness | No | No |

The lookup samples are observations from the recorded runs. Their instrumentation, fixture sizes and background load vary. [Test evidence](../audits/PHASE_2_TEST_RESULTS.md) · [Performance evidence](PHASE_2_PERFORMANCE_REPORT.md)

## Required final answers

| Question | Answer and evidence |
| --- | --- |
| 1. All mandatory Phase 2 requirements implemented? | **NOT VERIFIED**. The mandatory release lifecycle lacks installed-system evidence. [R9](R9_SECURITY_RELEASE_REPORT.md) |
| 2. All mandatory accounting rules verified? | **YES**. Scenarios A–J and R1–R3 reconciliations passed in the supported Phase 2 scope. [Accounting verification](../audits/PHASE_2_ACCOUNTING_VERIFICATION.md) |
| 3. Financial arithmetic exact? | **YES**. Rows and independent aggregate expectations use exact minor units. [Accounting verification](../audits/PHASE_2_ACCOUNTING_VERIFICATION.md) |
| 4. Posting and reversal atomic? | **YES**. Injected transaction failures preserved financial, numbering, replay and audit state. [Accounting verification](../audits/PHASE_2_ACCOUNTING_VERIFICATION.md) |
| 5. Posting idempotent? | **YES**. Sequential and simultaneous replay yielded one posting and one successful audit. [Test evidence](../audits/PHASE_2_TEST_RESULTS.md) |
| 6. Posted journals immutable? | **YES**. Direct SQL tests verified posted header and line protections through the application connection. [R6](R6_DATABASE_INTEGRITY_REPORT.md) |
| 7. Reversals historically correct? | **YES**. Exact opposite rows retain the original journal and its historical effect. [Accounting verification](../audits/PHASE_2_ACCOUNTING_VERIFICATION.md) |
| 8. Account classifications protected? | **YES**. Chart, hierarchy and historical classification safeguards passed. [R2](R2_CHART_OF_ACCOUNTS_REPORT.md) · [R6](R6_DATABASE_INTEGRITY_REPORT.md) |
| 9. Custom accounting periods functional? | **YES**. Creation, editing, coverage, posting assignment and restart passed. [R1](R1_FISCAL_CALENDAR_REPORT.md) |
| 10. Journal workflows complete? | **YES**. Supported journal workflows, including independent approval and exact reversal, passed desktop verification. [Test evidence](../audits/PHASE_2_TEST_RESULTS.md) |
| 11. Audit history complete within its verified scope? | **YES**. Current snapshots, append-only retention and atomicity passed. Legacy incomplete payloads retain their stored provenance. [R3](R3_JOURNAL_ENTRIES_REPORT.md) · [R6](R6_DATABASE_INTEGRITY_REPORT.md) |
| 12. Historical financial data protected? | **YES**. Upgrade snapshots, direct reference safeguards, deactivation and rollback passed. [R6](R6_DATABASE_INTEGRITY_REPORT.md) |
| 13. All applicable IPC permissions verified? | **YES**. The executable matrix covers the allowlist and ownership, role and denial conditions. [Authorization matrix](PHASE_2_AUTHORIZATION_MATRIX.md) |
| 14. Session expiry correctly enforced? | **YES**. Controlled-clock tests and actual desktop expiry and reauthentication passed. [R5](R5_AUTHORIZATION_SECURITY_REPORT.md) |
| 15. Integrity checks comprehensive? | **YES**. Independent fixtures cover the listed financial, calendar, hierarchy, actor, source and reversal finding categories. [R7](R7_INTEGRITY_PERFORMANCE_REPORT.md) |
| 16. Integrity scanning non-blocking? | **YES**. All 16 protected IPC probes completed during the representative worker scans within the target. [Performance evidence](PHASE_2_PERFORMANCE_REPORT.md) |
| 17. Architecture boundaries enforced? | **YES**. Dependency and policy tests verify the R4 boundaries, and packaged scans verify the worker boundary. [R4](R4_ARCHITECTURE_REFACTOR_REPORT.md) · [R7](R7_INTEGRITY_PERFORMANCE_REPORT.md) |
| 18. Accessibility and localization verified? | **YES** for the supported desktop workflows. Manual assistive technology and OS-level display scaling remain unverified. [R8](R8_ACCESSIBILITY_LOCALIZATION_REPORT.md) |
| 19. All applicable dependency risks resolved? | **NO**. No production, high or critical findings remain. One moderate direct development advisory remains open. [R9](R9_SECURITY_RELEASE_REPORT.md) |
| 20. Windows packaging verified? | **YES**. The unpacked executable and installer archive passed their runtime and static checks. [R9](R9_SECURITY_RELEASE_REPORT.md) |
| 21. Required installer lifecycle verified? | **NOT VERIFIED**. No disposable Windows installer environment was available. [R9](R9_SECURITY_RELEASE_REPORT.md) |
| 22. Unresolved critical or high-severity defects? | **NO** in the verified defect and advisory registers. [Defect register](../audits/PHASE_2_DEFECT_REGISTER.md) · [R9](R9_SECURITY_RELEASE_REPORT.md) |
| 23. Phase 2 formally accepted? | **NO**. The installed-system lifecycle gate remains open. [Final acceptance](PHASE_2_FINAL_ACCEPTANCE.md) |
| 24. Ready to begin Phase 3? | **NO**. Phase 2 is rejected under the original acceptance gate. [Final acceptance](PHASE_2_FINAL_ACCEPTANCE.md) |

The final automated coverage is 63.50% statements, 48.38% branches, 57.58% functions and 66.66% lines. This coverage measures executed Jest paths. Real desktop and packaged behavior has separate runtime evidence. [Test evidence](../audits/PHASE_2_TEST_RESULTS.md)

Migration 0007 is the latest schema change. Tests exercised fresh initialization and upgrades from Phase 1 and several Phase 2 migration points, exact monetary and reference preservation, invalid legacy rollback, independent writer termination and failed commit. All persistent test activity used disposable databases and profiles. [Database verification](R6_DATABASE_INTEGRITY_REPORT.md)

The execution checkpoint records the intermediate fixture and build failures and their resolution, including expiry tests under fake time, packed-runtime verification and localized desktop locators. [Execution checkpoint](PHASE_2_EXECUTION_PROGRESS.md)
