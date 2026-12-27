import { describe, expect, it } from "vitest";
import { findingColumnTables, findingCategoryLabel, findingLocation, findingMessage } from "./interop-copy.js";

describe("SpreadsheetML escape refusal", () => {
  const plain = "Literal SpreadsheetML _xHHHH_ escape sequences in worksheet names are refused because Excel may decode them and change worksheet identity.";
  const located = 'native_tables_xlsx_escape_sequence at worksheet "Q_x0031_"/sheet-name: SpreadsheetML escape patterns in worksheet names are refused';
  const expected = "The table “Q_x0031_” can't be downloaded as an Excel sheet: Excel would read “_x0031_” in its name as a hidden character code. Rename the table and download again.";

  it("names the table Work refused, from either message shape", () => {
    expect(findingMessage(plain, "native_tables_xlsx_escape_sequence", 'worksheet "Q_x0031_"/sheet-name')).toBe(expected);
    expect(findingMessage(located, "native_tables_xlsx_escape_sequence")).toBe(expected);
    expect(findingMessage(located, "future_code")).toBe(expected);
  });

  it("falls back to “This table” when Work did not name the sheet", () => {
    expect(findingMessage(plain, "native_tables_xlsx_escape_sequence")).toBe(
      "This table can't be downloaded as an Excel sheet: Excel would read “_xHHHH_” in its name as a hidden character code. Rename the table and download again.",
    );
  });
});

describe("import/export disclosure copy", () => {
  it("translates the exact producer presence loss separately from general CSV limits", () => {
    const original = "CSV cannot distinguish an absent optional Text value from present empty Text; both export as an empty field. Retain the Tachiko source to preserve presence.";
    expect(findingMessage(original)).toBe("CSV cannot preserve the difference between blank cells and empty text; both export as empty cells.");
    expect(findingMessage(original + " A changed condition.")).toBe(original + " A changed condition.");
    const general = findingMessage("CSV exports scalar lexical values only: typing and formatting are lost. Formula-leading Text or headers are refused; use typed XLSX.");
    expect(general).toContain("without column types or formatting");
    expect(general).toContain("refused; use XLSX to keep types");
    expect(general).not.toMatch(/blank|empty text/i);
  });
  it("keeps every CSV export loss visible in task language", () => {
    const original = "CSV exports selected-sheet scalar values only. Formula definitions, presentation formatting, and other sheets are not preserved; retain the source project.";
    const text = findingMessage(original);
    expect(text).toContain("only cell values from the selected sheet");
    expect(text).toContain("Formulas, formatting, and other sheets are not kept");
    expect(text).toContain("keep the source work");
    expect(findingCategoryLabel("lossy_on_export")).toBe("Export limitations");
    expect(findingCategoryLabel("unsupported_safe_disabled")).toBe("Unsupported — disabled");
  });

  it("includes the successor imported CSV presence loss without dropping existing losses", () => {
    const original = "CSV exports selected-sheet scalar values only. Blank and present empty Text both become empty CSV fields. Formula definitions, presentation formatting, and other sheets are not preserved; retain the source project.";
    expect(findingMessage(original, "csv_values_only")).toBe("CSV includes only cell values from the selected sheet. Blank cells and empty text both become empty CSV cells. Formulas, formatting, and other sheets are not kept; keep the source work.");
    expect(findingMessage(original + " A changed condition.", "csv_values_only")).toBe(original + " A changed condition.");
  });

  it("preserves unrecognized and changed producer warnings without guessing their meaning", () => {
    for (const message of [
      "This file contains an unsupported feature. Nothing was imported.",
      "Export is rebuilt from current stable identities and authoritative values. A new limitation applies.",
      "__proto__",
    ]) expect(findingMessage(message)).toBe(message);
  });
});


