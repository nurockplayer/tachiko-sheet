import { describe, expect, it } from "vitest";

import type { FieldProjection } from "../../public/core-kit/experimental-client.js";
import type { TableColumn, TableRow } from "./projection-access.js";
import { autoFitWidth, clampColumnWidth, columnWidthToPx, columnWidthToUnits, COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, pastePastVisibleRows, rowViewBlockRows, rowViewChoicesAllChecked, rowViewConditionError, rowViewDisplaySignature, rowViewFilterKeyAction, rowViewKeepingRows, rowViewOrder, rowViewPasteRefusal, rowViewRecordForOccurrence, rowViewSettingsForColumns, rowViewSettingsForFilter, rowViewWithWidth, rowViewValueChoices, storedSortRequest, updateGridViewRecord, type RowViewSettings } from "./row-view.js";

const columns: TableColumn[] = [
  { id: "c-name", key: "name", display_name: "Name", field_type: "text", required: true },
  { id: "c-price", key: "price", display_name: "Price", field_type: "number", required: true },
];

it("maps the selected column, current revision, filters and kept rows to a stored sort", () => {
  expect(storedSortRequest("rev-7", "items", columns[1]!.id, "desc", {
    filters: [
      { field: "c-name", kind: "contains", text: "bolt" },
      { field: "c-price", kind: "values", values: ["", "#DIV/0!"] },
      { field: "c-price", kind: "number", op: ">=", value: 2 },
      { field: "c-date", kind: "date", op: "<", value: "2026-12-04" },
    ],
    kept: new Set(["alpha", "beta"]),
  })).toEqual({
    type: "sort_table",
    expected_revision: "rev-7",
    collection: "items",
    sort: [{ field: "c-price", direction: "desc", text_order: "natural" }],
    filters: [
      { field: "c-name", kind: "display_contains", value: "bolt" },
      { field: "c-price", kind: "display_in", values: ["", "#DIV/0!"] },
      { field: "c-price", kind: "number_compare", op: ">=", value: 2 },
      { field: "c-date", kind: "date_compare", op: "<", value: "2026-12-04" },
    ],
    keep_entities: ["alpha", "beta"],
  });
});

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
  it("leaves rows in Work's stored order without filters", () => {
    const rows = [gamma, blankName, alpha];
    expect(rowViewOrder(rows, columns)).toEqual(rows);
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
  it("refuses a paste past the last displayed row only while filtered", () => {
    expect(rowViewPasteRefusal({}, 0, 2, 3)).toBe(null);
    expect(rowViewPasteRefusal({}, 2, 2, 3)).toBe(null);
    expect(rowViewPasteRefusal({ filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] }, 2, 2, 3))
      .toBe("Clear the filter to paste past the visible rows.");
  });

  it("allows a paste that ends on the last displayed row", () => {
    const settings = { filters: [{ field: "c-name", kind: "contains" as const, text: "a" }] };
    expect(rowViewPasteRefusal(settings, 0, 2, 2)).toBe(null);
    expect(rowViewPasteRefusal(settings, 1, 2, 3)).toBe(null);
  });


});

describe("rowViewRecordForOccurrence", () => {
  const installed = { occurrence: "occ-1", byCollection: { items: { freezeFirstColumn: true } } };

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
    const settings = { filters: [{ field: "c-price", kind: "contains" as const, text: "1" }], kept: new Set(["alpha"]) };
    expect(rowViewSettingsForColumns(settings, new Set(["c-price"]))).toBe(settings);
    expect(rowViewSettingsForColumns(settings, new Set(["c-name"]))).toEqual({
      filters: undefined, kept: undefined,
    });
  });

  it("keeps settings through a rename, which leaves the id unchanged", () => {
    const settings = { filters: [{ field: "c-price", kind: "contains" as const, text: "1" }], kept: new Set(["alpha"]) };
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
    const record = { occurrence: "occ-1", byCollection: { a: tableA, b: { freezeFirstColumn: true } } };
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
  it("changes with the filter, so a selection is cleared", () => {
    const filtered = rowViewDisplaySignature({ filters: [{ field: "c-name", kind: "contains", text: "a" }] });
    expect(rowViewDisplaySignature({ filters: [{ field: "c-name", kind: "contains", text: "b" }] })).not.toBe(filtered);
    expect(rowViewDisplaySignature({ filters: [{ field: "c-name", kind: "contains", text: "a" }] })).toBe(filtered);
    expect(rowViewDisplaySignature({})).not.toBe(filtered);
  });

  it("ignores column widths, so resizing keeps the cell selection", () => {
    const filtered: RowViewSettings = { filters: [{ field: "c-name", kind: "contains", text: "a" }] };
    const sized = rowViewWithWidth(filtered, "c-name", 240);
    expect(rowViewDisplaySignature(sized)).toBe(rowViewDisplaySignature(filtered));
  });
});

describe("rowViewBlockRows", () => {
  it("addresses the displayed rows, not the stored order", () => {
    const a = row("a", { name: "Apple" });
    const b = row("b", { name: "Banana" });
    const c = row("c", { name: "Cherry" });
    const filtered = rowViewOrder([a, c, b], columns, { filters: [{ field: "c-name", kind: "values", values: ["Apple", "Banana"] }] });
    expect(filtered.map(row => row.id)).toEqual(["a", "b"]);
    // Paste two rows from the first displayed row: targets A then B.
    expect(rowViewBlockRows(filtered, 0, 2).map(row => row.id)).toEqual(["a", "b"]);
    expect(rowViewBlockRows(filtered, 0, 1).map(row => row.id)).toEqual(["a"]);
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
    const settings: RowViewSettings = {};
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

describe("updateGridViewRecord", () => {
  it("keeps the record when nothing changes and starts fresh for a new occurrence", () => {
    const filters = [{ field: "c-title", kind: "contains" as const, text: "a" }];
    const record = { occurrence: "occ-1", byCollection: { items: { filters } } };
    expect(updateGridViewRecord(record, "occ-1", "items", (settings) => settings)).toBe(record);
    expect(updateGridViewRecord(record, "occ-1", "other", () => ({ filters }))).toEqual({
      occurrence: "occ-1",
      byCollection: { items: { filters }, other: { filters } },
    });
    expect(updateGridViewRecord(record, "occ-2", "items", () => ({ filters }))).toEqual({
      occurrence: "occ-2",
      byCollection: { items: { filters } },
    });
  });
});
