# Phase 2 security review

## Authorization matrix

The effective permissions were read from temporary databases seeded with the shipped defaults. The accounting tests compare the live grants with expected grants for all five default roles. Accountants can create, edit and deactivate accounts as well as work with draft journals. [Role seeding](../../src/main/bootstrap/seed.ts), [accounting tests](../../tests/accounting/accounting-engine.test.ts), [IPC tests](../../tests/integration/ipc.test.ts)

| Accounting operation | Administrator | Accountant | Financial Manager | Auditor | Read-Only User |
|---|---|---|---|---|---|
| Account, fiscal year, period and journal reads | Allow | Allow | Allow | Allow | Allow |
| Create/edit/deactivate accounts | Allow | Allow | Allow | Deny | Deny |
| Delete/reactivate accounts | Allow | Deny | Allow | Deny | Deny |
| Create/update fiscal year and generate periods | Allow | Deny | Allow | Deny | Deny |
| Lock/unlock/close/reopen periods | Allow | Deny | Allow | Deny | Deny |
| Create/edit/delete/duplicate drafts | Allow | Allow | Allow | Deny | Deny |
| Approve/return, post and reverse journals | Allow | Deny | Allow | Deny | Deny |
| Read integrity and audit | Allow | Deny | Allow | Allow | Deny |
| Manage accounting settings | Allow | Deny | Allow | Deny | Deny |

Grants are necessary for the operation. Period state, journal version, approval rules and segregation can restrict otherwise permitted operations. Runtime checks used an Administrator and Accountant. Tests also exercised Auditor rejection, Financial Manager approval, live grant changes, multiple roles and a disabled user. Each row's complete channel-by-role execution remains unverified.

## Process boundaries and audit history

- The window enables context isolation, sandboxing and web security and disables Node integration. The bridge exposes an explicit allowlist. The handler guard verifies the owning WebContents, top frame and app URL before validating input and authorization. CSP and navigation, popup, download and permission restrictions were inspected. [Bootstrap](../../src/main/bootstrap/app.ts), [preload](../../src/preload/preload.ts), [IPC](../../src/main/ipc/ipcManager.ts), [CSP](../../src/renderer/index.html)
- Main derives actor identity from the active session and reads current permissions. It clears the session on logout, window closure, renderer loss and restart. Time-based session expiry is absent. Account activation and deactivation use their own permissions. Seed reruns preserve removed grants and custom grants for existing permissions. [Session](../../src/main/ipc/session.ts), [service](../../src/main/core/accounting/accountingService.ts), [seed](../../src/main/bootstrap/seed.ts)
- Strict journal posting, draft and reversal payloads accept defined input fields. Known validation and permission errors use structured envelopes. Unexpected errors return generic renderer messages. Error and defensive validation coverage is representative. [Schemas](../../src/shared/contracts/schemas.ts), [IPC](../../src/main/ipc/ipcManager.ts)
- Posting, reversal and their successful audit events share transactions. Audit update/delete triggers and the application connection's recursive trigger setting preserve append-only behavior through supported connections. Operator access to the SQLite file remains governed by filesystem and OS controls. The audit log is local and lacks cryptographic tamper evidence. [Triggers](../../migrations/0003__accounting_engine_hardening.sql), [connection](../../src/main/core/database/connection.ts)
- General audit rows have actor, action, module, entity, timestamp and result. Period and reversal events store the reason. Draft audit metadata includes status and totals. Draft before/after snapshots do not preserve every journal line, and the renderer audit view is global. Missing attempts and historical data are treated as verification gaps.

## Dependency advisories

The 11 December 2026 live audit returned zero production vulnerabilities and 37 development-tree findings, of which one was high and 36 were moderate. The high finding is `tar@7.5.24` under Electron Builder and node-gyp, affecting build-time archive handling. Production accounting paths exclude this npm development dependency. Packaging still processes external build artifacts, so the development finding remains open. Moderate findings include glob/matching, coverage/test tooling and builder transitive paths. The locked Electron Builder and node-gyp ranges both require tar 7.x. The advisory set includes issues affecting tar through 8.0.1. Resolving that set requires reviewing a compatible builder/tooling change. No dependency changes were made. [Lockfile](../../package-lock.json), [GitHub advisory for node-tar](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m), [GitHub advisory for glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)

## Packaged Windows verification

The final Windows x64 executable reported Run-as-Node and Node-options environment fuses disabled, with embedded ASAR integrity validation and ASAR-only loading enabled. The packaged smoke also verified the actual window preferences and sender checks while exercising native SQLite.
## Final remediation verification

The authorization inventory covers the current protected channels, including integrity scan cancellation. Main enforces the owning window, session lifetime, live role grants and authorization again before async scan results return. The current production dependency audit is clear. The patched full audit retained one direct moderate development glob advisory with 34 affected package entries and zero high or critical findings. Installed Windows trust and lifecycle remain open. [Authorization matrix](../remediation/PHASE_2_AUTHORIZATION_MATRIX.md) · [Release security](../remediation/R9_SECURITY_RELEASE_REPORT.md)