describe("current imported structure disclosures", () => {
  it("explains an unrepresentable layout while retaining its exact reason", () => {
    expect(findingMessage("The field mapping is foreign.", "imported_spreadsheet_unrepresentable"))
      .toBe("The original workbook layout cannot represent this table. The field mapping is foreign.");
    expect(findingMessage("Future reason", "future_code")).toBe("Future reason");
  });
  it("preserves requested, written and original headings in plain copy", () => {
    const text = 'Current header "New" exports as "New_2"; the source header was "Old".';
    expect(findingMessage(text, "imported_current_header")).toBe('The current column heading "New" will download as "New_2". The original heading was "Old".');
    expect(findingMessage("A changed warning", "imported_current_header")).toBe("A changed warning");
    expect(findingMessage(text, "future_code")).toBe(text);
    expect(findingMessage('Current header "a exports as b" exports as "c"; the source header was "d".', "imported_current_header"))
      .toBe('The current column heading "a exports as b" will download as "c". The original heading was "d".');
    expect(findingMessage('Current header unquoted exports as unquoted; the source header was unquoted.', "imported_current_header"))
      .toBe('Current header unquoted exports as unquoted; the source header was unquoted.');
  });
  it("discloses ordering, defaults, omissions and blanks without changing a finding", () => {
    const message = "Surviving source columns and rows retain source order and identity-bound presentation. Added columns and rows append in current canonical order with default presentation; removed columns and deleted rows are omitted. Blank optional values are empty cells.";
    expect(findingMessage(message, "imported_current_structure")).toBe("Existing columns and rows keep their original order and formatting. New columns and rows are added at the end with default formatting. Removed columns and rows are left out. Blank cells stay empty.");
    expect(findingMessage(message + " Changed.", "imported_current_structure")).toBe(message + " Changed.");
  });
});

