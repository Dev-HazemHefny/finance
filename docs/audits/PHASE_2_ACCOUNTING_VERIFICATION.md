# Phase 2 accounting verification

Audit date 11 December 2026. All amounts were checked against isolated SQLite files using independently derived minor-unit expectations. The ledger assertions read persisted lines from posted entries and aggregate with BigInt. [Regression tests](../../tests/accounting/accounting-engine.test.ts)

| Result (EGP) | A · Basic cycle | B · Rent reversal |
|---|---:|---:|
| Cash and total assets | 108,000 | 110,000 |
| Liabilities | 1,000 | 1,000 |
| Capital | 100,000 | 100,000 |
| Service revenue | 10,000 | 10,000 |
| Expenses | 3,000 | 1,000 |
| Net profit | 7,000 | 9,000 |
| Total equity | 107,000 | 109,000 |
| Debit balances / credit balances | 111,000 / 111,000 | 111,000 / 111,000 |
| Debit movements / credit movements | 113,000 / 113,000 | 115,000 / 115,000 |

Scenario A verifies 108,000 = 1,000 + 107,000. Scenario B verifies the original header and lines are unchanged, both transactions remain posted, and the later reversal changes cash without changing the earlier ledger snapshot.

| Scenario | Recorded assertion |
|---|---|
| C · Draft isolation | Balanced and unbalanced drafts leave posted cash and movements untouched. |
| D · Compound journal | A three-line 15,000 EGP equipment purchase debits equipment, credits cash 5,000 EGP and credits eligible non-control liabilities 10,000 EGP. |
| E · Contra-account | Accumulated depreciation classifies as an asset with a credit normal balance and reduces equipment carrying value from 15,000 to 13,500 EGP. |
| F · Historical period | A January effective date assigns January despite a December document date. A February 29 reversal leaves the February 28 balance unchanged. Fiscal year generation clips the first and final months. |
| G · Period lifecycle | The locked January draft cannot post. A reversal into closed February is rejected. Integrity remains clean after valid periods close. |
| H · Rollback | Test-only failures at sequence write, before and after status write, posting audit write, reversal audit write and late idempotency write leave all five affected tables equivalent to their prior snapshots. A retry succeeds after removal of the fault. |
| I · Exact aggregate | 120 postings of 999,999,999,999,999 minor units per side produce 119,999,999,999,999,880 exactly per side. The independent query reads SQLite integers as BigInt. |
| J · Segregation | A reversal starts as a draft when approval is required. Its creator and an Auditor cannot approve. Another authorized user approves, the approver cannot post under segregation, and an authorized separate poster posts exact opposite lines even after historical account deactivation. |

## Precision and date boundaries

- The accounting engine stores EGP at two decimal places. Per-side line maximum is 1,000,000,000,000,000 minor units. Each journal total is capped at 9,007,199,254,740,991 minor units. Exact service arithmetic uses BigInt, converting to a safe Number only at the supported journal boundary.
- Journal IPC and desktop state carry safe integer minor-unit numbers. The separate Money serializer emits decimal integer strings. Whole-ledger analyses must accumulate BigInt or use another checked exact representation because integer SQL SUM can overflow its signed 64-bit range. The integrity scan does per-entry exact accumulation in JavaScript.
- The journal editor formats whole and fractional minor units with BigInt. It discards wholly blank UI rows before submitting. Partially entered rows still undergo validation.
- The separate shared Money.format presentation helper can lose a cent near the safe-integer boundary. Journal display and persisted values use exact minor units; see P2-25.
- Numeric entry accepts plain English or Arabic-Indic decimal amounts using a dot, comma or Arabic decimal separator. Grouped numeric input is outside the supported editor format.
- Document date, accounting effective date, and system posting timestamp remain distinct. The effective date drives assignment and eligibility. Monthly close gates future activity on the period and leaves revenue and expense history intact.
- Rollback testing observed failures up to the last write before commit. A power loss, process termination during commit, and disk-full handling were unverified.
- Manual workflow types were limited to General and Adjustment, the two types exposed by the existing desktop editor. AR/AP controls retain historical references when reversed. Their new ordinary postings require a later subsidiary workflow.
- New idempotency rows preserve the reversal date and reason for conflict detection. Migrated rows lack those request parameters and retain operation/entity replay behavior.
- A reversal is itself reversible once under the existing one-reversal-per-original policy, with the same date, permission and approval gates. No separately approved original specification for that policy was found. Unposted pending reversals may be deleted by an authorized draft-deletion actor.
## Final remediation verification

The clean full regression and coverage runs executed scenarios A–J and the R1–R3 independent reconciliations. The updated approval case first changes a draft after review, checks that the stale version is rejected, asserts the draft remains equal to the revised snapshot, and approves the reviewed version with a separate authorized actor. Production, development and packaged Electron exercised the Arabic approval, posting and reversal flow with a large exact EGP amount. Concurrent calls verified a single duplicate posting effect and both lock orderings, with persisted debit and credit totals of 250 minor units on each side. [Accounting regressions](../../tests/accounting/accounting-engine.test.ts) · [Desktop smoke](../../tests/runtime/electron-smoke.cjs)
