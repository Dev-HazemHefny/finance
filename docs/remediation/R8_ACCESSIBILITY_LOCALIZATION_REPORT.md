# R8 accessibility and localization

Accepted. Production Electron passed the focused Arabic accessibility and accounting workflow. The full Jest regression passed 90 tests across 11 suites, with two opt-in skips. Typecheck, production build and lint passed. The earlier production sweep passed the existing English and Arabic accounting, restart and session scenarios. Later focused verification corrected the desktop fixture's localized field and combobox locators.

The screen inventory covers first-run setup, login and session lock, navigation and dashboard, chart and account lookup, fiscal years and periods, journal list and editor, journal detail and audit timeline, integrity and accounting settings, and preferences. User and role operations currently have protected IPC contracts. The renderer has no user or role management screens.

Arabic presentation uses right-to-left layout, Gregorian date formatting, Arabic decimal digits and separators, localized session, permission and accounting feedback, and localized audit and integrity labels. Mixed user-entered descriptions remain unchanged, and isolated account codes and journal numbers retain their stored order. Input accepts ordinary decimal forms and correctly grouped Arabic numbers. Amount formatting uses the exact stored minor-unit decimal, including at the safe-integer boundary.

The workspace has a keyboard skip control, named navigation, visible focus, reduced-motion support, scoped table headers and keyboard-focusable accounting table regions. Journal editor entry and detail views receive focus when opened. Escape closes the focused journal detail panel. Navigation and sign-out ask before discarding unsaved editor changes. Posting and draft deletion retain explicit confirmation. Session locking preserves the current editor in memory for reauthentication of the same user.

The runtime exercise checks the Chromium accessibility tree and keyboard focus, Arabic and English navigation, light and dark themes, a 900 × 640 desktop window, 125% application content zoom, a mixed-language long account name, large exact amounts, Arabic and Western numeric entry, and Arabic posting and reversal. Windows OS-level display scaling and manual assistive-technology use require separate verification. [Desktop smoke](../../tests/runtime/electron-smoke.cjs)

During the stale-request review, journal approval was changed to require the reviewed draft version. The Main transaction rejects an outdated version after a draft edit. The focused database and IPC regressions passed. [IPC contract](../IPC_CONTRACTS.md)
