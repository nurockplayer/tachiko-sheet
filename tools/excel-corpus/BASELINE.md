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

## 2026-12-07 JST — re-pin to Work 64f201e2 (#709)

Sheet re-pin branch at `fd4d832` / Work `64f201e2`, full 30-file corpus run by the lead (2026-12-07 20:49 JST):

| Measure | Re-pin |
|---|---:|
| Files opened | 27/30 |
| Files refused at open | 13, 23, 25 |
| Opened XLSX saved in place | 22/22 |
| Formula cells retained | 70/70 |
| Merges retained | 4/4 |
| Explicit column widths retained | 8/8 |
| Number formats retained | 13/14 (1 not opened) |
| CSV files opened | 5/5 |

File 14 (timesheet) now opens through Work #1244. File 25 (20,000 rows) is refused at inspect with "The runtime did not report a trustworthy result for the dispatched operation." — Work admits it since #1248; the Sheet-side 20,000-row adoption is the next corpus 25 step.
