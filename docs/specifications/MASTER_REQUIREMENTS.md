# Reconstructed master requirements

The original standalone Master Prompt is unavailable. This reconstruction uses the PRD, architectural and accounting rules, the 68-row independent audit matrix, and the supplied Phase 2 Master Remediation brief. The remediation brief defines the R3–R10 execution and acceptance requirements. The standalone Phase 1 verification report is also unavailable; the project history provides a summary and the Phase 2 tests provide fresh evidence for the applicable foundation behavior.

- Provide an offline-first Windows financial desktop application, with separate Renderer, Preload and Main processes, a typed allowlisted IPC interface, and SQLite accessed from Main.
- Use Electron, React, TypeScript, Vite, the existing component and state libraries, Zod, better-sqlite3, and Windows x64 NSIS packaging. Keep the pinned installation and native SQLite runtime reproducible.
- Support Arabic RTL and English LTR, accessible keyboard workflows, and both application themes. Preserve user-entered names and descriptions. Keep accounting operations discoverable and validate them through normal desktop workflows.
- Store monetary values as integer minor units. Produce precise arithmetic and stable authoritative financial history. Enforce permissions, financial invariants and transaction atomicity in Main and SQLite.
- Retain an append-only accounting audit, documented architecture and schema, attributable automated and desktop evidence, and traceability to the original requirement identifiers.
- Complete the Phase 2 foundation and core accounting engine acceptance gates before extending the accounting product into later roadmap phases.

[PRD](../PRD.md) · [Roadmap](../IMPLEMENTATION_ROADMAP.md) · [Audit requirements](../audits/PHASE_2_REQUIREMENTS_MATRIX.md)
