# Phase 2 IPC authorization matrix

The channel prefix identifies the module. Every invoke requires the owning application WebContents, its top-level frame, and the production file URL or the configured development origin. A permission requires a valid session and a live grant. Admin is Administrator and Manager is Financial Manager. All five includes Auditor and Read-Only User. Domain validation and the stated transition still apply.

The IPC integration test compares its inventory with the preload allowlist. It exercises each protected channel against valid operation fixtures for the five defaults, Accountant plus Auditor, and signed-out, inactive, invalid and expired principals. It also revokes the Administrator's grants during a session and checks each permission-gated channel. Expected denials return `FORBIDDEN` for missing grants or `UNAUTHORIZED` for missing or invalid sessions. Denied cases assert unchanged SQLite write counts. Public setup succeeds only once, login requires valid active credentials, and logout affects only the owning session.

| Channel | Operation and state transition | Authentication and grants | Allowed default roles | Exposure |
| --- | --- | --- | --- | --- |
| `auth:status` | Read setup status | Trusted window | Public, conditions apply | Public metadata |
| `auth:setup` | Create first administrator and session | Trusted window | Public, conditions apply | Identity |
| `auth:login` | Credentials to owning-window session | Trusted window | Public, conditions apply | Identity |
| `auth:logout` | Clear owning-window session | Trusted window | Public, conditions apply | Public metadata |
| `auth:me` | Read current identity and grants | Session | All five | Identity and authorization |
| `auth:change-password` | Change verified credentials and end session | Session | All five | Identity and authorization |
| `users:create` | Create active user with existing role assignments | `users.manage` | Admin | Identity and authorization |
| `users:list` | Read list | `users.view` | Admin | Identity and authorization |
| `roles:list` | Read list | `users.view` | Admin | Identity and authorization |
| `permissions:list` | Read list | `users.view` | Admin | Identity and authorization |
| `app:preferences` | Read preferences | Trusted window | Public, conditions apply | Public metadata |
| `app:locale` | Change shared locale preference | Session | All five | Configuration |
| `app:theme` | Change shared theme preference | Session | All five | Configuration |
| `settings:get` | Read record | `settings.manage` | Admin | Configuration |
| `settings:list` | Read list | `settings.manage` | Admin | Configuration |
| `settings:set` | Write a general setting | `settings.manage` | Admin | Configuration |
| `app:info` | Read info | Session | All five | Local diagnostics |
| `db:integrity` | Read integrity | `settings.manage` | Admin | Local diagnostics |
| `accounts:list` | Read list | `accounts.view` | All five | Financial records |
| `accounts:get` | Read record | `accounts.view` | All five | Financial records |
| `accounts:tree` | Read tree | `accounts.view` | All five | Financial records |
| `accounts:lookup` | Read lookup | `accounts.view` | All five | Financial records |
| `accounts:report-groups` | Read report groups | `accounts.view` | All five | Financial records |
| `accounts:create` | Create eligible account | `accounts.create` | Admin, Accountant, Manager | Financial records |
| `accounts:update` | Update chart metadata and eligible hierarchy | `accounts.update` | Admin, Accountant, Manager | Financial records |
| `accounts:delete` | Delete unused account | `accounts.delete` | Admin, Manager | Financial records |
| `accounts:deactivate` | Active to inactive | `accounts.deactivate` | Admin, Accountant, Manager | Financial records |
| `accounts:reactivate` | Inactive to active | `accounts.reactivate` | Admin, Manager | Financial records |
| `accounts:template-init` | Initialize missing template accounts | `accounts.create` | Admin, Accountant, Manager | Financial records |
| `fiscal-years:list` | Read list | `fiscal_years.view` | All five | Financial records |
| `fiscal-years:get` | Read record | `fiscal_years.view` | All five | Financial records |
| `fiscal-years:create` | Create open year | `fiscal_years.create` | Admin, Manager | Financial records |
| `fiscal-years:update` | Update eligible open year | `fiscal_years.update` | Admin, Manager | Financial records |
| `fiscal-periods:list` | Read list | `periods.view` | All five | Financial records |
| `fiscal-periods:create` | Create eligible period | `periods.create` | Admin, Manager | Financial records |
| `fiscal-periods:update` | Update eligible period | `periods.update` | Admin, Manager | Financial records |
| `fiscal-periods:delete` | Delete unused period | `periods.delete` | Admin, Manager | Financial records |
| `fiscal-periods:coverage` | Read coverage | `periods.view` | All five | Financial records |
| `fiscal-periods:generate` | Create nonoverlapping periods for an eligible year | `periods.create` | Admin, Manager | Financial records |
| `fiscal-periods:open` | Reopen locked period; closed requires both unlock and reopen | `periods.unlock` | Admin, Manager | Financial records |
| `fiscal-periods:lock` | Open to locked | `periods.lock` | Admin, Manager | Financial records |
| `fiscal-periods:unlock` | Reopen locked period; closed requires both unlock and reopen | `periods.unlock` | Admin, Manager | Financial records |
| `fiscal-periods:close` | Open or locked to closed | `periods.close` | Admin, Manager | Financial records |
| `fiscal-periods:reopen` | Closed to open; a locked period also needs unlock | `periods.reopen` | Admin, Manager | Financial records |
| `journal-entries:list` | Read list | `journal_entries.view` | All five | Financial records |
| `journal-entries:get` | Read record | `journal_entries.view` | All five | Financial records |
| `journal-entries:audit` | Read audit | `audit_logs.view` | Admin, Manager, Auditor | Restricted audit or diagnostics |
| `journal-entries:options` | Read options | `journal_entries.view` | All five | Financial records |
| `journal-entries:create-draft` | Create manual draft | `journal_entries.create` | Admin, Accountant, Manager | Financial records |
| `journal-entries:update-draft` | Change eligible manual draft at expected version | `journal_entries.update` | Admin, Accountant, Manager | Financial records |
| `journal-entries:delete-draft` | Delete eligible draft and retain audit | `journal_entries.delete` | Admin, Accountant, Manager | Financial records |
| `journal-entries:duplicate` | Copy eligible source to a new draft | `journal_entries.create` | Admin, Accountant, Manager | Financial records |
| `journal-entries:validate` | Evaluate posting readiness | `journal_entries.view` | All five | Financial records |
| `journal-entries:approve` | Draft to approved under segregation policy | `journal_entries.approve` | Admin, Manager | Financial records |
| `journal-entries:return-for-editing` | Approved to draft | `journal_entries.return_for_editing` | Admin, Manager | Financial records |
| `journal-entries:post` | Eligible draft or approved journal to posted | `journal_entries.post` | Admin, Manager | Financial records |
| `journal-entries:reverse` | Create linked reversal draft from eligible posted original | `journal_entries.reverse` | Admin, Manager | Financial records |
| `accounting:integrity-check` | Read integrity check | `accounting.integrity.view` | Admin, Manager, Auditor | Restricted audit or diagnostics |
| `accounting:integrity-cancel` | Request cancellation of the running integrity scan | `accounting.integrity.view` | Admin, Manager, Auditor | Scan status |
| `accounting:settings-list` | Read settings list | `accounting.settings.manage` | Admin, Manager | Configuration |
| `accounting:settings-set` | Write accounting policy setting | `accounting.settings.manage` | Admin, Manager | Configuration |
| `audit-logs:list` | Read list | `audit_logs.view` | Admin, Manager, Auditor | Restricted audit or diagnostics |

[IPC registration](../../src/main/ipc/ipcManager.ts) · [Role defaults](../../src/main/bootstrap/seed.ts) · [Executable matrix](../../tests/integration/ipc.test.ts)

