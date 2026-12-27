import type { FieldTarget, InteropState } from "../contracts.js";
import { findingCategoryLabel, findingMessage, importWarningText, isKeptFormulaValue } from "./interop-copy.js";

const PREPARE_XLSX_DESCRIPTION = "Prepare XLSX makes a new Excel file; the file you opened from is not changed, and your work here still needs Save.";

export type DownloadFormat = "csv" | "xlsx" | "ro";

export interface InteropPanelProps {
  panelId: string;
  labelledBy: string;
  interop: InteropState | null;
  controlsLocked: boolean;
  /** False when no live view witness exists, so nothing can be previewed or applied. */
  hasWitness: boolean;
  /** Whether there is text to trim / enough rows and key columns to deduplicate. */
  canPreviewTrim: boolean;
  canPreviewDeduplicate: boolean;
  cleanupTargetLabel(target: FieldTarget): string;
  onPreviewTrim(): void;
  onPreviewDeduplicate(): void;
  onCancelCleanup(): void;
  onApplyCleanup(previewId: string): void;
  workFileDownloadLocked: boolean;
  spreadsheetDownloadLocked: boolean;
  spreadsheetDraftLocked: boolean;
  spreadsheetDraftLockId: string;
  exportUnavailableId: string;
  openedFromWorkFile: boolean;
  onPrepareDownload(format: DownloadFormat, trigger: HTMLElement): void;
}

/** The Import & export tab: the fidelity ledger, cleanup previews and downloads. */
export function InteropPanel(props: InteropPanelProps) {
  const { interop, controlsLocked, spreadsheetDownloadLocked, spreadsheetDraftLocked, spreadsheetDraftLockId, exportUnavailableId } = props;
  const preview = interop?.cleanupPreview ?? null;
  const spreadsheetDescribedBy = spreadsheetDraftLocked ? spreadsheetDraftLockId : !interop?.metadata ? exportUnavailableId : undefined;
  return <div role="tabpanel" id={props.panelId} aria-labelledby={props.labelledBy} className="ts-panel ts-interop">
    <h2 className="ts-content-heading">Import &amp; export</h2>
    <section className="ts-interop-section" aria-label="Import & export changes and warnings">
      <h3 className="ts-content-heading">Changes and warnings</h3>
      {interop?.ledger.length ? <ul className="ts-ledger">{interop.ledger.map((finding, index) => <li key={`${finding.code}-${index}`}><strong>{findingCategoryLabel(finding.category)}</strong>: {isKeptFormulaValue(finding) ? importWarningText(finding) : findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul> : <p className="ts-empty">No import or export details are available for this work.</p>}
    </section>
    <section className="ts-interop-section" aria-label="Cleanup preview">
      <h3 className="ts-content-heading">Cleanup</h3>
      <p className="ts-subtle">Review the proposed cleanup. Nothing changes until you apply this preview.</p>
      <div className="ts-row-actions">
        <button type="button" className="ts-button" disabled={controlsLocked || !props.canPreviewTrim} onClick={() => props.hasWitness && props.onPreviewTrim()}>Preview trimming spaces</button>
        <button type="button" className="ts-button" disabled={controlsLocked || !props.canPreviewDeduplicate} onClick={() => props.hasWitness && props.onPreviewDeduplicate()}>Preview removing duplicate rows</button>
      </div>
      {preview ? (
        <div className="ts-preview" data-testid="cleanup-preview">
          <p>{preview.changes.length} cell changes and {preview.removed_entities.length} rows would change.</p>
          {preview.changes.length ? (
            <table className="ts-interop-targets" aria-label="Cleanup targets">
              <thead><tr><th scope="col">Target</th></tr></thead>
              <tbody>{preview.changes.map((change, index) => {
                return <tr key={`${change.target.entity}-${change.target.field}-${index}`}>
                  <td>{props.cleanupTargetLabel(change.target)}</td>
                </tr>;
              })}</tbody>
            </table>
          ) : null}
          <div className="ts-row-actions">
            <button type="button" className="ts-button" onClick={props.onCancelCleanup}>Cancel preview</button>
            <button type="button" className="ts-button ts-button--primary" disabled={controlsLocked || !props.hasWitness} onClick={() => props.hasWitness && props.onApplyCleanup(preview.preview_id)}>Apply preview</button>
          </div>
        </div>
      ) : null}
    </section>
    <section className="ts-interop-section" aria-label="Download spreadsheet">
      <h3 className="ts-content-heading">Download</h3>
      <p className="ts-subtle">Prepare a file from your current work. Review what it includes and any changes or warnings before downloading. {PREPARE_XLSX_DESCRIPTION}</p>
      <div className="ts-row-actions">
        <button type="button" className="ts-button" disabled={props.workFileDownloadLocked} onClick={(event) => props.onPrepareDownload("ro", event.currentTarget)}>Download work file (.ro)</button>
        <button type="button" className="ts-button" disabled={spreadsheetDownloadLocked} aria-describedby={spreadsheetDescribedBy} onClick={(event) => props.onPrepareDownload("csv", event.currentTarget)}>Prepare CSV</button>
        <button type="button" className="ts-button" disabled={spreadsheetDownloadLocked} aria-describedby={spreadsheetDescribedBy} onClick={(event) => props.onPrepareDownload("xlsx", event.currentTarget)}>Prepare XLSX</button>
      </div>
      {spreadsheetDraftLocked ? <p className="ts-hint" id={spreadsheetDraftLockId}>Finish or cancel unfinished edits before preparing a CSV or XLSX download.</p> : null}
      {!interop?.metadata ? <p className="ts-hint" id={exportUnavailableId}>CSV downloads the active table. XLSX downloads all supported tables. Summaries and charts are not included. {props.openedFromWorkFile ? "Download the work file to keep these changes." : "Save a copy to keep your work on this device."}</p> : null}
      {interop?.downloadStatus === "failed" ? <p className="ts-dialog-error" role="alert">{interop.downloadError ?? "The download failed; the current work is still open and unsaved changes were preserved."}</p> : null}
    </section>
  </div>;
}
