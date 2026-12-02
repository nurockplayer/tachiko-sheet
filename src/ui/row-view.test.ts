import { describe, expect, it } from "vitest";

import type { FieldProjection } from "../../public/core-kit/experimental-client.js";
import type { TableColumn, TableRow } from "./projection-access.js";
import { autoFitWidth, clampColumnWidth, columnWidthToPx, columnWidthToUnits, COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, pastePastVisibleRows, rowViewBlockRows, rowViewChoicesAllChecked, rowViewConditionError, rowViewDisplaySignature, rowViewFilterKeyAction, rowViewKeepingRows, rowViewOrder, rowViewPasteRefusal, rowViewRecordForOccurrence, rowViewSettingsForColumns, rowViewSettingsForFilter, rowViewWithWidth, rowViewValueChoices, type RowViewSettings } from "./row-view.js";

const columns: TableColumn[] = [
  { id: "c-name", key: "name", display_name: "Name", field_type: "text", required: true },
  { id: "c-price", key: "price", display_name: "Price", field_type: "number", required: true },
];

function field(entity: string, fieldId: string, stored: FieldProjection["stored"]): FieldProjection {
  return {
    target: { entity, field: fieldId },
    address: `tables/items/${entity}/${fieldId}`,
    stored,
    formula: null,
    calculated: null,
    diagnostics: [],
    editable_scalar: stored && stored.kind !== "reference" ? stored.kind : null,
  };
}

function row(
  entity: string,
  values: { name?: string; price?: number | null },
  blankFields: string[] = [],
): TableRow {
  const fields: FieldProjection[] = [];
  if (values.name !== undefined) fields.push(field(entity, "c-name", { kind: "text", value: values.name }));
  if (values.price !== undefined && values.price !== null) fields.push(field(entity, "c-price", { kind: "number", value: values.price }));
  return { id: entity, key: entity, blank_fields: blankFields, fields };
}

const alpha = row("alpha", { name: "Alpha", price: 10 });
const beta = row("beta", { name: "beta", price: 2 });
const gamma = row("gamma", { name: "Gamma", price: 1 });
const blankName = row("blank-name", { price: 5 }, ["c-name"]);
const blankPrice = row("blank-price", { name: "Delta" }, ["c-price"]);

