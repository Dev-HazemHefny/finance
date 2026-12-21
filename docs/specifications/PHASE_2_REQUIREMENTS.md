# Reconstructed Phase 2 requirements

The original standalone Phase 2 implementation prompt is unavailable. The R3–R10 master remediation brief, the audit matrix and the accepted fiscal and chart workstreams define the reconstructed requirements and acceptance evidence. The original 68 identifiers and weights remain in the requirements matrix.

| Workstream | Required behavior |
| --- | --- |
| R1 | Manage fiscal years and custom nonoverlapping periods, coverage and date boundaries, monthly generation, period access and lifecycle. Preserve periods referenced by posted journals. |
| R2 | Manage bilingual account metadata, hierarchy, classification, posting eligibility, deactivation and deletion where eligible. Provide paged chart and keyboard-compatible account lookup. |
| R3 | Create, edit, delete, duplicate, search and filter drafts and journals. Review versions, post atomically, navigate reversal links, and expose independent journal audit history with retained changes. |
| R4 | Separate domain validation, application use cases, SQLite repositories, transactions and audit. Keep one authoritative posting workflow. |
| R5 | Enforce the typed channel inventory, frame and owner validation, live roles and grant revocation, idle expiration, reauthentication and secure error handling. |
| R6 | Apply append-only versioned migrations. Preserve financial amounts, historical references and audit history across upgrades. Validate monetary and accounting invariants in SQLite and verify isolated rollback and recovery. |
| R7 | Detect corruption with structured and deterministic findings. Scan a consistent snapshot read-only without blocking normal IPC. Verify independent fixtures, cancellation, repeatability and measured representative performance. |
| R8 | Support English and Arabic workflows, exact localized financial presentation, keyboard interaction, assistive-technology semantics, safe confirmation and usable desktop layouts. |
| R9 | Verify current production and development advisories, pinned clean installation, native SQLite, ASAR and the Windows installer artifact. Verify install, upgrade, uninstall and reinstall in an isolated Windows environment. Record actual signing and residual risk. |
| R10 | Independently reconcile the scenarios and rerun the applicable security, database, release and runtime gates. Update the original evidence and scorecard. Assign acceptance only when mandatory gates pass. |

The Phase 2 product surface covers the fiscal calendar, chart, journal and related audit and integrity workflows. The roadmap covers general ledger, trial balance, financial reports and additional operational modules separately.

[Execution plan](../remediation/PHASE_2_REMEDIATION_PLAN.md) · [Requirements matrix](../audits/PHASE_2_REQUIREMENTS_MATRIX.md)
