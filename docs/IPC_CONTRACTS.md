# IPC Contracts

The implemented renderer API is the `FOUNDATION_CHANNELS` list in `src/shared/contracts/channels.ts`. It includes authentication and foundation administration plus the Phase 2 account, fiscal-period, journal, audit, accounting-settings, and integrity channels.

For every registered channel, Main validates the owning WebContents and its top-level application's URL, checks the session and permission when required, validates the payload with Zod, and returns the standard envelope with either data or an error code. Expected errors are categorized. Unexpected errors are logged in Main and return a generic message. Identity responses contain public fields and never include a credential or session token.

Accounting mutations resolve actor identity, totals, posting status and approval metadata in Main. For drafts, Main resolves fiscal assignment from the accounting effective date and checks the renderer's selected year and period against that result. Journal amounts cross IPC as safe integer minor units.

## Phase 2 audit contract changes

`journal-entries:approve` requires `{ id, expectedVersion }`. Main checks the reviewed version in the same immediate transaction as approval. A stale approval cannot change the current draft.

`journal-entries:update-draft` requires `{ id, expectedVersion, entry }`. It rejects a version that differs from the current entry. Manual journal payloads use General or Adjustment. The system reversal request accepts the original ID, effective date, reason and an optional idempotency key. With required approval enabled it returns a new draft. Journal amounts are serialized as safe integer minor-unit numbers. Main supplies the authenticated actor.

## Chart of Accounts

| Channel | Request and result |
| --- | --- |
| `accounts:list` | Paged accounts with total count, child indicator and ancestor context. Filters include parent ID, type, activity, posting and control category. |
| `accounts:tree` | Same paged envelope. Omit the parent ID for roots, pass a branch ID for children, or search the chart for matching accounts with their ancestors. |
| `accounts:get` | Resolve one account by stable ID, including display context regardless of current lookup eligibility. |
| `accounts:lookup` | Paged search and filters with a required `manual-journal`, `parent-account` or `general` context. Parent context accepts an editing account ID to exclude invalid destinations. |
| `accounts:report-groups` | Read persisted bilingual group metadata for the chart editor. |
| `accounts:create`, `accounts:update`, `accounts:delete`, `accounts:deactivate`, `accounts:reactivate`, `accounts:template-init` | Existing mutation channels with dedicated grants. Main resolves the actor and commits each successful mutation with its audit event. |

Reads require `accounts.view`. Page size is capped at 100 and search at 128 characters. Sort fields are code, either name, account type or level. Code and ID break ties. Lookup ranks exact codes, code prefixes, then remaining matches. Arabic name search ignores diacritics and elongation, folds alef variants and treats alef maqsura as ya. Stored names and IDs retain their original form.

## Journal queries and entry-specific audit

| Channel | Permission | Request and result |
| --- | --- | --- |
| `journal-entries:list` | `journal_entries.view` | Paged summaries, total matches, date and timestamp bounds, fiscal assignment, status/type, account, actor IDs, reversal state and inclusive minor-unit totals. |
| `journal-entries:get` | `journal_entries.view` | Full entry and lines by ID, fiscal labels, actor display names and related reversal metadata. |
| `journal-entries:options` | `journal_entries.view` | Actor choices drawn from journal history and the approval and segregation settings used to display actions. |
| `journal-entries:audit` | `audit_logs.view` | Entry-specific audit page by stable journal ID. A deleted draft's ID can still be used. |

Search matches substrings in headers, line descriptions and account codes or names across all records that satisfy the filters. Basic Latin search is case-insensitive through SQLite. Non-ASCII search lowercases Unicode text, and Arabic search ignores diacritics and tatweel, folds alef variants and treats alef maqsura as ya. Percent and underscore are literal. Original text is retained. Correlated line matches leave the number of summaries and their totals unchanged.

Page size is capped at 100 and search at 200 characters. Approved, posted and creator filters accept historical user IDs. Entry, effective and creation date bounds are inclusive. Posting bounds accept UTC date-only input or ISO timestamps at millisecond precision with a zone offset. The renderer converts posting bounds from local time to UTC. Money bounds are inclusive safe integer minor units. Missing posting timestamps sort last, and creation time and ID break sort ties. Count and page data are read in one transaction. The page number is clamped after deletions, and between requests offset pages can move as records are inserted or updated.

New journal audit events record version 1 snapshots of the persisted header and lines inside the successful mutation transaction. For an edit, a supplied line ID must belong to that draft and can appear only once. New line IDs come from Main. Legacy events keep their stored payloads. Main authorizes audit reads independently of journal viewing and scopes the timeline by entity type and ID.

## Session lifetime

Main associates first-run setup and login with the trusted top-level window. Its idle deadline is checked before payload validation on protected channels. Main resolves the actor and live permissions from SQLite. `auth:me` can refresh navigation permissions without extending the deadline. On expiry it returns `UNAUTHORIZED`. A successful `auth:change-password` clears the current session. The registered inventory and expected role outcomes are in the [Phase 2 authorization matrix](remediation/PHASE_2_AUTHORIZATION_MATRIX.md).