describe("native table download disclosures", () => {
  it.each([
    ["native_tables_formula_value_only",
      "The workbook holds more than 1000 formulas, so they export as computed values. Retain the Tachiko source to keep the formulas.",
      "This workbook has more than 1000 formulas, so the download writes their current values instead of the formulas. Save a copy of your work to keep the formulas."],
    ["native_tables_formula_value_only",
      "Formula cell exports its current computed value only: the formula is longer than the export profile allows. Retain the Tachiko source to keep the formula.",
      "This formula downloads as its current value only, because it is longer than Tachiko can write into a spreadsheet file. Save a copy of your work to keep the formula."],
    ["native_tables_formula_value_only",
      "Formula cell exports its current computed value only: the formula is outside the native XLSX formula grammar. Retain the Tachiko source to keep the formula.",
      "This formula downloads as its current value only, because Tachiko cannot write this kind of formula into a spreadsheet file yet. Save a copy of your work to keep the formula."],
    ["native_tables_formulas_written",
      "Formula cells export as Excel formulas over the exported cells, with their current computed value kept as the cached value.",
      "Formulas download as spreadsheet formulas, with their current values saved alongside, so Excel shows the same numbers when it opens the file."],
  ])("words the exact %s finding and preserves changed wording", (code, message, copy) => {
    expect(findingMessage(message, code)).toBe(copy);
    expect(findingMessage(`Changed. ${message}`, code)).toBe(`Changed. ${message}`);
    expect(findingMessage(`${message} More.`, code)).toBe(`${message} More.`);
    expect(findingMessage(message, "unknown_code")).toBe(message);
  });

  it("words both the relative A1 export findings and the absolute wording older saved copies carry", () => {
    for (const [message, copy] of [
      ["Worksheet coordinates and selected types were accepted as stable semantic identities; same-row references export as relative A1 so a spreadsheet fill-down follows the row, and other references as absolute coordinates to those identities.",
        "The sheet’s cell positions and your column types were accepted. Exported formulas refer to their own row relatively, so filling down in a spreadsheet follows the row; other references use absolute cell addresses."],
      ["Export is rebuilt from current stable identities and authoritative values. Same-row references export as relative A1 so a spreadsheet fill-down follows the row; other formula references use current absolute worksheet coordinates. Deleted rows are omitted.",
        "The file uses current values. Formulas refer to their own row relatively, so filling down in a spreadsheet follows the row; other references use current absolute cell addresses. Deleted rows are left out."],
      ["Worksheet coordinates and selected types were accepted as stable semantic identities; formula export uses absolute references to those identities.",
        "The sheet’s cell positions and your column types were accepted. Exported formulas use absolute cell references."],
    ]) expect(findingMessage(message)).toBe(copy);
  });

  it("keeps an unknown formula export reason verbatim", () => {
    const message = "Formula cell exports its current computed value only: Formula reference is unavailable. Retain the Tachiko source to keep the formula.";
    expect(findingMessage(message, "native_tables_formula_value_only")).toBe(message);
  });

  it("words the native export findings without engine vocabulary", () => {
    for (const message of [
      "Native scalar output: at most 32 collections, 32 columns, 128 rows per collection, 1,024 total rows, 8 MiB encoded bytes and 24 MiB expanded XLSX. The general incoming profile remains separate (4 sheets, 16 columns, 64 rows); its restricted Text-capacity exception is unchanged. Larger output is not promised reimportable.",
      "Native scalar output: at most 32 collections, 32 columns, 128 rows per collection, 1,024 total rows, 8 MiB encoded bytes and 24 MiB expanded XLSX. The shared incoming geometry is 32 sheets, 32 columns, 128 rows per sheet and 1,024 total rows, with separate 2 MiB source/8 MiB expanded bounds; its restricted Text-capacity exception is unchanged. Larger output is not promised reimportable.",
      "Native scalar output uses the working-size geometry, with 8 MiB encoded and 24 MiB expanded XLSX bounds.",
      "Formula cells export their current computed Number values; formula definitions are not written to the spreadsheet. Retain the Tachiko source to keep the formulas.",
      "Session Undo/Redo history is excluded.",
      "Sheet presentation, view sorting/filtering and per-cell formatting are excluded; Dates use yyyy-mm-dd.",
    ]) {
      const worded = findingMessage(message);
      expect(worded).not.toBe(message);
      expect(worded).not.toMatch(/collection|scalar|MiB|Tachiko source|Session/);
      expect(worded).not.toBe("");
    }
    expect(findingMessage("Formula cells export their current computed Number values; formula definitions are not written to the spreadsheet. Retain the Tachiko source to keep the formulas."))
      .toBe("Formula cells download as their current values, not as formulas. Save a copy or download the work file (.ro) to keep the formulas.");
  });

  it("promises a download reopens only within Work's import size, not just its geometry (#290)", () => {
    const worded = findingMessage("Native scalar output: at most 32 collections, 32 columns, 128 rows per collection, 1,024 total rows, 8 MiB encoded bytes and 24 MiB expanded XLSX. The shared incoming geometry is 32 sheets, 32 columns, 128 rows per sheet and 1,024 total rows, with separate 2 MiB source/8 MiB expanded bounds; its restricted Text-capacity exception is unchanged. Larger output is not promised reimportable.");
    expect(worded).toMatch(/no larger than 2 MB \(8 MB unpacked\)/);
    expect(worded).not.toMatch(/same size/);
  });

  it("finds the tables whose columns findings name, and words a rule that is not kept", () => {
    expect(findingColumnTables([
      { location: "collection a/field f1" }, { location: "collection b/header/field f2" }, { location: "c/f3" },
      { location: "collection d" }, { location: "workbook" }, { location: "collection e/entity r1" }, {},
    ])).toEqual(["a", "b", "c"]);
    expect(findingMessage("Field constraint (allowed range: 0 to 10000) has no native spreadsheet mapping; its values export unchanged and the spreadsheet does not validate them.", "native_tables_field_constraint_excluded"))
      .toBe("Its rule (allowed range: 0 to 10000) is not kept. The values download as they are, and the spreadsheet will not check them.");
  });

  it("words excluded tables and renamed headings without keys", () => {
    expect(findingMessage('CSV excludes collection "Orders" (orders_key); only the requested collection is exported.', "native_tables_csv_collection_excluded"))
      .toBe("CSV downloads only the selected table, so “Orders” is left out.");
    expect(findingMessage('Header "Total (€)" mapped to "Total (€) 2"; headers are never truncated.', "native_tables_header_name"))
      .toBe("The column heading “Total (€)” downloads as “Total (€) 2”.");
  });

  it("names the sheet a table downloads as, and keeps an unreadable message verbatim", () => {
    expect(findingMessage('Worksheet name "Invoices" mapped to "Invoices".', "native_tables_worksheet_name")).toBe("The table downloads as the sheet “Invoices”.");
    // Work #1135: exact producer wording only; anything else stays verbatim.
    const summary = "This row becomes a live footer. Choose keep_summary_rows to import it as data instead.";
    expect(findingMessage(summary, "summary_row_excluded")).toMatch(/^This row totals the column above it and becomes a live table footer\..*“Keep the Total row as data”\.$/);
    expect(findingMessage(`${summary} More.`, "summary_row_excluded")).toBe(`${summary} More.`);
    expect(findingMessage('XLSX number format "[$NT$-404]#,##0" mapped to TWD currency', "number_format_currency_mapped")).toBe("The Excel format [$NT$-404]#,##0 shows as TWD currency.");
    const kept = "Kept Excel's last calculated value of =SUM(D4:D8); it will not recalculate in Tachiko, and export writes the value. Tachiko calculates numeric arithmetic, comparisons, binary MIN/MAX, IF, AND, OR, NOT, ROUND, ISBLANK and SUM, AVERAGE or COUNT over one whole column.";
    expect(findingMessage(kept, "unsupported_formula_kept_value")).toBe("Tachiko kept the value Excel last calculated for =SUM(D4:D8). It will not recalculate in Tachiko. A new Excel download writes the value. Saving in place can preserve the original formula.");
    expect(findingMessage(kept.replace("SUM, AVERAGE", "SUM or AVERAGE"), "unsupported_formula_kept_value")).toBe(kept.replace("SUM, AVERAGE", "SUM or AVERAGE"));
    const latest = "Kept Excel's last calculated value of =SUM(D4:D8); it will not recalculate in Tachiko, and export writes the value. Tachiko calculates numeric arithmetic, comparisons, binary MIN/MAX, IF, AND, OR, NOT, ROUND, ISBLANK, YEAR, MONTH, DAY, WEEKDAY, DAYS, SUM, AVERAGE or COUNT over one whole column, SUMIF, SUMIFS, AVERAGEIF, AVERAGEIFS, COUNTIF or COUNTIFS over whole columns with written number or blank criteria or a cell reference, and exact VLOOKUP, XLOOKUP or INDEX/MATCH over whole columns with numeric results (IFNA supplies a missing-key fallback).";
    expect(findingMessage(latest, "unsupported_formula_kept_value")).toBe(findingMessage(kept, "unsupported_formula_kept_value"));
    const conditional = kept.replace("ISBLANK and SUM", "ISBLANK, SUM").replace("over one whole column.", "over one whole column, and SUMIF, SUMIFS, AVERAGEIF, AVERAGEIFS, COUNTIF or COUNTIFS over whole columns with written number or blank criteria or a cell reference.");
    expect(findingMessage(conditional, "unsupported_formula_kept_value")).toBe(findingMessage(kept, "unsupported_formula_kept_value"));
    expect(findingMessage(conditional.replace("value. Tachiko", "value. text criteria can't be written in a Tachiko formula yet. Tachiko"), "unsupported_formula_kept_value")).toBe(findingMessage(kept, "unsupported_formula_kept_value"));
    expect(findingMessage('Worksheet name "Q3: \\"plan\\"" mapped to "Q3 plan".', "native_tables_worksheet_name"))
      .toBe("The table “Q3: \"plan\"” downloads as the sheet “Q3 plan”, because spreadsheet sheet names are limited.");
    expect(findingMessage("Worksheet name changed.", "native_tables_worksheet_name")).toBe("Worksheet name changed.");
  });

  it("shows a table's name instead of its id, and nothing for the whole workbook", () => {
    const table = (id: string) => (id === "native_table_schema_0002_x" ? "Invoices" : id === "import_0001" ? "january-sales" : null);
    expect(findingLocation("native_table_schema_0002_x", table)).toBe("Invoices");
    expect(findingLocation("workbook", table)).toBeNull();
    expect(findingLocation(undefined, table)).toBeNull();
    expect(findingLocation("Sheet1!B2", table)).toBe("Sheet1!B2");
    const column = (collection: string, field: string) => collection === "native_table_schema_0002_x" && field === "f27" ? "Item" : null;
    expect(findingLocation("collection native_table_schema_0002_x/field f27/column", table, column)).toBe("Invoices, column “Item”");
    expect(findingLocation("collection native_table_schema_0002_x/header/field f9", table, column)).toBe("Invoices, a column");
    expect(findingLocation("collection native_table_schema_0002_x/entity e1", table)).toBe("Invoices, a row");
    // An imported table is named as the table list names it (its source name).
    expect(findingLocation("collection import_0001/sheet-name", table)).toBe("january-sales, sheet name");
    expect(findingLocation("collection gone_id", table)).toBe("A table");
    expect(findingLocation("native_table_schema_0002_x/f27", table, column, "native_tables_header_name")).toBe("Invoices, column “Item”");
    expect(findingLocation("expenses", table, column, "native_tables_saved_grouped_sum_excluded")).toBeNull();
    expect(findingLocation("expenses", table, column, "imported_sheet_note")).toBe("expenses");
  });
});


