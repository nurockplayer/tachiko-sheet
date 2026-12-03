# Excel migration corpus

This is the rerunnable acceptance corpus for the Excel migration roadmap in [Sheet #281](https://github.com/nurockplayer/tachiko-sheet/issues/281). Each audited PR should name the corpus cell it moves and the evidence in its scoreboard.

## Run

Install the project dependencies with `pnpm install` from the repository root. The runner requires Rust and uv. If Cargo is missing from PATH, the script prepends `~/.cargo/bin`.

```sh
bash tools/excel-corpus/run.sh
bash tools/excel-corpus/run.sh --only 01,10,26 --skip-large
```

The runner builds the native frame harness, generates all 30 inputs in the ignored `tools/excel-corpus/out/`, exercises Sheet's native open/edit/Save/reopen path, and writes `out/scoreboard.md` and detailed `out/results.md`. The four reused Tachiko Work XLSX fixtures are downloaded from pinned commit `d59b62380432080f833e2a87068c33b2255452d9`; no sibling clone is required. Python scripts run through `uv` with pinned `openpyxl` and `xlsxwriter` dependencies. No generated workbook is committed and this tool is not wired into CI.

The harness takes its Work runtime revision from `src-tauri/Cargo.toml`, the same manifest the desktop app builds from. The corpus's Work fixture revision stays fixed so re-pins measure the same inputs.

On a host with `tachi-run`, use the host runner to access Rust:

```sh
tachi-run --host --cpu -- nice -n 15 bash tools/excel-corpus/run.sh --only 01,10,26 --skip-large
```

`--only` accepts comma-separated two-digit corpus IDs. `--skip-large` omits the 20,000-row file 25. In a subset run, scoreboard denominators describe only the selected corpus files.

## Read the scoreboard

`scoreboard.md` gives files opened, files refused at open, opened XLSX files saved back in place, exact formula cells retained in written XLSX files, retention counts for merges/column widths/number formats, and CSVs opened. Each layout retention line keeps the existing `kept/eligible XLSX files` headline and adds separate `not opened` and `lost on write` counts; the headline denominator includes all feature-bearing XLSX inputs. The formula denominator counts source formula cells only for XLSX inputs that produced an XLSX output. `results.md` includes the per-file refusal text, Save action, reopen result, and property-level differences. Compare the same row between a baseline and a branch run.

## Corpus files

| ID and file | Represents |
|---|---|
| `01-sheet-invoice.xlsx` | Merged invoice title, calculated amounts, currency format and SUM total; identical Sheet/Work fixture counted once. |
| `02-sheet-save.xlsx` | Existing-file Save with a Japanese locale date format. |
| `03-sheet-messy.xlsx` | Existing irregular J3 worksheet fixture. |
| `04-sheet-merged-note.xlsx` | Existing J3 fixture with a merged-cell sheet. |
| `05-work-household.xlsx` | Three-sheet household expenses with formulas and summary rows. |
| `06-travel-expenses.xlsx` | Expense reimbursement ledger with dates and fill-down arithmetic. |
| `07-work-contacts.xlsx` | Contacts workbook with a formula column. |
| `08-work-two-sheets.xlsx` | Ordinary two-sheet budget and rates workbook. |
| `09-work-cross-sheet.xlsx` | Two-sheet workbook with cross-sheet formulas. |
| `10-department-budget.xlsx` | Budget with accounting, percent and date formats, widths and styled heading. |
| `11-見積書.xlsx` | Japanese estimate with merged title/address, print area, yen and tax. |
| `12-請求書.xlsx` | Japanese invoice with merged title/address, print area, yen and tax. |
| `13-sales-formulas.xlsx` | Sales report with cached SUMIFS, lookup, IF, ROUND, TEXT and DATE formulas. |
| `14-timesheet.xlsx` | Excel time serials, elapsed-time format and arithmetic formulas. |
| `15-validation.xlsx` | Warehouse dropdown with Stop validation and an input prompt. |
| `16-conditional-format.xlsx` | Conditional red fill for stock below its reorder point. |
| `17-table.xlsx` | Named Excel table with banded rows and a header filter. |
| `18-frozen.xlsx` | Frozen first column and header row, plus a worksheet filter. |
| `19-hidden.xlsx` | Hidden row and column with inventory data. |
| `20-notes-links.xlsx` | Cell note and HTTPS hyperlink with tooltip. |
| `21-chart.xlsx` | Embedded stock bar chart. |
| `22-pivot-like.xlsx` | Transactions and SUMIFS sales-by-region summary with cached totals. |
| `23-named-ranges.xlsx` | Named tax rate and rate list used by a second-sheet formula. |
| `24-title-and-total.xlsx` | Department title above the header, blank spacer, data and cached Total row. |
| `25-warehouse-20000.xlsx` | 20,000-row plain three-column stock ledger. |
| `26-shift-jis.csv` | Japanese stock orders encoded as Shift_JIS. |
| `27-big5.csv` | Taiwanese stock orders encoded as Big5. |
| `28-utf8-bom.csv` | UTF-8 BOM export with leading-zero IDs, Unicode names and ISO dates. |
| `29-semicolon.csv` | Semicolon-delimited CSV with decimal commas. |
| `30-quoted-newlines.csv` | CSV with a quoted multiline note, comma and escaped quote. |
