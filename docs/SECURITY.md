# Security

The BrowserWindow uses `contextIsolation`, `nodeIntegration: false`, and `sandbox: true`. External navigation and window creation are denied. IPC uses Zod validation and main-process authorization.

Passwords use Node `crypto.scrypt` with a random 16-byte salt and no plaintext storage. Audit logs do not store passwords or secrets.

Local database files are not inherently tamper-proof against an operating-system administrator with direct database access.
