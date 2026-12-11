// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import { headerlessWorksheetMount, makeView } from "./sheet-shell-test-fixtures.js";

describe("cell formatting toolbar", () => {
  const mount = headerlessWorksheetMount();

  it("disables cell styles and shortcuts while keeping column formatting available", async () => {
    const view = makeView();
    view.table.columns[0]!.field_type = "date";
    view.table.cell_styling = { status: "unsupported", reason: "read_only_table" };
    const onSetCellStyle = vi.fn(async () => ({ kind: "confirmed" as const }));
    const onSetColumnAlignment = vi.fn(async () => ({ kind: "confirmed" as const }));
    const onSetColumnDateFormat = vi.fn(async () => ({ kind: "confirmed" as const }));
    const ui = await mount(view, { importedSourceName: null, onSetCellStyle, onSetColumnAlignment, onSetColumnDateFormat });
    await ui.focus("A2");

    const toolbar = ui.container.querySelector<HTMLElement>('[role="toolbar"][aria-label="Format"]')!;
    const bold = toolbar.querySelector<HTMLButtonElement>('[aria-label="Bold"]')!;
    const dateFormat = toolbar.querySelector<HTMLSelectElement>('select[aria-label="Date format"]')!;
    const alignment = toolbar.querySelector<HTMLButtonElement>('[aria-label="Align left"]')!;
    expect(dateFormat.disabled).toBe(false);
    expect(dateFormat.title).toBe("Date format");
    expect(alignment.disabled).toBe(false);
    expect(bold.disabled).toBe(true);
    expect(bold.title).toBe("This table doesn't support cell formatting");

    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      for (const key of ["b", "i", "u", "1"]) await ui.key(key, modifier);
    }
    expect(onSetCellStyle).not.toHaveBeenCalled();
    expect(onSetColumnAlignment).not.toHaveBeenCalled();
    expect(onSetColumnDateFormat).not.toHaveBeenCalled();
    expect(ui.container.querySelector('[role="dialog"][aria-label="Format Cells"]')).toBeNull();
  });
});
