# Phase 2 performance measurements

The R7 reference fixture contains 1,000 accounts, 10,000 journals, 100,000 lines and 20,000 audit events. The fixture asserts exact balanced movements of 502,500,000 minor units per side. It runs on Windows 10 x64 with the local Node and SQLite build. Each timed SQLite operation uses a warmup and 15 samples. The initial sample set ran alongside a separate desktop test and therefore includes shared-host contention.

| Operation | Median ms | p95 ms |
| --- | ---: | ---: |
| Clean SQLite integrity scan | 1,049.36 | 2,333.20 |
| Journal first page | 20.37 | 115.85 |
| Journal page 200 | 38.54 | 109.54 |
| Date and status filter | 28.67 | 63.60 |
| Rare literal search | 214.16 | 1,047.52 |
| English account search | 228.44 | 538.43 |
| Arabic account search | 340.83 | 644.24 |
| Journal detail | 1.56 | 31.19 |
| Journal audit | 1.08 | 3.09 |

The original audit reported approximately 10.7 seconds median for 100,000 lines. The R7 primary runtime criterion is that a lightweight protected IPC request completes before the worker scan reply on every desktop sample, with a p95 under 250 ms on the test host. A desktop scan includes worker startup, SQLite reads, result delivery and IPC overhead. No production throughput or storage guarantee is inferred from this fixture.

The production Electron run passed all 16 overlap probes on the same exported fixture. Scan time was 634.80 ms median and 1,061.30 ms p95. Concurrent protected IPC was 2.50 ms median and 5.90 ms p95. The first and second launches reached the ready login screen in 1,401.58 ms and 1,196.48 ms. The same run verified duplicate scan rejection, cancellation and a successful scan after cancellation.

A second SQLite run measured clean integrity scanning at 709.98 ms median and 925.91 ms p95. On the populated fixture, 15 service posting samples measured 4.75 ms median and 5.90 ms p95. Fifteen reversal samples measured 8.50 ms median and 19.26 ms p95. All mutations used the normal service methods and exact monetary validation.

The separate service-seeded workload also passed. At 1,000 accounts, 10,000 entries and 100,000 lines, account-tree access was 8.27 ms median and 32.34 ms p95. The database journal list used the status-and-date index. The leading-wildcard description probe scanned its table. That long run reported 1,393 MiB process RSS and a 1,465.76 ms median scan with a 12,550.07 ms p95 during shared-host activity. The repeatable Electron IPC measurements above are the evidence for responsiveness.
