import { describe, expect, it } from "vitest";
import { formulaPastePlan, valuelessFormulaPasteRefusal, type CopiedFormula } from "./formula-paste.js";
import { rectangle } from "./clipboard.js";
import { fieldClipboardText } from "./field-display.js";
import type { TableColumn, TableRow } from "./projection-access.js";

const column = (id: string): TableColumn => ({ id, key: id, display_name: id, field_type: "text", required: false });
const columns = [column("a"), column("b")];

function row(index: number, values: Record<string, string>, formulas: string[] = []): TableRow {
  return {
    id: `row-${index}`,
    key: `row-${index}`,
    fields: Object.entries(values).map(([field, value]) => ({
      target: { entity: `entity-${index}`, field },
      address: `${index}.${field}`,
      stored: { kind: "text" as const, value },
      formula: formulas.includes(field) ? { source: `=${field}${index + 1}*2` } : null,
      calculated: null,
      diagnostics: [],
      // Work projects a formula cell with no editable scalar (scalar_kind of a formula is None).
      editable_scalar: formulas.includes(field) ? null : "text" as const,
    })),
  };
}

const copied: CopiedFormula = { entity: "entity-0", field: "a", formula: "=a1*2", text: "2" };
const cell = (rowIndex: number, columnIndex = 0) => rectangle({ row: rowIndex, column: columnIndex }, { row: rowIndex, column: columnIndex });

