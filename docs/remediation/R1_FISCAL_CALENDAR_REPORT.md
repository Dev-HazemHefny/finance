# R1 Fiscal calendar remediation

## Baseline

The working tree was clean on branch `phase-2-core-accounting-engine` at commit `d48ff7ab81772ded20b21e23d9883dd1833959d6`. The latest migration was `0004__posting_invariants.sql`. The fresh baseline matched the recorded 32 passing tests across six suites, with one existing skip. The prior Phase 2 audit recorded 44 of 68 verified requirements and a weighted score of 67.98%.

## Calendar rules

- Fiscal years support arbitrary valid, inclusive calendar boundaries. Year edits preserve the existing policy that any referenced journal freezes the year’s boundaries. A name-only edit is available for an open year with journal history. Existing periods must remain inside their year.
- Periods support single-day and irregular date ranges. Their inclusive boundaries must lie within an open fiscal year. Adjacent periods are valid and overlaps are rejected. Periods display in ascending start-date order with end date and ID as tie-breakers. The stored sequence reflects insertion order and existing rows retain their sequence.
- Period names are unique within a fiscal year for new and renamed periods after trimming, Unicode NFC normalization and lowercase conversion. Existing names remain as stored until edited. Fiscal year names retain the existing database uniqueness rule.
- Open periods allow boundary edits while all draft or approved journal dates remain inside the period. Posted and legacy reversed journal history freezes the period’s boundaries. An open period can be renamed while retaining its ID and all journal references. Locked or closed periods require a lifecycle transition before ordinary editing.
- Deletion requires the `periods.delete` permission, an open fiscal year and period, and freedom from journal references and protected lock, close or reopen history. Every eligible deletion retains its audit trail. Financial records remain untouched.
- Monthly generation requires an empty, open fiscal year and clips the first and last months. Coverage reports covered days, gaps and total days in UTC calendar arithmetic. Locked and closed periods count toward coverage. The posting and reversal engines resolve the accounting effective date against one configured period and apply the existing open-year and open-period gates.
- Migration `0005__fiscal_calendar_protections.sql` validates year and period dates on direct SQLite writes, freezes posted period boundaries and indexes journal references. The migration preserves existing data and prior migrations. Existing impossible dates are reported when calendar coverage validates the affected year. Legacy data repair remains a separate concern.

## Permissions and auditing

Fiscal year read, create and edit reuse `fiscal_years.view`, `fiscal_years.create` and `fiscal_years.update`. Period read, creation and generation, and editing reuse `periods.view`, `periods.create` and `periods.update`. Coverage requires both view permissions. Existing lock, unlock, close and reopen permissions remain in force. The seed grants the new delete permission to Administrator and Financial Manager on first introduction and preserves existing assignments and subsequent revocations.

The Main Process resolves the actor from the verified session. Successful calendar mutations persist the actor, action, entity, time, result and applicable before and after values in the same immediate SQLite transaction. Lifecycle audit events include the required reason. A failed audit insert rolls back the mutation.

## IPC operations

The preload allowlist and Main Process runtime validation cover the existing `fiscal-years:list`, `fiscal-years:get`, `fiscal-years:create`, `fiscal-years:update`, `fiscal-periods:list` and `fiscal-periods:generate` operations. R1 adds `fiscal-periods:create`, `fiscal-periods:update`, `fiscal-periods:delete` and `fiscal-periods:coverage`. Existing lifecycle channels remain available. Typed DTOs use strings, numbers, booleans and plain objects. The trusted-frame check and standardized IPC envelopes apply to the calendar operations.

## Files

| Area | Files |
| --- | --- |
| Calendar domain and application | `src/main/core/accounting/calendarDates.ts`, `src/main/core/accounting/fiscalCalendarService.ts`, `src/main/core/accounting/accountingService.ts` |
| SQLite and authorization | `migrations/0005__fiscal_calendar_protections.sql`, `src/main/bootstrap/seed.ts` |
| Contracts and routing | `src/shared/contracts/channels.ts`, `src/shared/contracts/index.ts`, `src/shared/contracts/schemas.ts`, `src/shared/contracts/types.ts`, `src/shared/types/domain.ts`, `src/main/ipc/ipcManager.ts` |
| Desktop renderer | `src/renderer/app/App.tsx`, `src/renderer/features/accounting/AccountingPages.tsx`, `src/renderer/features/accounting/FiscalPeriodsPage.tsx` |
| Automated verification | `tests/unit/calendar-dates.test.ts`, `tests/accounting/accounting-engine.test.ts`, `tests/integration/database.test.ts`, `tests/integration/ipc.test.ts`, `tests/runtime/electron-smoke.cjs` |
| Traceability | `docs/audits/PHASE_2_REQUIREMENTS_MATRIX.md`, `docs/audits/PHASE_2_DEFECT_REGISTER.md`, `docs/remediation/PHASE_2_REMEDIATION_PLAN.md`, `docs/remediation/R1_FISCAL_CALENDAR_REPORT.md` |

