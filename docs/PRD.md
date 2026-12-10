# Product Requirements Document

## Product
An offline-first Windows desktop financial accounting system for a single company, built with Electron, React, TypeScript, and SQLite.

## Phase 1 scope
- Secure Electron foundation with context isolation, sandboxing, restricted IPC, and CSP.
- SQLite database with migrations, WAL, foreign keys, and foundation seed data.
- RTL/LTR React shell with light/dark modes and Redux state.
- First-run administrator setup and scrypt password authentication.
- Role and permission foundation.
- Typed IPC contracts and standardized response envelopes.

## Later accounting scope
Chart of accounts, journal posting, ledgers, subsidiary ledgers, reports, period closing, backup/restore, and future ERP modules are governed by the implementation roadmap.
