# Application Architecture

The system uses a modular monolith with Clean Architecture boundaries:

```mermaid
flowchart LR
  UI[React Presentation] --> Preload[Typed Context Bridge]
  Preload --> IPC[IPC Validation and Authorization]
  IPC --> App[Application Use Cases]
  App --> Domain[Accounting Domain]
  App --> Infra[SQLite Repositories and Services]
  Infra --> DB[(SQLite)]
```

The renderer never accesses Node APIs or raw SQL. Main-process use cases validate requests, authorize operations, and execute SQLite transactions.