## Commands and results

| Command | Exit code | Result |
| --- | ---: | --- |
| `npm.cmd test -- --runInBand` before implementation | 0 | 32 passed, 1 skipped, six suites |
| `npm.cmd run typecheck` | 0 | Renderer and Main Process TypeScript checks passed |
| `npm.cmd run lint` | 0 | ESLint passed |
| `npm.cmd run build` | 0 | Electron Main Process, preload and production renderer built |
| `npm.cmd test -- --runInBand` | 0 | 53 passed, 1 skipped, seven suites |
| `npm.cmd run test:smoke` | 0 | Production Electron via Playwright and an isolated SQLite profile, including restart |

The initial `npm test -- --runInBand` returned exit 1 because PowerShell blocked `npm.ps1`. The verification commands used `npm.cmd`. The existing opt-in performance benchmark accounts for the single skipped test. The sandboxed build exited 1 when esbuild was denied parent directory access. The build passed with approved access. The sandboxed smoke launch stalled and was interrupted, returning exit 1. The desktop retry used a new isolated profile.

## Mandatory 2026 accounting scenario

An isolated SQLite integration test created P1 (January 1–15), P2 (January 16–February 28), P3 (March 1–June 30) and P4 (July 1–December 31). The calendar covered 365 of 365 days. January 15 posted to P1 and January 16 posted to P2. Independent queries over posted lines verified EGP 110,000 in Cash, EGP 110,000 in debit movements and EGP 110,000 in credit movements. The test rejected an overlap, a P1 boundary change, a posting into locked P2 and deletion of P1. The posted rows and amounts matched their original snapshots afterward.

## Desktop workflow

Electron 44.12.2 ran the production build with a temporary user-data profile. The smoke test authenticated, created and edited the 2026 year, and created adjacent periods. It observed incomplete coverage and its gaps, edited an unused period to reach complete coverage, rejected an overlapping range through the form, confirmed deletion of the unused period and restored complete coverage with a new period.

The journal screen posted the two boundary transactions and displayed the P1 and P2 assignments. The calendar showed why deletion of the referenced P1 was unavailable and made its start date read-only. Authenticated preload IPC requests independently verified rejection of direct P1 deletion and boundary edits. The test locked P2 with a reason and observed posting rejection for an existing draft through the journal screen.

The smoke test switched between English LTR and Arabic RTL, verified translated headings, period status and overlap errors, and exercised the light and dark themes. After restarting Electron and signing in again, the calendar retained complete coverage and P2’s lock, and the journal screen retained both custom-period assignments. The smoke test reopened the temporary database read-only to verify the posted monetary totals, SQLite integrity and foreign keys. The earlier monthly workflow and reversal smoke checks also passed.

## Acceptance criteria

| Criterion | Result |
| --- | --- |
| Eligible fiscal year editing | PASSED |
| Individual custom period creation | PASSED |
| Eligible period editing | PASSED |
| Eligible period deletion | PASSED |
| Invalid calendar dates rejected | PASSED |
| Period overlaps rejected | PASSED |
| Fiscal year boundary rules enforced | PASSED |
| Fiscal year coverage correct | PASSED |
| Monthly generation functional | PASSED |
| Posted history protected | PASSED |
| Posting resolves custom periods | PASSED |
| Authorization enforced | PASSED |
| Audit events persisted atomically | PASSED |
| Baseline regression tests passed | PASSED |
| New automated tests passed | PASSED |
| Actual desktop workflows verified | PASSED |

R1 is accepted. Requirements AC-08 and UX-02 passed, and calendar defects P2-14 and P2-20 are closed as recorded in the requirements matrix and defect register. The existing closed-year posting policy and period lifecycle also passed the R1 regression checks.

The desktop smoke test uses the production build in the local Electron runtime. The packaged Windows installer and Phase 2 acceptance are tracked separately. The next workstream is R2 Chart of Accounts and Account Selection.
