import { describe, expect, it } from "vitest";
import type { FieldProjection, FieldTarget, PublicationProjection } from "../../public/core-kit/experimental-client.js";
import type { WorkbookView } from "../contracts.js";
import { buildLastChange } from "./last-change.js";

const input = { entity: "e1", field: "input" };
const total = { entity: "e1", field: "total" };
const collection = { id: "table", key: "table", display_name: "Table", headerless: false, data_start_row: 2, entity_count: 1 };
const publication: PublicationProjection = {
  base_revision: "r1",
  resulting_revision: "r2",
  schemas: [],
  schema_fields: [],
  entities: ["e1"],
  fields: [input],
  affected_calculations: [total],
};

function field(target: FieldTarget, value: number): FieldProjection {
  return {
    target,
    address: `${target.entity}.${target.field}`,
    stored: target === input ? { kind: "number", value } : null,
    formula: target === input ? null : { source: "input * 2" },
    calculated: target === input ? null : { status: "value", value },
    editable_scalar: target === input ? "number" : null,
    diagnostics: [],
  };
}

function before(fields: FieldProjection[], blank_fields: string[] = []): WorkbookView {
  return {
    title: "Workbook",
    occurrence: "work",
    revision: "r1",
    collections: [collection],
    table: {
      revision: "r1",
      collection,
      cell_styling: { status: "supported" },
      columns: [input, total].map(({ field: id }) => ({
        id, key: id, display_name: id, field_type: "number", required: true,
      })),
      rows: [{ id: "e1", key: "e1", fields, blank_fields }],
    },
  };
}

function after(totalValue: number) {
  return { revision: "r2", fields: [field(input, 3), field(total, totalValue)] };
}

describe("buildLastChange", () => {
  it("reports the edit and the dependent calculation that moved", () => {
    expect(buildLastChange(before([field(input, 2), field(total, 4)]), publication, after(6))).toEqual({
      kind: "report",
      direct: [{ target: input, was: "2", now: "3" }],
      recalculated: { changed: [{ target: total, was: "4", now: "6" }], unchanged: [], unknown: [] },
    });
  });

  it("lists a recalculation separately when its display text stays the same", () => {
    expect(buildLastChange(before([field(input, 2), field(total, 4)]), publication, after(4.000000000000001))).toMatchObject({
      recalculated: { changed: [], unchanged: [{ target: total, was: "4", now: "4" }] },
    });
  });

  it("returns many without a partial list", () => {
    expect(buildLastChange(before([]), { ...publication, many: true }, after(6))).toEqual({ kind: "many" });
  });

  it("returns stale when the after read belongs to another revision", () => {
    expect(buildLastChange(before([]), publication, { ...after(6), revision: "r3" })).toEqual({ kind: "stale" });
  });

  it("returns stale when the before view belongs to another revision than the publication base", () => {
    const view = before([field(input, 2), field(total, 4)]);
    expect(buildLastChange({ ...view, revision: "r0" }, publication, after(6))).toEqual({ kind: "stale" });
  });

  it("distinguishes unknown before values from projected blanks", () => {
    expect(buildLastChange(before([], [input.field]), publication, after(6))).toMatchObject({
      direct: [{ target: input, was: "", now: "3" }],
      recalculated: { changed: [], unchanged: [], unknown: [{ target: total, was: null, now: "6" }] },
    });
    expect(buildLastChange(before([field(total, 4)]), publication, after(6))).toMatchObject({
      direct: [{ target: input, was: null, now: "3" }],
    });
  });
});
