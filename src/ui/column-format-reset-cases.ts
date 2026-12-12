import { act } from "react";
import { expect, it, vi } from "vitest";
import type { SheetShellProps, WorkbookView } from "../contracts.js";

export function testColumnFormatReset(
  makeView: () => WorkbookView,
  mount: (view: WorkbookView, overrides: Partial<SheetShellProps>) => Promise<{
    container: HTMLElement;
    focus(address: string): Promise<void>;
    key(value: string, options: KeyboardEventInit): Promise<void>;
  }>,
) {
  it.each(["both", "mixed", "single"] as const)("resets explicit formats for a %s column selection from Ctrl+1", async selection => {
    const view = makeView();
    view.table.columns[1]!.number_format = selection === "mixed" ? undefined : { kind: { type: "percent" }, decimals: 1, thousands_separator: false };
    view.table.columns[2]!.number_format = { kind: { type: "plain" }, decimals: 4, thousands_separator: true };
    const onSetColumnNumberFormat = vi.fn(async () => ({ kind: "confirmed" as const }));
    const ui = await mount(view, { onSetCellStyle: vi.fn(), onSetColumnNumberFormat });
    await ui.focus("B2");
    await ui.key(" ", { ctrlKey: true });
    if (selection !== "single") {
      const neighbour = ui.container.querySelector('th[data-column-letter="C"]')!;
      await act(async () => neighbour.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
    }
    await ui.key("1", { ctrlKey: true });
    const dialog = ui.container.querySelector('[role="dialog"][aria-label="Format Cells"]')!;
    const reset = Array.from(dialog.querySelectorAll("button")).find(button => button.textContent === "Reset to default");
    expect(reset).toBeDefined();
    const format = Array.from(dialog.querySelectorAll("select")).find(select => select.querySelector('option[value="percent"]'))!;
    expect(format.value).toBe(selection === "single" ? "percent" : "plain");
    await act(async () => reset!.click());
    const fields = selection === "both" ? ["c-impact", "c-priority"] : [selection === "single" ? "c-impact" : "c-priority"];
    expect(onSetColumnNumberFormat).toHaveBeenCalledExactlyOnceWith({ occurrence: view.occurrence, revision: view.revision }, "release_items", fields, null);
  });
}
