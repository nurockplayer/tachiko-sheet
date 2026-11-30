# Excel migration corpus baseline

Captured 2026-12-01 JST from the full 30-file corpus on Sheet `30b4d65`, using Work fixtures pinned at `d59b62380432080f833e2a87068c33b2255452d9` and the native desktop runtime channel.

| Measure | Baseline |
|---|---:|
| Files opened | 21/30 |
| Files refused at open | 9 |
| Opened XLSX saved in place | 1/16 |
| Exact formula cells retained on written XLSX | 17/61 |
| Merges retained | 0/4 |
| Explicit column widths retained | 5/8 |
| Number formats retained | 3/14 |
| CSV files opened | 5/5 |

The formula count compares source formula cells with the same formula at the same workbook coordinate, using only XLSX files that produced an XLSX output. Layout denominators include source files containing that feature. Per-file refusal and round-trip evidence is generated in `out/results.md` when the corpus is run.
