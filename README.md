# Financial Accounting System

This is the Phase 2 core accounting implementation of an offline-first, single-company Windows desktop application. Electron hosts the React renderer and owns the local SQLite database. It supports first-run setup, authentication, role-checked IPC, bilingual preferences, chart of accounts, fiscal periods, journal drafts/approval/posting, reversals, audit, and integrity verification.

## Requirements

- Windows 10/11 x64. Verification used Windows 10 build 19045.
- Node.js 24 LTS, with 24.12.0 as the minimum supported host version. The pinned npm toolchain is 11.21.3.
- Electron 44.12.2 embeds Node 24.23.0. The workspace Node and Electron report module ABI 137 and 149, respectively.
- better-sqlite3 13.2.0 supplies a Windows x64 Node-API binary. The verified SQLite engine version is 3.54.1.
- Electron Builder 26.18.0 packages the app with NSIS. Internet access is needed to retrieve uncached dependencies, Electron binaries and packaging toolsets.

## Install and start

From PowerShell in the repository root, use the pinned npm version even when Node ships an older npm:

```powershell
npx.cmd --yes --package=npm@11.21.3 npm ci
npm.cmd run install:electron
npm.cmd run dev
```

`npm ci` works before any application build. Electron downloads its executable on demand. `install:electron` makes that download explicit. Development starts Vite on loopback and Electron waits for the server. Set `$env:ACCOUNTING_DEV_PORT = '5174'` before running `dev` if the default port is occupied.

For a production-mode source launch:

```powershell
npm.cmd run build
npm.cmd start
```

## Native SQLite

The standard Windows x64 install and package use the better-sqlite3 Node-API prebuild. The npm 11.21.3 package policy blocks only better-sqlite3's unintended implicit compilation. Other required install scripts run normally. Older npm versions can ignore that policy and attempt to compile better-sqlite3, which fails when Python and the Microsoft C++ toolchain are absent. [npm CLI issue #9837](https://github.com/npm/cli/issues/9837)

Restore the stock binary with the pinned clean install if a custom compiled binary is present. For a deliberate native source build, install Python 3, Visual Studio Build Tools with Desktop development with C++, and the Windows SDK. From the installed better-sqlite3 package directory, run its documented explicit build command, then run the desktop smoke tests before packaging:

```powershell
Push-Location node_modules/better-sqlite3
npx.cmd --yes --package=node-gyp@12.4.0 node-gyp rebuild --release --force_build=1
Pop-Location
npm.cmd run test:smoke -- production
```

The custom-build path is optional. [better-sqlite3 source-build guidance](https://github.com/WiseLibs/better-sqlite3/blob/v13.2.0/docs/troubleshooting.md)

## Verify and package

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test -- --runInBand
npm.cmd run build
npm.cmd run test:smoke -- production
npm.cmd run test:smoke -- development
npm.cmd run package:dir
npm.cmd run test:smoke -- packaged '.\release\win-unpacked\Financial Accounting System.exe'
npm.cmd run package
```

Electron Builder puts the x64 executable under `release/win-unpacked` and the NSIS installer under `release`. If Builder needs a local Electron distribution, use `npm.cmd run install:electron` followed by `npm.cmd run package:dir -- --config.electronDist=node_modules/electron/dist` or pass the same override to `package`. Builds without a signing certificate are unsigned and use the default Electron icon.

## User data

The database is `db/accounting.sqlite` under Electron's `userData` directory, normally `%APPDATA%\Financial Accounting System\db\accounting.sqlite`. The absolute `--user-data-dir` switch selects a separate profile. Tests use newly created temporary profiles. Keep the database and any active WAL sidecars together when managing user data. Application startup upgrades the schema in place and preserves existing data.

See [database schema](docs/DATABASE_SCHEMA.md), [security](docs/SECURITY.md), and [testing](docs/TESTING_STRATEGY.md).

## Phase 2 limitations

General Ledger, Trial Balance, subsidiary ledgers, customer/supplier management, cash/bank, opening balances, financial statements, fiscal year-end closing, advanced tax, inventory, invoicing, backup UI, and report exports remain deferred. SQLite audit history is application append-only and not tamper-proof against privileged OS users. Installer UI, installation, upgrade, uninstall and Authenticode signing remain release checks.

## Phase 2 audit

The 11 December 2026 audit found the core posting and reversal regressions passed and identified remaining acceptance gaps. Phase 2 is **REJECTED** at the current gate. See the [audit report](docs/audits/PHASE_2_AUDIT_REPORT.md), [test results](docs/audits/PHASE_2_TEST_RESULTS.md), and [acceptance report](docs/audits/PHASE_2_ACCEPTANCE_REPORT.md).
## Phase 2 release verification

The Windows desktop and accounting regression evidence is available in the final remediation report. Phase 2 acceptance remains open pending the isolated Windows installer lifecycle. [Remediation report](docs/remediation/PHASE_2_REMEDIATION_REPORT.md) · [Acceptance decision](docs/remediation/PHASE_2_FINAL_ACCEPTANCE.md)