describe("rowViewOrder", () => {
  it("sorts Number columns numerically and keeps blanks last in both directions", () => {
    const rows = [alpha, blankPrice, beta, gamma];
    expect(rowViewOrder(rows, columns, { sort: { field: "c-price", direction: "asc" } }).map(row => row.id))
      .toEqual(["gamma", "beta", "alpha", "blank-price"]);
    expect(rowViewOrder(rows, columns, { sort: { field: "c-price", direction: "desc" } }).map(row => row.id))
      .toEqual(["alpha", "beta", "gamma", "blank-price"]);
  });

  it.each([
    ["mdy", "12/31/2025", "1/2/2026"],
    ["dmy", "31/12/2025", "2/1/2026"],
    ["month_day_year", "Dec 31, 2025", "Jan 2, 2026"],
  ])("sorts %s dates by stored ISO value with blanks last", (_format, earlierDisplay, laterDisplay) => {
    const dateColumn: TableColumn = { id: "due", key: "due", display_name: "Due", field_type: "date", required: false };
    const dated = (id: string, value: string, display: string): TableRow => ({ id, key: id, fields: [{ ...field(id, "due", { kind: "date", value }), display }] });
    const rows = [dated("later", "2026-01-02", laterDisplay), { id: "blank", key: "blank", fields: [], blank_fields: ["due"] }, dated("earlier", "2025-12-31", earlierDisplay)];
    expect(rowViewOrder(rows, [dateColumn], { sort: { field: "due", direction: "asc" } }).map(row => row.id)).toEqual(["earlier", "later", "blank"]);
    expect(rowViewOrder(rows, [dateColumn], { sort: { field: "due", direction: "desc" } }).map(row => row.id)).toEqual(["later", "earlier", "blank"]);
  });

  it("sorts Date formulas and stored dates together by date under day-first display", () => {
    const due: TableColumn = { id: "due", key: "due", display_name: "Due", field_type: "date", required: false };
    const formula = (id: string, source: string, value: string, serial: number, display: string): TableRow => ({
      id, key: id, fields: [{
        ...field(id, "due", null), formula: { source }, display,
        calculated: { status: "value", value: serial, result: { kind: "date", value } },
      }],
    });
    const late = formula("late", "DATE(2026,12,1)", "2026-12-01", 46357, "1/12/2026");
    const early = formula("early", "DATE(2025,1,5)", "2025-01-05", 45662, "5/1/2025");
    const stored = { id: "stored", key: "stored", fields: [
      { ...field("stored", "due", { kind: "date", value: "2026-02-03" }), display: "3/2/2026" },
    ] };
    const rows = [late, stored, early];
    expect(rowViewOrder(rows, [due], { sort: { field: "due", direction: "asc" } })).toEqual([early, stored, late]);
    expect(rowViewOrder(rows, [due], { sort: { field: "due", direction: "desc" } })).toEqual([late, stored, early]);
  });

  it("sorts Text like a spreadsheet and keeps blank or empty text last both ways", () => {
    const decimal = row("decimal", { name: "item 10", price: 10 });
    const single = row("single", { name: "item 2", price: 20 });
    const empty = row("empty", { name: "" });
    const rows = [decimal, blankName, single, empty];
    expect(rowViewOrder(rows, columns, { sort: { field: "c-name", direction: "asc" } }).map(row => row.id))
      .toEqual(["single", "decimal", "blank-name", "empty"]);
    expect(rowViewOrder(rows, columns, { sort: { field: "c-name", direction: "desc" } }).map(row => row.id))
      .toEqual(["decimal", "single", "blank-name", "empty"]);
    expect(rowViewOrder([row("lower", { name: "alpha" }), row("upper", { name: "Alpha" })], columns,
      { sort: { field: "c-name", direction: "asc" } }).map(row => row.id))
      .toEqual(["lower", "upper"]);
  });

  it("is stable for equal values and leaves the original order without settings", () => {
    const first = row("first", { name: "Same", price: 1 });
    const second = row("second", { name: "same", price: 1 });
    const rows = [first, blankName, second];
    expect(rowViewOrder(rows, columns)).toEqual(rows);
    expect(rowViewOrder(rows, columns, { sort: { field: "c-price", direction: "asc" } }).map(row => row.id))
      .toEqual(["first", "second", "blank-name"]);
  });

  it("filters on the displayed text without case sensitivity and trims the query", () => {
    const rows = [alpha, beta, gamma];
    expect(rowViewOrder(rows, columns, { filters: [{ field: "c-name", kind: "contains" as const, text: "  BET " }] }).map(row => row.id))
      .toEqual(["beta"]);
    expect(rowViewOrder(rows, columns, { filters: [{ field: "c-name", kind: "contains" as const, text: "   " }] })).toEqual(rows);
  });

  it("keeps edited or added rows visible even when they stop matching the filter", () => {
    const kept = new Set(["beta"]);
    expect(rowViewOrder([alpha, beta, gamma], columns, {
      filters: [{ field: "c-name", kind: "contains" as const, text: "alpha" }],
      kept,
    }).map(row => row.id)).toEqual(["alpha", "beta"]);
  });
});

