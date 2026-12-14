import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, vi } from "vitest";

import type { FieldProjection } from "../../public/core-kit/experimental-client.js";
import type { AppearancePreferenceController, AppearancePreferenceSnapshot } from "../application/appearance-preference.js";
import type { SheetShellProps, WorkbookView } from "../contracts.js";
import { BROWSER_HOST_FILES, HostFilesContext, type HostFiles } from "../host/host-files.js";
import { SheetShell } from "./SheetShell.js";

export const entityA = "entity-a";
export const entityB = "entity-b";

export const appearanceSnapshot: AppearancePreferenceSnapshot = {
  selection: { kind: "built-in", profileId: "tachiko", density: "compact" },
  pendingSelection: null,
  notice: null,
  notSaved: false,
  composing: false,
};

export const appearancePreference: AppearancePreferenceController = {
  getSnapshot: () => appearanceSnapshot,
  selectBuiltIn: () => appearanceSnapshot,
  selectDensity: () => appearanceSnapshot,
  selectImported: () => appearanceSnapshot,
  beginComposition: () => undefined,
  endComposition: () => appearanceSnapshot,
};

export function projected(
  entity: string,
  field: string,
  stored: FieldProjection["stored"],
  overrides: Partial<FieldProjection> = {},
): FieldProjection {
  return {
    target: { entity, field },
    address: `tables/release_items/${entity}/${field}`,
    stored,
    formula: null,
    calculated: null,
    diagnostics: [],
    editable_scalar: stored && stored.kind !== "reference" ? stored.kind : null,
    ...overrides,
  };
}

export function makeView(options: { columns?: boolean; titleValue?: string; titleDiagnostic?: boolean } = {}): WorkbookView {
  const columns = [
    { id: "c-title", key: "title", display_name: "title", field_type: "text", required: true },
    { id: "c-impact", key: "impact", display_name: "impact", field_type: "number", required: true },
    { id: "c-priority", key: "priority", display_name: "priority", field_type: "number", required: true },
    { id: "c-notes", key: "notes", display_name: "notes", field_type: "text", required: true },
  ];
  const rows = [
    {
      id: entityA,
      key: "playtest_notes",
      fields: [
        projected(entityA, "c-title", { kind: "text", value: options.titleValue ?? "Alpha work" }, options.titleDiagnostic ? {
          diagnostics: [{ code: "stale", message: "revision too old", path: "c-title" }],
        } : {}),
        projected(entityA, "c-impact", { kind: "number", value: 5 }),
        projected(entityA, "c-priority", { kind: "number", value: 10 }, {
          formula: { source: "impact + friction" },
          calculated: { status: "value", value: 10 },
          editable_scalar: null,
        }),
        projected(entityA, "c-notes", { kind: "text", value: "first note" }),
      ],
    },
    {
      id: entityB,
      key: "beta",
      fields: [
        projected(entityB, "c-title", { kind: "text", value: "Beta work" }),
        projected(entityB, "c-impact", { kind: "number", value: 3 }),
        projected(entityB, "c-priority", null, {
          calculated: { status: "unavailable" },
          editable_scalar: null,
        }),
        projected(entityB, "c-notes", { kind: "text", value: "second note" }),
      ],
    },
  ];
  return {
    title: "Plan",
    occurrence: "occ-1",
    revision: "rev-1",
    collections: [{ id: "col-1", key: "release_items", display_name: "release_items", headerless: false, data_start_row: 2, entity_count: rows.length }],
    table: {
      cell_styling: { status: "supported" },
      revision: "rev-1",
      collection: { id: "col-1", key: "release_items", display_name: "release_items", headerless: false, data_start_row: 2, entity_count: rows.length },
      columns: options.columns === false ? [] : columns,
      rows,
    },
  };
}

export function makeProps(overrides: Partial<SheetShellProps> = {}): SheetShellProps {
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

export function headerlessWorksheetMount({ headerless = true } = {}) {
  let dispose: (() => Promise<void>) | undefined;
  afterEach(async () => { await dispose?.(); dispose = undefined; });

  async function mount(initial?: WorkbookView, overrides: Partial<SheetShellProps> = {}, hostFiles: HostFiles = BROWSER_HOST_FILES) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let view = initial ?? makeView();
    view = { ...view, table: { ...view.table, collection: { ...view.table.collection, headerless, data_start_row: headerless ? 1 : 2 },
      ...(initial ? {} : { rows: [], columns: [] }) } };
    const onCommit = vi.fn<SheetShellProps["onCommit"]>(async () => ({ accepted: true }));
    const onEditCells = vi.fn<NonNullable<SheetShellProps["onEditCells"]>>(async () => ({ kind: "confirmed" }));
    const onSave = vi.fn(async () => true);
    const onCreateCopy = vi.fn(async () => ({ saved: true as const }));
    const draw = () => root.render(createElement(HostFilesContext.Provider, { value: hostFiles },
      createElement(SheetShell, makeProps({ view, onCommit, onEditCells, onWriteCellAt: onWrite,
        onSave, onCreateCopy, boundCopyName: "Saved worksheet", importedSourceName: initial ? "headerless.csv" : null, ...overrides }))));
    const onWrite = vi.fn<NonNullable<SheetShellProps["onWriteCellAt"]>>(async (_witness, _collection, row, column, input) => {
      const columns = Array.from({ length: Math.max(view.table.columns.length, column + 1) }, (_, index) =>
        view.table.columns[index] ?? { id: `c-${index}`, key: `column-${index}`, display_name: `Column ${index + 1}`, field_type: "auto", required: false });
      const rows = Array.from({ length: Math.max(view.table.rows.length, row + 1) }, (_, index) =>
        view.table.rows[index] ?? { id: `row-${index}`, key: `row-${index}`, fields: [] });
      const target = rows[row]!;
      const field = projected(target.id, columns[column]!.id, { kind: "text", value: typeof input === "string" ? input : "input" in input ? input.input : String(input.value) }, { editable_scalar: "auto" });
      rows[row] = { ...target, fields: [...target.fields.filter(field => field.target.field !== columns[column]!.id), field] };
      view = { ...view, table: { ...view.table, columns, rows } };
      draw();
      return { kind: "confirmed" };
    });
    dispose = async () => { await act(async () => root.unmount()); container.remove(); };
    await act(async () => draw());
    const cell = (address: string) => container.querySelector<HTMLElement>(`[data-address="${address}"]`)
      ?? container.querySelectorAll<HTMLTableRowElement>("tbody tr.ts-row")[Number(address.slice(1)) - 2]?.querySelectorAll<HTMLElement>("td")[address.charCodeAt(0) - 65]!;
    const key = async (value: string, options: KeyboardEventInit = {}) => act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...options }));
    });
    const focus = async (address: string) => act(async () => cell(address).focus());
    const type = async (value: string) => {
      await key(value[0]!);
      const editor = container.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-testid="cell-editor"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(editor instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(editor, value);
        editor.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const setView = (next: WorkbookView) => { view = next; draw(); };
    return { container, cell, focus, key, type, onWrite, onCommit, onEditCells, onSave, onCreateCopy, currentView: () => view, setView };
  }
  return mount;
}
