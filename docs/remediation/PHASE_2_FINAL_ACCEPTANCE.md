# Phase 2 final acceptance

**REJECTED.** The installer lifecycle remains unverified. The available Windows host has no Windows Sandbox and denies Hyper-V enumeration. Phase 2 requires evidence from an isolated installation, upgrade, uninstall and reinstallation, or explicit owner approval of an eligible exception. The phase remains open under the original acceptance criteria. [R9 release report](R9_SECURITY_RELEASE_REPORT.md)

## Verified evidence

| Gate | Evidence |
| --- | --- |
| Accounting correctness and data integrity | Scenarios A–J and the fiscal, chart and journal reconciliation regressions passed. SQLite fixtures verified upgrade preservation, exact minor units, posted immutability, transaction rollback and append-only audit retention. [Accounting verification](../audits/PHASE_2_ACCOUNTING_VERIFICATION.md) |
| Authorization | All protected channels have operation-specific matrix fixtures. Live grants, owner-bound sessions, expiry, reauthentication and stale approval handling passed. [Authorization matrix](PHASE_2_AUTHORIZATION_MATRIX.md) |
| Integrity and responsiveness | Independent corruption fixtures, the read-only worker and 16 production desktop IPC probes passed. Concurrent IPC p95 was 5.90 ms on the 100,000-line fixture. [Performance report](PHASE_2_PERFORMANCE_REPORT.md) |
| Desktop workflows | Development, clean production and unpacked Windows runs passed first-run setup, the accounting workflows, restart, Arabic independent approval and reversal, accessibility checks, and simultaneous duplicate and post-versus-lock calls. [Test evidence](../audits/PHASE_2_TEST_RESULTS.md) |
| Reproducible verification | The pinned clean install, build, lint, full regression and coverage runs passed. The last full suite passed 90 tests across 11 suites. Both opt-in performance cases ran separately. [Test evidence](../audits/PHASE_2_TEST_RESULTS.md) |
| Dependency exposure | The production audit returned zero findings. The high build-time tar finding and minimatch findings were remediated. The full registry audit counts 34 moderate package findings from one development glob advisory. [R9 release report](R9_SECURITY_RELEASE_REPORT.md) |
| Release artifact | The x64 Windows directory and unsigned NSIS installer built successfully. The installer archive passed integrity verification, and the packaged executable initialized SQLite and passed the full runtime workflow. [R9 release report](R9_SECURITY_RELEASE_REPORT.md) |

## Remaining acceptance evidence

- Run the installer UI and full install, startup, upgrade, uninstall, retention and reinstall workflow in a disposable Windows environment. This is the primary release blocker.
- Retain the moderate development glob finding in the release risk record. The verified build and source tests use a brace-free checkout and reviewed package inputs. Final risk acceptance remains with the project owner. [R9 release report](R9_SECURITY_RELEASE_REPORT.md)
- The incomplete original matrix rows retain their original status for physical power-loss and soak testing, exhaustive malformed IPC bounds, complete architecture and React profiling evidence, and unavailable standalone source documents. [Requirements matrix](../audits/PHASE_2_REQUIREMENTS_MATRIX.md)

The original audit verified 44 of 68 requirements at 67.98 weighted points. The final reassessment verifies 61 of 68 requirements at 90.75 weighted points. The score measures recorded evidence independently of the release gate. [Requirements matrix](../audits/PHASE_2_REQUIREMENTS_MATRIX.md)
