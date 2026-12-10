# IPC Contracts

```mermaid
sequenceDiagram
  participant R as Renderer
  participant P as Preload
  participant M as Main
  R->>P: invoke(channel, payload)
  P->>M: allowed channel only
  M->>M: Zod validation
  M->>M: Session and permission check
  M->>M: Transactional use case
  M-->>P: standardized response
  P-->>R: typed response
```

The preload exposes an allowlist rather than `ipcRenderer`. Responses use `{ ok, data/error, errorCode, timestamp }`.