describe("formula paste planning", () => {
  it("plans one destination below the source with relative rows", () => {
    const rows = [row(0, { a: "2" }, ["a"]), row(1, { a: "3" }), row(2, { a: "4" })];
    expect(formulaPastePlan(rows, [columns[0]!], cell(1), copied)).toEqual({
      kind: "formula",
      request: {
        source: { entity: "entity-0", field: "a" },
        destinations: [{ entity: "entity-1", field: "a" }],
        fixed_references: [], relative_rows: false, relative_columns: false,
      },
      count: 1,
    });
  });

  it("fills every selected row and skips the source's own row", () => {
    const rows = [row(0, { a: "2" }, ["a"]), row(1, { a: "3" }), row(2, { a: "4" })];
    expect(formulaPastePlan(rows, [columns[0]!], rectangle({ row: 0, column: 0 }, { row: 2, column: 0 }), copied)).toMatchObject({
      kind: "formula",
      request: { destinations: [{ entity: "entity-1", field: "a" }, { entity: "entity-2", field: "a" }] },
      count: 2,
    });
  });

  it("replaces a destination's existing formula", () => {
    const rows = [row(0, { a: "2" }, ["a"]), row(1, { a: "3" }, ["a"])];
    expect(formulaPastePlan(rows, [columns[0]!], cell(1), copied)).toMatchObject({ kind: "formula", count: 1 });
  });

  it("is unchanged when only the source's own row is selected", () => {
    const rows = [row(0, { a: "2" }, ["a"]), row(1, { a: "3" })];
    expect(formulaPastePlan(rows, [columns[0]!], cell(0), copied)).toEqual({ kind: "unchanged" });
  });

  it("routes a copied formula into another column as a value with an explanation", () => {
    const rows = [row(0, { a: "2", b: "x" }, ["a"]), row(1, { a: "3", b: "y" })];
    expect(formulaPastePlan(rows, columns, cell(1, 1), copied)).toEqual({
      kind: "cross-column-value",
      message: "Pasted the value because the formula cannot be moved to that column.",
    });
  });

  it.each([
    { reason: "a calculation error", calculated: { status: "failure", code: "division_by_zero", message: "#DIV/0!" } },
    { reason: "a missing calculation", calculated: null },
  ] as const)("preserves a populated Number cell when the copied formula has $reason", ({ calculated }) => {
    const formula = "=1/0";
    const source = row(0, { a: "" }, ["a"]);
    const sourceField = { ...source.fields[0]!, stored: null, formula: { source: formula }, calculated };
    const destination = row(1, { b: "9" });
    const rows: TableRow[] = [
      { ...source, fields: [sourceField] },
      { ...destination, fields: [{ ...destination.fields[0]!, stored: { kind: "number", value: 9 }, editable_scalar: "number" }] },
    ];
    const destinationColumns = [columns[0]!, { ...columns[1]!, field_type: "number" }];
    const text = fieldClipboardText(sourceField);
    expect(text).toBe("");
    expect(() => formulaPastePlan(rows, destinationColumns, cell(1, 1), { ...copied, formula, text, calculationUnavailable: true }))
      .toThrow("The copied formula has no value to paste into that column. Nothing was pasted.");
  });

  it("refuses a valueless copied formula in another column when its source row is filtered out", () => {
    const destination = row(1, { b: "9" });
    const rows: TableRow[] = [{ ...destination, fields: [{ ...destination.fields[0]!, stored: { kind: "number", value: 9 }, editable_scalar: "number" }] }];
    const destinationColumns = [columns[0]!, { ...columns[1]!, field_type: "number" }];
    expect(() => formulaPastePlan(rows, destinationColumns, cell(0, 1), { ...copied, formula: "=1/0", text: "", calculationUnavailable: true }, false))
      .toThrow("The copied formula has no value to paste into that column. Nothing was pasted.");
  });

  it("refuses a valueless copied formula across columns or in its own column when its source row is filtered out", () => {
    const rows: TableRow[] = [row(1, { a: "9", b: "9" })];
    const valueless = { ...copied, formula: "=1/0", text: "", calculationUnavailable: true };
    expect(() => formulaPastePlan(rows, columns, rectangle({ row: 0, column: 0 }, { row: 0, column: 1 }), valueless, false))
      .toThrow("The copied formula has no value to paste. Nothing was pasted.");
    expect(() => formulaPastePlan(rows, columns, cell(0, 0), valueless, false))
      .toThrow("The copied formula has no value to paste. Nothing was pasted.");
  });

  it('pastes the successful result of ="" as empty Text over a populated Text cell', () => {
    const formula = '=""';
    const source = row(0, { a: "" }, ["a"]);
    const sourceField = {
      ...source.fields[0]!, stored: null, formula: { source: formula },
      calculated: { status: "value", value: 0, result: { kind: "text", value: "" } } as const,
    };
    const rows = [{ ...source, fields: [sourceField] }, row(1, { b: "old text" })];
    const text = fieldClipboardText(sourceField);
    expect(text).toBe("");
    expect(formulaPastePlan(rows, columns, cell(1, 1), { ...copied, formula, text })).toEqual({
      kind: "cross-column-value",
      message: "Pasted the value because the formula cannot be moved to that column.",
      input: { kind: "text", value: "" },
    });
  });

  it("leaves an ordinary paste alone for a wider area, a changed formula or an unknown row", () => {
    const rows = [row(0, { a: "2", b: "x" }, ["a"]), row(1, { a: "3", b: "y" })];
    expect(formulaPastePlan(rows, columns, rectangle({ row: 1, column: 0 }, { row: 1, column: 1 }), copied)).toBeNull();
    expect(formulaPastePlan(rows, columns, cell(1), { ...copied, formula: "=b1*2" })).toBeNull();
    expect(formulaPastePlan(rows, columns, cell(1), { ...copied, entity: "entity-gone" })).toBeNull();
    expect(formulaPastePlan(rows, columns, null, copied)).toBeNull();
  });

  it("refuses a formula paste while the view is sorted or filtered", () => {
    const rows = [row(0, { a: "2" }, ["a"]), row(1, { a: "3" })];
    expect(() => formulaPastePlan(rows, [columns[0]!], cell(1), copied, false))
      .toThrow("Clear the sort and filter to paste a formula. Nothing was pasted.");
  });

  it("refuses a non-editable destination", () => {
    const rows = [row(0, { a: "2" }, ["a"]), { ...row(1, { a: "3" }), fields: row(1, { a: "3" }).fields.map(field => ({ ...field, editable_scalar: undefined })) }];
    expect(() => formulaPastePlan(rows as never, [columns[0]!], cell(1), copied))
      .toThrow("The paste range includes a calculated or non-editable cell. Nothing was pasted.");
  });

  it("refuses a destination range above 100,000 cells", () => {
    const rows = Array.from({ length: 100_002 }, (_, index) => row(index, { a: String(index) }, index === 0 ? ["a"] : []));
    expect(formulaPastePlan(rows, [columns[0]!], rectangle({ row: 0, column: 0 }, { row: 100_000, column: 0 }), copied)).toMatchObject({ kind: "formula", count: 100_000 });
    expect(() => formulaPastePlan(rows, [columns[0]!], rectangle({ row: 0, column: 0 }, { row: 100_001, column: 0 }), copied))
      .toThrow("The paste range exceeds the 100,000-cell limit. Nothing was pasted.");
  });
});

describe("valueless formula paste refusal", () => {
  it("refuses Paste Values and Transpose of a copied formula without a value, and nothing else", () => {
    const valueless = { ...copied, text: "", calculationUnavailable: true };
    expect(valuelessFormulaPasteRefusal(valueless, true)).toBe("The copied formula has no value to paste. Nothing was pasted.");
    expect(valuelessFormulaPasteRefusal(valueless, false)).toBeNull();
    expect(valuelessFormulaPasteRefusal(copied, true)).toBeNull();
    expect(valuelessFormulaPasteRefusal(null, true)).toBeNull();
  });
});
