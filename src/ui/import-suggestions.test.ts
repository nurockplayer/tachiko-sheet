import { describe, expect, it } from "vitest";
import type { FidelityFinding, SourceCell, SourceValue } from "../../public/core-kit/runtime/interop-protocol.js";
import { largeImport, chooseImportType, chosenImportTypes, importColumnTypes, importConfirmationMessage, importRefusalMessage, sourcePreviewText, suggestColumnType, type ImportColumnType } from "./import-suggestions.js";

const cell = (value: SourceValue): SourceCell => ({ value, formula: null, style: {} as SourceCell["style"] });
const text = (value: string) => cell({ kind: "text", value });
const column = (...values: SourceCell[]) => values.map((value) => [value]);

describe("import type suggestions", () => {
  it("suggests Number only for plain decimal columns", () => {
    expect(suggestColumnType(column(text("3"), text("200"), text("-4.5"), cell({ kind: "empty" })), 0)).toBe("number");
    expect(suggestColumnType(column(cell({ kind: "number", value: 12 }), text("7")), 0)).toBe("number");
    // Money amounts keep their written decimals; the value is exact.
    expect(suggestColumnType(column(text("-1200"), text("-85.40"), text("3200.00"), text("0.10")), 0)).toBe("number");
  });

  it("suggests Date only for real YYYY-MM-DD dates", () => {
    expect(suggestColumnType(column(text("2026-10-01"), text("2026-02-28"), cell({ kind: "empty" }), text("2024-02-29")), 0)).toBe("date");
    expect(suggestColumnType(column(text("0001-01-01"), text("0099-12-31"), text("0004-02-29")), 0), "years 1–99 are read as written").toBe("date");
    expect(suggestColumnType(column(text("0000-01-01")), 0)).toBe("text");
    expect(suggestColumnType(column(text("0099-02-29")), 0)).toBe("text");
    // Over Work's 64 rows the large-table profile takes dates from 1900-01-01.
    const dates = (rows: number) => Array.from({ length: rows }, () => [text("2026-10-01")]);
    expect(largeImport([{ rows: dates(64) }, { rows: [] }])).toBe(false);
    expect(largeImport([{ rows: dates(1) }, { rows: dates(65) }])).toBe(true);
    expect(suggestColumnType(dates(65), 0, true)).toBe("date");
    expect(suggestColumnType([...dates(65), [text("1900-01-01")], [text("9999-12-31")]], 0, true)).toBe("date");
    expect(suggestColumnType([...dates(65), [text("1899-12-31")]], 0, true)).toBe("text");
    expect(suggestColumnType([...dates(64), [text("1899-12-31")]], 0, false)).toBe("date");
    // Spreadsheet date and TRUE/FALSE cells arrive typed from the XLSX reader.
    const date = (value: string) => cell({ kind: "date", value });
    const yes = (value: boolean) => cell({ kind: "boolean", value });
    expect(suggestColumnType(column(date("2026-10-01"), cell({ kind: "empty" }), text("2026-10-02")), 0)).toBe("date");
    expect(suggestColumnType([...dates(65), [date("1899-12-31")]], 0, true)).toBe("text");
    expect(suggestColumnType(column(yes(true), yes(false), cell({ kind: "empty" })), 0)).toBe("boolean");
    expect(suggestColumnType(column(yes(true), text("x")), 0)).toBe("text");
    expect(suggestColumnType(column(yes(true), date("2026-10-01")), 0)).toBe("text");
    expect(suggestColumnType(column(yes(true), cell({ kind: "number", value: 1 })), 0)).toBe("text");
    for (const value of ["2026-02-30", "2025-02-29", "2026-13-01", "2026/10/01", "2026-1-5", "01-10-2026", "0000-01-01"]) {
      expect(suggestColumnType(column(text("2026-10-01"), text(value)), 0), value).toBe("text");
    }
    expect(suggestColumnType(column(text("2026-10-01"), text("12")), 0), "dates mixed with numbers").toBe("text");
  });

  it("keeps identifiers and ambiguous values as Text", () => {
    for (const value of ["00123", "0001700000000097", "1234567890123456", "1e5", "1,000", " 3", "TRUE", "2026-10-11", "PEN",
      "999999999999999.99", "123456789012345.123456789012345", "-0", "-0.00", "1.", ".5", "0.0000001", "0.00000010"]) {
      expect(suggestColumnType(column(text("1"), text(value)), 0), value).toBe("text");
    }
    expect(suggestColumnType(column(cell({ kind: "empty" })), 0)).toBe("text");
    expect(suggestColumnType(column(cell({ kind: "number", value: -0 })), 0)).toBe("text");
    expect(suggestColumnType(Array.from({ length: 65 }, () => [text("3")]), 0), "large lossless numeric sources suggest Number").toBe("number");
    expect(suggestColumnType(Array.from({ length: 64 }, () => [text("3")]), 0)).toBe("number");
    expect(suggestColumnType([], 0)).toBe("text");
  });

  it("renders preview values without inventing content", () => {
    expect(sourcePreviewText(undefined)).toBe("");
    expect(sourcePreviewText({ kind: "empty" })).toBe("");
    expect(sourcePreviewText({ kind: "boolean", value: false })).toBe("FALSE");
    expect(sourcePreviewText({ kind: "text", value: " PEN " })).toBe(" PEN ");
  });
});

