# Module Dependencies

```mermaid
flowchart TD
  Startup["Main startup"] --> Facade["Accounting facade"]
  IPC["Main IPC"] --> Facade
  Facade --> Chart["Chart service"]
  Facade --> Calendar["Fiscal calendar service"]
  Facade --> Posting["Journal posting and reversal"]
  Facade --> Queries["Journal queries and audit"]
  Facade --> Settings["Accounting settings"]
  Facade --> Integrity["SQLite integrity reader"]
  Posting --> Numbering["Journal numbering"]
  Posting --> Calendar
  Posting --> Domain["Domain policies"]
  Chart --> Domain
  Calendar --> Domain
  Numbering --> Domain
  Chart --> Ports["Repository and transaction contracts"]
  Calendar --> Ports
  Queries --> Ports
  Posting --> Ports
  Settings --> Ports
  Numbering --> Ports
  SQLite["SQLite adapters"] -. implements .-> Ports
```

Application services use repository and transaction contracts. Startup supplies the SQLite implementations and live authorization. Static tests enforce domain independence, repository isolation and an acyclic local accounting dependency graph.
## Integrity scanning dependency

The IPC handler delegates scan scheduling to the Main Process runner. The runner starts the packaged worker and returns structured findings. The worker depends on the SQLite integrity reader and opens its own read-only connection. It has no renderer or Electron IPC dependency. [R7 report](remediation/R7_INTEGRITY_PERFORMANCE_REPORT.md)
