// @vitest-environment happy-dom
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { FidelityFinding, ImportedWorkbook, SourceWorkbook } from "../contracts.js";
import { confirmHistoryCommand, confirmScalarHistory, historyAfterImport, historyAfterLocalOpen, observeLocalHistory } from "../application/local-history.js";
import { entityA, entityB, makeProps, makeView } from "./sheet-shell.test.fixtures.js";
import { retainedGrid, RetainedExcelNotice } from "./RetainedExcelNotice.js";
import { SheetShell } from "./SheetShell.js";

const finding = (location: string): FidelityFinding => ({
  code: "unsupported_formula_kept_value", location, category: "lossy_on_export", blocking: false,
  message: 'Kept Excel\'s last calculated value of =IF(B2="","",B2*C2); it will not recalculate in Tachiko, and export writes the value. Tachiko calculates numeric arithmetic, comparisons, binary MIN/MAX, IF, AND, OR, NOT, ROUND, ISBLANK and SUM, AVERAGE or COUNT over one whole column.',
});

function fixture() {
  const view = makeView();
  const name = "Q!1";
  const source: SourceWorkbook = { sheets: [{ name, has_header: true, layout: { rows_above_header: 2 },
    columns: view.table.columns.map(column => ({ name: column.key, width: null })), rows: [[], []] }], ledger: [] };
  const imported: ImportedWorkbook = { view, ledger: [finding("Q!1!B4")], metadata: { version: 1, sheets: [{
    name, schema_id: view.table.collection.id, has_header: true,
    rows: [entityA, entityB].map(entity_id => ({ entity_id, styles: [] })),
    columns: view.table.columns.map(column => ({ field_id: column.id, name: column.key, width: null })),
  }] } };
  return { imported, source, view };
}

