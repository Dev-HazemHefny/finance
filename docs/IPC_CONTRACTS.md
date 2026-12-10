# IPC Contracts

The implemented renderer API is the `FOUNDATION_CHANNELS` list in `src/shared/contracts/channels.ts`. It covers first-run status and setup, login, logout, current session, password change, user creation and listing, role/permission lookups, application preferences, protected settings and database health. Additional contract types describe planned channels.

For every registered channel, Main validates the owning WebContents and its top-level application's URL, checks the session and permission when required, validates the payload with Zod, and returns the standard envelope with either data or an error code. Expected errors are categorized. Unexpected errors are logged in Main and return a generic message. Identity responses contain public fields and never include a credential or session token.
