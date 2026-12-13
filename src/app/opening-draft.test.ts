// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { App } from "../App.js";
import { createAppearancePreferenceController } from "../application/appearance-preference.js";
import type { CoreKit, WorkbookView } from "../contracts.js";
import { createSheetRuntime } from "../runtime/session.js";

it.each(["failure with draft", "success with draft", "failure without draft", "stopped channel with draft"])(
  "settles progressive Open on %s",
  async scenario => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const hasDraft = scenario !== "failure without draft";
    const fails = scenario !== "success with draft";
    // #744: like the native channel, a stopped channel fails every later request.
    const stopped = scenario === "stopped channel with draft";
    let deadDispatches = -1;
    const live = () => {
      if (deadDispatches < 0) return;
      deadDispatches++;
      throw new Error("The native Designer runtime stopped unexpectedly: host exited");
    };
    const collection = { id: "sheet", key: "sheet", display_name: "Sheet", headerless: false, data_start_row: 2, entity_count: 1001 };
    const target = { entity: "row-0", field: "value" };
    const rows: WorkbookView["table"]["rows"] = Array.from({ length: collection.entity_count }, (_, index) => {
      const id = `row-${index}`;
      return { id, key: id, fields: [{
        target: { ...target, entity: id }, address: id, stored: { kind: "text", value: "Original" },
        editable_scalar: "text", formula: null, calculated: null, diagnostics: [],
      }] };
    });
    let revision = "r1";
    const table = () => ({
      revision, collection, rows, native_table_profile: true, cell_styling: { status: "supported" as const },
      columns: [{ id: target.field, key: "value", display_name: "Value", field_type: "text" as const, required: false }],
    });
    const bootstrap = () => ({ revision, title: "Book", default_collection: collection.key, collections: [collection], keyed_grouped_sum_definition_ids: [] });
    const windowOf = (start: number, count: number) => ({
      ...table(), columns_revision: "columns", start, total_rows: rows.length, unfiltered_rows: rows.length,
      rows: rows.slice(start, start + count),
    });
    let finishWindow!: () => void;
    const backgroundWindow = new Promise<void>(resolve => { finishWindow = resolve; });
    class MockRuntimeError extends Error {
      readonly failure = { code: "use_window_query" };
    }
    const client = {
      verifyPortableRo: async () => {},
      openPortableRoWorkingSize: async () => ({ profile: "working_size", bootstrap: bootstrap(), window: windowOf(0, 32) }),
      observeOccurrence: async () => { live(); return { scope: "book", revision }; },
      bootstrap: async () => { live(); return bootstrap(); },
      queryKeyedGroupedSum: vi.fn(async () => live()),
      queryTable: async () => { live(); throw new MockRuntimeError(); },
      queryTableWindow: vi.fn(async (_revision: string, _key: string, _filters: object, start: number, count: number) => {
        live();
        if (start === 32) {
          await backgroundWindow;
          if (stopped) deadDispatches = 0;
          live();
          if (fails) throw new Error("offscreen window failed");
        }
        return windowOf(start, count);
      }),
      editText: vi.fn(async (baseRevision: string, _target: typeof target, value: string) => {
        live();
        rows[0]!.fields[0]!.stored = { kind: "text", value };
        revision = "r2";
        return { base_revision: baseRevision, resulting_revision: revision };
      }),
    };
    const runtime = createSheetRuntime(async () => ({
      EXPERIMENTAL_CLIENT_KIT_ID: "tachiko-designer-client-kit/v0-experimental",
      createExperimentalDesignerClient: () => client,
      DesignerRuntimeError: MockRuntimeError,
    }) as unknown as CoreKit);
    const appearancePreference = createAppearancePreferenceController({
      readV2: () => null, readLegacyV1: () => null, writeV2: () => {},
    }, () => {});
    const copies = { list: async () => [], read: vi.fn(), readAny: vi.fn(), create: vi.fn(), createOpaque: vi.fn(), close: vi.fn() };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const editor = () => container.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-testid="cell-editor"]');
    const cell = () => container.querySelector<HTMLElement>('[data-work-entity="row-0"][data-work-field="value"]');
    const failedMessage = "The new work opened, but its values could not be confirmed.";
    try {
      await act(async () => root.render(createElement(App, { runtime, copies, appearancePreference })));
      const picker = container.querySelector<HTMLInputElement>('[data-testid="open-work-file"]')!;
      await act(async () => {
        Object.defineProperty(picker, "files", { value: [new File(["book"], "book.ro")] });
        picker.dispatchEvent(new Event("change", { bubbles: true }));
        await vi.waitFor(() => expect(client.queryTableWindow).toHaveBeenCalledWith("r1", "sheet", {}, 32, expect.any(Number), { display: true }), { timeout: 5_000 });
      });
      expect(container.querySelector('[data-testid="opening-window"]')).not.toBeNull();
      if (hasDraft) {
        await act(async () => { cell()!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
        const input = editor()!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, "draft-665");
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        expect(editor()?.value).toBe("draft-665");
        expect(client.editText).not.toHaveBeenCalled();
      }
      await act(async () => finishWindow());
      if (fails) expect(container.textContent).toContain(stopped ? "Tachiko Sheet stopped working in the background" : failedMessage);
      else expect(container.querySelector('[data-testid="project-ready"]')).not.toBeNull();
      if (!hasDraft) {
        expect(container.querySelector('[data-testid="opening-window"]')).toBeNull();
        expect(container.querySelector('[data-testid="project-ready"]')).toBeNull();
        expect(client.editText).not.toHaveBeenCalled();
        return;
      }
      expect(editor()?.value).toBe("draft-665");
      const note = () => container.querySelector(".ts-operation-notice")?.textContent ?? "";
      if (fails) expect(note()).toMatch(stopped ? /stopped/ : /Enter/);
      const dispatchedBeforeEnter = deadDispatches;
      await act(async () => {
        editor()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      });
      if (stopped) {
        expect(deadDispatches).toBe(dispatchedBeforeEnter);
        expect(note()).not.toMatch(/Enter/);
        expect(container.textContent).not.toContain("Refresh to read the work again");
        expect(editor()?.value).toBe("draft-665");
        return;
      }
      expect(client.editText).toHaveBeenCalledExactlyOnceWith("r1", target, "draft-665");
      expect(cell()?.textContent).toBe("draft-665");
    } finally {
      finishWindow();
      await act(async () => root.unmount());
      container.remove();
    }
  },
);