describe("producer presentation disclosures", () => {
  it("explains which styles stay in the original file only for the exact style profile", () => {
    const original = "Basic bold/italic/RGB solid fill/wrap/border sides/alignment/number format retained; font family, theme colors and other layout details are source-only";
    expect(findingMessage(original, "style_profile")).toBe(
      "Tachiko supports basic bold and italic text, solid RGB fills, wrapping, border sides, alignment and common number formats. Font families, font colors, theme colors and other layout details stay only in the original file.",
    );
    const changed = original + ". A new limitation applies.";
    expect(findingMessage(changed, "style_profile")).toBe(changed);
  });
  it("states which stored column presentation downloads", () => {
    expect(findingMessage("Stored date formats, alignment, wrap and column widths are exported; other presentation and view sorting/filtering are excluded.")).toBe(
      "Date formats, text alignment, wrapping and column widths are included. Other formatting, sorting and filters are not included.",
    );
  });
  it("explains date fallback and bounded cell presentation without changing the finding", () => {
    expect(findingMessage("Date format dd-mmm is not supported; ISO is used.", "date_format_not_supported")).toBe(
      "The date format dd-mmm is not supported. Dates use YYYY-MM-DD instead.",
    );
    expect(findingMessage("Some cell presentation exceeded the import bound; values were retained.", "presentation_bound_dropped")).toBe(
      "Some cell formatting was too large to import. The cell values were kept.",
    );
    expect(findingMessage("Changed condition", "date_format_not_supported")).toBe("Changed condition");
  });
});


describe("capped import ledger compatibility", () => {
  it("keeps imported cell locations and the producer's cap summary", () => {
    // Work e434dc38: interop_document.rs (explicit_column_type) and
    // wasm/import_capacity_tests.rs::assert_ledger_summary (100,000 conversions).
    const code = "explicit_column_type";
    const message = "Source scalar converted using the explicitly selected column type; original source remains available.";
    const table = () => null;
    for (const location of ["Sales1!B12", "Sales1:12:2", "Sales1:columns 1..2"]) {
      expect(findingLocation(location, table, undefined, code)).toBe(location);
      expect(findingMessage(message, code, location)).toBe("The cell value was converted using the column type you chose. The original source is still available.");
    }
    const summary = "100000 findings of this kind on Sales1; the first 100 are listed";
    expect(findingLocation("Sales1", table, undefined, code)).toBe("Sales1");
    expect(findingMessage(summary, code, "Sales1")).toBe(summary);
  });
});