describe("multiple filters", () => {
  const dateColumn: TableColumn = { id: "due", key: "due", display_name: "Due", field_type: "date", required: false };
  const dated = { ...alpha, fields: [...alpha.fields, field("alpha", "due", { kind: "date", value: "2026-04-10" })] };
  it("ANDs displayed values and numeric comparisons, excluding blanks even for not equal", () => {
    expect(rowViewOrder([alpha, beta, blankPrice], columns, { filters: [
      { field: "c-name", kind: "values", values: ["Alpha", "Delta"] },
      { field: "c-price", kind: "number", op: "<>", value: 2 },
    ] }).map(row => row.id)).toEqual(["alpha"]);
    expect(rowViewOrder([alpha, beta, blankPrice], columns, { filters: [{ field: "c-price", kind: "number", op: ">=", value: 10 }] }).map(row => row.id)).toEqual(["alpha"]);
  });
  it("compares stored dates and excludes missing dates", () => {
    expect(rowViewOrder([dated, beta], [...columns, dateColumn], { filters: [{ field: "due", kind: "date", op: ">=", value: "2026-04-01" }] }).map(row => row.id)).toEqual(["alpha"]);
    expect(rowViewOrder([dated, beta], [...columns, dateColumn], { filters: [{ field: "due", kind: "date", op: "<>", value: "2026-04-10" }] })).toEqual([]);
  });
  it("compares a Date formula using its tagged date value", () => {
    const formula: TableRow = { ...beta, fields: [...beta.fields, {
      ...field("beta", "due", null), formula: { source: "DATE(2026,12,1)" },
      calculated: { status: "value", value: 46357, result: { kind: "date", value: "2026-12-01" } },
    }] };
    expect(rowViewOrder([dated, formula], [...columns, dateColumn], {
      filters: [{ field: "due", kind: "date", op: ">=", value: "2026-12-01" }],
    }).map(row => row.id)).toEqual(["beta"]);
  });
  it("sorts distinct displayed choices with blank first and reports truncation", () => {
    expect(rowViewValueChoices([beta, blankName, alpha, alpha], columns[0]!, 2)).toEqual({ values: ["", "Alpha"], truncated: true });
  });
  it("drops only the removed column filter and invalidates kept rows", () => {
    const settings: RowViewSettings = { filters: [{ field: "c-name", kind: "contains", text: "a" }, { field: "c-price", kind: "number", op: ">=", value: 2 }], kept: new Set(["beta"]) };
    expect(rowViewSettingsForColumns(settings, new Set(["c-name"])).filters).toEqual([settings.filters![0]]);
    expect(rowViewSettingsForColumns(settings, new Set(["c-name"])).kept).toBeUndefined();
    expect(rowViewDisplaySignature(settings)).toBe(rowViewDisplaySignature({ filters: [...settings.filters!].reverse() }));
  });
});

describe("pastePastVisibleRows", () => {
  it("separates a paste that ends inside the visible rows from one that runs past them", () => {
    expect(pastePastVisibleRows(0, 2, 2)).toBe(false);
    expect(pastePastVisibleRows(1, 2, 2)).toBe(true);
    expect(pastePastVisibleRows(0, 3, 2)).toBe(true);
  });
});

describe("rowViewPasteRefusal", () => {
  it("refuses a paste past the last displayed row only while sorted or filtered", () => {
    expect(rowViewPasteRefusal({}, 0, 2, 3)).toBe(null);
    expect(rowViewPasteRefusal({}, 2, 2, 3)).toBe(null);
    expect(rowViewPasteRefusal({ sort: { field: "c-name", direction: "asc" } }, 2, 2, 3))
      .toBe("Clear the sort to paste past the last row.");
    expect(rowViewPasteRefusal({ filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] }, 2, 2, 3))
      .toBe("Clear the filter to paste past the visible rows.");
    expect(rowViewPasteRefusal({ sort: { field: "c-name", direction: "asc" }, filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] }, 2, 2, 3))
      .toBe("Clear the sort and filter to paste past the visible rows.");
  });

  it("allows a paste that ends on the last displayed row", () => {
    const settings = { sort: { field: "c-name", direction: "asc" as const }, filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] };
    expect(rowViewPasteRefusal(settings, 0, 2, 2)).toBe(null);
    expect(rowViewPasteRefusal(settings, 1, 2, 3)).toBe(null);
  });


});

