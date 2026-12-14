import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { InteropState } from "../contracts.js";
import { InteropPanel, type InteropPanelProps } from "./InteropPanel.js";

const interop = {
  ledger: [], cleanupPreview: null, downloadStatus: "idle", downloadError: null, metadata: null,
} as unknown as InteropState;

function render(overrides: Partial<InteropPanelProps> = {}): string {
  return renderToStaticMarkup(createElement(InteropPanel, {
    panelId: "ts-panel-interop", labelledBy: "ts-tab-interop", interop, controlsLocked: false, hasWitness: true,
    canPreviewTrim: true, canPreviewDeduplicate: false, cleanupTargetLabel: (target) => `Target ${target.entity}/${target.field}`,
    onPreviewTrim: () => undefined, onPreviewDeduplicate: () => undefined, onCancelCleanup: () => undefined, onApplyCleanup: () => undefined,
    workFileDownloadLocked: false, spreadsheetDownloadLocked: true, spreadsheetDraftLocked: true,
    spreadsheetDraftLockId: "draft-lock", exportUnavailableId: "export-unavailable", openedFromWorkFile: false,
    onPrepareDownload: () => undefined,
    ...overrides,
  }));
}

describe("InteropPanel", () => {
  it("shows an empty ledger and enables only the cleanups that apply", () => {
    const markup = render();
    expect(markup).toContain("No import or export details are available for this work.");
    expect(markup).not.toMatch(/<button[^>]*disabled[^>]*>Preview trimming spaces/);
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Preview removing duplicate rows/);
    expect(markup).not.toContain('data-testid="cleanup-preview"');
  });

  it("lists cleanup targets with the shell's labels", () => {
    const markup = render({ interop: { ...interop, cleanupPreview: { preview_id: "p", changes: [{ target: { entity: "e", field: "f" } }], removed_entities: [] } } as unknown as InteropState });
    expect(markup).toContain("1 cell changes and 0 rows would change.");
    expect(markup).toContain("Target e/f");
    expect(markup).not.toMatch(/<button[^>]*disabled[^>]*>Apply preview/);
  });

  it("explains locked spreadsheet downloads and a failed download", () => {
    const markup = render({ interop: { ...interop, downloadStatus: "failed", downloadError: "Disk full" } as InteropState });
    expect(markup).toContain('aria-describedby="draft-lock"');
    expect(markup).toContain("Finish or cancel unfinished edits before preparing a CSV or XLSX download.");
    expect(markup).toContain("Save a copy to keep your work on this device.");
    expect(markup).toContain("Disk full");
    expect(render({ openedFromWorkFile: true })).toContain("Download the work file to keep these changes.");
  });
});
