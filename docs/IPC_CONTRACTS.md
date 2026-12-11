# IPC Contracts

The implemented renderer API is the `FOUNDATION_CHANNELS` list in `src/shared/contracts/channels.ts`. It includes authentication and foundation administration plus the Phase 2 account, fiscal-period, journal, audit, accounting-settings, and integrity channels.

For every registered channel, Main validates the owning WebContents and its top-level application's URL, checks the session and permission when required, validates the payload with Zod, and returns the standard envelope with either data or an error code. Expected errors are categorized. Unexpected errors are logged in Main and return a generic message. Identity responses contain public fields and never include a credential or session token.

Accounting IPC never accepts actor IDs, totals, posted status, approval metadata, or period assignments from the renderer. Amounts are stored as integer minor units and exact serialized money strings are used where cross-process decimal precision is required.

## Phase 2 audit contract changes

`journal-entries:update-draft` requires `{ id, expectedVersion, entry }`. It rejects a version that differs from the current entry. Manual journal payloads use General or Adjustment. The system reversal request accepts the original ID, effective date, reason and an optional idempotency key. With required approval enabled it returns a new draft. Journal amounts are serialized as safe integer minor-unit numbers. Main supplies the authenticated actor.
