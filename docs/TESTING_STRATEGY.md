# Testing Strategy

- Jest and Babel for unit, integration, and accounting regression tests.
- Real temporary SQLite databases for migrations and posting transactions.
- Money edge cases and overflow tests.
- Journal balance, reversal, period, and reconciliation tests.
- IPC sender and permission tests.
- Tests will execute against production database code rather than mock accounting implementations.
