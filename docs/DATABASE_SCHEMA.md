# Database Schema

The initial migration creates the company, users, roles, permissions, chart of accounts metadata, fiscal periods, journal entries and lines, customers, suppliers, cash/banks, settings, audit logs, and migration history.

All connections enforce:
- `foreign_keys = ON`
- `journal_mode = WAL`
- `busy_timeout = 5000`
- `synchronous = NORMAL`

Monetary values are SQLite integer minor units. Foundation seed data is applied transactionally and is idempotent.
