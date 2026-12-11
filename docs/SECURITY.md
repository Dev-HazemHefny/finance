# Security

- The application window uses context isolation, disabled Node integration, renderer sandboxing, and web security. The renderer has a single allowlisted Context Bridge API.
- Main verifies the owning WebContents, its top-level frame, and the exact application file or development loopback origin before routing every request. Renderer navigation, redirects, popups, downloads, webviews and browser permissions are denied. There is no external URL opener.
- Production CSP restricts scripts and styles to local resources and prevents framing child content, base URL changes, object loading and forms navigation. The loopback development CSP additionally supports Vite's nonce and WebSocket requirements. Packaged application code loads exclusively from the integrity-validated ASAR. Windows application binaries disable Electron's Run-as-Node and Node-options environment fuses.
- Zod validates IPC payloads. Main returns a uniform success or error envelope. Unexpected errors return generic renderer messages. Foundation IPC exposes no SQL, unrestricted filesystem operations, raw ipcRenderer, Node.js APIs, password hashes, salts or session tokens.
- Passwords use scrypt with a random 16-byte salt, a 64-byte hash, `N=65536`, and an explicit memory limit. Verification uses a constant-time hash comparison. Password whitespace is preserved.
- Main keeps one volatile session and checks active user status and the union of current role grants on protected calls. Logout, window closure, renderer loss and process restart clear the session. First-run setup records an audit event without credential material.
- Account creation supports multiple role IDs and requires `users.manage`. User and permission reads require `users.view`. General settings and database health require `settings.manage`. Public preferences are limited to locale and theme, and changing them requires a session.
- The local SQLite file depends on Windows account and filesystem access controls. Database encryption, tamper-evident accounting audit history, delegated role-policy administration, and installer signing are outside the verified foundation.
- Phase 2 authorizes accounting operations from live role grants. The default matrix gives Administrator all Phase 2 permissions, Accountant draft-only operations, Financial Manager configuration/approval/posting/reversal, Auditor read-only integrity/audit access, and Read-Only User basic views.
- Posting and reversal services derive actor identity from Main. The renderer cannot bypass period, account, approval, control-account, or posted-record protections.
- Database triggers protect posted entries and audit rows even from direct SQL. SQLite audit history is append-only but remains dependent on filesystem and operating-system privilege boundaries.

## Phase 2 audit results

Role default grants are seeded when a role or permission is first created. Existing permission revocations and custom grants survive a restart. Account activation and deactivation require their dedicated permission. Live production and development dependency results, the effective role matrix and local audit limitations are in the [security review](audits/PHASE_2_SECURITY_REVIEW.md).
