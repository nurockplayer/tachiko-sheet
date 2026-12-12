// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAppearancePreferenceController } from "../application/appearance-preference.js";
import type { SheetShellProps, WorkbookView } from "../contracts.js";
import { SheetShell } from "./SheetShell.js";

const appearancePreference = createAppearancePreferenceController({
  readV2: () => null,
  readLegacyV1: () => null,
  writeV2: () => {},
}, () => {});

function makeView(): WorkbookView {
  const collection = { id: "col-1", key: "release_items", display_name: "release_items", headerless: false, data_start_row: 2, entity_count: 2 };
  const revision = "rev-1";
  return {
    title: "Plan",
    occurrence: "occ-1",
    revision,
    collections: [collection],
    table: {
      cell_styling: { status: "supported" },
      revision,
      collection,
      columns: [
        { id: "c-title", key: "title", display_name: "title", field_type: "text", required: true },
        { id: "c-impact", key: "impact", display_name: "impact", field_type: "number", required: true },
      ],
      rows: [
        { id: "entity-a", key: "alpha", fields: [] },
        { id: "entity-b", key: "beta", fields: [] },
      ],
    },
  };
}

function makeProps(overrides: Partial<SheetShellProps> = {}): SheetShellProps {
  return {
    appearancePreference,
    requestByteLimit: 65_536,
    view: null,
    busy: false,
    dirty: false,
    currentness: "current",
    outcome: "idle",
    saveStatus: "not-saved",
    message: null,
    copies: [],
    onOpenFiles: async () => {},
    onOpenExample: async () => {},
    onOpenSaved: async () => {},
    onCommit: async () => ({ accepted: true }),
    localHistory: { occurrence: null, revision: null, undo: [], redo: [] },
    onRecordViewHistory: () => true,
    onHistory: async () => null,
    onCreateCopy: async () => ({ saved: true }),
    onClose: async () => {},
    onRefresh: async () => {},
    onDraftChange: () => {},
    onReportDraftChange: () => {},
    ...overrides,
  };
}

function render(props: Partial<SheetShellProps>): string {
  return renderToStaticMarkup(createElement(SheetShell, makeProps(props)));
}

describe("time-formatted columns", () => {
  it.each(["time", "plain"] as const)("disables decimals and grouping only for time formats (%s)", kind => {
    const view = makeView();
    view.table.native_table_profile = true;
    const column = view.table.columns[0]!;
    column.field_type = "number";
    column.number_format = kind === "time"
      ? { kind: { type: "time", pattern: "hh:mm" }, decimals: 0, thousands_separator: false }
      : { kind: { type: "plain" }, decimals: 2, thousands_separator: false };
    const container = document.createElement("div");
    container.innerHTML = render({ view, onSetColumnNumberFormat: async () => ({ kind: "confirmed" }) });
    for (const label of ["Fewer decimals", "More decimals", "Thousands separator"]) {
      const button = container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
      expect(button.disabled, label).toBe(kind === "time");
      expect(button.title).toBe(label);
    }
  });

  it("renders a time column's total in the column's time format", () => {
    const view = makeView();
    view.table.native_table_profile = true;
    const column = view.table.columns.find(column => column.id === "c-impact")!;
    column.number_format = { kind: { type: "time", pattern: "hh:mm" }, decimals: 0, thousands_separator: false };
    view.table.column_totals = { "c-impact": 22 / 24 };
    expect(render({ view })).toMatch(/data-testid="total:c-impact"[^>]*>22:00<\/td>/);
  });

  it("renders an elapsed time column's total past 24 hours", () => {
    const view = makeView();
    view.table.native_table_profile = true;
    const column = view.table.columns.find(column => column.id === "c-impact")!;
    column.number_format = { kind: { type: "time", pattern: "[h]:mm" }, decimals: 0, thousands_separator: false };
    view.table.column_totals = { "c-impact": 27 / 24 };
    expect(render({ view })).toMatch(/data-testid="total:c-impact"[^>]*>27:00<\/td>/);
  });
});