describe("retained Excel results", () => {
  it.each([1, 101, 300])("shows only import history for %i formulas on local reopen", total => {
    const { view } = fixture();
    const ledger = Array.from({ length: Math.min(total, 100) }, (_, i) => finding(`Q!1!B${i + 4}`));
    if (total > 100) ledger.push({ ...finding("Q!1"), message: `${total} findings of this kind on Q!1; the first 100 are listed` });
    const history = historyAfterLocalOpen(view, ledger);
    const grid = retainedGrid(history, view, new Map([[entityA, 0]]), view.table.columns)!;
    expect(grid.byKey.size).toBe(0);
    const notice = renderToStaticMarkup(createElement(RetainedExcelNotice, { grid, focusedKey: null, disabled: false, onSelect() {} }));
    expect(notice).toContain(`At import, ${total} formula`);
    expect(notice).toContain("not recalculate");
    expect(notice).toContain("cannot verify their current locations");
    expect(notice).not.toContain("<button");
    expect(historyAfterLocalOpen(view, []).retainedExcel).toBeUndefined();
  });

  it("navigates by identity in reordered rows and keeps original text out of the input", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const { imported, source, view } = fixture();
    imported.ledger.push({ ...finding("Q!1!B5"), message: "Unknown wording" });
    const localHistory = historyAfterImport(imported, source);
    view.table.rows.reverse();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(SheetShell, makeProps({ view, localHistory }))));
      const cell = (entity: string) => container.querySelector<HTMLElement>(`td[data-work-entity="${entity}"][data-work-field="c-impact"]`)!;
      expect(cell(entityA).getAttribute("aria-description")).toContain("not recalculate");
      const next = container.querySelector<HTMLButtonElement>('[aria-label="Next retained Excel result"]')!;
      await act(async () => next.click());
      expect(document.activeElement).toBe(cell(entityB));
      expect(container.textContent).toContain("Original formula unavailable");
      await act(async () => next.click());
      expect(document.activeElement).toBe(cell(entityA));
      expect(container.textContent).toContain('=IF(B2="","",B2*C2)');
      expect(container.querySelector<HTMLInputElement>('[data-testid="formula-bar-input"]')!.value).toBe("5");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("keeps scalar edits scalar and shows the warning through refusal and cancellation", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const { imported, source, view } = fixture();
    const onCommit = vi.fn(async () => ({ accepted: false as const, message: "Refused" }));
    const onEditCells = vi.fn(async () => ({ kind: "refused" as const, message: "Refused" }));
    view.table.columns[1]!.required = false;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      const localHistory = historyAfterImport(imported, source);
      await act(async () => root.render(createElement(SheetShell, makeProps({ view, localHistory, onCommit, onEditCells }))));
      const target = { entity: entityA, field: "c-impact" };
      const cell = container.querySelector<HTMLElement>(`td[data-work-entity="${entityA}"][data-work-field="c-impact"]`)!;
      await act(async () => cell.focus());
      const input = container.querySelector<HTMLInputElement>('[data-testid="formula-bar-input"]')!;
      const enter = async (value: string, key = "Enter") => {
        await act(async () => {
          input.focus();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
        expect(cell.getAttribute("aria-description")).toContain("not recalculate");
      };
      await enter("55", "Escape");
      expect(onCommit).not.toHaveBeenCalled();
      expect(input.value).toBe("5");
      await enter("55");
      expect(onCommit).toHaveBeenLastCalledWith(expect.anything(), target, { kind: "number", input: "55" });
      await enter("");
      expect(onEditCells).toHaveBeenCalledWith(expect.anything(), [{ target, input: { kind: "clear" } }]);
      await enter("=1+2");
      expect(onCommit).toHaveBeenLastCalledWith(expect.anything(), target, { kind: "formula", source: "1+2" });
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("reports summarized or unbound locations without manufacturing marks", () => {
    const { imported, source } = fixture();
    imported.ledger = Array.from({ length: 100 }, (_, i) => finding(`Q!1!B${i + 4}`));
    imported.ledger.push({ ...finding("Q!1"), message: "101 findings of this kind on Q!1; the first 100 are listed" });
    expect(historyAfterImport(imported, source).retainedExcel).toMatchObject({ imported: 101, unavailable: 99 });
    imported.metadata = { version: 2, sheets: imported.metadata.sheets };
    const history = historyAfterImport(imported, source);
    expect(history.retainedExcel).toMatchObject({ imported: 101, unavailable: 101, cells: [] });
    const grid = retainedGrid(history, imported.view, new Map(), [])!;
    const notice = renderToStaticMarkup(createElement(RetainedExcelNotice, { grid, focusedKey: null, disabled: false, onSelect() {} }));
    expect(notice).toContain("101");
    expect(notice).toContain("not recalculate");
    expect(notice).not.toContain("0 cells keep");
    expect(notice).not.toContain("<button");
  });

  it("keeps hidden selections identifiable while skipping them and other sheets in navigation", () => {
    const { imported, source, view } = fixture();
    const history = historyAfterImport(imported, source);
    const hidden = retainedGrid(history, view, new Map([[entityB, 0]]), view.table.columns)!;
    expect(hidden.visible).toEqual([]);
    expect(hidden.byKey.size).toBe(1);
    const other = structuredClone(view);
    other.table.collection.id = "another-sheet";
    expect(retainedGrid(history, other, new Map([[entityA, 0]]), other.table.columns)?.byKey.size).toBe(0);
  });

  it("tracks deletion and large publications by stable cell, only restoring through confirmed history", () => {
    const { imported, view, source } = fixture();
    const history = historyAfterImport(imported, source);
    const publication = { base_revision: view.revision, resulting_revision: "r2", many: true as const, fields: [], entities: [], affected_calculations: [], schemas: [], schema_fields: [] };
    const changed = structuredClone(view);
    changed.revision = "r2";
    changed.table.rows[1]!.fields[1]!.stored = { kind: "number", value: 5 };
    expect(confirmScalarHistory(history, changed, publication, true, view).retainedExcel?.cells).toHaveLength(1);
    changed.table.rows.shift();
    const deleted = confirmScalarHistory(history, changed, publication, true, view);
    expect(deleted.retainedExcel?.cells).toEqual([]);
    const restored = confirmHistoryCommand(deleted, view, { ...publication, base_revision: "r2", resulting_revision: view.revision }, "undo");
    expect(restored.retainedExcel?.cells).toHaveLength(1);
    expect(confirmHistoryCommand(restored, changed, publication, "redo").retainedExcel?.cells).toEqual([]);
    expect(observeLocalHistory(restored, { ...view, occurrence: "replacement" }).retainedExcel).toBeUndefined();
  });
});