describe("import refusal message", () => {
  it("explains beta size limits and damaged files in plain language, keeping the detail", () => {
    const limit = importRefusalMessage(new Error("project transfer is invalid: Text capacity requires one headered, default-style 8,406-row three-Text table"));
    expect(limit).toMatch(/^This file is outside what this beta can open: up to 32 sheets, each with up to 32 columns and 128 data rows \(1,024 rows in all\).*1–16 columns, up to 8,406 rows and 25,218 cells.*Nothing was imported\. \(Details: project transfer is invalid: Text capacity/);
    expect(importRefusalMessage(new Error("project transfer is invalid: CSV exceeds 8,406 row or column bounds"))).toMatch(/outside what this beta can open.*CSV exceeds/);
    expect(importRefusalMessage(new Error("project transfer is invalid: Missing ZIP end directory"))).toMatch(/^This file could not be read\./);
    expect(importRefusalMessage(new Error("something else"))).toBe("The spreadsheet could not be inspected. Nothing was imported. (Details: something else)");
    expect(importRefusalMessage(new Error("project transfer is invalid: Cell column exceeds profile"))).toMatch(/outside what this beta can open/);
    expect(importRefusalMessage(new Error("project transfer is invalid: Worksheet exceeds the bounded Text/Number capacity rectangle"))).toMatch(/outside what this beta can open/);
    expect(importRefusalMessage(new Error("project transfer is invalid: XML structure exceeds bounded profile"))).toMatch(/outside what this beta can open/);
    expect(importRefusalMessage(null)).toBe("The spreadsheet could not be inspected. Nothing was imported.");
    const typed = Object.assign(new Error("TableRows capacity exceeded: maximum 8406, attempted 8407"), { failure: { code: "capacity_exceeded" } });
    expect(importRefusalMessage(typed)).toMatch(/^This file is outside what this beta can open: .*Nothing was imported\. \(Details: TableRows capacity exceeded/);
    expect(importRefusalMessage(new Error("TableRows capacity exceeded: maximum 8406, attempted 8407"))).toMatch(/^This file is outside what this beta can open/);
    expect(importRefusalMessage(new Error("Server capacity exceeded"))).toBe("The spreadsheet could not be inspected. Nothing was imported. (Details: Server capacity exceeded)");
  });

  it("names the refused sheet and limit when Work reports a typed import capacity failure", () => {
    const failure = {
      code: "capacity_exceeded", current_revision: "r1", message: "capacity", diagnostics: [],
      limit: "table_rows", collection: "Orders", attempted: 200, maximum: 128,
    };
    const typed = Object.assign(new Error("capacity"), { failure });
    expect(importRefusalMessage(typed)).toBe(
      "This file is outside what this beta can open: the sheet “Orders” has at least 200 rows; Tachiko can import up to 128 rows per sheet. The workbook was not imported.",
    );
  });
});

describe("import confirmation errors", () => {
  it("explains working-size blockers from Work's inspection without guessing from the generic refusal", () => {
    const refusal = "The import was not applied. (Details: tracker operation rejected: blocking fidelity findings prevent import)";
    const finding: FidelityFinding = {
      category: "unsupported_safe_disabled", code: "cell_refused", location: "Mixed!B201",
      message: "Nonfinite XLSX Number", blocking: true,
    };
    const message = importConfirmationMessage(refusal, [finding]);
    expect(message).toMatch(/^A column could not be converted to Number/);
    expect(message).toContain("Mixed!B201: Nonfinite XLSX Number");
    expect(importConfirmationMessage(refusal)).toBe(refusal);
    expect(importConfirmationMessage(refusal, [{ ...finding, blocking: false }])).toBe(refusal);
    expect(importConfirmationMessage(refusal, [{ ...finding, message: "Unsupported source feature" }]))
      .toBe("The import was not applied. (Details: Mixed!B201: Unsupported source feature)");
    const unknown = "The import outcome is unknown; Refresh is required.";
    expect(importConfirmationMessage(unknown, [finding])).toBe(unknown);
  });

  it("explains known limits and conversion errors while retaining recovery truth", () => {
    expect(importConfirmationMessage("8,406-row capacity requires selected Text/Number fields and no extra columns")).toMatch(/^This file is outside/);
    expect(importConfirmationMessage("conversion requires an unambiguous finite decimal Number")).toMatch(/^A column could not be converted to Number/);
    for (const message of ["The import outcome is unknown; Refresh is required.", "The native runtime stopped unexpectedly.", "The opened work could not be confirmed."]) {
      expect(importConfirmationMessage(message)).toBe(message);
    }
  });
});

describe("import type choices", () => {
  it("can return to Auto after choosing another XLSX column type", () => {
    const suggestions: ImportColumnType[][] = [["text"]];
    const rows = [[cell({ kind: "number", value: 80 })], [text("high")]];
    const sheets = [{ rows }];
    const changed = chooseImportType(null, suggestions, 0, 0, "number");
    const restored = chooseImportType(changed, suggestions, 0, 0, "auto");

    expect(chosenImportTypes(restored, suggestions)).toEqual([["auto"]]);
    expect(importColumnTypes("xlsx", restored, suggestions, sheets)).toEqual([["auto"]]);
  });

  it("keeps Messy!B2:C4 as Text unless Number is chosen", () => {
    const rows = [["3", "200"], ["2", "500"], ["3", "200"]].map(row => row.map(value => ({
      ...text(value), style: { number_format: "@", bold: false, fill: null, wrap: false, border: false, alignment: null },
    })));
    const suggestions = [[suggestColumnType(rows, 0), suggestColumnType(rows, 1)]];
    const sheets = [{ rows }];

    expect(chosenImportTypes(null, suggestions)).toEqual([["text", "text"]]);
    expect(importColumnTypes("xlsx", null, suggestions, sheets)).toEqual([["text", "text"]]);

    const choice = chooseImportType(null, suggestions, 0, 0, "number");
    expect(importColumnTypes("xlsx", choice, suggestions, sheets)).toEqual([["number", "text"]]);
  });

  it("submits Auto only for untouched XLSX Text suggestions", () => {
    const suggestions: ImportColumnType[][] = [["text", "text", "number", "boolean", "date"], ["text", "text"]];
    const typed = cell({ kind: "number", value: 1 });
    const sheets = [
      { rows: [[typed, typed, typed], [text("mixed"), text("mixed")]] },
      { rows: [[text("identifier"), { ...typed, formula: "=1" }]] },
    ];
    const changed = chooseImportType(null, suggestions, 0, 1, "number");
    const restored = chooseImportType(changed, suggestions, 0, 1, "text");
    const choice = chooseImportType(restored, suggestions, 0, 2, "text");
    expect(chosenImportTypes(choice, suggestions)).toEqual([["text", "text", "text", "boolean", "date"], ["text", "text"]]);
    expect(importColumnTypes("xlsx", choice, suggestions, sheets)).toEqual([["auto", "text", "text", "boolean", "date"], ["text", "text"]]);
    expect(importColumnTypes("csv", choice, suggestions, sheets)).toEqual([["text", "text", "text", "boolean", "date"], ["text", "text"]]);
    expect(importColumnTypes("xlsx", choice, [["text", "number"]], sheets)).toEqual([["auto", "number"]]);
  });

  it("uses the current suggestions until the person chooses, and never an earlier inspection's choice", () => {
    const first: ImportColumnType[][] = [["text", "number"]];
    expect(chosenImportTypes(null, first)).toBe(first);
    const chosen = chooseImportType(null, first, 0, 1, "text");
    expect(chosenImportTypes(chosen, first)).toEqual([["text", "text"]]);
    expect(first).toEqual([["text", "number"]]);
    // A new inspection (new suggestions) starts from its own suggestions.
    const second: ImportColumnType[][] = [["number", "number"]];
    expect(chosenImportTypes(chosen, second)).toBe(second);
    expect(chosenImportTypes(chooseImportType(chosen, second, 0, 0, "date"), second)).toEqual([["date", "number"]]);
  });
});
