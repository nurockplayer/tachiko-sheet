import { expect, it, vi } from "vitest";
import { blankCellCommitOffset, focusWrittenCell } from "./blank-cell-keys.js";

it.each([
  { destination: "allocated cell", fields: ["a", "b", "c"] },
  { destination: "adjacent blank column", fields: ["a", "b"] },
])("starts the Tab run when moving to an $destination", ({ fields }) => {
  const columns = fields.map(id => ({ id, key: id, display_name: id, field_type: "text" as const, required: false }));
  const focusTableSpace = vi.fn(() => true);
  const start = focusWrittenCell({ row: 0, column: 1 }, blankCellCommitOffset("Tab", 1), {
    table: {
      cell_styling: { status: "supported" },
      revision: "rev-1",
      collection: { id: "table", key: "items", display_name: "Items", headerless: false, data_start_row: 2, entity_count: 1 },
      columns,
      rows: [{ id: "allocated-row", key: "row", fields: [] }],
    },
    sheetColumns: columns,
    columns,
    rowIndexByEntity: new Map([["allocated-row", 0]]),
    focusTableSpace,
    focusCell: vi.fn(),
  });

  expect(focusTableSpace).toHaveBeenCalledWith(0, 2);
  expect(start).toEqual({ entity: "allocated-row", field: "b" });
});
