# Excel migration corpus baseline

Captured 2026-12-01 JST from the full 30-file corpus on Sheet `30b4d65`, using Work fixtures pinned at `d59b62380432080f833e2a87068c33b2255452d9` and the native desktop runtime channel.

| Measure | Baseline |
|---|---:|
| Files opened | 21/30 |
| Files refused at open | 9 |
| Opened XLSX saved in place | 1/16 |
| Exact formula cells retained on written XLSX | 0/61 |
| Merges retained | 0/4 |
| Explicit column widths retained | 5/8 |
| Number formats retained | 3/14 |
| CSV files opened | 5/5 |

The formula count compares source formula cells with the same formula at the same workbook coordinate, using only XLSX files that produced an XLSX output. Layout denominators include source files containing that feature. Per-file refusal and round-trip evidence is generated in `out/results.md` when the corpus is run.

## 2026-12-04 JST — v1.0 candidate

Sheet `8fcf8c9` / Work `8c4ec975`:

| Measure | Candidate |
|---|---:|
| Files opened | 26/30 |
| Files refused at open | 13, 14, 23, 25 |
| Opened XLSX saved in place | 21/21 |
| Formula cells retained | 66/66 |
| Merges retained | 4/4 |
| Explicit column widths retained | 8/8 |
| Number formats retained | 12/14 |
| CSV files opened | 5/5 |

Sheet #697 keeps each layout headline denominator as all XLSX inputs whose source contains that feature, including files not opened; it now reports `not opened` and `lost on write` separately, and counts a loss only when a property was removed or changed (additions alone are not losses). The baseline predates those loss-counting details, so compare layout rows only where the definitions match.
