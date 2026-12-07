import { describe, expect, it } from "vitest";
import type { FieldProjection } from "../../public/core-kit/experimental-client.js";
import type { TableColumn, TableRow } from "./projection-access.js";
import { cellDisplay, fieldClipboardText, fieldDisplay, formatNumber, formatNumberFor, seedTextOf } from "./field-display.js";

describe("field display", () => {
  it("shows Work's formula error with the failure marker and diagnostic even without display", () => {
    const field: FieldProjection = {
      target: { entity: "e1", field: "result" }, address: "e1.result",
      stored: null, formula: { source: "1/0" },
      calculated: { status: "failure", code: "division_by_zero", message: "#DIV/0!" },
      diagnostics: [], editable_scalar: null,
    };
    expect(fieldDisplay(field)).toEqual({
      text: "#DIV/0!", tone: "warning", calculationFailed: true, title: "division_by_zero: #DIV/0!",
    });
  });

  it("shows an unformatted number to 15 significant digits, as other spreadsheets do", () => {
    expect(formatNumber(1455.7999999999997)).toBe("1455.8");
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
    expect(formatNumber(-85.4)).toBe("-85.4");
    expect(formatNumber(3200)).toBe("3200");
    expect(formatNumber(123456789012.345)).toBe("123456789012.345");
    expect(formatNumber(1e21)).toBe("1e+21");
    expect(formatNumber(0.000001234)).toBe("0.000001234");
    expect(formatNumberFor(1455.7999999999997, undefined)).toBe("1455.8");
    // A finite value never shows as Infinity, even where rounding overflows.
    expect(formatNumber(Number.MAX_VALUE)).toBe(String(Number.MAX_VALUE));
    expect(formatNumber(-Number.MAX_VALUE)).toBe(String(-Number.MAX_VALUE));
    const field: FieldProjection = {
      target: { entity: "e1", field: "total" }, address: "e1.total",
      stored: null, formula: null, calculated: { status: "value", value: 0.1 + 0.2 },
      diagnostics: [], editable_scalar: null,
    } as unknown as FieldProjection;
    const row: TableRow = { id: "e1", key: "e1", fields: [field] };
    const column: TableColumn = { id: "total", key: "total", display_name: "Total", field_type: "number", required: true };
    expect(cellDisplay(row, column).text).toBe("0.3");
    // Copy and the editor seed keep Work's exact value.
    expect(fieldClipboardText(field)).toBe(String(0.1 + 0.2));
    expect(seedTextOf(field)).toBe("0.30000000000000004");
    const stored = { ...field, stored: { kind: "number", value: 1455.7999999999997 }, calculated: null } as unknown as FieldProjection;
    expect(seedTextOf(stored)).toBe("1455.7999999999997");
  });

  it("shows Work date text while editing and copying the ISO value", () => {
    const field: FieldProjection = {
      target: { entity: "e1", field: "date" }, address: "e1.date",
      stored: { kind: "date", value: "2026-11-07" }, display: "Nov 7, 2026",
      formula: null, calculated: null, diagnostics: [], editable_scalar: "date",
    };
    const row: TableRow = { id: "e1", key: "e1", fields: [field] };
    const column: TableColumn = { id: "date", key: "date", display_name: "Date", field_type: "date", required: true };
    expect(cellDisplay(row, column).text).toBe("Nov 7, 2026");
    expect(fieldClipboardText(field)).toBe("2026-11-07");
    expect(seedTextOf(field)).toBe("2026-11-07");
    expect(cellDisplay({ ...row, fields: [{ ...field, display: undefined }] }, column).text).toBe("2026-11-07");
  });

  it("copies the tagged Text and Date formula values", () => {
    const field: FieldProjection = {
      target: { entity: "e1", field: "result" }, address: "e1.result",
      stored: null, formula: { source: '"Acme"' },
      calculated: { status: "value", value: 0, result: { kind: "text", value: "Acme" } },
      diagnostics: [], editable_scalar: null,
    };
    expect(fieldClipboardText(field)).toBe("Acme");
    expect(fieldClipboardText({
      ...field, formula: { source: "DATE(2026,12,1)" },
      calculated: { status: "value", value: 46357, result: { kind: "date", value: "2026-12-01" } },
    })).toBe("2026-12-01");
  });

  it("uses the column number format for cell display", () => {
    const field: FieldProjection = {
      target: { entity: "e1", field: "amount" }, address: "e1.amount",
      stored: { kind: "number", value: 1234.5 }, formula: null, calculated: null,
      diagnostics: [], editable_scalar: "number", display: "different",
    };
    const row: TableRow = { id: "e1", key: "e1", fields: [field] };
    const column: TableColumn = {
      id: "amount", key: "amount", display_name: "Amount", field_type: "number", required: true,
      number_format: { decimals: 2, kind: { type: "plain" }, thousands_separator: true },
    };
    expect(cellDisplay(row, column).text).toBe("1,234.50");
  });

  it.each([[0.375, "09:00"], [13 / 24, "13:00"]] as const)("shows Work's time display for %s", (value, display) => {
    const field: FieldProjection = {
      target: { entity: "e1", field: "start" }, address: "e1.start",
      stored: { kind: "number", value }, formula: null, calculated: null,
      diagnostics: [], editable_scalar: "number", display,
    };
    const row: TableRow = { id: "e1", key: "e1", fields: [field] };
    const column: TableColumn = {
      id: "start", key: "start", display_name: "Start", field_type: "number", required: true,
      number_format: { decimals: 0, kind: { type: "time", pattern: "hh:mm" }, thousands_separator: false },
    };
    expect(cellDisplay(row, column).text).toBe(display);
  });
});
