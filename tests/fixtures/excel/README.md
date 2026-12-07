# Excel sample workbooks

`invoice.xlsx` is copied byte for byte from Work `packages/browser-client/runtime/tests/excel_samples/invoice.xlsx`
(Work 3041b077, generated there by `mk_xlsx.py` with openpyxl): a title row, a blank row, the header on row 3,
five items with `=B4*C4` amounts in `"$"#,##0.00`, and a `Total` row `=SUM(D4:D8)`.

`n24-original.xlsx` is a Work-generated XLSX with one text/text/date row. Its date style
uses the locale-specific pattern `[$-411]yyyy-mm-dd` to exercise working-size overwrite fidelity.

`mixed-score.xlsx` (Sheet #688) was generated with openpyxl 3.1.5: sheet `Scores`, header `Name | Score`,
rows Ann 90, Ben 85, Cy `n/a` (text), Di 70 — a column mixing numbers and text.

`time-hhmm.xlsx` (Work #1244 re-pin, Sheet #281) was generated with openpyxl 3.1.5: sheet `Shifts`, header `Name | Start`,
rows Ann 0.375 and Ben 13/24, both formatted `hh:mm` (09:00 and 13:00) — Excel clock times stored as day fractions.
