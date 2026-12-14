// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createAppearancePreferenceController } from "../application/appearance-preference.js";
import type { SheetShellProps, WorkbookView } from "../contracts.js";
import { SheetShell } from "./SheetShell.js";

const appearancePreference = createAppearancePreferenceController({
  readV2: () => null,
  readLegacyV1: () => null,
  writeV2: () => {},
}, () => {});

function makeView(rowCount: number): WorkbookView {
  const collection = { id: "table", key: "table", display_name: "Table", headerless: false, data_start_row: 2, entity_count: rowCount };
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
      native_table_profile: true,
      columns: [{ id: "amount", key: "amount", display_name: "Amount", field_type: "number", required: false }],
      rows: Array.from({ length: rowCount }, (_, index) => ({ id: `row-${index}`, key: `row-${index}`, fields: [] })),
    },
  };
}

it.each([
  { entry: "keyboard", refused: true, exceedsEntryLimit: false },
  { entry: "row menu", refused: true, exceedsEntryLimit: false },
  { entry: "keyboard", refused: false, exceedsEntryLimit: false },
  { entry: "keyboard", refused: false, exceedsEntryLimit: true },
])("handles Insert Rows from the $entry (Work refusal: $refused, entry limit: $exceedsEntryLimit)", async ({ entry, refused, exceedsEntryLimit }) => {
  const view = makeView(exceedsEntryLimit ? 9_999 : refused ? 9_998 : 100);
  const message = exceedsEntryLimit
    ? "This table has reached the 10,000-row limit for adding rows here. Nothing was changed."
    : "This table can hold up to 10,000 rows; this change would make 10,001. Nothing was changed.";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const onInsertRow = vi.fn<NonNullable<SheetShellProps["onInsertRow"]>>(async () => {
    if (refused) return { kind: "refused", message, refusalCode: "capacity_exceeded" };
    const revision = "rev-2";
    const added = ["inserted-a", "inserted-b"].map(id => ({ id, key: id, fields: [] }));
    const collection = { ...view.table.collection, entity_count: view.table.collection.entity_count + added.length };
    render({
      ...view, revision, collections: [collection],
      table: { ...view.table, collection, revision, rows: [...added, ...view.table.rows] },
    });
    return { kind: "confirmed", addedEntities: added.map(row => row.id) };
  });
  const render = (currentView: WorkbookView) => root.render(createElement(SheetShell, {
    view: currentView,
    appearancePreference,
    requestByteLimit: 65_536,
    busy: false,
    dirty: false,
    currentness: "current",
    outcome: "idle",
    saveStatus: "not-saved",
    message: null,
    copies: [],
    localHistory: { occurrence: null, revision: null, undo: [], redo: [] },
    onOpenFiles: async () => {},
    onOpenExample: async () => {},
    onOpenSaved: async () => {},
    onCommit: async () => ({ accepted: true }),
    onRecordViewHistory: () => true,
    onHistory: async () => null,
    onCreateCopy: async () => ({ saved: true }),
    onClose: async () => {},
    onRefresh: async () => {},
    onDraftChange: () => {},
    onReportDraftChange: () => {},
    onInsertRow,
  } satisfies SheetShellProps));

  try {
    await act(async () => render(view));
    const grid = container.querySelector<HTMLElement>(".ts-grid-scroll")!;
    const [first, second] = grid.querySelectorAll("tbody tr.ts-row th");
    await act(async () => first!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => second!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
    const anchor = grid.querySelector('[data-testid="cell:row-0:amount"]')!;
    const selectedRows = () => [...grid.querySelectorAll(".ts-cell--range-selected")]
      .map(cell => cell.getAttribute("data-work-entity"));
    expect(document.activeElement).toBe(anchor);
    expect(selectedRows()).toEqual(["row-0", "row-1"]);
    expect(grid.querySelector(".ts-entry-row")).not.toBeNull();
    grid.scrollTop = 24;

    if (entry === "keyboard") {
      const shortcut = new KeyboardEvent("keydown", { key: "=", ctrlKey: true, bubbles: true, cancelable: true });
      await act(async () => anchor.dispatchEvent(shortcut));
      expect(shortcut.defaultPrevented).toBe(true);
    } else {
      await act(async () => first!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
      const insert = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find(item => item.textContent?.includes("Insert 2 rows"))!;
      await act(async () => insert.click());
    }

    if (exceedsEntryLimit) expect(onInsertRow).not.toHaveBeenCalled();
    else expect(onInsertRow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revision: "rev-1" }), "table", [], "row-0", 2);
    const firstCell = grid.querySelector("tbody tr.ts-row td");
    expect(grid.scrollTop).toBe(24);
    if (refused || exceedsEntryLimit) {
      expect(document.activeElement).toBe(anchor);
      expect(selectedRows()).toEqual(["row-0", "row-1"]);
      expect(firstCell).toBe(anchor);
      // The refusal belongs in the chrome above the grid's scrollport.
      const alert = [...container.querySelectorAll('[role="alert"]')].find(node => node.textContent === message);
      expect(alert?.parentElement).toBe(grid.parentElement);
      expect(alert?.compareDocumentPosition(grid)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

      // The refusal is about this sheet: another sheet, or coming back, shows none.
      const other = { ...view.table.collection, id: "other", key: "other", display_name: "Other", entity_count: 1 };
      const otherView = { ...view, collections: [view.table.collection, other], table: { ...view.table, collection: other, rows: [view.table.rows[0]!] } };
      const alerts = () => [...container.querySelectorAll('[role="alert"]')].filter(node => node.textContent === message);
      await act(async () => render(otherView));
      expect(alerts()).toEqual([]);
      await act(async () => render({ ...view, collections: otherView.collections }));
      expect(alerts()).toEqual([]);
    } else {
      expect(firstCell?.getAttribute("data-work-entity")).toBe("inserted-a");
      expect(container.querySelector('[role="alert"]')).toBeNull();
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
