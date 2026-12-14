import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { SheetShellProps } from "../contracts.js";
import { BriefFacts } from "./BriefFacts.js";
import type { TableColumn, TableRow } from "./projection-access.js";
import { freshnessNotice } from "./work-status-labels.js";

/** Decision-notes editor state; owned by SheetShell, rendered here. */
export interface BriefNotes {
  id: string;
  value: string;
  editable: boolean;
  /** Read-only while a commit is pending, so an Apply's outcome never races newer typing. */
  commitPending: boolean;
  controlsLocked: boolean;
  dirty: boolean;
  draftBound: boolean;
  stale: boolean;
  onChange(value: string): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void;
  onApply(): void;
  onKeepDraft(): void;
}

export interface BriefPanelProps {
  panelId: string;
  labelledBy: string;
  occurrence: string;
  revision: string;
  currentness: SheetShellProps["currentness"];
  columns: TableColumn[];
  /** The selected row; null when the table has no rows. */
  row: TableRow | null;
  entity: string;
  /** Meta line under the heading, following the worksheet address shown in Table. */
  rowMeta: string;
  /** Null when the work has no notes column. */
  notes: BriefNotes | null;
}

/** The Brief tab: linked facts and decision notes for the row selected in Table. */
export function BriefPanel({ panelId, labelledBy, occurrence, revision, currentness, columns, row, entity, rowMeta, notes }: BriefPanelProps) {
  if (!row) return <div role="tabpanel" id={panelId} aria-labelledby={labelledBy} className="ts-panel ts-brief-panel">
    <h1 className="ts-content-heading">Brief</h1>
    <p className="ts-empty">Add a row in Table to see its linked facts here.</p>
  </div>;
  return (
    <div role="tabpanel" id={panelId} aria-labelledby={labelledBy} className="ts-panel ts-brief-panel">
      {currentness === "current" ? null : <p className="ts-notice">{freshnessNotice(currentness)}</p>}
      <h1 className="ts-content-heading">Brief</h1>
      <p className="ts-content-meta">{rowMeta}</p>
      <div className="ts-brief-layout">
        <section className="ts-brief-facts" aria-labelledby="brief-facts-heading">
          <h2 className="ts-content-heading" id="brief-facts-heading">Linked facts</h2>
          <BriefFacts
            entity={entity}
            occurrence={occurrence}
            revision={revision}
            currentness={currentness}
            row={row}
            columns={columns}
          />
        </section>
        {notes ? <section className="ts-brief-notes" aria-label="Decision notes">
          <h2 className="ts-content-heading">Decision notes</h2>
          <p className="ts-subtle">
            Apply notes to the open work. Saving a copy is a separate action.
          </p>
          <label className="ts-field-label" htmlFor={notes.id}>
            Decision notes
          </label>
          <textarea
            id={notes.id}
            className="ts-notes"
            data-testid="notes-input"
            rows={5}
            value={notes.value}
            disabled={!notes.editable}
            readOnly={notes.commitPending}
            aria-describedby={notes.editable ? undefined : `${notes.id}-hint`}
            onChange={(event) => notes.onChange(event.currentTarget.value)}
            onKeyDown={notes.onKeyDown}
          />
          {notes.editable ? null : (
            <p className="ts-hint" id={`${notes.id}-hint`}>
              This notes field is not editable in the current work.
            </p>
          )}
          <div className="ts-row-actions">
            <button
              type="button"
              className="ts-button ts-button--primary"
              onClick={notes.onApply}
              disabled={!notes.editable || notes.controlsLocked || !notes.dirty || !notes.draftBound}
              title={notes.dirty ? undefined : "Change the notes before applying."}
            >
              Apply notes
            </button>
            {notes.stale ? (
              <>
                <span className="ts-hint" role="status">These notes were changed after you started editing. Check them, then keep your draft to apply it.</span>
                <button type="button" className="ts-button" onClick={notes.onKeepDraft} disabled={notes.controlsLocked}>Keep my draft</button>
              </>
            ) : <span className="ts-hint">{notes.dirty ? "Unapplied notes draft" : "No unapplied notes"}</span>}
          </div>
        </section> : <p className="ts-subtle">This work has no notes column. Brief shows the linked facts for the selected row.</p>}
      </div>
    </div>
  );
}
