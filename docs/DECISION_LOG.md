# Decision Log

| Decision | Rationale |
|---|---|
| Integer minor units | Avoid floating-point monetary errors. |
| SQLite with WAL | Local, transaction-safe, offline-first storage. |
| Modular monolith | Maintains one deployable desktop product while isolating modules. |
| First-run setup | Prevents an application with no active administrator. |
| Separate immutable postings | Preserves an auditable accounting history. |
| EGP default, 2-decimal convention | Matches the requested initial release while retaining configuration points. |