describe("rowViewRecordForOccurrence", () => {
  const installed = { occurrence: "occ-1", byCollection: { items: { sort: { field: "c-name", direction: "asc" as const } } } };

  it("keeps settings while the projection is temporarily missing", () => {
    expect(rowViewRecordForOccurrence(installed, undefined)).toBe(installed);
    expect(rowViewRecordForOccurrence(installed, null)).toBe(installed);
    expect(rowViewRecordForOccurrence(installed, "occ-1")).toBe(installed);
  });

  it("clears settings only for a different confirmed occurrence", () => {
    expect(rowViewRecordForOccurrence(installed, "occ-2")).toEqual({ occurrence: "occ-2", byCollection: {} });
    expect(rowViewRecordForOccurrence({ occurrence: null, byCollection: {} }, "occ-1")).toEqual({ occurrence: "occ-1", byCollection: {} });
  });
});

describe("rowViewSettingsForColumns", () => {
  it("drops settings that reference a removed column", () => {
    const settings = { sort: { field: "c-name", direction: "asc" as const }, filters: [{ field: "c-price", kind: "contains" as const, text: "1" }], kept: new Set(["alpha"]) };
    expect(rowViewSettingsForColumns(settings, new Set(["c-price"]))).toEqual({
      sort: undefined, filters: [{ field: "c-price", kind: "contains" as const, text: "1" }], kept: new Set(["alpha"]),
    });
    expect(rowViewSettingsForColumns(settings, new Set(["c-name"]))).toEqual({
      sort: { field: "c-name", direction: "asc" }, filters: undefined, kept: undefined,
    });
  });

  it("keeps settings through a rename, which leaves the id unchanged", () => {
    const settings = { sort: { field: "c-name", direction: "asc" as const }, filters: [{ field: "c-price", kind: "contains" as const, text: "1" }], kept: new Set(["alpha"]) };
    expect(rowViewSettingsForColumns(settings, new Set(["c-name", "c-price"]))).toBe(settings);
  });
});

describe("confirmed insertion visibility", () => {
  const added = row("added", { name: "Zeta", price: 99 });
  const filtered = { filters: [{ field: "c-name", kind: "contains" as const, text: "alpha" }] };

  it("keeps a reported inserted row visible under the active filter", () => {
    const settings = rowViewKeepingRows(filtered, ["added"]);
    expect(settings.kept).toEqual(new Set(["added"]));
    expect(rowViewOrder([alpha, added], columns, settings).map(row => row.id)).toEqual(["alpha", "added"]);
  });

  it("keeps nothing when no filter is active", () => {
    expect(rowViewKeepingRows({}, ["added"])).toEqual({});
  });

  it("keeps nothing when the publication named no row", () => {
    expect(rowViewKeepingRows(filtered, []).kept).toBeUndefined();
  });

  it("survives a table switch and back", () => {
    const tableA = rowViewKeepingRows(filtered, ["added"]);
    const record = { occurrence: "occ-1", byCollection: { a: tableA, b: { sort: { field: "c-name", direction: "asc" as const } } } };
    // Switching tables and returning to the same occurrence keeps A's entry.
    const returned = rowViewRecordForOccurrence(record, "occ-1");
    expect(rowViewOrder([alpha, added], columns, returned.byCollection.a!).map(row => row.id)).toEqual(["alpha", "added"]);
    // A different confirmed occurrence clears it.
    expect(rowViewRecordForOccurrence(record, "occ-2").byCollection.a).toBeUndefined();
  });

  it("is discarded when the filter changes or is cleared, but kept when re-applied unchanged", () => {
    const settings = rowViewKeepingRows(filtered, ["added"]);
    expect(rowViewSettingsForFilter(settings, "c-name", { field: "c-name", kind: "contains", text: "alpha" }).kept).toBe(settings.kept);
    expect(rowViewSettingsForFilter(settings, "c-name", { field: "c-name", kind: "contains", text: "beta" }).kept).toBeUndefined();
    expect(rowViewSettingsForFilter(settings, "c-name", null).kept).toBeUndefined();
  });
});

