# Implementation Roadmap

## Phase 0 reference material

The repository contains the PRD, application architecture, ERD, accounting rules, reporting rules, dependency map and IPC design. These were used as the comparison baseline for stabilization. The original Master Prompt was unavailable in the workspace and attached request.

## Phase 1 foundation

- Reproducible locked installation and separate Main, Preload and Renderer build steps.
- Actual Windows Electron startup in development, source production and unpacked production.
- Native SQLite in Electron, in-place migrations, transactional seed data and isolated restart checks.
- Main-owned administrator setup, credential verification, session and multi-role authorization.
- Protected HashRouter shell, Redux state, bilingual RTL/LTR preferences and light/dark themes.
- Windows x64 packaging using ASAR, an unpacked SQLite native binding, migration resources and NSIS.

See the [README](../README.md) for commands, the [testing strategy](TESTING_STRATEGY.md) for verification scope, and the [database schema review](DATABASE_SCHEMA.md) for accounting work that remains. Code signing and installer upgrade testing require a release environment.

## Phase 2

Completed: database hardening, exact Money, chart of accounts, fiscal years and periods, journal drafts and approval, atomic posting and numbering, idempotency, reversal, authorization, audit, integrity verification, and bilingual React screens.

## Later phases

1. General ledger, trial balance and subsidiary ledgers.
2. Customers, suppliers and opening balances.
3. Cash/bank operations and financial reports.
4. Fiscal year-end closing, backup/restore and exports.

Phase 2 does not implement report screens, opening balances, customer/supplier management, cash/bank workflows, year-end closing, tax, inventory, invoicing, or backup UI.

## Phase 2 acceptance gate on 11 December 2026

The independent audit classified Phase 2 as **REJECTED**. Entry into Phase 3 remains gated on the mandatory requirements and evidence listed in the [acceptance report](audits/PHASE_2_ACCEPTANCE_REPORT.md).
## Phase 2 acceptance status

The remediated accounting engine and desktop evidence are recorded in the final audit. Release acceptance is rejected because isolated installed-system lifecycle verification remains open. [Final Phase 2 decision](remediation/PHASE_2_FINAL_ACCEPTANCE.md)
