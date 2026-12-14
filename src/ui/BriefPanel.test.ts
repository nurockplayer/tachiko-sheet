import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BriefPanel, type BriefNotes, type BriefPanelProps } from "./BriefPanel.js";

const notes: BriefNotes = {
  id: "notes", value: "draft", editable: true, commitPending: false, controlsLocked: false,
  dirty: true, draftBound: true, stale: false,
  onChange: () => undefined, onKeyDown: () => undefined, onApply: () => undefined, onKeepDraft: () => undefined,
};

function render(overrides: Partial<BriefPanelProps> = {}): string {
  return renderToStaticMarkup(createElement(BriefPanel, {
    panelId: "ts-panel-brief", labelledBy: "ts-tab-brief", occurrence: "occurrence", revision: "revision",
    currentness: "current", entity: "entity", rowMeta: "Row 2 · same record as Table",
    columns: [{ id: "field", key: "field", display_name: "Field", field_type: "text", required: false }],
    row: { id: "entity", key: "entity", fields: [], blank_fields: ["field"] },
    notes,
    ...overrides,
  }));
}

describe("BriefPanel", () => {
  it("asks for a row when the table has none", () => {
    const markup = render({ row: null });
    expect(markup).toContain("Add a row in Table to see its linked facts here.");
    expect(markup).not.toContain("Linked facts");
  });

  it("shows the row address, linked facts and an applicable notes draft", () => {
    const markup = render();
    expect(markup).toContain("Row 2 · same record as Table");
    expect(markup).toContain('data-testid="brief:entity:field"');
    expect(markup).toContain("Unapplied notes draft");
    expect(markup).not.toMatch(/<button[^>]*disabled[^>]*>Apply notes/);
  });

  it("explains a missing or read-only notes column and a stale draft", () => {
    expect(render({ notes: null })).toContain("This work has no notes column.");
    const readOnly = render({ notes: { ...notes, editable: false } });
    expect(readOnly).toContain("This notes field is not editable in the current work.");
    expect(readOnly).toMatch(/<button[^>]*disabled[^>]*>Apply notes/);
    const stale = render({ notes: { ...notes, stale: true, draftBound: false } });
    expect(stale).toContain("Keep my draft");
  });

  it("shows the freshness notice when the work is not current", () => {
    expect(render({ currentness: "pending" })).toContain('class="ts-notice"');
  });
});
