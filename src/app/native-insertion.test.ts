// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { App, type AppProps } from "../App.js";
import { createAppearancePreferenceController } from "../application/appearance-preference.js";
import type { WorkbookView } from "../contracts.js";

it.each([
  { count: 10_000, maximum: 20_000, fieldType: "text" },
  { count: 9_999, maximum: 10_000, fieldType: "number" },
] as const)("uses Work's $maximum-row capacity for a $fieldType table with $count rows", async ({ count, maximum, fieldType }) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const collection = { id: "schema-id", key: "sheet_1", display_name: "Ledger", headerless: false, data_start_row: 2, entity_count: count };
  const rows: WorkbookView["table"]["rows"] = Array.from({ length: count }, (_, i) => {
    const id = `row-${i}`;
    const formula = fieldType === "number" && i === 0 ? { source: "1+1" } : null;
    return { id, key: id, fields: [{
      target: { entity: id, field: "amount" }, address: `tables/sheet_1/${id}/amount`,
      stored: fieldType === "text" ? { kind: "text", value: "Item" } : { kind: "number", value: 2 },
      formula, calculated: null, diagnostics: [], editable_scalar: formula ? null : fieldType,
    }] };
  });
  const view: WorkbookView = { title: "Ledger", occurrence: "o1", revision: "r1", collections: [collection], table: {
    revision: "r1", cell_styling: { status: "supported" }, native_table_profile: true, collection, rows,
    columns: [{ id: "amount", key: "amount", display_name: "Amount", field_type: fieldType, required: true }],
  } };
  const runtime = {
    prepare: async () => {}, discoverKeyedGroupedSums: async () => [], openWorkFile: async () => view,
    queryCapacity: vi.fn(async () => ({ revision: "r1", usage: { tables: { sheet_1: { rows: count, fields: 1 } } }, limits: { table_rows: maximum } })),
    insertRow: vi.fn(),
  };
  const appearancePreference = createAppearancePreferenceController({ readV2: () => null, readLegacyV1: () => null, writeV2: () => {} }, () => {});
  const props = { runtime, copies: { list: async () => [] }, appearancePreference } as unknown as AppProps;
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(App, props)));
    const picker = container.querySelector<HTMLInputElement>('[data-testid="open-work-file"]')!;
    await act(async () => {
      Object.defineProperty(picker, "files", { value: [new File(["book"], "ledger.ro")] });
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => vi.waitFor(() => expect(runtime.queryCapacity).toHaveBeenCalledWith("r1")));
    expect(container.querySelector(".ts-entry-row")).not.toBeNull();
    if (fieldType === "number") {
      const cell = container.querySelector<HTMLElement>('[data-testid="cell:row-0:amount"]')!;
      for (const [key, modifiers] of [[" ", { shiftKey: true }], ["ArrowDown", { shiftKey: true }], ["=", { ctrlKey: true }]] as const) {
        const event = new KeyboardEvent("keydown", { key, ...modifiers, bubbles: true, cancelable: true });
        await act(async () => cell.dispatchEvent(event));
        expect(event.defaultPrevented).toBe(true);
      }
      expect(runtime.insertRow).not.toHaveBeenCalled();
      expect(container.querySelector('[role="alert"].ts-row-error')?.textContent)
        .toBe("This table has reached the 10,000-row limit for adding rows here. Nothing was changed.");
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
