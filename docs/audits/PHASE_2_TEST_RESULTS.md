# Phase 2 test and performance results

Audit date 11 December 2026. Test host Windows 10 x64 build 19045, Intel Core i7-4600U with four logical processors, approximately 7.9 GiB of RAM. Host Node 24.12.0 and baseline shell npm 11.6.2. Desktop runtime Electron 44.12.2, embedded Node 24.23.0 and ABI 149. Native SQLite 3.54.1 via better-sqlite3 13.2.0. All data fixtures were isolated.

| Command or workflow | Result |
|---|---|
| `npm.cmd test -- --runInBand` before edits | 6 suites, 24 tests passed on the audited commit. |
| `npm.cmd run build` | Strict TypeScript, Main, Preload and Renderer built successfully with esbuild parent-directory access. |
| `npm.cmd run typecheck`, `npm.cmd run lint` and `git diff --check HEAD` | Passed. |
| `npm.cmd test -- --runInBand` after stabilization | 6 suites, 32 tests passed. Opt-in workload skipped by the normal suite. A subsequent targeted run verified same-year numbering collisions across two fiscal years, duplicate source references and posting rejection when a fiscal year is closed. |
| `npm.cmd run test:coverage -- --runInBand` | 6 suites, 32 tests passed. The initial coverage glob omitted Main. After correcting it, `node node_modules/jest/bin/jest.js --coverage --runInBand` with the scratch release path ignored reported 51.40% lines and 36.04% branches overall, and 65.98% lines and 49.22% branches for AccountingService. |
| `npm.cmd run test:smoke -- production` | Passed on the final build. Three desktop launches used one temporary profile; the final launch read the original and reversal as persisted posted entries. |
| `npm.cmd run test:smoke -- development` | Passed on the final build. The initial development run exposed a controlled-input warning in the settings screen. A subsequent retry reported a stale Vite command lock. The final run used the corrected field and a separate loopback smoke port. |
| Electron Builder unpacked x64 and NSIS | The final Windows x64 unpacked build and packaged smoke passed. The four migrations and five application bundles were byte-identical to their source build files. The unsigned NSIS installer and block map built successfully from that unpacked application. The vendor 7-Zip archive test returned exit code 0 and verified all ten installer members. |
| Fresh pinned lockfile install | `npx.cmd --yes --package=npm@11.21.3 npm ci --no-audit` installed 988 packages in an isolated empty directory. A new native database returned SQLite 3.54.1. |
| `npm.cmd audit --omit=dev` | Current live registry returned 0 production vulnerabilities. |
| `npm.cmd audit` | Current live registry reported 36 moderate and one high development-tree findings. |

The tested NSIS artifact is `release/audit-final/Financial Accounting System-Setup-1.0.0-x64.exe` (134,459,753 bytes). Its SHA-256 is `8dc15bd45a06d802dfad376ce69c62e66f70b001723855be5e6de5ca95f96986`.

## Desktop evidence and scope

The extended Playwright script sets up an Administrator, initializes the account template, creates an Accountant, creates a fiscal year and monthly periods, saves an unbalanced draft, rejects posting, saves the balanced draft at 100.50 EGP, posts it and confirms it has no edit action. It views original details, creates a reversal into a later period, verifies the original balance, locks February and rejects a posting into that period. It invokes integrity, signs in as the Accountant and observes denial of a protected mutation. It relaunches, logs back in and confirms both ledger records, their audit events and the locked period persist. Development, source-production and packaged Windows all passed. Foundation smoke checks Arabic RTL and English LTR, dark preference persistence, session behavior, receiver validation and the isolated bridge. Approval-required posting is covered by the SQLite tests, independently of the desktop approval-disabled scenario. [Smoke script](../../tests/runtime/electron-smoke.cjs)

The real installer UI, installation, upgrade, uninstall, signing and full keyboard/small-window compatibility were outside the executed proofs. Playwright's launch path emitted Node DEP0190 on this host; the smoke launcher supplied its own fixed test process arguments. Jest assertions cover unauthorized and stale actions through the Main paths and benchmark failures at controlled SQL transaction points. Real commit interruption/power loss was unverified.

## Representative performance

Run `$env:ACCOUNTING_AUDIT_BENCHMARK = '1'; npm.cmd test -- --runInBand tests/accounting/accounting-engine.test.ts -t representative`. The fixture had exactly 1,000 accounts, 10,000 posted journal entries and 100,000 journal lines before the reversal. All journals were created and posted through the real service and independently totalled 502,500,000 minor units per side. Packaging and other verification activity overlapped parts of this host run. These timings are a single observed workstation run.

| Operation | Observed milliseconds |
|---|---:|
| Generate and post test data, including fixture account insertion | 378,383 |
| Account tree | 2.11 |
| Journal first page | 2.76 |
| Journal phrase search | 214.78 |
| Posted status plus date filter | 4.39 |
| Journal page 200 | 2.79 |
| Post | 9.81 |
| Reverse | 109.59 |
| Integrity scan | 10,726.83 |

Queries are medians of five runs, posting is the median of 10,000, and the reversal was timed once. Node/Jest RSS was 495 MiB. This figure is the benchmark process working set. The benchmark passed with exit code 0. Jest reported a delayed shutdown during the loaded host run. Actual Electron startup time and memory under this dataset were unmeasured. The filtered page uses `idx_journal_entries_status_list_dates`; the contains search scans the ledger. The integrity scanner reads journal lines with a reused statement per entry and still blocks its synchronous caller for an observed median of 10.7 seconds. IPC serialization and React rendering in the representative workload were unmeasured.
## Final remediation execution

The following results use the migration 0007 code, final authorization changes, and the patched dependency lockfile, except where the earlier isolated performance samples are explicitly identified. All Electron runs used disposable profiles.

| Verification | Final observed result |
| --- | --- |
| Pinned npm 11.21.3 clean install | Exit 0 in a source copy created without dependencies or build output. 983 packages installed. |
| TypeScript, lint and production build | Exit 0. Typecheck, Main, Preload, worker and renderer bundles completed through the standard build. |
| Jest full regression | Exit 0. 90 passed across 11 suites. Two opt-in tests ran separately. |
| Jest coverage | Exit 0. 90 passed. Statements 63.50%, branches 48.38%, functions 57.58%, lines 66.66%. |
| Two opt-in performance cases | Both exited 0. The persisted and service-seeded fixtures each exercised 1,000 accounts, 10,000 journals and 100,000 lines. A separate production Electron measurement passed all 16 scan-overlap probes. [Performance report](../remediation/PHASE_2_PERFORMANCE_REPORT.md) |
| Development and clean production Electron | Both exited 0. The tested accounting flow includes independent Arabic approval, posting and reversal, session reauthentication, and simultaneous duplicate and post-versus-lock requests. |
| Unpacked x64 Windows Electron | Exit 0 with the complete workflow. Native SQLite, worker scans and seven resource migrations loaded successfully. |
| NSIS package and archive | Build and 7-Zip integrity test exited 0. The artifact reports product version 1.0.0 and is unsigned. [Release report](../remediation/R9_SECURITY_RELEASE_REPORT.md) |
| npm advisory checks | Production exited 0 with zero findings. Full tree exited 1 with 34 moderate findings from one direct development glob advisory and zero high or critical findings. |
| Installed Windows lifecycle | Not verified. Windows Sandbox was unavailable and Hyper-V access was denied. |
