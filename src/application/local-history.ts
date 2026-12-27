import type { PublicationProjection } from "../../public/core-kit/experimental-client.js";
import { retainedFromLedger, retainedAtImport, survivingMarks, type RetainedExcel } from "./retained-excel.js";
import type { ImportedWorkbook, SourceWorkbook, WorkbookView } from "../contracts.js";

export const KNOWN_HISTORY_LIMIT = 64;

type HistoryDirection = "undo" | "redo";
export type ViewHistoryChange = (direction: HistoryDirection) => void;
// Groups count consecutive Work publications. Work owns each inverse edit.
type HistoryStep = "work" | number | ViewHistoryChange;

export interface LocalHistorySnapshot {
  occurrence: string | null;
  revision: string | null;
  retainedExcel?: RetainedExcel;
  undo: readonly HistoryStep[];
  redo: readonly HistoryStep[];
}

export function emptyLocalHistory(view?: WorkbookView | null): LocalHistorySnapshot {
  return { occurrence: view?.occurrence ?? null, revision: view?.revision ?? null, undo: [], redo: [] };
}

export function historyAfterImport(imported: ImportedWorkbook, source: SourceWorkbook): LocalHistorySnapshot {
  return { ...emptyLocalHistory(imported.view), retainedExcel: retainedAtImport(imported, source) };
}

export function historyAfterLocalOpen(view: WorkbookView, ledger: ImportedWorkbook["ledger"]): LocalHistorySnapshot {
  return { ...emptyLocalHistory(view), retainedExcel: retainedFromLedger(ledger) };
}

export function recordViewHistory(current: LocalHistorySnapshot, change: ViewHistoryChange): LocalHistorySnapshot {
  return { ...current, undo: [...current.undo, change], redo: [] };
}

function moveHistoryStep(current: LocalHistorySnapshot, direction: HistoryDirection): LocalHistorySnapshot {
  const step = current[direction].at(-1);
  if (!step) throw new Error(`No local ${direction} step to move.`);
  const opposite = direction === "undo" ? "redo" : "undo";
  const remaining = current[direction].slice(0, -1);
  if (typeof step === "number") remaining.push(step === 2 ? "work" : step - 1);
  return { ...current, [direction]: remaining, [opposite]: [...current[opposite], typeof step === "number" ? "work" : step] };
}

export function workHistoryStepCount(step: HistoryStep | undefined): number {
  return typeof step === "number" ? step : step === "work" ? 1 : 0;
}

export function groupLatestWorkSteps(current: LocalHistorySnapshot, direction: HistoryDirection = "undo"): LocalHistorySnapshot {
  const steps = current[direction];
  const previous = workHistoryStepCount(steps.at(-2));
  const latest = workHistoryStepCount(steps.at(-1));
  if (!previous || !latest) return current;
  return { ...current, [direction]: [...steps.slice(0, -2), previous + latest] };
}

export function applyViewHistory(current: LocalHistorySnapshot, direction: HistoryDirection): LocalHistorySnapshot | null {
  const step = current[direction].at(-1);
  if (typeof step !== "function") return null;
  step(direction);
  return moveHistoryStep(current, direction);
}

function sameOccurrencePublication(
  current: LocalHistorySnapshot,
  view: WorkbookView,
  publication: PublicationProjection,
): boolean {
  return current.occurrence === view.occurrence && current.revision === publication.base_revision &&
    publication.resulting_revision === view.revision && view.revision !== publication.base_revision;
}

/** Discard the local timeline when its Work history can no longer be confirmed. */
export function observeLocalHistory(current: LocalHistorySnapshot, view: WorkbookView): LocalHistorySnapshot {
  if (current.occurrence === view.occurrence && current.revision === view.revision) return current;
  return emptyLocalHistory(view);
}

export function confirmScalarHistory(
  current: LocalHistorySnapshot,
  view: WorkbookView,
  publication: PublicationProjection,
  admitted: boolean,
  before: WorkbookView | null = null,
): LocalHistorySnapshot {
  if (!sameOccurrencePublication(current, view, publication)) return emptyLocalHistory(view);
  const retained = current.retainedExcel;
  const marks = retained && {
    ...retained, cells: survivingMarks(retained.cells, before, view),
    undo: admitted ? [...retained.undo, retained.cells].slice(-KNOWN_HISTORY_LIMIT) : [], redo: [],
  };
  if (!admitted) return { ...emptyLocalHistory(view), retainedExcel: marks };
  // Once Work evicts its oldest step, the timeline cannot cross that step.
  const atCapacity = current.undo.reduce<number>((count, step) => count + workHistoryStepCount(step), 0) === KNOWN_HISTORY_LIMIT;
  const undo = atCapacity ? current.undo.slice(current.undo.findIndex(step => workHistoryStepCount(step) > 0) + 1) : current.undo;
  return {
    occurrence: view.occurrence,
    revision: view.revision,
    ...(marks && { retainedExcel: marks }),
    undo: [...undo, "work"],
    redo: [],
  };
}

export function confirmHistoryCommand(
  current: LocalHistorySnapshot,
  view: WorkbookView,
  publication: PublicationProjection,
  direction: HistoryDirection,
  continuingGroup = false,
): LocalHistorySnapshot {
  if (!sameOccurrencePublication(current, view, publication)) return emptyLocalHistory(view);
  const moved = { ...moveHistoryStep(current, direction), revision: view.revision };
  const retained = current.retainedExcel;
  if (retained) {
    const opposite = direction === "undo" ? "redo" : "undo";
    moved.retainedExcel = {
      ...retained, cells: retained[direction].at(-1)!,
      [direction]: retained[direction].slice(0, -1), [opposite]: [...retained[opposite], retained.cells],
    };
  }
  return continuingGroup ? groupLatestWorkSteps(moved, direction === "undo" ? "redo" : "undo") : moved;
}
