// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createAppearancePreferenceController } from "../application/appearance-preference.js";
import type { SheetShellProps, WorkbookView } from "../contracts.js";
import { SheetShell } from "./SheetShell.js";

const appearancePreference = createAppearancePreferenceController({
  readV2: () => null, readLegacyV1: () => null, writeV2: () => {},
}, () => {});

it.each([
  ["=VLOOKUP(999,A1:B3,2,FALSE)", "LOOKUP(999,[sheet.a:column],[sheet.b:column])", true],
  ["=C2+D2", "([.c] + [.d])"],
  ["=SUM(B2:B4)", "SUM([sheet.b:sum:2:4])"],
  ["=A2*2", "([.a] * 2)"],
  ["=B6+1", "([row-6.b] + 1)"],
])("uses Work's editable text for %s in current and reopened projections", async (typed, source, worksheet = false) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const columns = ["a", "b", "c", "d", "total"].map(id => ({
    id, key: id, display_name: id, field_type: "number", required: true,
  }));
  const rows = Array.from({ length: 5 }, (_, index) => {
    const id = `row-${index + 2}`;
    return { id, key: id, fields: columns.map(({ id: field }) => ({
      target: { entity: id, field }, address: `${id}/${field}`, stored: { kind: "number" as const, value: 1 },
      formula: null, calculated: null, diagnostics: [], editable_scalar: "number" as const,
    })) };
  });
  const collection = { id: "sheet", key: "sheet", display_name: "Sheet", headerless: Boolean(worksheet), data_start_row: worksheet ? 1 : 2, entity_count: rows.length };
  let view: WorkbookView = {
    title: "Sheet", occurrence: "open", revision: "before", collections: [collection],
    table: { revision: "before", collection, columns, rows, native_table_profile: true, cell_styling: { status: "supported" } },
  };
  let editableText = typed.slice(1);
  const target = { entity: "row-2", field: "total" };
  const onTranslateA1Formula: NonNullable<SheetShellProps["onTranslateA1Formula"]> = async witness => ({
    kind: "translated", revision: witness.revision, source, notes: [],
  });
  const onRenderA1Formula = vi.fn<NonNullable<SheetShellProps["onRenderA1Formula"]>>(async (witness, request) => {
    expect(request.geometry.rows).toEqual(rows.map(row => row.id));
    return { kind: "translated", revision: witness.revision, source: editableText, notes: [] };
  });
  const onCommit = vi.fn<SheetShellProps["onCommit"]>(async () => {
    const [first, ...rest] = rows;
    view = { ...view, revision: "saved", table: { ...view.table, revision: "saved",
      rows: [{ ...first!, fields: first!.fields.map(field => field.target.field === "total" ? { ...field, formula: { source } } : field) }, ...rest],
    } };
    draw();
    return { accepted: true };
  });
  function draw() {
    root.render(createElement(SheetShell, {
      appearancePreference, view, requestByteLimit: 65_536, busy: false, dirty: false, currentness: "current",
      outcome: "idle", saveStatus: "not-saved", message: null, copies: [],
      onCommit, onTranslateA1Formula, onRenderA1Formula,
      ...(worksheet ? { onWriteCellAt: async () => ({ kind: "confirmed" as const }) } : {}),
      onOpenFiles: async () => {}, onOpenExample: async () => {}, onOpenSaved: async () => {},
      localHistory: { occurrence: null, revision: null, undo: [], redo: [] },
      onRecordViewHistory: () => true, onHistory: async () => null,
      onCreateCopy: async () => ({ saved: true as const }), onClose: async () => {}, onRefresh: async () => {},
      onDraftChange: () => {}, onReportDraftChange: () => {},
    }));
  }
  const focus = (field: string) => act(async () => {
    container.querySelector<HTMLElement>(`[data-work-entity="row-2"][data-work-field="${field}"]`)!.focus();
  });
  const key = (value: string) => act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
  });
  const input = () => container.querySelector<HTMLInputElement>('[data-testid="formula-bar-input"]')!;
  const enterText = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });

  try {
    await act(async () => draw());
    await focus("total");
    await key("=");
    await enterText(container.querySelector<HTMLInputElement>('[data-testid="cell-editor"]')!, typed);
    await key("Enter");
    expect(onCommit).toHaveBeenLastCalledWith(expect.anything(), target, {
      kind: "formula", source, authored: { text: typed, geometry: expect.any(Object) },
    });

    await focus("a");
    await focus("total");
    expect(input().value).toBe(typed);
    await focus("a");
    onRenderA1Formula.mockClear();
    await act(async () => {
      view = { ...view, occurrence: "reopened" };
      draw();
    });
    expect(onRenderA1Formula).toHaveBeenCalledWith({ occurrence: "reopened", revision: "saved" }, expect.objectContaining({
      rowEntityId: target.entity, targetFieldId: target.field,
    }));
    await focus("total");
    expect(input().value).toBe(typed);

    await key("F2");
    await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe(typed);
    await enterText(input(), `${typed} + 1`);
    await key("Enter");
    expect(onCommit).toHaveBeenLastCalledWith(expect.anything(), target, {
      kind: "formula", source, authored: { text: `${typed} + 1`, geometry: expect.any(Object) },
    });

    editableText = "$B$3 + 1";
    await act(async () => {
      view = { ...view, revision: "structural-edit", table: { ...view.table, revision: "structural-edit" } };
      draw();
    });
    await focus("total");
    expect(input().value).toBe("=$B$3 + 1");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
