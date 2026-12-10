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

## Phase 2 and later

1. Chart of accounts and fiscal periods.
2. Journal entry life cycle, posting and ledgers.
3. Customers, suppliers and opening balances.
4. Cash/bank operations and financial reports.
5. Closing, backup/restore and exports.

Phase 2 begins only after this foundation review. Accounting screens, posting use cases, and export libraries are deferred until their respective phases.
