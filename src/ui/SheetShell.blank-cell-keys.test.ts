// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FieldProjection } from "../../public/core-kit/experimental-client.js";
import { createAppearancePreferenceController } from "../application/appearance-preference.js";
import type { SheetShellProps, WorkbookView } from "../contracts.js";
import { DRAFT_ROW } from "./row-entry-model.js";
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
      native_table_profile: true,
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

function projected(
  entity: string,
  field: string,
  stored: FieldProjection["stored"],
): FieldProjection {
  return {
    target: { entity, field },
    address: `tables/release_items/${entity}/${field}`,
    stored,
    formula: null,
    calculated: null,
    diagnostics: [],
    editable_scalar: stored && stored.kind !== "reference" ? stored.kind : null,
  };
}

describe("blank-cell keys", () => {
  let dispose: (() => Promise<void>) | undefined;
  afterEach(async () => { await dispose?.(); dispose = undefined; });

  async function mount(overrides: Partial<SheetShellProps>) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const view = makeView();
    let props = makeProps({ view, ...overrides });
    const update = async (next: Partial<SheetShellProps> = {}) => {
      props = { ...props, ...next };
      await act(async () => root.render(createElement(SheetShell, props)));
    };
    dispose = async () => { await act(async () => root.unmount()); container.remove(); };
    await update();
    return { container, update, view };
  }

  it.each(["A", "%"])("starts a blank-cell edit with shifted %s", async key => {
    const ui = await mount({
      onInsertRow: async () => ({ kind: "confirmed" }),
      onWriteCellAt: async () => ({ kind: "confirmed" }),
    });
    const blank = ui.container.querySelector<HTMLElement>('[data-testid="table-space:A5"]')!;
    await act(async () => {
      blank.focus();
      blank.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect(ui.container.querySelector<HTMLInputElement>('[data-testid="cell-editor"]')?.value).toBe(key);
  });

  it.each([
    ["Enter", `[data-testid="cell:${DRAFT_ROW}:c-title"]`],
    ["Tab", '[data-testid="cell:allocated:c-impact"]'],
  ])("moves focus after a blank-cell %s commit", async (key, destination) => {
    let confirm!: () => void;
    const onWriteCellAt = vi.fn<NonNullable<SheetShellProps["onWriteCellAt"]>>(() =>
      new Promise(resolve => { confirm = () => resolve({ kind: "confirmed" }); }));
    const ui = await mount({ onInsertRow: async () => ({ kind: "confirmed" }), onWriteCellAt });
    const blank = ui.container.querySelector<HTMLElement>('[data-testid="table-space:A5"]')!;
    const press = (target: HTMLElement, value: string) =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
    await act(async () => { blank.focus(); press(blank, "x"); });
    const editor = ui.container.querySelector<HTMLElement>('[data-testid="cell-editor"]')!;
    await act(async () => { press(editor, key); });
    expect(onWriteCellAt).toHaveBeenCalledWith(expect.anything(), "release_items", 3, 0, { kind: "text", value: "x" });
    const rows = [...ui.view.table.rows, { id: "padded", key: "padded", fields: [] },
      { id: "allocated", key: "allocated", fields: [projected("allocated", "c-title", { kind: "text", value: "x" })] }];
    await ui.update({ view: { ...ui.view, table: { ...ui.view.table, rows } } });
    await act(async () => { confirm(); });
    await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
    expect(document.activeElement).toBe(ui.container.querySelector(destination));
  });
});