describe("rowViewDisplaySignature", () => {
  it("changes when the sort field or direction changes, so a selection is cleared", () => {
    const ascending = rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" } });
    expect(rowViewDisplaySignature({ sort: { field: "c-name", direction: "desc" } })).not.toBe(ascending);
    expect(rowViewDisplaySignature({ sort: { field: "c-price", direction: "asc" } })).not.toBe(ascending);
    expect(rowViewDisplaySignature({})).not.toBe(ascending);
    expect(rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" } })).toBe(ascending);
  });

  it("changes with the filter and keeps the sort and filter apart", () => {
    const filtered = rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" }, filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] });
    expect(rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" } })).not.toBe(filtered);
    expect(rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" }, filters: [{ field: "c-name", kind: "contains" as const, text: "b" }] })).not.toBe(filtered);
    expect(rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" }, filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] })).toBe(filtered);
    // Each part is delimited, so a filter text cannot impersonate a sort.
    expect(rowViewDisplaySignature({ filters: [{ field: "c-name", kind: "contains" as const, text: "asc" }] }))
      .not.toBe(rowViewDisplaySignature({ sort: { field: "c-name", direction: "asc" } }));
  });

  it("ignores column widths, so resizing keeps the cell selection", () => {
    const sorted: RowViewSettings = { sort: { field: "c-name", direction: "asc" } };
    const sized: RowViewSettings = { ...sorted, widths: { "c-name": 240 } };
    expect(rowViewDisplaySignature(sized)).toBe(rowViewDisplaySignature(sorted));
  });
});

describe("rowViewBlockRows", () => {
  it("addresses the displayed rows, not the stored order", () => {
    const a = row("a", { name: "Apple" });
    const b = row("b", { name: "Banana" });
    const c = row("c", { name: "Cherry" });
    const sorted = rowViewOrder([c, a, b], columns, { sort: { field: "c-name", direction: "asc" } });
    expect(sorted.map(row => row.id)).toEqual(["a", "b", "c"]);
    // Paste two rows from the first displayed row: targets A then B.
    expect(rowViewBlockRows(sorted, 0, 2).map(row => row.id)).toEqual(["a", "b"]);
    // Clearing the first displayed row targets A, never the stored first row C.
    expect(rowViewBlockRows(sorted, 0, 1).map(row => row.id)).toEqual(["a"]);
  });
});

describe("column widths", () => {
  it("clamps a dragged width to whole pixels inside the allowed range", () => {
    expect(clampColumnWidth(120.4)).toBe(120);
    expect(clampColumnWidth(120.6)).toBe(121);
    expect(clampColumnWidth(10)).toBe(COLUMN_WIDTH_MIN);
    expect(clampColumnWidth(5000)).toBe(COLUMN_WIDTH_MAX);
  });

  it("sets one column width and keeps the same settings object for an unchanged width", () => {
    const settings: RowViewSettings = { sort: { field: "c-name", direction: "asc" } };
    const sized = rowViewWithWidth(settings, "c-name", 240);
    expect(sized.widths).toEqual({ "c-name": 240 });
    expect(settings.widths).toBeUndefined();
    expect(rowViewWithWidth(sized, "c-name", 240)).toBe(sized);
    expect(rowViewWithWidth(sized, "c-name", 300).widths).toEqual({ "c-name": 300 });
    expect(rowViewWithWidth(sized, "c-price", 80).widths).toEqual({ "c-name": 240, "c-price": 80 });
  });

  it("drops the width of a removed column and keeps settings identity otherwise", () => {
    const settings: RowViewSettings = { widths: { "c-name": 240, "c-price": 80 } };
    expect(rowViewSettingsForColumns(settings, new Set(["c-name", "c-price"]))).toBe(settings);
    expect(rowViewSettingsForColumns(settings, new Set(["c-name"]))).toEqual({ widths: { "c-name": 240 } });
    expect(rowViewSettingsForColumns(settings, new Set())).toEqual({ widths: undefined });
  });

  it("fits the header or the widest text plus padding", () => {
    const measure = (text: string) => text.length * 7;
    // The cell text is wider than the header plus its markers.
    expect(autoFitWidth(["Alpha", "A much longer value"], "Name", measure)).toBe(19 * 7 + 22);
    // Without text, the header keeps room for the sort/filter markers and menu.
    expect(autoFitWidth([], "Name", measure)).toBe(4 * 7 + 28 + 22);
    // A header longer than every value drives the width.
    expect(autoFitWidth(["id"], "A rather long column heading", measure)).toBe(28 * 7 + 28 + 22);
    expect(autoFitWidth(["x".repeat(200)], "Name", measure)).toBe(COLUMN_WIDTH_MAX);
  });
});

describe("rowViewFilterKeyAction", () => {
  it("applies on a typed Enter and cancels on Escape", () => {
    expect(rowViewFilterKeyAction({ key: "Enter" })).toBe("apply");
    expect(rowViewFilterKeyAction({ key: "Escape" })).toBe("cancel");
  });

  it("does nothing for an IME composition key", () => {
    expect(rowViewFilterKeyAction({ key: "Enter", composing: true })).toBe(null);
    expect(rowViewFilterKeyAction({ key: "Enter", keyCode: 229 })).toBe(null);
    expect(rowViewFilterKeyAction({ key: "p" })).toBe(null);
  });
});

describe("rowViewChoicesAllChecked", () => {
  it("compares membership, not counts", () => {
    expect(rowViewChoicesAllChecked({ values: ["B", "C"], truncated: false }, ["A", "B"])).toBe(false);
    expect(rowViewChoicesAllChecked({ values: ["B", "C"], truncated: false }, ["C", "B"])).toBe(true);
    expect(rowViewChoicesAllChecked({ values: ["B", "C"], truncated: false }, ["A", "B", "C"])).toBe(true);
  });

  it("never treats a truncated list as complete", () => {
    expect(rowViewChoicesAllChecked({ values: ["B"], truncated: true }, ["B"])).toBe(false);
  });
});

describe("rowViewConditionError", () => {
  it("asks for a whole date, not text kept from Contains", () => {
    expect(rowViewConditionError("date", "2026-11-07")).toBe(null);
    expect(rowViewConditionError("date", "2026")).toBe("Enter a date.");
    expect(rowViewConditionError("date", "")).toBe("Enter a date.");
  });

  it("asks for a finite number", () => {
    expect(rowViewConditionError("number", "1.5")).toBe(null);
    expect(rowViewConditionError("number", " ")).toBe("Enter a number.");
    expect(rowViewConditionError("number", "abc")).toBe("Enter a number.");
  });
});


describe("column width units", () => {
  it("round trips every allowed pixel width", () => {
    for (let px = COLUMN_WIDTH_MIN; px <= COLUMN_WIDTH_MAX; px++) {
      expect(columnWidthToPx(columnWidthToUnits(px))).toBe(px);
    }
  });
});


describe("freeze view state", () => {
  it("survives view edits without changing row order, signature or another occurrence", () => {
    const settings: RowViewSettings = { freezeFirstColumn: true };
    expect(rowViewOrder([alpha, beta], columns, settings)).toEqual([alpha, beta]);
    expect(rowViewDisplaySignature(settings)).toBe(rowViewDisplaySignature({}));
    expect(rowViewWithWidth(settings, "c-name", 240).freezeFirstColumn).toBe(true);
    expect(rowViewSettingsForColumns(settings, new Set(["c-name"])).freezeFirstColumn).toBe(true);
    const record = { occurrence: "one", byCollection: { table: settings } };
    expect(rowViewRecordForOccurrence(record, "two").byCollection).toEqual({});
  });
});
