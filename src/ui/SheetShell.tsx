import type { OpenedFile } from "../host/opened-file";
import { completionMayUpdateUi as completionIntentIsCurrent, survivingFocusedKey, firstUsableCompletionTarget } from "../app/mutation-completion.js";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import type { FieldProjection } from "../../public/core-kit/experimental-client.js";
import { flushSync } from "react-dom";
import { appearanceDensity } from "../application/appearance-preference.js";
import { emptyLocalHistory } from "../application/local-history.js";
import { sameAppearanceChoice } from "../application/appearance-model.js";
import type {
  AppearanceDensity,
  AppearancePreferenceSnapshot,
  AppearanceProfileId,
} from "../application/appearance-preference.js";
import type {
  Currentness,
  CellEdit,
  CellStyleRows,
  CommitOutcome,
  FieldTarget,
  ImportSelection,
  KeyedGroupedSumBindingCatalog,
  KeyedGroupedSumBindingChoice,
  KeyedGroupedSumResult,
  ReportConfiguration,
  ReportPresentationTextField,
  RowCommandOutcome,
  SalesEntryOutcome,
  SalesCatalogLayoutMarker,
  SalesEntryTipMarker,
  SheetShellProps,
  SavedCopySummary,
  ViewWitness,
  WorkbookView,
  ImportReread,
} from "../contracts.js";
import type { InterfaceProfileV1 } from "../application/interface-profile-contract.js";
import { LOCAL_RUNTIME_RELOAD_REQUIRED_MESSAGE, reportPresentationTextLimitViolation, savedCopiesAreVisible } from "../contracts.js";
import { EDIT_CELLS_MAX, cutBlockRefusal, cutValueEdits, ClipboardRefusal, decodeTsv, encodeTsv, NATIVE_INSERTION_LIMIT_MESSAGE, pasteRefusal, rectangle, routePaste, stepAddress, transposeClipboardRows, type CellAddress, type CellRectangle } from "./clipboard.js";
import { SelectionStatisticsBar } from "./SelectionStatisticsBar.js";
import { selectionStatisticsRange, selectionStatisticsTargets } from "./selection-statistics.js";
import type { SelectionStatisticsProjection, SelectionStatisticsRange } from "../../public/core-kit/runtime/protocol.js";
import { copiedEdges } from "./copied-area.js";
import { CSV_DELIMITER_LABELS, CSV_ENCODING_LABELS, type CsvDelimiter, type CsvEncoding } from "./csv-text.js";
import { edgeAddress, homeEndAddress, pageAddress, todayIsoDate, tabRunAfterMove, tabRunEnterTarget } from "./grid-navigation.js";
import { rowInsertFocusTarget } from "./row-insert-focus.js";
import { blankCellCommitOffset, focusWrittenCell, startBlankCellEdit } from "./blank-cell-keys.js";
import { NATIVE_INSERTION_ROW_LIMIT, nativeInsertionFits, nativeInsertionLimitReached } from "../runtime/native-insertion-limit.js";
import { isTableSwitchShortcut, tableTabIndex, tableTabName } from "./workbook-tabs.js";
import { historyCommandForKey } from "./history-keyboard.js";
import { Modal } from "./Modal.js";
import { isComposingEvent } from "./composition-event.js";
import { ColumnDialog } from "./ColumnDialog.js";
import { submitColumnIntent, type ColumnDialogState, type ColumnDraft } from "./column-operations.js";
import { NewTableDialog } from "./NewTableDialog.js";
import { TemplatePicker } from "./TemplatePicker.js";
import { A1_HEADER_ROW, a1ColumnLetter, a1GeometryFor, a1RowNumber } from "./a1-geometry.js";
import { visibilityAxis, visibilityGap, visibilityTargets } from "./grid-visibility.js";
import { A1_TOO_MANY_ROWS, a1EditorStillCurrent, a1GoToTarget, a1NoteText, a1References, a1ReferencedRanges, a1RefusalText, cycleA1Reference, isTachikoFormulaSource, utf8SpanToUtf16 } from "./a1-formula.js";
import type { A1TranslationNote } from "../../public/core-kit/runtime/protocol.js";
import { ShortcutHelpDialog } from "./ShortcutHelpDialog.js";
import { DeleteTableDialog } from "./DeleteTableDialog.js";
import { RenameTableDialog } from "./RenameTableDialog.js";
import { DuplicateTableDialog } from "./DuplicateTableDialog.js";
import { ColumnRuleDialog } from "./ColumnRuleDialog.js";
import { ColumnAlignmentDialog } from "./ColumnAlignmentDialog.js";
import { ColumnFormatDialog } from "./ColumnFormatDialog.js";
import { FormatCellsDialog } from "./FormatCellsDialog.js";
import { CellFormatControls } from "./CellFormatControls.js";
import { columnFormatSettlement, nextStripAlignment, nextStripNumberFormat, stripNumberActionDisabled, type StripNumberAction } from "./column-format.js";
import type { CellStyleChange, DateFormat, NumberFormat } from "../../public/core-kit/runtime/protocol.js";
import { columnRuleKind } from "./column-rule.js";
import { duplicateLanding, supportsDuplicateTable } from "./duplicate-table.js";
import { DRAFT_ROW, draftInitializers, draftKeyAction, draftReadiness, draftRefusal, firstMissingDraftColumn, hasDraftInput, type RowDraft } from "./row-entry-model.js";
import { BriefFacts } from "./BriefFacts.js";
import { AppearanceSelector } from "./AppearanceSelector.js";
import { booleanText, cellDisplay, fieldClipboardText, formatNumberFor, type FieldDisplay, parseBooleanDraft, scalarEditOf, seedTextOf } from "./field-display.js";
import {
  cellKey,
  fieldForColumn,
  notesFieldFor,
  rowEntity,
  tableColumns,
  type TableColumn,
  type TableRow,
} from "./projection-access.js";
import { ReportCanvas } from "./ReportCanvas.js";
import { rowSource } from "./row-source.js";
import { copyColumnNames, sourceNames } from "./source-names.js";
import { bindingCatalogNames } from "./binding-catalog-names.js";
import { blankCellEditable, completionFor, cellEditSlot, cellEditorOptions, cellEditorUnchanged, cellOptionMatches, cellOptionsKeyAction, type CellOptionsUi, CellClearRefusal, emptyCellEdit, pastedCellEdit, type CellEditSlot } from "./cell-edit-slot.js";
import { clearCellEdits } from "./clear-cells.js";
import { fillDownPlan, FillDownRefusal } from "./fill-down.js";
import { adjacentFillBottom, fillDragTarget } from "./fill-handle.js";
import { fillSelectionPlan, FillSelectionRefusal } from "./fill-selection.js";
import { FormulaBar } from "./FormulaBar.js";
import { CellContextMenu } from "./CellContextMenu.js";
import { formulaPastePlan, FormulaPasteRefusal, type CopiedFormula } from "./formula-paste.js";
import { isMacPlatform, menuShortcut, type CellMenuItem } from "./cell-context-menu.js";
import { cellEditorOwnsPointer, FORMULA_BAR_DRAFT_ROW_HINT, FORMULA_BAR_GUIDANCE, formulaBarDraftValue, formulaBarKeyAction, formulaBarSource, formulaBarState, formulaColumnNameHint, formulaHandoffSettlement, formulaReferenceInsertion, hasPositionalAggregate, hiddenRowTargetLabel, inCellFormulaSource, insertFormulaReference, isFormulaCell, rowLabel, tableAdmitsFormulas, type FormulaBarDraft, type FormulaHandoffGrid, type FormulaSubmitHandoff } from "./formula-bar.js";
import { canChangeRequiredness, completeBlankCount, requirednessRefusal } from "./column-requiredness.js";
import { canRenameColumns } from "./column-rename-availability.js";
import { suggestedCopyName } from "./copy-name.js";
import { workFileOpenRefusal } from "./work-file-copy.js";
import { closeSaveUnavailableReason, copyFailureReason, savedCloseIsConfirmed } from "./save-close.js";
import { dropAppliedNotesDraft, isNotesDraftBound, keepNotesDraft as keptNotesDraft, markNotesConflicts, upsertNotesDraft, type NotesDraft } from "./notes-drafts.js";
import { chooseImportType, importColumnTypes, importConfirmationMessage, importRefusalMessage, largeImport, mixesNumbersAndText, sourcePreviewText, supportsAutoImport, suggestColumnType, type ImportColumnType, type ImportTypeChoice } from "./import-suggestions.js";
import { GRID_WINDOW_THRESHOLD, gridPinnedRows, gridWindowAround, gridWindowRange, gridWindowScrollHeight, gridWindowSegments, measuredRowPitch, scrollTopToReveal, type GridWindowRange } from "./grid-window.js";
import { autoFitWidth, clampColumnWidth, columnWidthToPx, columnWidthToUnits, COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, rowViewBlockRows, rowViewDisplaySignature, rowViewChoicesAllChecked, rowViewConditionError, rowViewFilterKeyAction, rowViewKeepingRows, rowViewOrder, rowViewPasteRefusal, rowViewRecordForOccurrence, rowViewSettingsForColumns, rowViewSettingsForFilter, rowViewWithWidth, rowViewValueChoices, storedSortRequest, type RowViewComparison, type RowViewFilter, type RowViewRecord, type RowViewSettings } from "./row-view.js";
import { ResultsPane, SalesTip } from "./ResultsPane.js";
import { GroupTotalsPane, type GroupTotalsScopeChoice } from "./GroupTotalsPane.js";
import { defaultGroupSetup, groupDimensions, groupScopeFor, groupableColumns, measureColumns, type GroupSetup } from "./group-totals.js";
import { COLUMN_TOTALS_ENTITY_BYTES, type GroupTotalsOutcome } from "../runtime/session.js";
import { type ResultChartMode } from "./results-model.js";
import { findingCategoryLabel, findingMessage, findingLocation } from "./interop-copy.js";
import { useHostCopy } from "./host-copy.js";
import { CellOptionsPopup, FormulaHint } from "./CellOptionsPopup.js";
import { functionSuggestions, functionHint, insertFunction } from "./formula-hints.js";
import { findGridMatches, findStatusText, replaceTargets, stepGridMatch } from "./find-in-grid.js";
import { useHostFiles } from "../host/host-files.js";
import { PrintTable } from "./PrintTable.js";
import "./sheet-shell.css";

type EditableKind = "auto" | "number" | "text" | "boolean" | "date";
type ActiveTab = "table" | "summary" | "report" | "brief" | "interop";

const SAVE_BOUND_DESCRIPTION = "Save changes to this copy (like Excel's Save). The file you opened from is not changed.";
const SAVE_UNBOUND_DESCRIPTION = "Save your work as a copy you can reopen here. The file you opened from is not changed.";
const SAVE_COPY_DESCRIPTION = "Keep this copy and save another one (like Excel's Save As).";
const PREPARE_XLSX_DESCRIPTION = "Prepare XLSX makes a new Excel file; the file you opened from is not changed, and your work here still needs Save.";

// Work e434dc38, packages/browser-client/runtime/src/interop_adapter.rs (input byte limits).
// Home uses ordinary import; MB here follows Work's binary byte limits.
const HOME_IMPORT_LIMITS_DESCRIPTION = "CSV text or Excel files up to 2 MB; an Excel file can unpack to at most 8 MB. Larger plain sheets also have a 1 MB limit on cell text. Some styles and features are not imported.";

/** Rendered width of a sized column without a stored width; matches `.ts-grid--sized`. */
const SIZED_COLUMN_DEFAULT_WIDTH = 160;

let columnMeasureCanvas: HTMLCanvasElement | null = null;

/** Text widths in the grid's own font, through one reused offscreen canvas. */
function textMeasure(font: string): (text: string) => number {
  columnMeasureCanvas ??= document.createElement("canvas");
  const context = columnMeasureCanvas.getContext("2d");
  if (!context) return (text) => text.length * 7;
  context.font = font;
  return (text) => context.measureText(text).width;
}

interface EditorState {
  entity: string;
  field: string;
  kind: EditableKind;
  value: string;
  original: string;
  readonly startedWithReplacement?: boolean;
  /** A reopened editor is a new editing session even when it holds the same text. */
  instance: number;
}

/** One props object for both cell editor elements, so the two stay identical. */
interface CellEditorProps {
  className: string;
  "aria-label": string;
  "aria-describedby"?: string;
  placeholder?: string;
  "aria-busy": boolean;
  "data-testid": string;
  role?: React.AriaRole;
  "aria-autocomplete"?: "none" | "inline" | "list" | "both";
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
  "aria-activedescendant"?: string;
  disabled: boolean;
  readOnly?: boolean;
  value: string;
  ref(node: HTMLInputElement | HTMLTextAreaElement | null): void;
  onDoubleClick(event: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  onBlur(event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  onChange(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  onKeyUp(event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  onSelect(event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>): void;
}

export function cellEditorFormulaSource(editor: Pick<EditorState, "entity" | "value">): string | null {
  return editor.entity === DRAFT_ROW ? null : inCellFormulaSource(editor.value);
}

export function cellEditorAcceptsFormulaReferences(editor: Pick<EditorState, "entity" | "kind" | "value">): boolean {
  return editor.entity !== DRAFT_ROW &&
    (editor.kind === "number" || editor.kind === "text" || editor.kind === "date") &&
    editor.value.trimStart().startsWith("=");
}

export function formulaOptionsUi(ui: CellOptionsUi & { key: string } | null, key: string, cellKey: string): CellOptionsUi {
  return ui?.key === key ? ui : { open: true, index: !ui || ui.key === cellKey ? -1 : 0, navigated: false };
}

export function formulaOptionIndex(index: number, count: number): number | null {
  return count > 0 ? Math.min(Math.max(index, 0), count - 1) : null;
}

export function formulaTabKeepsField(exactField: boolean, ui: CellOptionsUi): boolean {
  return exactField && !ui.navigated;
}

export function cellEditorListAttributes(suggestionCount: number, allowedCount: number, open: boolean): Pick<CellEditorProps, "role" | "aria-autocomplete" | "aria-expanded"> {
  return suggestionCount > 0 || allowedCount > 0
    ? { role: "combobox", "aria-autocomplete": "list", "aria-expanded": open }
    : {};
}

type ClipboardPasteMode = "paste" | "values" | "transpose" | "formulas";

interface GridPosition {
  entity: string;
  field: string;
}

interface TableTabEntry {
  text: string;
  commit?: "Tab" | "Enter";
}

interface HistoryFocusRequest {
  operationId: number;
  occurrence: string | null;
  initiator: HTMLElement | null;
  publicationTarget: FieldTarget | null;
  userDestination: HTMLElement | null;
  retainFillSelection: boolean;
  settled: boolean;
}

interface ReportTextDraft {
  occurrence: string;
  definitionId: string;
  type: ReportConfiguration["type"];
  values: Partial<Record<ReportPresentationTextField, string>>;
}

/** Definitions without a visible result still need an explicit refresh path. */
export function missingKeyedGroupedSumDefinitionIds(
  definitionIds: readonly string[],
  results: readonly Pick<import("../contracts.js").KeyedGroupedSumResult, "definitionId">[],
): string[] {
  const resultIds = new Set(results.map((result) => result.definitionId));
  return definitionIds.filter((definitionId) => !resultIds.has(definitionId));
}

export function salesEntryFocusTarget(view: WorkbookView, marker: SalesEntryTipMarker | null): { entity: string; field: string } | null {
  if (!marker || marker.occurrence !== view.occurrence || marker.collection !== view.table.collection.key || marker.field !== "price") return null;
  return catalogPriceFocusTarget(view);
}

export function salesCatalogFocusTarget(view: WorkbookView, marker: SalesCatalogLayoutMarker | null): { entity: string; field: string } | null {
  if (!salesCatalogLayoutEligible(view, marker)) return null;
  return catalogPriceFocusTarget(view);
}

function catalogPriceFocusTarget(view: WorkbookView): { entity: string; field: string } | null {
  const columns = tableColumns(view.table);
  const priceColumns = columns.filter((column) => column.key === "price");
  const codeColumns = columns.filter((column) => column.key === "code");
  if (priceColumns.length !== 1 || codeColumns.length !== 1) return null;
  const priceColumn = priceColumns[0]!;
  const codeColumn = codeColumns[0]!;
  const penRows = rowSource(view.table).allRowsForNow().filter((row) => cellDisplay(row, codeColumn).text === "PEN");
  if (penRows.length !== 1) return null;
  const row = penRows[0]!;
  const priceField = fieldForColumn(row, priceColumn.id);
  return priceField ? { entity: rowEntity(row), field: priceField.target.field } : null;
}

export function salesCatalogLayoutEligible(view: WorkbookView, marker: SalesCatalogLayoutMarker | null): boolean {
  if (!marker || marker.occurrence !== view.occurrence || marker.collectionId !== view.table.collection.id) return false;
  const keys = tableColumns(view.table).map((column) => column.key);
  return keys.length === 3 && new Set(keys).size === 3 && ["code", "category", "price"].every((key) => keys.includes(key));
}

/** One-line Table filter status. */
export function rowViewStatusText(
  columns: readonly Pick<TableColumn, "id">[],
  settings: Pick<RowViewSettings, "filters">,
  shownRows: number,
  totalRows: number,
): string | null {
  return settings.filters?.some(filter => columns.some(column => column.id === filter.field))
    ? `Showing ${shownRows} of ${totalRows} rows` : null;
}

function updateGridViewRecord(
  current: RowViewRecord,
  occurrence: string,
  collection: string,
  update: (settings: RowViewSettings) => RowViewSettings,
): RowViewRecord {
  const base = rowViewRecordForOccurrence(current, occurrence);
  const previous = base.byCollection[collection] ?? {};
  const next = update(previous);
  if (next === previous) return base;
  return { occurrence, byCollection: { ...base.byCollection, [collection]: next } };
}

function rowViewHistoryChange(
  setGridViews: (update: (current: RowViewRecord) => RowViewRecord) => void,
  keptRowsByFilter: WeakMap<readonly RowViewFilter[], RowViewSettings["kept"]>,
  occurrence: string,
  collection: string,
  previous: RowViewSettings,
  next: RowViewSettings,
) {
  return (direction: "undo" | "redo") => {
    const settings = direction === "undo" ? previous : next;
    const kept = settings.filters && keptRowsByFilter.get(settings.filters);
    setGridViews(record => updateGridViewRecord(record, occurrence, collection, current => ({
      ...current,
      filters: settings.filters,
      kept,
    })));
  };
}

export function scrollCellIntoGridNearest(cell: HTMLElement, scrollport: HTMLElement): boolean {
  const before = cell.getBoundingClientRect();
  const port = scrollport.getBoundingClientRect();
  const bodyTop = port.top + scrollport.clientTop + (scrollport.querySelector<HTMLElement>("thead")?.getBoundingClientRect().height ?? 0);
  const bodyBottom = port.top + scrollport.clientTop + scrollport.clientHeight;
  const right = port.left + scrollport.clientLeft + scrollport.clientWidth;
  const frozen = scrollport.querySelector<HTMLElement>("thead .ts-frozen-first-column");
  const gutter = scrollport.querySelector<HTMLElement>(".ts-gutter-head");
  const left = cell.classList.contains("ts-frozen-first-column") ? port.left
    : frozen?.getBoundingClientRect().right ?? (port.left + (gutter?.getBoundingClientRect().width ?? 0));
  const wide = before.right - before.left > right - left;
  const tall = before.bottom - before.top > bodyBottom - bodyTop;
  const tolerance = 1;
  const visible = (rect: DOMRect) => (wide ? Math.abs(rect.left - left) <= tolerance : rect.left >= left - tolerance && rect.right <= right + tolerance)
    && (tall ? Math.abs(rect.top - bodyTop) <= tolerance : rect.top >= bodyTop - tolerance && rect.bottom <= bodyBottom + tolerance);
  if (wide ? Math.abs(before.left - left) > tolerance : before.left < left - tolerance) scrollport.scrollLeft -= left - before.left;
  else if (!wide && before.right > right + tolerance) scrollport.scrollLeft += before.right - right;
  if (tall ? Math.abs(before.top - bodyTop) > tolerance : before.top < bodyTop - tolerance) scrollport.scrollTop -= bodyTop - before.top;
  else if (!tall && before.bottom > bodyBottom + tolerance) scrollport.scrollTop += before.bottom - bodyBottom;
  return visible(cell.getBoundingClientRect());
}

export interface FocusRevealBounds {
  top: number;
  bottom: number;
}

export function focusRevealScrollDelta(target: FocusRevealBounds, visible: FocusRevealBounds, clearance = 4): number {
  const targetTop = target.top - clearance;
  const targetBottom = target.bottom + clearance;
  if (targetTop < visible.top) return targetTop - visible.top;
  if (targetBottom > visible.bottom) return targetBottom - visible.bottom;
  return 0;
}

export function focusRevealNextScrollTop(current: number, delta: number, maximum: number): number {
  return Math.max(0, Math.min(maximum, current + delta));
}

export function focusRevealStillCurrent(input: {
  targetConnected: boolean;
  targetIsActive: boolean;
  compositionConnected: boolean;
  compositionIsCurrent: boolean;
}): boolean {
  return input.targetConnected && input.targetIsActive && input.compositionConnected && input.compositionIsCurrent;
}

/** Directory selection is a host-level capability; the attribute is not in the React types. */
const directoryInputAttributes: Record<string, string> = { webkitdirectory: "", directory: "" };

function formatHomeSavedAt(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return `${dateLabel}, ${timeLabel}`;
}

const savedNameWhitespaceLabels = new Map<string, string>([
  ["\u0009", "tab"],
  ["\u000a", "line feed"],
  ["\u000b", "vertical tab"],
  ["\u000c", "form feed"],
  ["\u000d", "carriage return"],
  [" ", "space"],
  ["\u0085", "next line"],
  ["\u00a0", "no-break space"],
  ["\u1680", "Ogham space mark"],
  ["\u2000", "en quad"],
  ["\u2001", "em quad"],
  ["\u2002", "en space"],
  ["\u2003", "em space"],
  ["\u2004", "three-per-em space"],
  ["\u2005", "four-per-em space"],
  ["\u2006", "six-per-em space"],
  ["\u2007", "figure space"],
  ["\u2008", "punctuation space"],
  ["\u2009", "thin space"],
  ["\u200a", "hair space"],
  ["\u2028", "line separator"],
  ["\u2029", "paragraph separator"],
  ["\u202f", "narrow no-break space"],
  ["\u205f", "medium mathematical space"],
  ["\u3000", "ideographic space"],
  ["\ufeff", "zero-width no-break space"],
]);

const savedNameInvisibleLabels = new Map<number, string>([
  [0x00ad, "soft hyphen"],
  [0x034f, "combining grapheme joiner"],
  [0x0600, "Arabic number sign"],
  [0x007f, "delete control"],
  [0x0080, "control character"],
  [0x200b, "zero-width space"],
  [0x200c, "zero-width non-joiner"],
  [0x200d, "zero-width joiner"],
  [0x202e, "right-to-left override"],
  [0xfe0f, "emoji variation selector"],
  [0xe0100, "supplementary variation selector"],
  [0xe0067, "tag character"],
  [0xe007f, "tag character"],
  [0x3164, "Hangul filler"],
]);

function isAcceptedNameInvisible(character: string): boolean {
  return /[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(character);
}

/** Names stay exact; describe accepted whitespace, control, format, or default-ignorable codepoints that presentation can hide or collapse. */
export function describeSavedCopyNameWhitespace(name: string): string | null {
  const characters = Array.from(name);
  const runs: Array<{ character: string; start: number; count: number }> = [];
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index];
    if (!isAcceptedNameInvisible(character)) continue;
    const previous = runs.at(-1);
    if (previous?.character === character && previous.start + previous.count === index + 1) {
      previous.count += 1;
    } else {
      runs.push({ character, start: index + 1, count: 1 });
    }
  }

  const details = runs.flatMap((run) => {
    const before = characters[run.start - 2];
    const after = characters[run.start - 1 + run.count];
    const adjacentMixedWhitespace =
      (before !== undefined && before !== run.character && isAcceptedNameInvisible(before)) ||
      (after !== undefined && after !== run.character && isAcceptedNameInvisible(after));
    const boundaryWhitespace = run.start === 1 || run.start + run.count - 1 === characters.length;
    if (run.character === " " && run.count === 1 && !adjacentMixedWhitespace && !boundaryWhitespace) return [];

    const codePoint = run.character.codePointAt(0) as number;
    const whitespaceKind = savedNameWhitespaceLabels.get(run.character);
    if (whitespaceKind) {
      const plural = `${whitespaceKind}s`;
      const article = /^(?:en |em |Ogham |ideographic )/u.test(whitespaceKind) ? "an" : "a";
      return [run.count === 1
        ? `${article} ${whitespaceKind} at character ${run.start}`
        : `${run.count} consecutive ${plural} starting at character ${run.start}`];
    }

    const code = `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
    const category = /\p{Cc}/u.test(run.character)
      ? "control character"
      : /\p{Cf}/u.test(run.character)
        ? "format character"
        : "default-ignorable character";
    const kind = savedNameInvisibleLabels.get(codePoint) ?? category;
    const article = /^(?:emoji |Arabic )/u.test(kind) ? "an" : "a";
    const repeatedKind = `${kind}s`;
    return [run.count === 1
      ? `${article} ${kind} (${code}, ${category}) at character ${run.start}`
      : `${run.count} consecutive ${repeatedKind} (${code}, ${category}) starting at character ${run.start}`];
  });

  if (details.length === 0) return null;
  if (details.length === 1) return `Name contains ${details[0]}.`;
  return `Name contains ${details.slice(0, -1).join(", ")}, and ${details.at(-1)}.`;
}

/** Report pixels follow their source result, not the selected table. */
export function reportRenderResetKey(
  view: Pick<WorkbookView, "occurrence" | "revision"> | null,
  report: ReportConfiguration | null,
  results: readonly KeyedGroupedSumResult[],
  currentness: Currentness,
): string {
  if (!view || !report || currentness !== "current") return "unavailable";
  const source = results.find((candidate) => candidate.definitionId === report.definitionId);
  return JSON.stringify({
    occurrence: view.occurrence,
    revision: view.revision,
    report,
    source: source
      ? { revision: source.revision, groups: source.groups, diagnostics: source.diagnostics }
      : null,
  });
}

/** Publish queued appearance state only after the controller commits that same complete choice. */
export function shouldPublishAppearanceCompositionEnd(
  queued: AppearancePreferenceSnapshot["pendingSelection"],
  snapshot: AppearancePreferenceSnapshot,
): boolean {
  return queued !== null && snapshot.pendingSelection === null &&
    sameAppearanceChoice(snapshot.selection, queued);
}

/** Available grid viewport inside the active panel, before the panel itself must scroll. */
function availableGridScrollHeight(gridTop: number, panelBottom: number): number {
  return Math.max(0, Math.floor(panelBottom - gridTop));
}

function sharedButtonFromTarget(target: EventTarget | null): HTMLButtonElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLButtonElement>(".ts-app .ts-button, .ts-app .ts-home-copy-action");
}

type SharedButtonPointerOwner = { button: HTMLButtonElement; pointerId: number };

function sharedButtonIsEligible(button: HTMLButtonElement): boolean {
  return !button.disabled && button.getAttribute("aria-disabled") !== "true" && button.getAttribute("aria-busy") !== "true";
}

function holdSharedButton(target: EventTarget | null): HTMLButtonElement | null {
  const button = sharedButtonFromTarget(target);
  if (!button || !sharedButtonIsEligible(button)) return null;
  button.setAttribute("data-ts-held", "");
  return button;
}

function clearOwnedSharedPointer(ownerRef: { current: SharedButtonPointerOwner | null }, pointerId?: number): void {
  const owner = ownerRef.current;
  if (!owner || (pointerId !== undefined && owner.pointerId !== pointerId)) return;
  owner.button.removeAttribute("data-ts-held");
  ownerRef.current = null;
}

function historyFocusDestinationIsUsable(element: HTMLElement | null, shell: HTMLElement | null): element is HTMLElement {
  if (!element || !shell?.contains(element) || !element.isConnected || element.getClientRects().length === 0) return false;
  if (element.closest("[hidden], [inert]") || element.getAttribute("aria-disabled") === "true") return false;
  if (element.matches(":disabled")) return false;
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

function releaseSharedButton(target: EventTarget | null, ownerRef: { current: SharedButtonPointerOwner | null }): void {
  const button = sharedButtonFromTarget(target);
  button?.removeAttribute("data-ts-held");
  if (button && ownerRef.current?.button === button) clearOwnedSharedPointer(ownerRef);
}

function releaseSharedKeyboardButton(target: EventTarget | null, ownerRef: { current: SharedButtonPointerOwner | null }): void {
  const button = sharedButtonFromTarget(target);
  if (button && ownerRef.current?.button === button) return;
  button?.removeAttribute("data-ts-held");
}

function clearHeldSharedButtons(ownerRef: { current: SharedButtonPointerOwner | null }): void {
  clearOwnedSharedPointer(ownerRef);
  document.querySelectorAll<HTMLButtonElement>(".ts-app .ts-button[data-ts-held], .ts-app .ts-home-copy-action[data-ts-held]").forEach((button) => {
    button.removeAttribute("data-ts-held");
  });
}

export function SheetShell(props: SheetShellProps) {
  const hostCopy = useHostCopy();
  const hostFiles = useHostFiles();
  const {
    requestByteLimit,
    view,
    openingWindowRows,
    busy,
    dirty,
    currentness,
    outcome,
    saveStatus,
    message,
    copies,
    copiesStatus = "ready",
    onRetryCopies = async () => {},
    onOpenFiles,
    workFileSaveUnavailableReason = null,
    takeOpenedFile,
    onOpenWorkFile = async () => { throw new Error("Opening work files is unavailable."); },
    workFileOmissions = [],
    onNewTable,
    onNewBlankWorkbook,
    onWriteCellAt,
    onInsertRow,
    onAddColumn,
    onSetColumnRequiredness,
    onSetColumnConstraint,
    onSetColumnNumberFormat, onSetColumnDateFormat, onSetColumnAlignment, onSetCellStyle, onSetColumnWidth, onSetTableVisibility,
    onRenameColumn,
    onRemoveColumn,
    onMoveColumn,
    onPasteCells,
    onPasteCellsAt,
    onEditCells,
    onMoveCells,
    onMoveCellsAt,
    onCopyFormula,
    onAutoSum,
    onRemoveRows,
    onSortTable,
    onRenameTable,
    onAddTable,
    onRangeToTable,
    onDeleteTable,
    onMoveTable,
    onDuplicateTable,
    onQueryShownTotals,
    onQueryColumnValues,
    onQueryGroupTotals,
    onTranslateA1Formula,
    onRenderA1Formula,
    onOpenExample,
    onOpenTemplate,
    onOpenSaved,
    onSelectCollection = async () => {},
    onCommit,
    localHistory = emptyLocalHistory(),
    onRecordViewHistory,
    onHistory = async () => null,
    onCreateCopy,
    boundCopyName = null,
    openedXlsxName = null,
    openedXlsxCopyReason = null,
    onSave,
    onDeleteCopy,
    onClose,
    onRefresh,
    interop = null,
    importedSourceName = null,
    importOrigin = null,
    onInspectImport = async () => { throw new Error("Spreadsheet import is unavailable."); },
    onImportCandidate = async () => false,
    onCancelImport = () => undefined,
    onPreviewReplace,
    onPreviewTrim = async () => null,
    onPreviewDeduplicate = async () => null,
    onCommitCleanup = async () => false,
    onCancelCleanup = () => undefined,
    onPrepareDownload = async () => false,
    onDownload = async () => false,
    j4Results = [],
    j4DefinitionIds = [],
    onPrepareJ4Bindings = async () => ({ collections: [] }),
    onCreateJ4 = async () => false,
    onRefreshJ4 = async () => false,
    onOpenJ4Canary = async () => { throw new Error("The sales example is unavailable."); },
    salesEntryTip = null,
    salesCatalogLayout = null,
    salesInitialNotSaved = false,
    salesExampleChanged = false,
    onDismissSalesEntryTip = () => undefined,
    report = null,
    onCreateReport = () => undefined,
    onUpdateReport = () => undefined,
    onExportReportPng = () => false,
    onRemoveReport = () => false,
  } = props;
  const heldPointerOwnerRef = useRef<SharedButtonPointerOwner | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const tableTabsRef = useRef<HTMLDivElement | null>(null);

  const [appearanceSnapshot, setAppearanceSnapshot] = useState(() =>
    props.appearancePreference.getSnapshot(),
  );
  const compositionEndTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (compositionEndTimer.current !== null) window.clearTimeout(compositionEndTimer.current);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const compact = window.matchMedia("(max-width: 1023px)");
    const sync = () => setCompactHomeLayout(compact.matches);
    sync();
    compact.addEventListener("change", sync);
    return () => compact.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const compact = window.matchMedia("(pointer: coarse), (hover: none), (max-width: 700px)");
    const sync = () => setCompactColumnActions(compact.matches);
    sync();
    compact.addEventListener("change", sync);
    return () => {
      compact.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      historyFocusRequestRef.current = null;
    };
  }, []);

  function selectAppearanceProfile(profileId: AppearanceProfileId): AppearancePreferenceSnapshot {
    const current = props.appearancePreference.getSnapshot();
    const choice = current.pendingSelection ?? current.selection;
    const snapshot = props.appearancePreference.selectBuiltIn(profileId, appearanceDensity(choice));
    if (!current.composing) setAppearanceSnapshot(snapshot);
    return snapshot;
  }

  function selectAppearanceDensity(density: AppearanceDensity): AppearancePreferenceSnapshot {
    const current = props.appearancePreference.getSnapshot();
    const snapshot = props.appearancePreference.selectDensity(density);
    if (!current.composing) setAppearanceSnapshot(snapshot);
    return snapshot;
  }

  function selectImportedAppearanceProfile(profile: InterfaceProfileV1): AppearancePreferenceSnapshot {
    const current = props.appearancePreference.getSnapshot();
    const snapshot = props.appearancePreference.selectImported(profile);
    if (!current.composing) setAppearanceSnapshot(snapshot);
    return snapshot;
  }

  function beginAppearanceComposition(): void {
    if (columnCompletionRef.current) columnCompletionRef.current.completeOnReply = false;
    if (compositionEndTimer.current !== null) {
      window.clearTimeout(compositionEndTimer.current);
      compositionEndTimer.current = null;
    }
    props.appearancePreference.beginComposition();
  }

  function scheduleAppearanceCompositionEnd(): void {
    if (compositionEndTimer.current !== null) window.clearTimeout(compositionEndTimer.current);
    compositionEndTimer.current = window.setTimeout(() => {
      compositionEndTimer.current = null;
      const queued = props.appearancePreference.getSnapshot().pendingSelection;
      const snapshot = props.appearancePreference.endComposition();
      if (shouldPublishAppearanceCompositionEnd(queued, snapshot)) {
        setAppearanceSnapshot(snapshot);
      }
    }, 0);
  }

  function renderAppearanceSelector(context: "home" | "workbook"): ReactNode {
    return (
      <AppearanceSelector
        context={context}
        preference={appearanceSnapshot}
        onSelectProfile={selectAppearanceProfile}
        onSelectDensity={selectAppearanceDensity}
        onSelectImported={selectImportedAppearanceProfile}
      />
    );
  }

  const [tab, setTab] = useState<ActiveTab>("table");
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [resultsHidden, setResultsHidden] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);
  // The live editor state for async continuations: a translation that returns
  // after the user typed more or moved cells must not touch the editor.
  const editorRef = useRef<EditorState | null>(null);
  useLayoutEffect(() => { editorRef.current = editor; }, [editor]);
  // Every opened editor is a new instance; a translation belongs to the one it
  // was requested for, even when the user cancelled and retyped the same text.
  const editorInstanceRef = useRef(0);
  // The editor whose A1 translation is waiting: one request per editor at a time.
  const a1TranslatingRef = useRef<number | null>(null);
  // The allowed-values list under the cell editor; another cell key means a fresh, open list.
  const [formulaCaret, setFormulaCaret] = useState(0);
  const [cellOptionsUi, setCellOptionsUi] = useState<CellOptionsUi & { key: string } | null>(null);
  // Every edit session, including reopening the same cell, starts with the list open.
  useEffect(() => { setCellOptionsUi(null); }, [editor?.entity, editor?.field]);
  const [notesDrafts, setNotesDrafts] = useState<NotesDraft[]>([]);
  const [commitPending, setCommitPending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [salesEntryOutcome, setSalesEntryOutcome] = useState<SalesEntryOutcome | null>(null);
  const [compactHomeLayout, setCompactHomeLayout] = useState(false);
  const [compactColumnActions, setCompactColumnActions] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse), (hover: none), (max-width: 700px)").matches);
  const [columnDialog, setColumnDialog] = useState<ColumnDialogState | null>(null);
  const [columnAnnouncement, setColumnAnnouncement] = useState<string | null>(null);
  const [stripPending, setStripPending] = useState(false);
  const stripPendingRef = useRef(false);
  const [gridViews, setGridViews] = useState<RowViewRecord>({ occurrence: null, byCollection: {} });
  // Each application of a filter has its own kept rows, including when history revisits it.
  const [keptRowsByFilter] = useState(() => new WeakMap<readonly RowViewFilter[], RowViewSettings["kept"]>());
  const [filterDraft, setFilterDraft] = useState<{ field: string; mode: "contains" | "values" | "condition"; text: string; op: RowViewComparison; checked: string[]; attempted?: boolean } | null>(null);
  const columnTriggerRef = useRef<HTMLElement | null>(null);
  const columnFocusIntentRef = useRef<ReturnType<typeof completionIntent> | null>(null);
  const [newTableOpen, setNewTableOpen] = useState(false);
  const openedFilePendingRef = useRef(true);
  const [openedFileSignal, setOpenedFileSignal] = useState(0);
  const [newTableDraftActive, setNewTableDraftActive] = useState(false);
  const [tableMenu, setTableMenu] = useState<{ key: string; id: string; name: string; x: number; y: number; witness: ViewWitness } | null>(null);
  const [renameTableDraftActive, setRenameTableDraftActive] = useState(false);
  const [deleteTable, setDeleteTable] = useState<{ key: string; name: string; witness: ViewWitness } | null>(null);
  const tableMenuRef = useRef<HTMLDivElement>(null);
  const tableDragRef = useRef<{ key: string; witness: ViewWitness } | null>(null);
  const [renameTable, setRenameTable] = useState<{ key: string; name: string; witness: ViewWitness } | null>(null);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateDraftActive, setDuplicateDraftActive] = useState(false);
  // Bound to the table it was opened on; a render for another table or occurrence never shows or submits it.
  const [ruleDialog, setRuleDialog] = useState<{ field: string; trigger: HTMLElement; collection: string; occurrence: string } | null>(null);
  const [alignmentDialog, setAlignmentDialog] = useState<{ field: string; trigger: HTMLElement; collection: string; occurrence: string } | null>(null);
  const [formatDialog, setFormatDialog] = useState<{ field: string; trigger: HTMLElement; collection: string; occurrence: string } | null>(null);
  const [formatCellsDialog, setFormatCellsDialog] = useState<{
    trigger: HTMLElement; position: GridPosition; identity: string | null; collection: string; witness: ViewWitness;
    rows: CellStyleRows; fields: string[]; numberFields: string[]; numberResetFields: string[]; numberFormat?: NumberFormat; numberUnavailable: string | null;
  } | null>(null);
  const [rowDraft, setRowDraft] = useState<RowDraft | null>(null);
  const [rowError, setRowError] = useState<{ message: string; fields?: string[]; missing?: boolean; aboveGrid?: boolean } | null>(null);
  const rowDraftActive = rowDraft !== null && (rowDraft.needsReview === true || hasDraftInput(rowDraft.values));
  const rowCommandPendingRef = useRef(false);
  const [rowInsertFocus, setRowInsertFocus] = useState<{
    intent: ReturnType<typeof completionIntent>;
    collection: string;
    revision: string;
    previousEntities: string[];
    field: string;
    draftFocusField?: string;
  } | null>(null);
  const newTableTriggerRef = useRef<HTMLButtonElement>(null);
  const duplicateTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [deleteSelection, setDeleteSelection] = useState<SavedCopySummary | null>(null);
  const deleteName = deleteSelection?.name ?? null;
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const deletePendingFocusRef = useRef<HTMLHeadingElement | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyReason, setCopyReason] = useState<string | null>(null);
  const [copyForClose, setCopyForClose] = useState(false);
  const [closeSaveAttempted, setCloseSaveAttempted] = useState(false);
  const closeSaveIntentRef = useRef<symbol | null>(null);
  const [savedClose, setSavedClose] = useState<(ViewWitness & { intent: symbol; name: string; phase: "clear-draft" | "confirm" }) | null>(null);
  const [copyName, setCopyName] = useState("");
  const savedCopyNamesInSessionRef = useRef(new Set<string>());
  const [copyPending, setCopyPending] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copyParentFailureMessage, setCopyParentFailureMessage] = useState<string | null>(null);
  const [captureCopyParentFailure, setCaptureCopyParentFailure] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const newWorkbookAfterClose = useRef(false);
  const [shortcutHelp, setShortcutHelp] = useState(false);
  const shortcutHelpOriginRef = useRef<HTMLElement | null>(null);
  function openShortcutHelp(origin: HTMLElement | null) {
    shortcutHelpOriginRef.current = origin;
    setTableMenu(null);
    setCellMenu(null);
    setFilterDraft(null);
    setCellOptionsUi(null);
    document.querySelectorAll<HTMLDetailsElement>(".ts-command-overflow[open], .ts-column-overflow[open]").forEach(menu => {
      if (origin && menu.contains(origin)) shortcutHelpOriginRef.current = menu.querySelector("summary");
      menu.open = false;
    });
    setShortcutHelp(true);
  }
  function closeShortcutHelp() { setShortcutHelp(false); requestAnimationFrame(() => shortcutHelpOriginRef.current?.focus()); }
  const [clipboardMessage, setClipboardMessage] = useState<{ text: string; refused: boolean; polite?: boolean } | null>(null);
  // Excel's Ctrl+`: a view choice like zoom, not saved with the work.
  const [showFormulas, setShowFormulas] = useState(false);
  const [gridZoom, setGridZoom] = useState(100);
  const gridScale = gridZoom / 100;
  const [activeColumnDisclosure, setActiveColumnDisclosure] = useState<HTMLDetailsElement | null>(null);
  useEffect(() => {
    if (!activeColumnDisclosure?.open) return;
    const reposition = () => positionColumnToolbar(activeColumnDisclosure);
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [activeColumnDisclosure, gridScale]);
  function stepGridZoom(delta: number): void {
    setGridZoom(current => Math.max(50, Math.min(200, current + delta)));
  }
  // Native listener: React's passive wheel listener cannot cancel webview zoom.
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !gridScrollRef.current?.contains(event.target as Node) || event.deltaY === 0) return;
      event.preventDefault();
      stepGridZoom(event.deltaY < 0 ? 10 : -10);
    };
    shell.addEventListener("wheel", wheel, { passive: false });
    return () => shell.removeEventListener("wheel", wheel);
  }, []);
  useLayoutEffect(() => {
    if (gridWindowed) syncGridWindow();
  }, [gridZoom]);
  const [cellSelection, setCellSelection] = useState<{ identity: string; revision: string; anchor: GridPosition; end: GridPosition; fromFillHandle?: boolean; wholeColumns?: boolean; wholeRows?: boolean } | null>(null);
  const [cellMenu, setCellMenu] = useState<{ x: number; y: number; position: GridPosition; activeCell?: GridPosition; pasteSpecial?: boolean; row?: true; column?: string; trigger?: HTMLElement } | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  // The live grid focus for async continuations: a translation that returns
  // after the user moved to another cell must not touch the editor it left.
  const focusedKeyRef = useRef<string | null>(null);
  useLayoutEffect(() => { focusedKeyRef.current = focusedKey; }, [focusedKey]);
  // The active match is a cell, so publication and filter changes re-resolve it.
  const [replaceDraft, setReplaceDraft] = useState<string | null>(null);
  const [replacePreviewId, setReplacePreviewId] = useState<string | null>(null);
  const [replaceMessage, setReplaceMessage] = useState("");
  const replaceRequestRef = useRef(0);
  const [find, setFind] = useState<{ query: string; active: { entity: string; field: string } | null } | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const findOriginRef = useRef<HTMLElement | null>(null);
  // The focused cell when Find opened: windowing may unmount its element meanwhile.
  const findOriginKeyRef = useRef<string | null>(null);
  // The bar's draft names its projection revision and cell, so a newer
  // occurrence or revision can never display text meant for the old one.
  const [formulaDraft, setFormulaDraft] = useState<FormulaBarDraft | null>(null);
  // Bound to the exact cell/revision instance that raised it, so a message is
  // never displayed under a different cell without any effect or extra render.
  const [formulaRefusal, setFormulaRefusal] = useState<{ identity: string; message: string; position?: number } | null>(null);
  // Work's note about the last translated formula stays until the next edit starts.
  const [a1Note, setA1Note] = useState<string | null>(null);
  useEffect(() => { if (editor || formulaDraft) setA1Note(null); }, [editor, formulaDraft]);
  const [gridRange, setGridRange] = useState<GridWindowRange>({ start: 0, end: 32 });
  const gridRowHeightRef = useRef(32);
  // Mirrors the ref so a measured pitch change re-renders spacer heights.
  const [gridRowHeight, setGridRowHeight] = useState(32);
  const gridHeaderHeightRef = useRef(32);
  const [gridHeaderHeight, setGridHeaderHeight] = useState(32);
  const gridFooterHeightRef = useRef(0);
  const [gridFooterHeight, setGridFooterHeight] = useState(0);
  // The print-only copy of the table exists only while a print is in flight.
  // A print request number (0 = none): a new request reprints even while the
  // previous copy is still waiting for afterprint.
  const [printing, setPrinting] = useState(0);
  const printRequestRef = useRef(0);
  const requestPrint = () => setPrinting(printRequestRef.current += 1);
  const gridScrollFrameRef = useRef<number | null>(null);
  const pasteRevealFrameRef = useRef<number | null>(null);
  const pendingPasteRevealRef = useRef<{ position: GridPosition; collectionIdentity: string | null; intent: { generation: number; occurrence: string | null }; settled: boolean; complete: boolean; viewport: { width: number; height: number } | null; frames: number } | null>(null);
  // A focus target waiting for its windowed row to mount, with the user-intent
  // generation at request time; any newer input cancels it.
  const pendingCellFocusRef = useRef<{ entity: string; field: string; generation: number } | null>(null);
  // Bumped by any pointer or key input outside the cell editor. A late
  // completion may move focus only if the user has not acted since.
  const focusIntentRef = useRef(0);
  // A formula submit's Tab/Enter handoff. It carries the projection it started
  // from and waits for the commit's own, because a filter change makes
  // the pre-commit grid order the wrong place to look for the neighbour.
  const pendingFormulaHandoffRef = useRef<FormulaSubmitHandoff | null>(null);
  // The projection the grid was last asked to render, so a submit that
  // completes after React already rendered it can settle without a new render.
  const renderedProjectionRef = useRef<FormulaHandoffGrid>({ viewKey: "", order: [], rowIndexByEntity: new Map(), windowed: false });
  // A submit's continuation runs with the render that started it, whose focus
  // helpers still describe the pre-commit window. It settles through this ref,
  // which the newest render refreshes, so the destination lookup and the row
  // reveal always speak about the same projection.
  const settleFormulaHandoffRef = useRef<() => void>(() => {});
  const focusWorksheetCellRef = useRef<(row: number, column: number) => void>(() => {});
  const focusWrittenCellRef = useRef<(at: CellAddress, offset?: CellAddress) => GridPosition | null>(() => null);
  const pendingTableTabRef = useRef<{ generation: number; entries: TableTabEntry[]; collecting: boolean } | null>(null);
  const resumeTableTabEntryRef = useRef<(entry: TableTabEntry) => void>(() => {});
  const newTableFocusIntentRef = useRef<number | null>(null);
  const duplicateFocusIntentRef = useRef<number | null>(null);
  const [addSheetFocus, setAddSheetFocus] = useState<{ generation: number; occurrence: string; source: string } | null>(null);
  const [rangeTableDialog, setRangeTableDialog] = useState<{
    witness: ViewWitness;
    range: SelectionStatisticsRange;
    label: string;
    trigger: HTMLElement;
    error?: string;
  } | null>(null);
  const liveOccurrenceRef = useRef<string | null>(null);
  const appFocusingRef = useRef(false);
  // Declared before the windowing effects so a replacement occurrence never
  // consumes a focus request queued for the previous one.
  useLayoutEffect(() => {
    liveOccurrenceRef.current = view?.occurrence ?? null;
    pendingCellFocusRef.current = null;
    invalidateCloseSaveIntent();
  }, [view?.occurrence]);
  const [historyFocusRequest, setHistoryFocusRequest] = useState<HistoryFocusRequest | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importPending, setImportPending] = useState(false);
  const [downloadFormat, setDownloadFormat] = useState<"csv" | "xlsx" | "ro" | null>(null);
  const [importChoice, setImportChoice] = useState<ImportTypeChoice | null>(null);
  // Re-reading the same workbook (the Total-row choice) keeps the column types
  // the person already chose; a different file starts from its suggestions.
  const carriedImportTypesRef = useRef<{ file: File | null; choice: ImportTypeChoice } | null>(null);
  const importSuggestions = useMemo(
    () => {
      const sheets = interop?.importInspection?.source.sheets ?? [];
      const large = largeImport(sheets);
      return sheets.map((sheet) => sheet.columns.map((_, column) => suggestColumnType(sheet.rows, column, large)));
    },
    [interop?.importInspection],
  );
  const importFormat = interop?.importInspection?.format;
  const importTypes = useMemo(() => {
    const inspection = interop?.importInspection;
    return inspection ? importColumnTypes(inspection.format, importChoice, importSuggestions, inspection.source.sheets) : [];
  }, [interop?.importInspection, importChoice, importSuggestions]);
  useEffect(() => {
    const carried = carriedImportTypesRef.current;
    carriedImportTypesRef.current = null;
    if (!carried || carried.file !== spreadsheetFileRef.current || carried.choice.types.length !== importSuggestions.length ||
        !carried.choice.types.every((types, sheet) => types.length === importSuggestions[sheet]!.length)) return;
    setImportChoice({ ...carried.choice, basis: importSuggestions });
  }, [importSuggestions]);
  const [j4Catalog, setJ4Catalog] = useState<KeyedGroupedSumBindingCatalog | null>(null);
  const [j4Binding, setJ4Binding] = useState<KeyedGroupedSumBindingChoice | null>(null);
  const j4PresentationCatalog = useMemo(() => j4Catalog ? bindingCatalogNames(j4Catalog, interop?.metadata ?? null, importedSourceName) : null, [j4Catalog, interop?.metadata, importedSourceName]);
  const [j4Pending, setJ4Pending] = useState(false);
  const [reportRenderReady, setReportRenderReady] = useState(false);
  const [reportRenderReadyKey, setReportRenderReadyKey] = useState("unavailable");
  const [reportTextDraft, setReportTextDraft] = useState<ReportTextDraft | null>(null);

  const saveUnavailableId = useId();
  const [downloadOmissions, setDownloadOmissions] = useState<string[]>([]);
  const fileInputId = useId();
  const spreadsheetInputId = useId();
  const copyNameId = useId();
  const copyErrorId = useId();
  const exportUnavailableId = useId();
  const spreadsheetDraftLockId = useId();
  const closeSaveUnavailableId = useId();
  const copyNameDescriptionBaseId = useId();
  const lockNoteId = useId();
  const notesId = useId();
  const tabId = (name: ActiveTab) => `ts-tab-${name}`;
  const panelId = (name: ActiveTab) => `ts-panel-${name}`;

  const cellRefs = useRef(new Map<string, HTMLTableCellElement>());
  const bindCell = useCallback((node: HTMLTableCellElement | null) => {
    if (!node) return;
    const { workEntity, workField, unallocatedEntity, unallocatedField } = node.dataset;
    const key = cellKey((workEntity ?? unallocatedEntity)!, (workField ?? unallocatedField)!);
    cellRefs.current.set(key, node);
    return () => { cellRefs.current.delete(key); };
  }, []);
  const historyFocusRequestRef = useRef<HistoryFocusRequest | null>(null);
  const historyQueueRef = useRef<{ direction: "undo" | "redo"; initiator: HTMLElement | null }[]>([]);
  const historyQueueIdentityRef = useRef<string | null>(null);
  const historyOperationIdRef = useRef(0);
  const mountedRef = useRef(false);
  const editorInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const columnCompletionRef = useRef<{ instance: number; viewKey: string; values: string[]; completeOnReply: boolean } | null>(null);
  const completionSuffixRef = useRef<{ instance: number; start: number; end: number; typed: string } | null>(null);
  const completionSelectionRef = useRef<{ instance: number; start: number; end: number } | null>(null);
  useLayoutEffect(() => {
    const selection = completionSelectionRef.current;
    const input = editorInputRef.current;
    if (selection && selection.instance === editor?.instance && input && input.ownerDocument.activeElement === input) {
      input.setSelectionRange(selection.start, selection.end);
    }
    completionSelectionRef.current = null;
  }, [editor]);
  const formulaInputRef = useRef<HTMLInputElement | null>(null);
  // One formula commit at a time: a second Apply or Enter while Work is
  // deciding must not publish the same edit twice.
  const formulaCommitInFlightRef = useRef(false);
  // The identity currently displayed by the bar; a late refusal compares it
  // before publishing a message meant for another cell.
  const formulaIdentityRef = useRef("");
  const selectEditorValueOnFocusRef = useRef(true);
  // Intent captured when a rejected commit asked to refocus its retained
  // editor; rechecked when the refocus is finally applied.
  const focusRejectedEditorRef = useRef<{ generation: number; occurrence: string | null } | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const tabRunStartRef = useRef<GridPosition | null>(null);
  const dragSelectRef = useRef<{ anchor: GridPosition; moved: boolean } | null>(null);
  const fillDragRef = useRef<{ source: CellRectangle; startX: number; startY: number; identity: string | null; revision: string | undefined } | null>(null);
  const [fillPreview, setFillPreview] = useState<CellRectangle | null>(null);
  // The window mouseup listener is registered once; it reads the live preview
  // and the latest finishFillDrag through refs.
  const fillPreviewRef = useRef<CellRectangle | null>(null);
  const finishFillDragRef = useRef(finishFillDrag);
  finishFillDragRef.current = finishFillDrag;
  const updateFillPreviewRef = useRef(updateFillPreviewAt);
  updateFillPreviewRef.current = updateFillPreviewAt;
  const suppressClickRef = useRef(false);
  const [dragSelecting, setDragSelecting] = useState(false);
  const updateDragSelectionRef = useRef(updateDragSelectionAt);
  updateDragSelectionRef.current = updateDragSelectionAt;
  // WebKit enables Edit > Cut, Copy and Paste on a cell only if these events are
  // cancelled, and the Mac app's Cmd+X, Cmd+C and Cmd+V go through that menu.
  useEffect(() => {
    const enableGridClipboard = (event: Event) => {
      const active = document.activeElement;
      if (active instanceof HTMLTableCellElement && active.matches("td[data-work-field]") && gridScrollRef.current?.contains(active)) event.preventDefault();
    };
    for (const type of ["beforecut", "beforecopy", "beforepaste"]) document.addEventListener(type, enableGridClipboard, true);
    return () => { for (const type of ["beforecut", "beforecopy", "beforepaste"]) document.removeEventListener(type, enableGridClipboard, true); };
  }, []);
  useEffect(() => {
    let scrollTimer: number | null = null;
    let pointerX = 0;
    let pointerY = 0;
    const stopScroll = () => {
      if (scrollTimer !== null) window.clearInterval(scrollTimer);
      scrollTimer = null;
    };
    const scroll = () => {
      const grid = gridScrollRef.current;
      if ((!fillDragRef.current && !dragSelectRef.current) || !grid) { stopScroll(); return; }
      const bounds = grid.getBoundingClientRect();
      const left = bounds.left + grid.clientLeft;
      const top = bounds.top + grid.clientTop + (grid.querySelector("thead")?.getBoundingClientRect().height ?? 0);
      const right = left + grid.clientWidth;
      const bottom = bounds.top + grid.clientTop + grid.clientHeight;
      if (dragSelectRef.current) {
        if (pointerY <= top) grid.scrollTop -= Math.min(60, 6 + (top - pointerY) * 0.4);
        if (pointerX <= left) grid.scrollLeft -= Math.min(60, 6 + (left - pointerX) * 0.4);
        if (pointerY >= bottom) grid.scrollTop += Math.min(60, 6 + (pointerY - bottom) * 0.4);
        if (pointerX >= right) grid.scrollLeft += Math.min(60, 6 + (pointerX - right) * 0.4);
        updateDragSelectionRef.current(Math.max(left + 1, Math.min(pointerX, right - 1)), Math.max(top + 1, Math.min(pointerY, bottom - 1)));
        return;
      }
      if (pointerY < bottom) { stopScroll(); return; }
      grid.scrollTop += Math.min(60, 6 + (pointerY - bottom) * 0.4);
      updateFillPreviewRef.current(pointerX, pointerY);
    };
    const move = (event: MouseEvent) => {
      if (dragSelectRef.current) {
        if (event.buttons === 0) { stopScroll(); dragSelectRef.current = null; setDragSelecting(false); return; }
        pointerX = event.clientX;
        pointerY = event.clientY;
        const grid = gridScrollRef.current!;
        const bounds = grid.getBoundingClientRect();
        const left = bounds.left + grid.clientLeft;
        const top = bounds.top + grid.clientTop + (grid.querySelector("thead")?.getBoundingClientRect().height ?? 0);
        const right = left + grid.clientWidth;
        const bottom = bounds.top + grid.clientTop + grid.clientHeight;
        updateDragSelectionRef.current(Math.max(left + 1, Math.min(pointerX, right - 1)), Math.max(top + 1, Math.min(pointerY, bottom - 1)));
        if (pointerX <= left || pointerY <= top || pointerX >= right || pointerY >= bottom) {
          if (scrollTimer === null) scrollTimer = window.setInterval(scroll, 50);
        } else stopScroll();
        return;
      }
      if (!fillDragRef.current) return;
      if (event.buttons === 0) { dropFillDrag(); return; }
      pointerX = event.clientX;
      pointerY = event.clientY;
      updateFillPreviewRef.current(pointerX, pointerY);
      const grid = gridScrollRef.current!;
      const bottom = grid.getBoundingClientRect().top + grid.clientTop + grid.clientHeight;
      if (pointerY >= bottom) {
        if (scrollTimer === null) scrollTimer = window.setInterval(scroll, 50);
      } else stopScroll();
    };
    const finish = (event: MouseEvent) => {
      stopScroll();
      // Text the drag selected natively would turn the next press into a text drag, which ends all mouse events.
      if (dragSelectRef.current?.moved) window.getSelection()?.removeAllRanges();
      suppressClickRef.current = dragSelectRef.current?.moved ?? false;
      dragSelectRef.current = null;
      setDragSelecting(false);
      const preview = fillPreviewRef.current;
      const drag = fillDragRef.current;
      fillDragRef.current = null;
      fillPreviewRef.current = null;
      setFillPreview(null);
      if (preview && drag) finishFillDragRef.current(preview, drag, isMacPlatform() ? event.altKey : event.ctrlKey);
    };
    const dropFillDrag = () => {
      stopScroll();
      fillDragRef.current = null;
      fillPreviewRef.current = null;
      setFillPreview(null);
    };
    // Escape during a fill drag cancels the drag and nothing else.
    const cancelFillDrag = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !fillDragRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      dropFillDrag();
    };
    // A button released outside the window sends no mouseup here, so the next
    // release anywhere would otherwise fill.
    window.addEventListener("mouseup", finish);
    window.addEventListener("mousemove", move);
    window.addEventListener("pointercancel", dropFillDrag);
    window.addEventListener("keydown", cancelFillDrag, true);
    window.addEventListener("blur", dropFillDrag);
    return () => {
      stopScroll();
      window.removeEventListener("mouseup", finish);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("pointercancel", dropFillDrag);
      window.removeEventListener("keydown", cancelFillDrag, true);
      window.removeEventListener("blur", dropFillDrag);
    };
  }, []);
  const resultsHideButtonRef = useRef<HTMLButtonElement | null>(null);
  const resultsShowButtonRef = useRef<HTMLButtonElement | null>(null);
  const resultsFocusRevealFrameRef = useRef<number | null>(null);
  const resultsWasHiddenRef = useRef(false);
  const priorChartModesRef = useRef(new Map<string, ResultChartMode>());
  const focusedSalesOccurrenceRef = useRef<string | null>(null);
  const spreadsheetInputRef = useRef<HTMLInputElement | null>(null);
  /** The file behind the open import preview, so a separator or encoding change re-reads it. */
  const spreadsheetFileRef = useRef<File | null>(null);
  const lastNotesOccurrenceRef = useRef<string | null>(null);
  const lastCellRef = useRef<HTMLTableCellElement | null>(null);
  const resultsOccurrenceRef = useRef<string | null>(null);
  const saveCopyButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeSaveButtonRef = useRef<HTMLButtonElement | null>(null);
  const keepEditingButtonRef = useRef<HTMLButtonElement | null>(null);
  const recoveryCloseTriggerRef = useRef<HTMLButtonElement | null>(null);
  const recoveryRefreshRef = useRef<HTMLButtonElement | null>(null);
  const desktopRefreshRef = useRef<HTMLButtonElement | null>(null);
  const commandOverflowSummaryRef = useRef<HTMLElement | null>(null);
  const importPendingFocusRef = useRef<HTMLHeadingElement | null>(null);
  const importRetryButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyNameInputRef = useRef<HTMLInputElement | null>(null);
  const copyParentMessageAtAttemptRef = useRef<string | null>(message);
  const downloadTriggerRef = useRef<HTMLElement | null>(null);
  const downloadPendingFocusRef = useRef<HTMLHeadingElement | null>(null);
  const reportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDraftChangeRef = useRef(props.onDraftChange);
  const onReportDraftChangeRef = useRef(props.onReportDraftChange);
  const focusEditorInput = useCallback((node: HTMLInputElement | HTMLTextAreaElement | null) => {
    editorInputRef.current = node;
    if (!node || node.ownerDocument.activeElement === node) return;
    node.focus();
    if (selectEditorValueOnFocusRef.current) node.select();
    else node.setSelectionRange(node.value.length, node.value.length);
  }, []);
  const bindFormulaInput = useCallback((node: HTMLInputElement | null) => {
    formulaInputRef.current = node;
  }, []);
  const viewKey = view ? `${view.occurrence}\u0000${view.revision}` : null;
  const collectionIdentity = view ? `${view.occurrence}\u0000${view.table.collection.key}` : null;
  const focusedProjectionRef = useRef<{ identity: string; rows: string[]; fields: string[] } | null>(null);
  const reportRenderKey = reportRenderResetKey(view, report, j4Results, currentness);
  const missingJ4DefinitionIds = missingKeyedGroupedSumDefinitionIds(j4DefinitionIds, j4Results);
  const resultsNeedAttention = j4Results.some((result) => result.diagnostics.length > 0) ||
    (currentness === "current" && missingJ4DefinitionIds.length > 0);
  // A Refresh recovery can temporarily remove the projection without proving
  // that its resident work was replaced. Keep the local-only draft attached
  // to its report until a non-null different occurrence, removal, or Close.
  const reportDraftRetained = Boolean(
    reportTextDraft && report &&
    reportTextDraft.definitionId === report.definitionId &&
    reportTextDraft.type === report.type &&
    (!view || reportTextDraft.occurrence === view.occurrence),
  );
  const activeReportTextDraft = reportDraftRetained && view ? reportTextDraft : null;
  const hasInvalidReportDraft = Boolean(reportDraftRetained && reportTextDraft && Object.keys(reportTextDraft.values).length > 0);
  const reportCanvasReady = reportRenderReady && reportRenderReadyKey === reportRenderKey;
  const onReportRenderState = useCallback((ready: boolean) => {
    setReportRenderReady(ready);
    setReportRenderReadyKey(ready ? reportRenderKey : "unavailable");
  }, [reportRenderKey]);

  useEffect(() => {
    onDraftChangeRef.current = props.onDraftChange;
  }, [props.onDraftChange]);

  useEffect(() => {
    onReportDraftChangeRef.current = props.onReportDraftChange;
  }, [props.onReportDraftChange]);

  useEffect(() => () => {
    if (resultsFocusRevealFrameRef.current !== null) {
      window.cancelAnimationFrame(resultsFocusRevealFrameRef.current);
      resultsFocusRevealFrameRef.current = null;
    }
  }, []);

  useEffect(() => {
    setEditor(null);
    const occurrence = view?.occurrence ?? null;
    if (occurrence !== null && lastNotesOccurrenceRef.current !== null && lastNotesOccurrenceRef.current !== occurrence) {
      setNotesDrafts([]);
    }
    if (occurrence !== null) lastNotesOccurrenceRef.current = occurrence;
    setCommitPending(false);
    setLocalError(null);
    setJ4Catalog(null);
    setJ4Binding(null);
    setJ4Pending(false);
    if (!viewKey) {
      setCopyOpen(false);
      setCloseOpen(false);
      setTab("table");
    }
  }, [viewKey]);

  // A newer projection invalidates any draft; a refused message belongs to the
  // cell that raised it. A draft is additionally bound to its cell identity, so
  // focus changes show the new cell's own source while an edit in progress is
  // never silently destroyed by merely looking at another cell.
  useEffect(() => {
    setFormulaDraft(null);
    setFormulaRefusal(null);
  }, [viewKey]);

  useEffect(() => {
    setReportTextDraft((current) => {
      if (!current || !report) return null;
      if (current.definitionId !== report.definitionId || current.type !== report.type) return null;
      return !view || current.occurrence === view.occurrence ? current : null;
    });
  }, [view?.occurrence, report?.definitionId, report?.type]);

  useLayoutEffect(() => {
    if (commitPending || !focusRejectedEditorRef.current) return;
    const input = editorInputRef.current;
    if (!editor || !input) {
      focusRejectedEditorRef.current = null;
      return;
    }
    if (props.busy || currentness === "unknown" || input.disabled) return;
    const intent = focusRejectedEditorRef.current;
    focusRejectedEditorRef.current = null;
    if (completionMayUpdateUi(intent)) withAppFocus(() => input.focus());
  }, [commitPending, currentness, editor, props.busy]);

  const table = view?.table ?? null;
  const cellStylingUnavailable = table?.cell_styling.status === "unsupported";
  const renameAvailable = Boolean(onRenameColumn && canRenameColumns(table, interop?.metadata ?? null));
  const importedXlsx = importOrigin ? importOrigin === "xlsx" || importOrigin === "imported" :
    /\.xlsx$/i.test(importedSourceName ?? "") || (!importedSourceName && !!interop?.metadata);
  const importedSheetLifecycle = importedXlsx || importOrigin === "csv";
  const saveCsvAsWorkbook = importOrigin === "csv" && !boundCopyName && (view?.collections.length ?? 0) > 1;
  const names = useMemo(() => sourceNames(interop?.metadata ?? null, importedSourceName, table), [interop?.metadata, importedSourceName, table]);
  const ledgerColumns = useMemo(() => interop?.ledgerColumns ? bindingCatalogNames(interop.ledgerColumns, interop.metadata, importedSourceName) : null, [interop?.ledgerColumns, interop?.metadata, importedSourceName]);
  // Resolve labels once for every consumer. IDs, keys and canonical projections
  // remain untouched; this array is presentation only.
  // Imported sheets retain main's header-inclusive labels and canonical geometry.
  const worksheet = Boolean(table?.collection.headerless && onWriteCellAt && !importedSourceName && !interop?.metadata);
  const headerRow = worksheet ? 0 : A1_HEADER_ROW;
  // These addresses describe unallocated grid space, never canonical entities.
  const sheetColumns = useMemo<TableColumn[]>(() => {
    if (!table) return [];
    const stored = tableColumns(table).map(column => ({
      ...column, display_name: names.column(table.collection.id, column.id) ?? column.display_name,
    }));
    return worksheet ? [...stored, ...Array.from({ length: Math.max(10, stored.length + 1) - stored.length }, (_, offset) => ({
      id: `worksheet-column:${stored.length + offset}`, key: "", display_name: a1ColumnLetter(stored.length + offset), field_type: "auto", required: false,
    }))] : stored;
  }, [table, names, worksheet]);
  const columnAxis = useMemo(() => visibilityAxis(sheetColumns, column => column.id), [sheetColumns]);
  const columns = columnAxis.visible;
  const storedRowCount = openingWindowRows ?? (table ? rowSource(table).total : 0);
  const insertionLimitReached = Boolean(table?.native_table_profile && nativeInsertionLimitReached(storedRowCount));
  const hasDraftRow = Boolean(table?.native_table_profile && onInsertRow && !insertionLimitReached);
  const tableSpace = Boolean(table?.native_table_profile && onWriteCellAt && !worksheet && !importedSourceName && !interop?.metadata);
  const storedRows = table?.rows;
  const adjacentColumn: TableColumn | null = tableSpace ? {
    id: "table-space-column", key: "", display_name: a1ColumnLetter(sheetColumns.length), field_type: "auto", required: false,
  } : null;
  const [gridViewportRows, setGridViewportRows] = useState(3);
  const boundRowDraft = rowDraft?.occurrence === view?.occurrence && rowDraft?.collection === table?.collection.id ? rowDraft : null;
  // View settings live only in React state, scoped to the current occurrence
  // and table. Replacing the work (a new occurrence) cannot inherit them.
  const rawGridSettings = view && table && gridViews.occurrence === view.occurrence
    ? gridViews.byCollection[table.collection.key]
    : undefined;
  const gridSettings = useMemo<RowViewSettings>(() => {
    const ids = new Set(sheetColumns.map((column) => column.id));
    const widths = rawGridSettings?.widths;
    const keptWidths = widths ? Object.entries(widths).filter(([field]) => ids.has(field)) : undefined;
    return {
      filters: rawGridSettings?.filters?.filter(filter => ids.has(filter.field)),
      kept: rawGridSettings?.kept,
      freezeFirstColumn: rawGridSettings?.freezeFirstColumn,
      widths: keptWidths === undefined ? undefined
        : keptWidths.length === Object.keys(widths!).length ? widths
        : keptWidths.length > 0 ? Object.fromEntries(keptWidths) : undefined,
    };
  }, [sheetColumns, rawGridSettings]);
  const [phoneLayout, setPhoneLayout] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 599px)").matches);
  useEffect(() => {
    const phone = window.matchMedia("(max-width: 599px)");
    const sync = () => setPhoneLayout(phone.matches);
    sync();
    phone.addEventListener("change", sync);
    return () => phone.removeEventListener("change", sync);
  }, []);
  const [frozenColumnGeometry, setFrozenColumnGeometry] = useState({ gutterWidth: 0, columnWidth: 0, scrollportWidth: 0 });
  const firstColumnTooWide = frozenColumnGeometry.gutterWidth + frozenColumnGeometry.columnWidth > frozenColumnGeometry.scrollportWidth / 2;
  const freezeRequested = Boolean(gridSettings.freezeFirstColumn && !phoneLayout);
  const freezeFirstColumn = freezeRequested && !firstColumnTooWide;
  const frozenColumnClass = (field: string) => freezeFirstColumn && field === columns[0]?.id ? " ts-frozen-first-column" : "";
  const displaySignature = rowViewDisplaySignature(gridSettings);
  // A confirmed insertion is already in the installed projection, so its kept
  // entry is committed with the confirmation rather than by a later effect.
  const sheetRows = useMemo<TableRow[]>(() => {
    if (!table) return [];
    const source = rowSource(table).allRowsForNow();
    const stored = gridSettings.filters?.length ? rowViewOrder(source, sheetColumns, gridSettings) : table.rows;
    return worksheet ? [...stored, ...Array.from({ length: Math.max(30, stored.length + 1) - stored.length }, (_, offset) => ({
      id: `worksheet-row:${source.length + offset}`, key: "", fields: [],
    }))] : stored;
  }, [sheetColumns, gridSettings, table, worksheet]);
  const storedRowAxis = useMemo(() => visibilityAxis(storedRows ?? [], rowEntity), [storedRows]);
  const rowAxis = useMemo(() => storedRows === sheetRows ? storedRowAxis : visibilityAxis(sheetRows, rowEntity),
    [sheetRows, storedRows, storedRowAxis]);
  const a1RowAxis = useMemo(() => worksheet
    ? visibilityAxis([...storedRowAxis.items, ...sheetRows.filter(row => row.id.startsWith("worksheet-row:"))], rowEntity)
    : storedRowAxis, [worksheet, sheetRows, storedRowAxis]);
  function storedRowFor(entity: string): TableRow | undefined {
    return storedRows?.[storedRowAxis.indices.get(entity) ?? -1];
  }
  useEffect(() => {
    const first = storedRows?.[0];
    setSelectedEntity(previous => {
      if (previous && storedRowAxis.indices.has(previous)) return previous;
      return first ? rowEntity(first) : null;
    });
  }, [view, storedRows, storedRowAxis]);
  const displayRows = rowAxis.visible;
  const gridRowCount = openingWindowRows ?? displayRows.length;
  const firstBlankRow = gridRowCount + Number(hasDraftRow);
  const blankRowsFiltered = tableSpace && hasDraftRow && Boolean(gridSettings.filters?.length);
  const blankRowCount = tableSpace && hasDraftRow && !blankRowsFiltered
    ? Math.max(0, Math.min(NATIVE_INSERTION_ROW_LIMIT - storedRowCount - 1, Math.max(1, gridViewportRows - firstBlankRow)))
    : 0;
  const blankRowEntity = (offset: number) => `table-space-row:${offset}`;

  function tableSpaceAddress(position: GridPosition): CellAddress | null {
    if (!tableSpace || !table) return null;
    const beside = position.field === adjacentColumn?.id;
    const below = position.entity.startsWith("table-space-row:");
    if (below && blankRowsFiltered) return null;
    if (!beside && !below) return null;
    const row = below ? storedRowCount + 1 + Number(position.entity.slice("table-space-row:".length))
      : (storedRowAxis.indices.get(position.entity) ?? -1);
    const column = beside ? sheetColumns.length : columnAxis.indices.get(position.field) ?? -1;
    return row >= 0 && column >= 0 ? { row, column } : null;
  }

  function focusTableSpace(row: number, column: number): boolean {
    const field = (columns[column] ?? (column === columns.length ? adjacentColumn : null))?.id;
    const entity = row < displayRows.length ? (displayRows[row] && rowEntity(displayRows[row]!))
      : row < firstBlankRow ? (column < columns.length ? DRAFT_ROW : null)
      : row < firstBlankRow + blankRowCount ? blankRowEntity(row - firstBlankRow) : null;
    if (!entity || !field) return false;
    setCellSelection(null);
    focusCell(entity, field);
    return true;
  }
  const gridWindowed = gridRowCount > GRID_WINDOW_THRESHOLD;
  useLayoutEffect(() => {
    const grid = gridScrollRef.current;
    const gutter = grid?.querySelector<HTMLElement>(".ts-gutter-head");
    const firstColumn = grid?.querySelector<HTMLElement>("thead .ts-column-header");
    if (!grid || !gutter || !firstColumn || !freezeRequested) return;
    const measure = () => {
      const gutterWidth = gutter.getBoundingClientRect().width;
      const columnWidth = firstColumn.getBoundingClientRect().width;
      const scrollportWidth = grid.clientWidth;
      grid.style.setProperty("--ts-frozen-gutter-width", `${gutterWidth / gridScale}px`);
      setFrozenColumnGeometry(current => current.gutterWidth === gutterWidth && current.columnWidth === columnWidth && current.scrollportWidth === scrollportWidth
        ? current : { gutterWidth, columnWidth, scrollportWidth });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(gutter);
    observer?.observe(firstColumn);
    observer?.observe(grid);
    return () => observer?.disconnect();
  }, [freezeRequested, table, tab, gridWindowed, gridZoom]);
  // The live row order for async continuations: a translation read against one
  // display order must not be applied after the rows moved under it.
  const displayRowsRef = useRef(displayRows);
  useLayoutEffect(() => { displayRowsRef.current = displayRows; }, [displayRows]);
  const findMatches = useMemo(() => find ? findGridMatches(displayRows, columns, find.query) : [], [find?.query, displayRows, columns]);
  const findIndex = find?.active ? findMatches.findIndex(match => match.entity === find.active!.entity && match.field === find.active!.field) : -1;
  // History and formula handoff need the full list to check target uniqueness.
  // Ordinary cell edits and navigation only need the next address.
  const readGridOrder = useMemo(() => {
    let order: GridPosition[] | undefined;
    return () => order ??= displayRows.flatMap((row) => {
      const entity = rowEntity(row);
      return columns.map((column) => ({ entity, field: column.id }));
    }).concat(hasDraftRow ? columns.map(column => ({ entity: DRAFT_ROW, field: column.id })) : []);
  }, [displayRows, columns, hasDraftRow]);
  useLayoutEffect(() => { tabRunStartRef.current = null; }, [collectionIdentity]);
  const rowIndexByEntity = useMemo(() => {
    if (displayRows === sheetRows) return rowAxis.indices;
    const indices = new Map<string, number>();
    displayRows.forEach((row, index) => indices.set(rowEntity(row), index));
    return indices;
  }, [displayRows, sheetRows, rowAxis.indices]);
  useLayoutEffect(() => {
    const start = tabRunStartRef.current;
    if (start && (!columns.length ||
        (!rowIndexByEntity.has(start.entity) && !(hasDraftRow && start.entity === DRAFT_ROW)))) tabRunStartRef.current = null;
  }, [columns.length, rowIndexByEntity, hasDraftRow]);

  function gridPositionAt(index: number): GridPosition | undefined {
    const rowIndex = Math.floor(index / columns.length);
    const column = columns[index % columns.length];
    if (!column) return undefined;
    const row = displayRows[rowIndex];
    const entity = row ? rowEntity(row) : hasDraftRow && rowIndex === displayRows.length ? DRAFT_ROW : null;
    return entity === null ? undefined : { entity, field: column.id };
  }

  function offsetGridPosition(position: GridPosition, step: number): GridPosition | undefined {
    const row = position.entity === DRAFT_ROW && hasDraftRow ? displayRows.length : rowIndexByEntity.get(position.entity);
    const column = columns.findIndex(item => item.id === position.field);
    if (row === undefined || column < 0) return undefined;
    return gridPositionAt(row * columns.length + column + step);
  }
  const focusedPosition = useMemo<GridPosition | null>(() => {
    const [entity, field] = focusedKey?.split("\u0000") ?? [];
    return entity && field ? { entity, field } : null;
  }, [focusedKey]);
  const focusedEntity = focusedPosition?.entity;
  const focusedEntityVisible = Boolean(focusedEntity && (focusedEntity === DRAFT_ROW
    ? hasDraftRow
    : rowIndexByEntity.has(focusedEntity) || focusedEntity.startsWith("table-space-row:")));
  // Reads only the focused instance's own projected formula (#129): never a
  // column-level rule, a computed-column claim or a neighbour's value.
  const worksheetFormulaLimitation = "Enter worksheet formulas directly in a cell that has a value.";
  const projectedFormulaState = { ...formulaBarState({
    viewIdentity: viewKey ?? "",
    table,
    columns: sheetColumns,
    rows: a1RowAxis.items,
    rowIndexByEntity: a1RowAxis.indices,
    rowDisplayed: Boolean(focusedEntity && rowIndexByEntity.has(focusedEntity)),
    headerRow,
    focus: focusedPosition,
    currentness,
    // Another operation's publication replaces the projection; this bar's own
    // submit is the one busy case that must keep the bar editable for itself.
    locked: props.busy && !commitPending,
  }), ...(worksheet ? { editable: false, reason: worksheetFormulaLimitation } : {}) };
  const witness: ViewWitness | null = useMemo(
    () => (view ? { occurrence: view.occurrence, revision: view.revision } : null),
    [view?.occurrence, view?.revision],
  );
  const formulaGeometry = useMemo(() => {
    if (!table || !onRenderA1Formula || currentness !== "current") return null;
    const geometry = a1GeometryFor(
      table.rows,
      worksheet ? sheetColumns.slice(0, tableColumns(table).length) : sheetColumns,
      "", { rows: [], range: true }, requestByteLimit, headerRow,
    );
    return geometry ? { geometry, key: JSON.stringify(geometry) } : null;
  }, [table, onRenderA1Formula, currentness, worksheet, sheetColumns, requestByteLimit, headerRow]);
  const [enteredInput, setEnteredInput] = useState<{
    occurrence: string;
    cells: Map<string, { source: string; text: string; geometryKey: string | null | undefined }>;
  } | null>(null);
  const enteredFormulas = enteredInput?.occurrence === witness?.occurrence ? enteredInput?.cells : undefined;
  function rememberFormulaInput(target: FieldTarget, source: string, text: string, notes?: readonly A1TranslationNote[]): void {
    // Work may bind a fixed-looking A1 range to an entire collection. Retain
    // the Work source in that case so editing shows the actual named binding.
    if (!witness || notes?.includes("range_tracks_collection")) return;
    const key = cellKey(target.entity, target.field);
    const geometryKey = notes ? formulaGeometry?.key : null;
    setEnteredInput(previous => {
      const cells = new Map(previous?.occurrence === witness.occurrence ? previous.cells : undefined);
      cells.set(key, { source, text, geometryKey });
      return { occurrence: witness.occurrence, cells };
    });
  }
  const formulaTarget = projectedFormulaState.target;
  const formulaKey = formulaTarget ? cellKey(formulaTarget.entity, formulaTarget.field) : "";
  const enteredFormula = enteredFormulas?.get(formulaKey);
  const matchingInput = enteredFormula?.source === projectedFormulaState.source ? enteredFormula : undefined;
  const enteredText = matchingInput && (matchingInput.geometryKey === null ||
    (formulaGeometry && matchingInput.geometryKey === formulaGeometry.key)) ? matchingInput.text : undefined;
  const showA1 = Boolean(projectedFormulaState.source && (matchingInput
    ? matchingInput.geometryKey !== null
    : importedXlsx || hasPositionalAggregate(projectedFormulaState.source)));
  // Start reads for formulas in the first rendered rows, before a selection.
  // Offscreen cells use the same read when focused.
  const warmFormulaTargets = useMemo(() => {
    if (!formulaGeometry) return [];
    return sheetRows.slice(gridRange.start, gridRange.start + gridViewportRows).flatMap(row =>
      row.fields.filter(field => field.formula && (importedXlsx || hasPositionalAggregate(field.formula.source)))
        .map(field => field.target));
  }, [formulaGeometry, sheetRows, gridRange.start, gridViewportRows, importedXlsx]);
  const readFocusedFormula = Boolean(showA1 && !enteredText &&
    !warmFormulaTargets.some(target => cellKey(target.entity, target.field) === formulaKey));
  const focusFormulaEntity = readFocusedFormula ? formulaTarget?.entity : undefined;
  const focusFormulaField = readFocusedFormula ? formulaTarget?.field : undefined;
  const [renderedFormulas, setRenderedFormulas] = useState<{
    witness: ViewWitness; geometry: typeof formulaGeometry; sources: Map<string, string>;
  } | null>(null);
  const formulaCollection = table?.collection.id;
  useEffect(() => {
    if (!onRenderA1Formula || !witness || !formulaGeometry || !formulaCollection) return;
    const targets = focusFormulaEntity && focusFormulaField
      ? [{ entity: focusFormulaEntity, field: focusFormulaField }, ...warmFormulaTargets]
      : warmFormulaTargets;
    if (!targets.length) return;
    let obsolete = false;
    void (async () => {
      const sources = new Map<string, string>();
      for (const target of targets) {
        const result = await onRenderA1Formula(witness, {
          collectionId: formulaCollection, rowEntityId: target.entity,
          targetFieldId: target.field, geometry: formulaGeometry.geometry,
        });
        if (obsolete) return;
        if (result?.kind === "translated") sources.set(cellKey(target.entity, target.field), `=${result.source}`);
      }
      setRenderedFormulas(previous => ({
        witness, geometry: formulaGeometry,
        sources: previous?.witness === witness && previous.geometry === formulaGeometry
          ? new Map([...previous.sources, ...sources]) : sources,
      }));
    })().catch((error: unknown) => {
      if (!obsolete) setLocalError(error instanceof Error ? error.message : String(error));
    });
    return () => { obsolete = true; };
  }, [onRenderA1Formula, witness, formulaGeometry, formulaCollection, focusFormulaEntity, focusFormulaField, warmFormulaTargets]);
  const renderedText = renderedFormulas?.witness === witness && renderedFormulas.geometry === formulaGeometry
    ? renderedFormulas.sources.get(formulaKey) : undefined;
  const formulaText = enteredText ?? (showA1 ? renderedText : projectedFormulaState.source);
  const formulaState = { ...projectedFormulaState, source: formulaText ?? "" };
  // A changed, identity-bound draft is unapplied user input: it blocks the same
  // operations as an open cell editor instead of silently vanishing with a new
  // revision. An unchanged bar value is only a selection, not a draft.
  const formulaDraftActive = Boolean(
    formulaDraft && formulaDraft.identity === formulaState.identity &&
    formulaDraft.value !== formulaState.source,
  );
  // A refusal names the cell instance that raised it. A newer cell or revision
  // simply never shows it — no clearing effect, so focus changes never schedule
  // a render of their own.
  const formulaError = formulaRefusal && formulaRefusal.identity === formulaState.identity
    ? { message: formulaRefusal.message, ...(formulaRefusal.position !== undefined ? { position: formulaRefusal.position } : {}) }
    : null;
  useLayoutEffect(() => {
    formulaIdentityRef.current = formulaState.identity;
  }, [formulaState.identity]);

  function address(position: GridPosition): CellAddress {
    return { row: rowIndexByEntity.get(position.entity) ?? -1, column: columns.findIndex(column => column.id === position.field) };
  }
  const clipboardIdentityRef = useRef(collectionIdentity);
  clipboardIdentityRef.current = collectionIdentity;
  const copiedFormulaRef = useRef<CopiedFormula & { identity: string | null } | null>(null);
  const [copiedArea, setCopiedArea] = useState<{
    identity: string | null;
    revision: string | undefined;
    area: CellRectangle;
    cut?: { text: string; entities: string[]; fields: string[] };
  } | null>(null);
  const [pasteRebind, setPasteRebind] = useState<typeof copiedArea>(null);
  useEffect(() => { setCopiedArea(null); }, [displaySignature]);
  // The clipboard's text can't say who wrote it, so the copy is only trusted until
  // anything else could have copied: another copy or cut here (this capture runs
  // before copyGrid sets the ref), or the window losing focus.
  useEffect(() => {
    const forget = (event: Event) => {
      copiedFormulaRef.current = null;
      const fromGrid = clipboardPosition(event.target);
      setCopiedArea(current => current?.cut || !fromGrid ? null : current);
    };
    const blur = () => { copiedFormulaRef.current = null; setCopiedArea(null); };
    window.addEventListener("copy", forget, true);
    window.addEventListener("cut", forget, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("copy", forget, true);
      window.removeEventListener("cut", forget, true);
      window.removeEventListener("blur", blur);
    };
  }, []);
  const boundSelection = cellSelection?.identity === collectionIdentity && cellSelection?.revision === view?.revision ? cellSelection : null;
  const selectionRectangle = boundSelection ? rectangle(address(boundSelection.anchor), address(boundSelection.end)) : null;
  const wholeRowRange = boundSelection?.wholeRows ? selectionRectangle : null;
  const boundCopiedArea = copiedArea?.identity === collectionIdentity && copiedArea?.revision === view?.revision ? copiedArea.area : null;
  useEffect(() => {
    if (!pasteRebind) return;
    if (copiedArea !== pasteRebind || collectionIdentity !== pasteRebind.identity) { setPasteRebind(null); return; }
    if (view?.revision !== pasteRebind.revision) {
      setCopiedArea({ ...pasteRebind, revision: view?.revision });
      setPasteRebind(null);
    }
  }, [pasteRebind, copiedArea, collectionIdentity, view?.revision]);
  // The cells the open formula draft names, outlined as Excel does while typing.
  const referencedRanges = useMemo(() => a1ReferencedRanges(
    editor
      ? cellEditorAcceptsFormulaReferences(editor) ? editor.value : ""
      : formulaDraft?.value ?? "",
  ), [editor, formulaDraft?.value]);
  useEffect(() => { setCellSelection(null); setClipboardMessage(null); setFilterDraft(null); }, [collectionIdentity]);

  useEffect(() => {
    const occurrence = view?.occurrence;
    // A missing projection (for example mid-Refresh) does not replace the
    // work: keep its view settings until a different confirmed occurrence.
    if (!occurrence) return;
    setGridViews((current) => rowViewRecordForOccurrence(current, occurrence));
  }, [view?.occurrence]);

  // Removing a column invalidates its settings outright. Undo can restore the
  // column, but it must not revive a filter the user never re-applied.
  useEffect(() => {
    if (!table || !view) return;
    const occurrence = view.occurrence;
    const collection = table.collection.key;
    const columnIds = new Set(columns.map((column) => column.id));
    setGridViews((current) => {
      const settings = current.byCollection[collection];
      if (current.occurrence !== occurrence || !settings) return current;
      const next = rowViewSettingsForColumns(settings, columnIds);
      if (next === settings) return current;
      return { ...current, byCollection: { ...current.byCollection, [collection]: next } };
    });
  }, [columns, table, view]);

  // A changed filter remaps the displayed rows, so a rectangular
  // selection over them would silently come to address different cells.
  useEffect(() => { setCellSelection(null); setCopiedArea(null); }, [displaySignature]);

  function updateGridSettings(update: (current: RowViewSettings) => RowViewSettings): void {
    const occurrence = view?.occurrence;
    const collection = table?.collection.key;
    if (!occurrence || !collection) return;
    setGridViews(current => updateGridViewRecord(current, occurrence, collection, update));
  }

  function changeRowView(update: (current: RowViewSettings) => RowViewSettings): boolean {
    if (!witness || !table || controlsLocked || currentness !== "current") return false;
    const previous = rawGridSettings ?? {};
    const next = update(previous);
    if (rowViewDisplaySignature(previous) === rowViewDisplaySignature(next)) return false;

    const change = rowViewHistoryChange(setGridViews, keptRowsByFilter, witness.occurrence, table.collection.key, previous, next);
    if (!onRecordViewHistory(witness, change)) return false;
    change("redo");
    return true;
  }

  const [pendingColumnWidths, setPendingColumnWidths] = useState<Record<string, number>>({});
  // Widths other columns had on screen when the first width was set; view-only,
  // never sent to Work, and gone on reopen.
  const [drawnColumnWidths, setDrawnColumnWidths] = useState<Record<string, number>>({});
  const columnWidths = Object.fromEntries(columns.flatMap(column => {
    const width = pendingColumnWidths[column.id] ?? (column.width != null ? clampColumnWidth(columnWidthToPx(column.width)) : gridSettings.widths?.[column.id]);
    return width === undefined ? [] : [[column.id, width]];
  }));
  const sizedGrid = Object.keys(columnWidths).length > 0;
  useEffect(() => { if (!sizedGrid) setDrawnColumnWidths({}); }, [sizedGrid]);
  useEffect(() => { setDrawnColumnWidths({}); }, [collectionIdentity]);
  // A drag previews on the header cell itself and commits one width on release.
  const columnResizeRef = useRef<{ field: string; startX: number; startWidth: number; width: number; th: HTMLElement; rendered: Record<string, number> } | null>(null);
  const keyboardResizeRef = useRef<{ field: string; width: number; startWidth: number; th: HTMLElement | null; timer: ReturnType<typeof setTimeout> | null; rendered: Record<string, number> } | null>(null);

  // A keyup timer can outlive the save state captured by its render.
  const finishKeyboardResizeRef = useRef(finishKeyboardResize);
  finishKeyboardResizeRef.current = finishKeyboardResize;

  const widthPublishingRef = useRef(false);
  const [widthPublishing, setWidthPublishing] = useState(false);
  const [widthSelectionRebind, setWidthSelectionRebind] = useState<{ identity: string | null; revision: string } | null>(null);
  useLayoutEffect(() => {
    if (!widthSelectionRebind || !view) return;
    // Only a confirmed width command can carry a range into its new revision.
    // Keep a newer selection (or an explicit deselection) as the user left it.
    if (widthSelectionRebind.identity === collectionIdentity && currentness === "current") {
      setCellSelection(current => current?.identity === widthSelectionRebind.identity && current.revision === widthSelectionRebind.revision
        ? { ...current, revision: view.revision } : current);
    }
    setWidthSelectionRebind(null);
  }, [widthSelectionRebind, collectionIdentity, currentness, view]);
  const [deferredWidths, setDeferredWidths] = useState<Array<{ occurrence: string; collection: string; field: string; width: number }>>([]);
  const widthIdentityRef = useRef(collectionIdentity);
  widthIdentityRef.current = collectionIdentity;

  /** A stored width wins; otherwise the width the table currently gives it. */
  function columnWidthOf(settings: RowViewSettings, field: string, th: HTMLElement | null): number {
    const projected = columns.find(column => column.id === field)?.width;
    const stored = pendingColumnWidths[field] ?? (projected != null ? clampColumnWidth(columnWidthToPx(projected)) : settings.widths?.[field]);
    if (stored !== undefined) return stored;
    if (sizedGrid && drawnColumnWidths[field] !== undefined) return drawnColumnWidths[field];
    return th ? Math.round(th.getBoundingClientRect().width / gridScale) : SIZED_COLUMN_DEFAULT_WIDTH;
  }

  /** Every column's width as drawn now, in column order after the row gutter. */
  function renderedColumnWidths(): Record<string, number> {
    const headers = gridScrollRef.current?.querySelectorAll<HTMLElement>("thead th.ts-column-header") ?? [];
    const widths: Record<string, number> = {};
    columns.forEach((column, index) => {
      const th = headers[index];
      if (th) widths[column.id] = clampColumnWidth(th.getBoundingClientRect().width / gridScale);
    });
    return widths;
  }

  function captureDrawnWidths(): void {
    if (onSetColumnWidth && !sizedGrid) setDrawnColumnWidths(renderedColumnWidths());
  }

  function commitColumnWidth(field: string, px: number, th: HTMLElement | null, startWidth?: number, rendered: Record<string, number> = renderedColumnWidths()): void {
    const width = clampColumnWidth(px);
    if (onSetColumnWidth && resizeChangesBlocked()) {
      if (th && startWidth !== undefined) th.style.width = `${startWidth}px`;
      return;
    }
    if (!onSetColumnWidth) {
      updateGridSettings(current => rowViewWithWidth({ ...current, widths: { ...rendered, ...current.widths } }, field, width));
      setPendingColumnWidths(current => { const next = { ...current }; delete next[field]; return next; });
      return;
    }
    if (!view || !table) return;
    const item = { occurrence: view.occurrence, collection: table.collection.key, field, width };
    setDeferredWidths(current => [...current.filter(previous => !(previous.occurrence === item.occurrence && previous.collection === item.collection && previous.field === field)), item]);
    setPendingColumnWidths(current => ({ ...current, [field]: width }));
  }

  function finishKeyboardResize(): void {
    const session = keyboardResizeRef.current;
    if (!session) return;
    if (session.timer) clearTimeout(session.timer);
    keyboardResizeRef.current = null;
    commitColumnWidth(session.field, session.width, session.th, session.startWidth, session.rendered);
  }

  function resizeColumnBy(field: string, delta: number, th: HTMLElement | null): void {
    if (onSetColumnWidth && resizeChangesBlocked()) return;
    let session = keyboardResizeRef.current;
    if (session && session.field !== field) { finishKeyboardResize(); session = null; }
    if (!session) {
      captureDrawnWidths();
      const width = columnWidthOf(gridSettings, field, th);
      session = { field, width, startWidth: width, th, timer: null, rendered: renderedColumnWidths() };
      keyboardResizeRef.current = session;
    }
    if (session.timer) clearTimeout(session.timer);
    session.timer = null;
    session.width = clampColumnWidth(session.width + delta);
    setPendingColumnWidths(current => ({ ...current, [field]: session!.width }));
  }

  function autoFitColumn(field: string, th: HTMLElement | null): void {
    const column = columns.find((candidate) => candidate.id === field);
    if (!column) return;
    // The header draws its A1 letter before the name; fit both or the name clips.
    const displayName = `${a1ColumnLetter(columnAxis.indices.get(column.id)!)} ${column.display_name}`;
    // Measure in the body cells' font, the one the widest value is drawn in.
    const sample = gridScrollRef.current?.querySelector("td.ts-cell") ?? th;
    // Built from longhands: Chromium returns an empty `font` shorthand when a
    // longhand it cannot express (tabular-nums) is set, and canvas would then
    // measure in its 10px default.
    const style = sample ? getComputedStyle(sample) : null;
    const measure = textMeasure(style ? `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}` : "");
    // Every shown row, like Excel: a long value far down must not stay cut off.
    // Distinct texts only, so repeated values are measured once.
    // The text the cell draws: number formats and "Calculation failed" included.
    const texts = [...new Set(displayRows.map((row) => cellDisplay(row, column).text))];
    finishKeyboardResize();
    captureDrawnWidths();
    commitColumnWidth(field, autoFitWidth(texts, displayName, measure), th);
  }

  function startColumnResize(event: ReactPointerEvent<HTMLSpanElement>, field: string): void {
    const th = event.currentTarget.closest("th");
    if (onSetColumnWidth && resizeChangesBlocked()) { event.preventDefault(); event.stopPropagation(); return; }
    if (event.button !== 0 || !th) return;
    // The header owns its own gestures: never let a resize begin a rename or a
    // column-action menu. The press is not cancelled, so the double-click that
    // fits the column still arrives as a compatibility mouse event.
    event.stopPropagation();
    finishKeyboardResize();
    const startWidth = columnWidthOf(gridSettings, field, th);
    captureDrawnWidths();
    columnResizeRef.current = { field, startX: event.clientX, startWidth, width: startWidth, th, rendered: renderedColumnWidths() };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveColumnResize(event: ReactPointerEvent<HTMLSpanElement>): void {
    const session = columnResizeRef.current;
    if (!session) return;
    event.stopPropagation();
    session.width = clampColumnWidth(session.startWidth + (event.clientX - session.startX) / gridScale);
    session.th.style.width = `${session.width}px`;
  }

  function endColumnResize(event: ReactPointerEvent<HTMLSpanElement>, field: string): void {
    const session = columnResizeRef.current;
    columnResizeRef.current = null;
    if (!session || session.field !== field) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    // A press without a move stores nothing: it must not turn every column of
    // a shared-width grid into a fixed one.
    if (session.width === session.startWidth) return;
    commitColumnWidth(field, session.width, session.th, session.startWidth, session.rendered);
  }

  /** Losing the pointer without releasing it keeps the width it started with. */
  function cancelColumnResize(): void {
    const session = columnResizeRef.current;
    columnResizeRef.current = null;
    if (session) session.th.style.width = `${session.startWidth}px`;
  }

  function onColumnResizeKeyDown(event: ReactKeyboardEvent<HTMLSpanElement>, field: string): void {
    const th = event.currentTarget.closest("th");
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault(); event.stopPropagation();
      resizeColumnBy(field, (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 64 : 16), th);
    } else if (event.key === "Enter") {
      event.preventDefault(); event.stopPropagation();
      autoFitColumn(field, th);
    }
  }

  function keepGridRows(entities: readonly string[]): void {
    const filters = rawGridSettings?.filters;
    if (!filters || !gridSettings.filters?.length) return;
    const settings = { filters, kept: keptRowsByFilter.get(filters) };
    const next = rowViewKeepingRows(settings, entities.filter(entity => entity !== DRAFT_ROW));
    if (next === settings) return;
    keptRowsByFilter.set(filters, next.kept);
    updateGridSettings(current => current.filters === filters ? { ...current, kept: next.kept } : current);
  }

  async function sortGridRows(field: string, direction: "asc" | "desc"): Promise<void> {
    if (!witness || !table || !onSortTable || columnChangesBlocked || editor !== null) return;
    const row = displayRows[0];
    const position = focusedEntityVisible ? focusedPosition : row ? { entity: rowEntity(row), field } : null;
    if (position) focusCell(position.entity, position.field);
    const intent = completionIntent();
    const request = storedSortRequest(witness.revision, table.collection.key, field, direction, gridSettings);
    if ((await onSortTable(witness, request)).kind === "confirmed" && completionMayUpdateUi(intent)) {
      setCellSelection(null);
      setCopiedArea(null);
      requestAnimationFrame(() => {
        if (!completionMayUpdateUi(intent)) return;
        // Moving a focused row can detach its cell during React reconciliation.
        withAppFocus(() => gridScrollRef.current?.querySelector<HTMLElement>("td[tabindex='0']")?.focus());
      });
    }
  }

  function clearGridFilters(): boolean {
    return changeRowView((current) => ({ ...current, filters: undefined, kept: undefined }));
  }

  function applyGridFilter(field: string, filter: RowViewFilter | null): void {
    changeRowView((current) => rowViewSettingsForFilter(current, field, filter));
    setFilterDraft(null);
  }

  function startGridFilter(column: TableColumn): void {
    const current = gridSettings.filters?.find(filter => filter.field === column.id);
    const choices = table ? rowViewValueChoices(rowSource(table).allRowsForNow(), column).values : [];
    setFilterDraft({ field: column.id, mode: current?.kind === "values" ? "values" : current?.kind === "number" || current?.kind === "date" ? "condition" : "contains", text: current?.kind === "contains" ? current.text : current?.kind === "number" || current?.kind === "date" ? String(current.value) : "", op: current?.kind === "number" || current?.kind === "date" ? current.op : "=", checked: current?.kind === "values" ? [...current.values] : choices });
  }

  function renderFilterEditor(column: TableColumn): ReactNode {
    const draft = filterDraft;
    if (!draft || draft.field !== column.id || !table) return null;
    const choices = rowViewValueChoices(rowSource(table).allRowsForNow(), column);
    const current = gridSettings.filters?.find(filter => filter.field === column.id);
    const close = (element: Element): void => {
      const details = element.closest<HTMLDetailsElement>("details");
      if (!details) return;
      closeColumnToolbar(details);
      details.querySelector<HTMLElement>("summary")?.focus();
    };
    const error = draft.mode === "condition" ? rowViewConditionError(column.field_type, draft.text) : null;
    const apply = (element: Element): void => {
      if (error) { setFilterDraft({ ...draft, attempted: true }); return; }
      if (draft.mode === "values" && !draft.checked.length) return;
      const filter: RowViewFilter | null = draft.mode === "contains" ? { field: column.id, kind: "contains", text: draft.text }
        : draft.mode === "values" ? (rowViewChoicesAllChecked(choices, draft.checked) ? null : { field: column.id, kind: "values", values: draft.checked })
        : column.field_type === "date" ? { field: column.id, kind: "date", op: draft.op, value: draft.text }
        : { field: column.id, kind: "number", op: draft.op, value: Number(draft.text) };
      applyGridFilter(column.id, filter); close(element);
    };
    // An IME's Enter confirms the composition; it must not apply the filter.
    const textKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
      const action = rowViewFilterKeyAction({ key: event.key, composing: isComposingEvent(event) || props.appearancePreference.getSnapshot().composing, keyCode: event.nativeEvent.keyCode });
      if (!action) { if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); } return; }
      event.preventDefault(); event.stopPropagation();
      if (action === "cancel") { setFilterDraft(null); close(event.currentTarget); } else apply(event.currentTarget);
    };
    const ops: RowViewComparison[] = ["=", "<>", "<", "<=", ">", ">="];
    const labels = column.field_type === "date" ? ["on", "not on", "before", "on or before", "after", "on or after"] : ["is", "is not", "less than", "at most", "more than", "at least"];
    return <form className="ts-row-view-filter" onSubmit={event => { event.preventDefault(); apply(event.currentTarget); }} onKeyDown={event => {
      if (event.key === "Escape" && !isComposingEvent(event)) { event.preventDefault(); event.stopPropagation(); setFilterDraft(null); close(event.currentTarget); }
    }}>
      <strong className="ts-row-view-filter-title">Filter {column.display_name}</strong>
      {/* Filter… hides when the editor opens, so focus must land here first or the menu closes on blur. */}
      <select autoFocus={draft.mode !== "contains"} aria-label={`Filter type for ${column.display_name}`} value={draft.mode} onChange={event => setFilterDraft({ ...draft, mode: event.currentTarget.value as typeof draft.mode })}>
        <option value="contains">Contains</option><option value="values">Pick values</option>
        {column.field_type === "number" || column.field_type === "date" ? <option value="condition">Condition</option> : null}
      </select>
      {draft.mode === "contains" ? <input autoFocus aria-label={`Filter ${column.display_name}`} placeholder="Contains…" value={draft.text} onChange={event => setFilterDraft({ ...draft, text: event.currentTarget.value })} onKeyDown={textKeyDown} /> : draft.mode === "values" ? <>
        <div className="ts-filter-value-actions"><button type="button" className="ts-button ts-button--ghost" onClick={() => setFilterDraft({ ...draft, checked: choices.values })}>Select all</button><button type="button" className="ts-button ts-button--ghost" onClick={() => setFilterDraft({ ...draft, checked: [] })}>Clear</button></div>
        <div className="ts-filter-values">{choices.values.map(value => <label key={value}><input type="checkbox" checked={draft.checked.includes(value)} onChange={event => setFilterDraft({ ...draft, checked: event.currentTarget.checked ? [...draft.checked, value] : draft.checked.filter(item => item !== value) })} />{value || "(Blank)"}</label>)}</div>
        {choices.truncated ? <p>Showing the first 200 values. Use Contains for the rest.</p> : null}
      </> : <>
        <select aria-label={`Condition for ${column.display_name}`} value={draft.op} onChange={event => setFilterDraft({ ...draft, op: event.currentTarget.value as RowViewComparison })}>{ops.map((op, i) => <option key={op} value={op}>{labels[i]}</option>)}</select>
        <input aria-label={`Value for ${column.display_name}`} type={column.field_type === "date" ? "date" : "text"} value={draft.text} onChange={event => setFilterDraft({ ...draft, text: event.currentTarget.value })} onKeyDown={textKeyDown} />
        {error && (draft.text.trim() || draft.attempted) ? <span role="alert">{error}</span> : null}
      </>}
      <button type="submit" className="ts-button" disabled={draft.mode === "values" && !draft.checked.length}>Apply</button>
      {current ? <button type="button" className="ts-button" onClick={event => { applyGridFilter(column.id, null); close(event.currentTarget); }}>Clear this filter</button> : null}
    </form>;
  }

  // Focus/selection alone does not dismiss a refusal. A different projection or
  // an explicit edit does; ordinary copy/paste actions replace the announcement.
  useEffect(() => {
    setClipboardMessage(current => current?.refused ? null : current);
  }, [view?.revision]);

  function announceClipboard(text: string, refused = false, polite = false): void {
    setClipboardMessage({ text, refused, polite });
  }

  function extendSelection(anchor: GridPosition, end: GridPosition, reveal = true, wholeRows = false): void {
    if (!view || !collectionIdentity || anchor.entity === DRAFT_ROW || end.entity === DRAFT_ROW) return;
    setCellSelection({ identity: collectionIdentity, revision: view.revision, anchor, end, wholeRows });
    if (!reveal) return;
    // Excel keeps focus and typing at the anchor; only the far end scrolls into view.
    const rowIndex = rowIndexByEntity.get(end.entity);
    if (gridWindowed && rowIndex !== undefined) revealGridRow(rowIndex);
    const cell = cellRefs.current.get(cellKey(end.entity, end.field));
    if (cell && gridScrollRef.current) scrollCellIntoGridNearest(cell, gridScrollRef.current);
  }

  function updateDragSelectionAt(x: number, y: number): void {
    const drag = dragSelectRef.current;
    if (!drag || !gridScrollRef.current) return;
    for (const row of gridScrollRef.current.querySelectorAll<HTMLTableRowElement>("tbody tr.ts-row")) {
      const bounds = row.getBoundingClientRect();
      if (y < bounds.top || y >= bounds.bottom) continue;
      const cells = [...row.querySelectorAll<HTMLTableCellElement>("td[data-work-field]")];
      // Client coordinates and rendered bounds include CSS zoom, even when
      // the pointer has crossed the scrollport's clipped right edge.
      const cell = cells.find(cell => x < cell.getBoundingClientRect().right) ?? cells.at(-1)!;
      const end = { entity: cell.dataset.workEntity!, field: cell.dataset.workField! };
      if (!drag.moved && end.entity === drag.anchor.entity && end.field === drag.anchor.field) return;
      drag.moved = true;
      setDragSelecting(true);
      extendSelection(drag.anchor, end);
      return;
    }
  }

  /** An extending key starts from the selection's end; focus itself stays on the anchor. */
  function selectionCursor(position: GridPosition): GridPosition {
    return boundSelection && rowIndexByEntity.has(boundSelection.end.entity) ? boundSelection.end : position;
  }

  function clipboardPosition(target: EventTarget | null, includeUnallocated = false): GridPosition | null {
    if (!(target instanceof Element) || target.closest('input, textarea, [contenteditable="true"]')) return null;
    const cell = target.closest<HTMLElement>(includeUnallocated ? 'td[data-work-field], td[data-unallocated-field]' : 'td[data-work-field]');
    if (cell?.dataset.unallocatedEntity && cell.dataset.unallocatedField) {
      return { entity: cell.dataset.unallocatedEntity, field: cell.dataset.unallocatedField };
    }
    return cell?.dataset.workEntity && cell.dataset.workField ? { entity: cell.dataset.workEntity, field: cell.dataset.workField } : null;
  }

  function clipboardRows(position: GridPosition, cutArea?: CellRectangle): string[][] {
    const point = address(position);
    const area = cutArea ?? (position.entity === DRAFT_ROW ? null : selectionRectangle ?? rectangle(point, point));
    return area ? displayRows.slice(area.top, area.bottom + 1).map(row => columns.slice(area.left, area.right + 1).map(column => {
      const field = fieldForColumn(row, column.id);
      return cutArea && field?.formula ? `=${field.formula.source}` : fieldClipboardText(field);
    }))
      : [[boundRowDraft?.values[position.field] ?? ""]];
  }

  function copyGrid(position: GridPosition | null, clipboardData: DataTransfer | null, preventDefault: () => void): void {
    setClipboardMessage(null);
    if (!position || !table || currentness !== "current" || props.appearancePreference.getSnapshot().composing) return;
    preventDefault();
    const rows = clipboardRows(position);
    try {
      if (!clipboardData) throw new Error("No clipboard data");
      clipboardData.setData("text/plain", encodeTsv(rows));
      setCopiedArea(position.entity === DRAFT_ROW ? null : { identity: collectionIdentity, revision: view?.revision, area: selectionRectangle ?? rectangle(address(position), address(position)) });
      const rowIndex = rowIndexByEntity.get(position.entity);
      const row = rowIndex === undefined ? undefined : displayRows[rowIndex];
      const field = position.entity === DRAFT_ROW || !row ? undefined : fieldForColumn(row, position.field);
      copiedFormulaRef.current = row && field?.formula && rows.length === 1 && rows[0]?.length === 1
        ? { entity: position.entity, field: position.field, formula: field.formula.source, text: rows[0][0]!, identity: collectionIdentity }
        : null;
      announceClipboard(`Copied ${rows.length} row${rows.length === 1 ? "" : "s"}.`);
    } catch { announceClipboard("Copy could not access the clipboard. Select the cells and try Copy again.", true); }
  }

  function allocatedMoveTargets(area: CellRectangle) {
    if (area.top < 0 || area.left < 0 || area.bottom < area.top || area.right < area.left ||
      area.bottom >= displayRows.length || area.right >= columns.length) return null;
    const rows = displayRows.slice(area.top, area.bottom + 1);
    const fields = columns.slice(area.left, area.right + 1).map(column => column.id);
    if (rows.some(row => row.id.startsWith("worksheet-row:")) || fields.some(field => field.startsWith("worksheet-column:"))) return null;
    return { entities: rows.map(rowEntity), fields };
  }

  function cutGrid(position: GridPosition | null, clipboardData: DataTransfer | null, preventDefault: () => void): void {
    setClipboardMessage(null);
    if (!position || !table || currentness !== "current" || props.appearancePreference.getSnapshot().composing) return;
    preventDefault();
    if (position.entity === DRAFT_ROW) { announceClipboard("Cut is not available in the new row.", true); return; }
    if (controlsLocked || rowCommandPendingRef.current || currentness !== "current" || editor || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft || modalInteractionOpen) {
      announceClipboard("Finish the current edit or operation before cutting cells.", true, true); return;
    }
    if (!witness || !onMoveCells) {
      announceClipboard("Cutting cells is not available in this view.", true, true); return;
    }
    const at = address(position);
    const selection = selectionRectangle ?? rectangle(at, at);
    const area = worksheet ? {
      ...selection,
      bottom: Math.min(selection.bottom, displayRows.findIndex(row => row.id.startsWith("worksheet-row:")) - 1),
      right: Math.min(selection.right, columns.findIndex(column => column.id.startsWith("worksheet-column:")) - 1),
    } : selection;
    const targets = allocatedMoveTargets(area);
    if (!targets) { announceClipboard("Select existing cells to cut.", true, true); return; }
    try {
      const rows = clipboardRows(position, area);
      const text = encodeTsv(rows) || '""';
      const tooLarge = cutBlockRefusal(rows.length, text);
      if (tooLarge) { announceClipboard(tooLarge, true, true); return; }
      if (!clipboardData) throw new Error("No clipboard data");
      clipboardData.setData("text/plain", text);
      setCopiedArea({ identity: collectionIdentity, revision: witness.revision, area, cut: { text, ...targets } });
      const count = targets.entities.length * targets.fields.length;
      announceClipboard(`Cut ${count} cell${count === 1 ? "" : "s"}. Choose a destination to paste or press Esc to cancel.`, false, true);
    } catch (error) { announceClipboard(explain(error, "Cut could not access the clipboard."), true, true); }
  }

  function pasteGrid(event: React.ClipboardEvent<HTMLTableElement>): void {
    setClipboardMessage(null);
    const position = clipboardPosition(event.target, true);
    // Input/textarea paste stays with the native text editor and caret.
    if (!position || !view || !witness || !table) return;
    event.preventDefault();
    if (props.appearancePreference.getSnapshot().composing) return;
    if (!event.clipboardData || !Array.from(event.clipboardData.types).includes("text/plain")) {
      announceClipboard("The clipboard has no plain text to paste. Copy cells or text and try again.", true); return;
    }
    pasteText(position, event.clipboardData.getData("text/plain"));
  }

  function pasteText(position: GridPosition, text: string, mode: ClipboardPasteMode = "paste"): void {
    if (!view || !witness || !table) return;
    const pasteSource = boundCopiedArea ? copiedArea : null;
    const draft = position.entity === DRAFT_ROW;
    const unallocated = tableSpaceAddress(position);
    const at = address(position);
    const start = unallocated ?? (draft ? { row: displayRows.length, column: at.column } : selectionRectangle ? { row: selectionRectangle.top, column: selectionRectangle.left } : at);
    const pasteRowCount = worksheet ? displayRows.filter(row => !row.id.startsWith("worksheet-row:")).length : displayRows.length;
    const pasteBlocked = controlsLocked || rowCommandPendingRef.current || currentness !== "current" || cellDraftActive || formulaDraftActive || anyNotesDraft || hasInvalidReportDraft || rowDraft?.needsReview === true || modalInteractionOpen;
    const cutSource = pasteSource?.cut?.text.replaceAll("\r\n", "\n") === text.replaceAll("\r\n", "\n") ? pasteSource : null;
    if (cutSource?.cut) {
      if (mode === "transpose") {
        announceClipboard("Copy the source cells before using this Paste Special option. Nothing was pasted.", true, true);
        return;
      }
      const cut = cutSource.cut;
      if (pasteBlocked || rowDraftActive) { announceClipboard("Finish the current edit or operation before pasting.", true); return; }
      const to = draft || unallocated ? null : allocatedMoveTargets({
        top: start.row, left: start.column,
        bottom: start.row + cut.entities.length - 1, right: start.column + cut.fields.length - 1,
      });
      let values: CellEdit["input"][] | undefined;
      if (mode === "values") {
        values = [];
        for (const entity of cut.entities) {
          const row = displayRows[rowIndexByEntity.get(entity)!]!;
          for (const column of cut.fields) {
            const field = fieldForColumn(row, column);
            const calculated = field?.calculated;
            if (field?.formula && calculated?.status !== "value") {
              announceClipboard("The cut formula has no calculated value. Nothing was pasted.", true, true);
              return;
            }
            const value = calculated?.status === "value"
              ? calculated.result ?? { kind: "number" as const, value: calculated.value }
              : field?.stored;
            if (value?.kind === "reference") {
              announceClipboard("The cut cells include a reference that cannot be pasted as a value.", true, true);
              return;
            }
            const input = !value ? { kind: "clear" as const }
              : value.kind === "number" ? { kind: "number" as const, input: String(value.value) }
              : value;
            values.push(input);
          }
        }
      }
      if (to && (values ? onEditCells : onMoveCells)) {
        if (!values && start.row === cutSource.area.top && start.column === cutSource.area.left) {
          setCopiedArea(null);
          announceClipboard("The selected cells are unchanged.", false, true);
          return;
        }
        const moves = cut.entities.flatMap((entity, row) => cut.fields.map((field, column) => ({
          from: { entity, field }, to: { entity: to.entities[row]!, field: to.fields[column]! },
        })));
        const publish = values
          ? () => onEditCells!(witness, cutValueEdits(moves, values))
          : () => onMoveCells!(witness, moves);
        const intent = completionIntent();
        keepGridRows(to.entities);
        void publishCells(publish, moves.length, "Moved", "move").then(confirmed => {
          if (!confirmed) return;
          setCopiedArea(current => current === cutSource ? null : current);
          revealPastedCell(moves[0]!.to, intent);
        });
        return;
      }
      if (!onMoveCellsAt || draft || (!unallocated && !worksheet)) {
        announceClipboard("Choose an existing range large enough for the cut cells.", true, true);
        return;
      }
      const singleUnallocatedRow = unallocated && cut.entities.length === 1;
      const viewRefusal = singleUnallocatedRow ? null : rowViewPasteRefusal(gridSettings, start.row, cut.entities.length, pasteRowCount);
      if (viewRefusal) { announceClipboard(viewRefusal, true, true); return; }
      if (!singleUnallocatedRow && gridSettings.filters?.length) {
        announceClipboard("Clear the filter to paste into unused worksheet cells.", true, true);
        return;
      }
      const storedStart = unallocated ?? {
        row: rowAxis.indices.get(rowEntity(displayRows[start.row]!))!,
        column: columnAxis.indices.get(columns[start.column]!.id)!,
      };
      if (rowSource(table).rows(storedStart.row, cut.entities.length).some(row => row.hidden) ||
        sheetColumns.slice(storedStart.column, storedStart.column + cut.fields.length).some(column => column.hidden)) {
        announceClipboard("Unhide the rows or columns in the pasted block before pasting into unused cells.", true, true);
        return;
      }
      const intent = completionIntent();
      void publishCells(async () => {
        const result = await onMoveCellsAt(witness, storedStart.row, storedStart.column, cut, values);
        if (result.kind === "confirmed" && liveOccurrenceRef.current === intent.occurrence && clipboardIdentityRef.current === collectionIdentity) {
          keepGridRows(result.addedEntities ?? []);
        }
        return result;
      }, cut.entities.length * cut.fields.length, "Moved", "move").then(confirmed => {
        if (!confirmed) return;
        setCopiedArea(current => current === cutSource ? null : current);
        requestAnimationFrame(() => {
          if (completionMayUpdateUi(intent)) withAppFocus(() => focusWrittenCellRef.current(storedStart));
        });
      });
      return;
    } else if (pasteSource?.cut) setCopiedArea(null);
    let decoded: string[][];
    try {
      decoded = decodeTsv(text);
      if (mode === "transpose") decoded = transposeClipboardRows(decoded);
    }
    catch (error) { announceClipboard(error instanceof ClipboardRefusal ? error.message : explain(error, "The clipboard could not be read. Nothing was pasted."), true); return; }
    const pastedPosition = draft || unallocated ? position : { entity: rowEntity(displayRows[start.row]!), field: columns[start.column]!.id };
    const pasteColumns = worksheet ? columns.filter(column => !column.id.startsWith("worksheet-column:")) : columns;
    const positional = Boolean(unallocated) || (worksheet && !draft && (start.row + decoded.length > pasteRowCount ||
      start.column + (decoded[0]?.length ?? 0) > pasteColumns.length));
    const storedStart = unallocated ?? (positional ? {
      row: rowAxis.indices.get(pastedPosition.entity)!, column: columnAxis.indices.get(pastedPosition.field)!,
    } : start);
    if (worksheet && decoded.some(row => row.some(value => value.trimStart().startsWith("=")))) {
      announceClipboard(`${worksheetFormulaLimitation} Nothing was pasted.`, true);
      return;
    }
    const copied = copiedFormulaRef.current;
    const copiedFormulaMatches = copied && decoded.length === 1 && decoded[0]?.length === 1 && decoded[0][0] === copied.text;
    if ((mode === "paste" || mode === "formulas") && copiedFormulaMatches &&
      !draft && (unallocated || onCopyFormula) && copied.identity === collectionIdentity && Boolean(table.native_table_profile)) {
      if (pasteBlocked) { announceClipboard("Finish the current edit or operation before pasting.", true); return; }
      if (rowDraftActive) { announceClipboard("Add or discard the new row first.", true); return; }
      if (unallocated) { announceClipboard("Pasting a formula requires an existing cell. Nothing was pasted.", true, true); return; }
      const area = selectionRectangle ?? rectangle(at, at);
      try {
        const plan = formulaPastePlan(displayRows, columns, area, copied, !gridSettings.filters?.length);
        if (plan) {
          if (plan.kind === "unchanged") { announceClipboard("The selected cells are unchanged.", false, true); return; }
          keepGridRows(rowViewBlockRows(displayRows, area.top, area.bottom - area.top + 1).map(rowEntity));
          const intent = completionIntent();
          void publishCells(() => onCopyFormula!(witness, plan.request), plan.count, "Updated", "paste").then(confirmed => {
            if (confirmed && pasteSource && !pasteSource.cut) setPasteRebind(pasteSource);
            if (confirmed) revealPastedCell(pastedPosition, intent);
          });
          return;
        }
      } catch (error) {
        if (error instanceof FormulaPasteRefusal) { announceClipboard(error.message, true, true); return; }
        if (mode === "formulas") throw error;
        // The plan is pure; anything else falls back to the ordinary value paste.
      }
    }
    if (mode === "formulas" && copiedFormulaMatches) {
      announceClipboard("No copied formula is available for this destination. Copy a formula cell and paste into its column in the same table. Nothing was pasted.", true, true);
      return;
    }
    const singleUnallocatedRow = unallocated && decoded.length === 1;
    const viewRefusal = draft || singleUnallocatedRow ? null : rowViewPasteRefusal(gridSettings, start.row, decoded.length, pasteRowCount);
    if (viewRefusal) { announceClipboard(viewRefusal, true); return; }
    if (positional && !singleUnallocatedRow && gridSettings.filters?.length) {
      announceClipboard("Clear the filter to paste into unused worksheet cells.", true);
      return;
    }
    const routeColumns = positional ? sheetColumns : pasteColumns;
    const route = routePaste(decoded, { native: Boolean(table.native_table_profile), draft,
      positional,
      blocked: pasteBlocked,
      pendingDraft: rowDraftActive, start: storedStart, rowCount: pasteRowCount, storedRowCount: rowSource(table).allRowsForNow().length, columnTypes: routeColumns.map(column => column.field_type), columnRequired: routeColumns.map(column => column.required),
      editable: (r, c) => {
        const row = displayRows[r], column = columns[c];
        const slot = row && column ? currentEditorSlot({ entity: rowEntity(row), field: column.id }) : null;
        return Boolean(slot && !slot.formula);
      },
      formula: (r, c) => {
        const row = displayRows[r], column = columns[c];
        return Boolean(row && column && isFormulaCell(row, column));
      },
    });
    if (route.kind === "refused") { announceClipboard(route.message, true); return; }
    if (route.kind === "publish" && (positional
      ? rowSource(table).allRowsForNow().slice(storedStart.row, storedStart.row + decoded.length).some(row => row.hidden) ||
        sheetColumns.slice(storedStart.column, storedStart.column + decoded[0]!.length).some(column => column.hidden)
      : sheetColumns.length !== columns.length || (!draft && sheetRows.length !== displayRows.length))) {
      announceClipboard("Unhide the rows or columns in the pasted block before pasting into unused cells.", true);
      return;
    }
    if (route.kind === "draft") {
      const values = { ...boundRowDraft?.values };
      route.rows[0]!.forEach((value, index) => { values[columns[start.column + index]!.id] = value; });
      setRowDraft({ occurrence: view.occurrence, collection: table.collection.id, values });
      setRowError(null); setLocalError(null);
      announceClipboard("Pasted into the new row. Press Enter or choose Add row to add it.");
      return;
    }
    if (route.kind === "edit" ? !onEditCells : positional ? !onPasteCellsAt : !onPasteCells) {
      announceClipboard("Pasting is not available in this view.", true); return;
    }
    // Rows pasted into the new row append at the end: Work takes no start row.
    const anchor = draft ? null : displayRows[start.row];
    if (!unallocated && ((!draft && !anchor) || !columns[start.column])) { announceClipboard("Select a current cell before pasting.", true); return; }
    const edits: CellEdit[] = [];
    const blockRows = rowViewBlockRows(displayRows, start.row, route.rows.length);
    if (route.kind === "edit") {
      for (const [r, values] of route.rows.entries()) {
        for (const [c, raw] of values.entries()) {
          const column = columns[start.column + c]!;
          const slot = cellEditSlot(blockRows[r]!, column);
          if (!slot || slot.formula) {
            announceClipboard(blockRows[r] && isFormulaCell(blockRows[r]!, column) ? FORMULA_BAR_GUIDANCE : "The pasted block includes a non-editable cell. Nothing was pasted.", true);
            return;
          }
          try {
            const edit = pastedCellEdit(slot, raw, Boolean(table.native_table_profile));
            if (edit) edits.push(edit);
          } catch (error) {
            announceClipboard(error instanceof CellClearRefusal ? error.message : explain(error, "These cells cannot be cleared here. Nothing was pasted."), true, true); return;
          }
        }
      }
    }
    if (route.kind === "edit" && edits.length === 0) { announceClipboard("The pasted cells are unchanged."); return; }
    if (route.kind === "edit") keepGridRows(blockRows.map(rowEntity));
    const intent = completionIntent();
    if (editor && editor.value === editor.original) setEditor(null);
    rowCommandPendingRef.current = true;
    setCommitPending(true); setLocalError(null); setClipboardMessage(null);
    const publish = route.kind === "edit"
      ? () => onEditCells!(witness, edits)
      : positional
        ? () => onPasteCellsAt!(witness, table.collection.key, storedStart.row, storedStart.column, route.rows)
        : () => onPasteCells!(witness, table.collection.key, anchor ? rowEntity(anchor) : null, columns[start.column]!.id, route.rows);
    void publish().then(result => {
      if (liveOccurrenceRef.current !== intent.occurrence || clipboardIdentityRef.current !== collectionIdentity) return;
      if (result.kind === "confirmed" && pasteSource && !pasteSource.cut) setPasteRebind(pasteSource);
      // Appended rows stay visible under the active filter, as Add row does.
      if (result.kind === "confirmed") {
        keepGridRows(result.addedEntities ?? []);
        if (positional) {
          requestAnimationFrame(() => {
            if (completionMayUpdateUi(intent)) withAppFocus(() => {
              if (unallocated) focusWrittenCellRef.current(unallocated);
              else focusWorksheetCellRef.current(start.row, start.column);
            });
          });
        } else revealPastedCell(pastedPosition, intent);
      }
      announceClipboard(result.kind === "confirmed" ? `${draft ? "Added" : "Updated"} ${route.rows.length} row${route.rows.length === 1 ? "" : "s"}. Save to keep these changes.`
        : result.kind === "refused" ? pasteRefusal(result.message, result.fieldType, result.refusalCode)
        : "The paste outcome needs review. Refresh to check it; the paste has not been retried.", result.kind !== "confirmed", mode === "transpose" || edits.some(edit => edit.input.kind === "clear"));
    }, () => {
      if (liveOccurrenceRef.current === intent.occurrence && clipboardIdentityRef.current === collectionIdentity) announceClipboard("The paste could not be confirmed. Refresh to check it before pasting again.", true);
    }).finally(() => { rowCommandPendingRef.current = false; setCommitPending(false); });
  }

  function revealPastedCell(position: GridPosition, intent: ReturnType<typeof completionIntent>): void {
    if (!completionMayUpdateUi(intent)) return;
    pendingPasteRevealRef.current = { position, collectionIdentity, intent, settled: false, complete: false, viewport: null, frames: 0 };
    const rowIndex = rowIndexByEntity.get(position.entity);
    if (rowIndex !== undefined) revealGridRow(rowIndex);
    schedulePasteReveal();
  }

  function schedulePasteReveal(): void {
    if (!pendingPasteRevealRef.current || pendingPasteRevealRef.current.complete || pasteRevealFrameRef.current !== null) return;
    // Eight frames allow the virtual window to mount, correct, and settle after layout changes.
    if (pendingPasteRevealRef.current.frames >= 8) { pendingPasteRevealRef.current = null; return; }
    pasteRevealFrameRef.current = requestAnimationFrame(() => {
      pasteRevealFrameRef.current = null;
      if (pendingPasteRevealRef.current) pendingPasteRevealRef.current.frames++;
      correctPasteReveal(true);
    });
  }

  function correctPasteReveal(frame = false): void {
    const pending = pendingPasteRevealRef.current;
    if (!pending) return;
    if (!completionMayUpdateUi(pending.intent) || clipboardIdentityRef.current !== pending.collectionIdentity) {
      pendingPasteRevealRef.current = null;
      return;
    }
    const scroller = gridScrollRef.current;
    if (!scroller) return;
    if (pending.complete) {
      if (pending.viewport?.width === scroller.clientWidth && pending.viewport.height === scroller.clientHeight) return;
      // Feedback and panel measurement can resize the body after a stable
      // frame. Correct that new viewport without pulling later scrolling back.
      pending.complete = false;
      pending.settled = false;
      pending.frames = 0;
    }
    pending.viewport = { width: scroller.clientWidth, height: scroller.clientHeight };
    const { position } = pending;
    const cell = cellRefs.current.get(cellKey(position.entity, position.field));
    if (!cell) {
      pending.settled = false;
      const rowIndex = rowIndexByEntity.get(position.entity);
      if (rowIndex === undefined) { pendingPasteRevealRef.current = null; return; }
      revealGridRow(rowIndex);
      schedulePasteReveal();
      return;
    }
    const top = scroller.scrollTop, left = scroller.scrollLeft;
    const visible = scrollCellIntoGridNearest(cell, scroller);
    // A stable frame after correction lets the virtual window commit before
    // releasing the request, so later scrolling is no longer pulled back.
    if (visible && top === scroller.scrollTop && left === scroller.scrollLeft) {
      if (frame && pending.settled) { pending.complete = true; return; }
      pending.settled = true;
    } else pending.settled = false;
    schedulePasteReveal();
  }

  function cancelPasteReveal(): void {
    focusIntentRef.current += 1;
    pendingPasteRevealRef.current = null;
  }

  useLayoutEffect(() => { correctPasteReveal(); });

  async function publishCells(run: () => Promise<RowCommandOutcome>, count: number, verb: "Cleared" | "Filled" | "Moved" | "Updated", noun: "clear" | "fill" | "move" | "paste" | "AutoSum", polite = true): Promise<boolean> {
    const intent = completionIntent();
    rowCommandPendingRef.current = true;
    setCommitPending(true); setLocalError(null); setClipboardMessage(null);
    try {
      const result = await run();
      if (liveOccurrenceRef.current !== intent.occurrence || clipboardIdentityRef.current !== collectionIdentity) return false;
      announceClipboard(result.kind === "confirmed" ? `${verb} ${count} cell${count === 1 ? "" : "s"}. Save to keep these changes.`
        : result.kind === "refused" ? result.message
        : `The ${noun} outcome needs review. Refresh to check it; the ${noun} has not been retried.`, result.kind !== "confirmed", polite);
      return result.kind === "confirmed";
    } catch (error) {
      if (liveOccurrenceRef.current === intent.occurrence && clipboardIdentityRef.current === collectionIdentity) {
        announceClipboard(explain(error, `The ${noun} could not be confirmed. Refresh to check it before trying again.`), true, polite);
      }
      return false;
    } finally { rowCommandPendingRef.current = false; setCommitPending(false); }
  }

  function autoSum(position: GridPosition): void {
    if (!onAutoSum || !witness || !table || columnChangesBlocked || cellDraftActive || formulaDraftActive || editor || modalInteractionOpen || rowCommandPendingRef.current) return;
    const at = address(position);
    const area = selectionRectangle ?? rectangle(at, at);
    const collection = table.collection.id;
    const fields = columns.slice(area.left, area.right + 1).map(column => column.id);
    const rows = displayRows.slice(area.top, area.bottom + 1).map(row => ({
      collection, position: (storedRowAxis.indices.get(rowEntity(row)) ?? -1) + 1,
    }));
    void publishCells(() => onAutoSum(witness, { collection, fields, rows }), fields.length, "Updated", "AutoSum", false);
  }

  function clearGrid(position: GridPosition): void {
    if (controlsLocked || rowCommandPendingRef.current || currentness !== "current" || editor || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft || modalInteractionOpen) {
      announceClipboard("Finish the current edit or operation before clearing cells.", true, true); return;
    }
    if (!table) return;
    const at = address(position);
    const area = selectionRectangle ?? rectangle(at, at);
    try {
      const allocatedArea = worksheet ? { ...area,
        bottom: Math.min(area.bottom, displayRows.findIndex(row => row.id.startsWith("worksheet-row:")) - 1),
        right: Math.min(area.right, columns.findIndex(column => column.id.startsWith("worksheet-column:")) - 1),
      } : area;
      const edits = allocatedArea.bottom < allocatedArea.top || allocatedArea.right < allocatedArea.left ? []
        : clearCellEdits(displayRows, columns, allocatedArea, Boolean(table.native_table_profile));
      keepGridRows(rowViewBlockRows(displayRows, area.top, area.bottom - area.top + 1).map(rowEntity));
      if (!view || !witness || !onEditCells) { announceClipboard("Clearing cells is not available in this view.", true, true); return; }
      if (!edits.length) { announceClipboard("The selected cells are unchanged.", false, true); return; }
      void publishCells(() => onEditCells(witness, edits), edits.length, "Cleared", "clear");
    } catch (error) { announceClipboard(error instanceof CellClearRefusal ? error.message : explain(error, "These cells cannot be cleared here."), true, true); }
  }

  /** The drag's rows are positions in the view it started on, so they only mean the same cells on that view. */
  function updateFillPreviewAt(pointerX: number, pointerY: number): void {
    const grid = gridScrollRef.current;
    const drag = fillDragRef.current;
    if (!grid || !drag) return;
    const bottom = grid.getBoundingClientRect().top + grid.clientTop + grid.clientHeight;
    const targetY = Math.min(pointerY, bottom - 1);
    let targetRow = -1;
    for (const row of grid.querySelectorAll<HTMLTableRowElement>("tbody tr.ts-row")) {
      const bounds = row.getBoundingClientRect();
      if (bounds.top > targetY) continue;
      const entity = row.querySelector<HTMLTableCellElement>("td[data-work-entity]")!.dataset.workEntity!;
      const index = rowIndexByEntity.get(entity)!;
      targetRow = Math.max(targetRow, index);
    }
    if (targetRow < 0) targetRow = 0;
    let targetColumn = 0;
    const row = grid.querySelector<HTMLTableRowElement>("tbody tr.ts-row");
    const frozenCell = row?.querySelector<HTMLTableCellElement>("td.ts-frozen-first-column[data-work-field]");
    if (!frozenCell || pointerX >= frozenCell.getBoundingClientRect().right) {
      for (const cell of row?.querySelectorAll<HTMLTableCellElement>("td[data-work-field]") ?? []) {
        if (cell.getBoundingClientRect().left <= pointerX) targetColumn = columns.findIndex(column => column.id === cell.dataset.workField);
      }
    }
    const horizontal = (targetColumn < drag.source.left || targetColumn > drag.source.right)
      && (targetRow >= drag.source.top && targetRow <= drag.source.bottom
        || Math.abs(pointerX - drag.startX) > Math.abs(pointerY - drag.startY));
    const target = fillDragTarget(drag.source, targetRow, targetColumn, horizontal);
    fillPreviewRef.current = target;
    setFillPreview(target);
  }

  function finishFillDrag(area: CellRectangle, drag: { source: CellRectangle; identity: string | null; revision: string | undefined }, toggleSeries: boolean): void {
    if (drag.identity !== collectionIdentity || drag.revision !== view?.revision) {
      announceClipboard("The table changed during the drag. Nothing was filled.", true, true);
      return;
    }
    fillDown(area, true, drag.source, toggleSeries);
  }

  function fillDown(area: CellRectangle | null = selectionRectangle, fromFillHandle = false, source?: CellRectangle, toggleSeries = false): void {
    if (controlsLocked || rowCommandPendingRef.current || currentness !== "current" || editor || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft || modalInteractionOpen) {
      announceClipboard("Finish the current edit or operation before filling cells.", true, true); return;
    }
    if (!table || !view || !witness) { announceClipboard("Filling cells is not available in this view.", true, true); return; }
    try {
      const plan = fillDownPlan(displayRows, columns, area, Boolean(table.native_table_profile), !gridSettings.filters?.length, source, toggleSeries);
      const intent = completionIntent();
      const anchor = boundSelection?.anchor ?? { entity: rowEntity(displayRows[source?.top ?? area!.top]!), field: columns[source?.left ?? area!.left]!.id };
      const endColumn = anchor.field === columns[area!.left]!.id ? area!.right : area!.left;
      const endRow = anchor.entity === rowEntity(displayRows[area!.top]!) ? area!.bottom : area!.top;
      const end = { entity: rowEntity(displayRows[endRow]!), field: columns[endColumn]!.id };
      const selectFilledRange = () => {
        if (!fromFillHandle || !completionMayUpdateUi(intent)) return;
        setCellSelection({ identity: collectionIdentity!, revision: pasteTargetRef.current.revision!, anchor, end, fromFillHandle: true });
        withAppFocus(() => focusCell(anchor.entity, anchor.field));
      };
      keepGridRows(rowViewBlockRows(displayRows, area!.top, area!.bottom - area!.top + 1).map(rowEntity));
      if (plan.kind === "formula" ? !onCopyFormula : !onEditCells) {
        announceClipboard("Filling cells is not available in this view.", true, true); return;
      }
      if (plan.kind === "values" && !plan.edits.length) { selectFilledRange(); announceClipboard("The selected cells are unchanged.", false, true); return; }
      const publish = plan.kind === "formula"
        ? () => onCopyFormula!(witness, plan.request)
        : () => onEditCells!(witness, plan.edits);
      void publishCells(publish, plan.count, "Filled", "fill").then(confirmed => { if (confirmed) selectFilledRange(); });
    } catch (error) {
      if (error instanceof FillDownRefusal) announceClipboard(error.message, true, true);
      else announceClipboard(explain(error, "These cells cannot be filled here."), true, true);
    }
  }

  const pasteTextRef = useRef(pasteText);
  pasteTextRef.current = pasteText;
  const pasteTargetRef = useRef({ identity: collectionIdentity, revision: view?.revision, selection: boundSelection });
  pasteTargetRef.current = { identity: collectionIdentity, revision: view?.revision, selection: boundSelection };

  function closeCellMenu(): void {
    const open = cellMenu;
    setCellMenu(null);
    if (open?.activeCell) focusCell(open.activeCell.entity, open.activeCell.field);
    else (open?.trigger?.querySelector<HTMLElement>(".ts-col-head") ?? open?.trigger)?.focus();
  }

  /**
   * Excel's cell menu: a press inside the selection keeps it and the active
   * cell; anywhere else the pressed cell becomes the one the menu acts on.
   */
  function openCellMenu(x: number, y: number, position: GridPosition, pasteSpecial = false): void {
    const at = address(position);
    const inside = Boolean(selectionRectangle
      && at.row >= selectionRectangle.top && at.row <= selectionRectangle.bottom
      && at.column >= selectionRectangle.left && at.column <= selectionRectangle.right);
    if (!inside) {
      setCellSelection(null);
      setSelectedEntity(position.entity);
      focusCell(position.entity, position.field);
    }
    setCellMenu({ x, y, position, activeCell: inside && boundSelection ? boundSelection.anchor : position, pasteSpecial });
  }

  function openColumnMenu(x: number, y: number, index: number, trigger: HTMLElement): void {
    if (historyInteractionLocked || !view || !collectionIdentity || !columns.length) return;
    const field = columns[index]!.id;
    const position = { entity: displayRows.length ? rowEntity(displayRows[0]!) : "", field };
    const inside = Boolean(selectionRectangle && selectionRectangle.top === 0
      && selectionRectangle.bottom === displayRows.length - 1
      && index >= selectionRectangle.left && index <= selectionRectangle.right);
    if (displayRows.length && !inside) selectHeader("column", index, false);
    const visible = visibleColumnCell(field);
    const activeCell = displayRows.length ? (visible ? { entity: visible.dataset.workEntity!, field } : position) : undefined;
    setCellMenu({ x, y, position, activeCell, column: field, trigger });
  }

  function openRowMenu(x: number, y: number, index: number, trigger: HTMLElement): void {
    if (historyInteractionLocked) return;
    const position = { entity: rowEntity(displayRows[index]!), field: columns[0]?.id ?? "" };
    const inside = wholeRowRange && index >= wholeRowRange.top && index <= wholeRowRange.bottom;
    if (!inside) selectHeader("row", index, false);
    setCellMenu({ x, y, position, activeCell: position.field ? (inside && boundSelection ? boundSelection.anchor : position) : undefined, row: true, trigger });
  }

  function gridVisibilityTargets(axis: "row" | "column", position: GridPosition, hidden: boolean): string[] {
    const area = selectionRectangle;
    if (axis === "row") {
      const first = area ? displayRows[area.top] : undefined;
      const last = area ? displayRows[area.bottom] : undefined;
      const entity = displayRows.length ? position.entity : undefined;
      return visibilityTargets(rowAxis, first ? rowEntity(first) : entity, last ? rowEntity(last) : entity, hidden)
        .filter(id => !id.startsWith("worksheet-row:"));
    }
    return visibilityTargets(columnAxis, area ? columns[area.left]?.id : position.field, area ? columns[area.right]?.id : position.field, hidden)
      .filter(id => !id.startsWith("worksheet-column:"));
  }

  function visibilityBlocked(): boolean {
    return columnChangesBlocked || editor !== null || modalInteractionOpen || props.appearancePreference.getSnapshot().composing;
  }

  async function changeVisibility(axis: "row" | "column", ids: string[], hidden: boolean): Promise<void> {
    if (!onSetTableVisibility || !witness || !table || visibilityBlocked() || !ids.length) return;
    const intent = completionIntent();
    const active = document.activeElement;
    const result = await onSetTableVisibility(witness, table.collection.key, axis === "row" ? ids : [], axis === "column" ? ids : [], hidden);
    if (result.kind === "refused") announceClipboard(result.message, true);
    if (result.kind !== "confirmed") return;
    requestAnimationFrame(() => {
      if (!completionMayUpdateUi(intent) || active?.isConnected && active !== gridScrollRef.current) return;
      const grid = gridScrollRef.current;
      withAppFocus(() => (grid?.querySelector<HTMLElement>("td[tabindex='0']") ?? grid)?.focus());
    });
  }

  function visibilityShortcut(event: ReactKeyboardEvent<HTMLElement>, position: GridPosition | null): void {
    if (!onSetTableVisibility || !event.ctrlKey || event.altKey || event.metaKey || isComposingEvent(event)) return;
    const axis = event.code === "Digit9" || event.key === "9" || event.key === "(" ? "row"
      : event.code === "Digit0" || event.key === "0" || event.key === ")" ? "column" : null;
    if (!axis) return;
    event.preventDefault();
    const hidden = !event.shiftKey;
    const ids = position ? gridVisibilityTargets(axis, position, hidden)
      : axis === "row" ? visibilityTargets(rowAxis, undefined, undefined, hidden) : visibilityTargets(columnAxis, undefined, undefined, hidden);
    if (!event.repeat) void changeVisibility(axis, ids, hidden);
  }

  function visibilityMenuItems(axis: "row" | "column", position: GridPosition): CellMenuItem[] {
    if (!onSetTableVisibility) return [];
    return [true, false].map(hidden => {
      const ids = gridVisibilityTargets(axis, position, hidden);
      return { label: `${hidden ? "Hide" : "Unhide"} ${axis}s`, disabled: visibilityBlocked() || !ids.length, run: () => {
        closeCellMenu();
        void changeVisibility(axis, ids, hidden);
      } };
    });
  }

  function renderFullyHiddenAxis(axis: "row" | "column"): ReactNode {
    if (!onSetTableVisibility || (axis === "row" ? displayRows.length : columns.length)) return null;
    const ids = axis === "row" ? sheetRows.map(rowEntity) : sheetColumns.map(column => column.id);
    if (!ids.length) return null;
    return <button type="button" className="ts-hidden-axis" aria-label={`Unhide ${axis}s`} title={`Unhide ${axis}s`}
      disabled={visibilityBlocked()} onClick={() => void changeVisibility(axis, ids, false)}>{axis === "row" ? "═" : "║"}</button>;
  }

  /** The filter editor lives in the column's disclosure: its heading's, or the compact toolbar that follows the focused cell. */
  function openCellFilter(position: GridPosition): void {
    const column = columns.find((candidate) => candidate.id === position.field);
    if (!column) return;
    if (compactColumnActions) focusCell(position.entity, position.field);
    const disclosure = compactColumnActions
      ? document.querySelector<HTMLDetailsElement>("details.ts-column-toolbar")
      : gridScrollRef.current?.querySelector<HTMLElement>(`summary[aria-label="Column actions for ${CSS.escape(column.display_name)}"]`)?.closest("details");
    if (!disclosure) return;
    disclosure.open = true;
    positionColumnToolbar(disclosure);
    startGridFilter(column);
  }

  /** A paste with no paste event to read from: the menu, Paste Special and Ctrl+Shift+V. */
  async function pasteFromClipboard(position: GridPosition, mode: ClipboardPasteMode = "paste"): Promise<void> {
    const mac = isMacPlatform();
    const target = pasteTargetRef.current;
    // The focused cell, or the off-screen one that closing the menu is bringing back.
    const focusedCell = (): string | null => {
      const cell = clipboardPosition(document.activeElement) ?? pendingCellFocusRef.current;
      return cell ? cellKey(cell.entity, cell.field) : null;
    };
    const focusAtRead = focusedCell();
    let text: string;
    try { text = await navigator.clipboard.readText(); } catch {
      const action = mode === "values" ? "Paste values" : mode === "transpose" ? "Transpose values" : "Paste formulas";
      announceClipboard(mode === "paste" ? `The clipboard can't be read here. Press ${mac ? "⌘V" : "Ctrl+V"} to paste.` : `The clipboard can't be read here, so ${action} isn't available. Nothing was pasted.`, true);
      return;
    }
    // The read can take a while. Paste only where it was asked for, on the latest render's draft and busy checks.
    const live = pasteTargetRef.current;
    if (live.identity !== target.identity || live.revision !== target.revision || live.selection !== target.selection || focusedCell() !== focusAtRead) {
      announceClipboard("The table or selection changed while reading the clipboard. Nothing was pasted.", true);
      return;
    }
    pasteTextRef.current(position, text, mode);
  }

  function pasteSpecialItems(position: GridPosition): CellMenuItem[] {
    const run = (mode: ClipboardPasteMode) => () => { closeCellMenu(); void pasteFromClipboard(position, mode); };
    return [
      { label: "Paste values", mnemonic: "V", disabled: controlsLocked, run: run("values") },
      { label: "Transpose values", mnemonic: "E", disabled: controlsLocked, run: run("transpose") },
      { label: "Paste", mnemonic: "F", disabled: controlsLocked, run: run("formulas") },
    ];
  }

  /** The menu's commands; each one closes the menu and returns focus to its cell before it runs. */
  function cellMenuItems(position: GridPosition): CellMenuItem[] {
    const mac = isMacPlatform();
    const blocked = controlsLocked;
    const viewBlocked = columnChangesBlocked || editor !== null;
    const command = (action: () => void) => () => { closeCellMenu(); action(); };
    const rows = selectionRectangle ? selectionRectangle.bottom - selectionRectangle.top + 1 : 0;
    const rowActions: CellMenuItem[] = [];
    if (wholeRowRange && rowInsertAvailable) rowActions.push({
      label: rows > 1 ? `Insert ${rows} rows` : "Insert row",
      disabled: !rowInsertAnchor || columnChangesBlocked || insertionLimitReached,
      run: command(() => { void insertSelectedRows(); }),
    });
    if (rowDeleteAvailable) rowActions.push({
      label: rows > 1 ? `Delete ${rows} rows` : "Delete row",
      disabled: rowDeleteBlocked,
      run: command(() => { void deleteRow(); }),
    });
    if (cellMenu?.row) rowActions.push(...visibilityMenuItems("row", position));
    if (rowActions.length) rowActions.push("separator");
    return [
      { label: "Cut", shortcut: menuShortcut("X", mac), disabled: blocked, run: command(() => { document.execCommand("cut"); }) },
      { label: "Copy", shortcut: menuShortcut("C", mac), run: command(() => { document.execCommand("copy"); }) },
      { label: "Paste", shortcut: menuShortcut("V", mac), disabled: blocked, run: command(() => { void pasteFromClipboard(position); }) },
      { label: "Paste values", shortcut: mac ? "⇧⌘V" : "Ctrl+Shift+V", disabled: blocked, run: command(() => { void pasteFromClipboard(position, "values"); }) },
      { label: "Paste Special…", shortcut: mac ? "⌃⌘V" : "Ctrl+Alt+V", disabled: blocked, run: () => setCellMenu(current => current && { ...current, pasteSpecial: true }) },
      "separator",
      { label: "Clear contents", shortcut: "Delete", disabled: blocked, run: command(() => clearGrid(position)) },
      { label: "Fill down", shortcut: menuShortcut("D", mac), disabled: blocked || rows < 2, run: command(() => fillDown()) },
      "separator",
      ...rowActions,
      { label: "Sort A → Z", disabled: viewBlocked || !onSortTable, run: command(() => { void sortGridRows(position.field, "asc"); }) },
      { label: "Sort Z → A", disabled: viewBlocked || !onSortTable, run: command(() => { void sortGridRows(position.field, "desc"); }) },
      { label: "Filter…", disabled: viewBlocked, run: command(() => openCellFilter(position)) },
    ];
  }

  function columnMenuItems(field: string, header: HTMLElement): CellMenuItem[] {
    const column = columns.find(candidate => candidate.id === field);
    if (!column || !table || !view) return [];
    const index = columnAxis.indices.get(field)!;
    const position = { entity: displayRows.length ? rowEntity(displayRows[0]!) : "", field };
    const trigger = header.querySelector<HTMLElement>('summary[data-column-action="…"]') ?? header;
    const command = (action: () => void) => () => { closeCellMenu(); action(); };
    const viewActionsBlocked = columnChangesBlocked || editor !== null;
    const resizable = !compactColumnActions && !salesCatalogLayoutEligible(view, salesCatalogLayout);
    const cellItems = cellMenuItems(position).filter(item => item !== "separator" && ["Cut", "Copy", "Paste", "Clear contents", "Sort A → Z", "Sort Z → A", "Filter…"].includes(item.label)).map(item => {
      if (item === "separator" || (item.label !== "Cut" && item.label !== "Copy")) return item;
      const action = item.label === "Cut" ? "cut" : "copy";
      const activeCell = cellMenu?.activeCell ?? null;
      return { ...item, run: command(() => {
        const handler = (event: ClipboardEvent) => {
          event.stopPropagation();
          (action === "cut" ? cutGrid : copyGrid)(activeCell, event.clipboardData, () => event.preventDefault());
        };
        document.addEventListener(action, handler, { capture: true, once: true });
        try { document.execCommand(action); } finally { document.removeEventListener(action, handler, true); }
      }) };
    });
    const items: CellMenuItem[] = displayRows.length ? [...cellItems.slice(0, 4), "separator", ...cellItems.slice(4)] : cellItems.slice(4);
    if (resizable) items.push("separator", { label: "AutoFit column width", disabled: columnChangesBlocked, run: command(() => autoFitColumn(field, header)) });
    const actions: CellMenuItem[] = [];
    actions.push(...visibilityMenuItems("column", position));
    if (table.native_table_profile && renameAvailable) actions.push({ label: "Rename…", disabled: columnChangesBlocked, run: command(() => openColumnDialog("rename", trigger, field)) });
    if (table.native_table_profile && onRemoveColumn) actions.push({ label: "Remove…", disabled: columnChangesBlocked, run: command(() => openColumnDialog("remove", trigger, field)) });
    if (table.native_table_profile && onMoveColumn) for (const [offset, label] of [[-1, "Move left"], [1, "Move right"]] as const) {
      actions.push({ label, disabled: columnChangesBlocked || index + offset < 0 || index + offset >= sheetColumns.length, run: command(() => { void moveColumn(field, offset, trigger); }) });
    }
    if (table.native_table_profile && onSetColumnRequiredness && canChangeRequiredness(table, field)) actions.push({ label: column.required ? "Allow blanks" : "Require a value", disabled: columnChangesBlocked, run: command(() => { void changeRequiredness(field, trigger); }) });
    if (table.native_table_profile && onSetColumnConstraint && columnRuleKind(column.field_type) !== null) actions.push({ label: "Rule…", disabled: columnChangesBlocked, run: command(() => setRuleDialog({ field, trigger, collection: table.collection.id, occurrence: view.occurrence })) });
    if ((table.native_table_profile && onSetColumnNumberFormat && column.field_type === "number") || (onSetColumnDateFormat && column.field_type === "date")) actions.push({ label: column.field_type === "date" ? "Date format…" : "Number format…", disabled: columnChangesBlocked, run: command(() => setFormatDialog({ field, trigger, collection: table.collection.id, occurrence: view.occurrence })) });
    if (onSetColumnAlignment) actions.push({ label: "Alignment…", disabled: columnChangesBlocked, run: command(() => setAlignmentDialog({ field, trigger, collection: table.collection.id, occurrence: view.occurrence })) });
    if (onQueryGroupTotals && hasMeasureColumns && groupableColumnIds.has(field)) actions.push({ label: "Totals by this column…", disabled: viewActionsBlocked, run: command(() => openGroupTotals(column, trigger)) });
    if (actions.length) items.push("separator", ...actions);
    return items;
  }

  /** Ctrl+Enter fills the selection with the entry the editor holds. */
  async function fillSelection(area: CellRectangle): Promise<void> {
    if (!editor || !table || !view || !witness || commitPending || controlsLocked || rowCommandPendingRef.current) return;
    if (formulaDraftActive) { setLocalError("Apply or cancel the formula you are editing before changing this cell."); return; }
    if (!onEditCells) { announceClipboard("Filling cells is not available in this view.", true, true); return; }
    const position = { entity: editor.entity, field: editor.field };
    let edits: CellEdit[];
    try {
      edits = fillSelectionPlan(displayRows, columns, area, editor.value, Boolean(table.native_table_profile));
    } catch (error) {
      if (error instanceof FillSelectionRefusal || error instanceof CellClearRefusal) announceClipboard(error.message, true, true);
      else announceClipboard(explain(error, "These cells cannot be filled here."), true, true);
      return;
    }
    const intent = completionIntent();
    if (!edits.length) {
      setEditor(null);
      withAppFocus(() => focusCell(position.entity, position.field));
      announceClipboard("The selected cells are unchanged.", false, true);
      return;
    }
    keepGridRows(rowViewBlockRows(displayRows, area.top, area.bottom - area.top + 1).map(rowEntity));
    // Like any other commit, a refused fill keeps what the user typed.
    if (await publishCells(() => onEditCells(witness, edits), edits.length, "Filled", "fill")) {
      setEditor(null);
      if (completionMayUpdateUi(intent)) withAppFocus(() => focusCell(position.entity, position.field));
    } else focusRejectedEditorRef.current = intent;
  }

  // Reconcile roving state from every installed projection, independently of
  // mutation completion or DOM focus intent. Retain the prior order through a
  // temporarily absent recovery view so the same occurrence can recover it.
  useLayoutEffect(() => {
    if (!table || !collectionIdentity) return;
    const previous = focusedProjectionRef.current;
    const dataRows = [...rowIndexByEntity.keys()];
    const rows = hasDraftRow ? [...dataRows, DRAFT_ROW] : dataRows;
    const fields = columns.map(column => column.id);
    focusedProjectionRef.current = { identity: collectionIdentity, rows, fields };
    if (previous?.identity !== collectionIdentity) {
      setFocusedKey(null);
      lastCellRef.current = null;
      if (worksheet && table.rows.length === 0 && columns[0] && displayRows[0]) {
        const entity = rowEntity(displayRows[0]), field = columns[0].id;
        setFocusedKey(cellKey(entity, field));
        requestAnimationFrame(() => focusCell(entity, field));
      }
      return;
    }
    setFocusedKey(current => {
      // Preserve the established data-row fallback when a published row is
      // removed. The draft becomes the fallback only for an empty table.
      if (hasDraftRow && dataRows.length === 0 && current && !current.startsWith(`${DRAFT_ROW}\u0000`) && fields[0]) return cellKey(DRAFT_ROW, fields[0]);
      const [entity, field] = current?.split("\u0000") ?? [];
      if (entity && field && rowIndexByEntity.has(entity) && fields.includes(field)) return current;
      const nextRows = current?.startsWith(`${DRAFT_ROW}\u0000`) || dataRows.length === 0 ? rows : dataRows;
      return survivingFocusedKey(current, previous, { rows: nextRows, fields });
    });
  }, [collectionIdentity, table, columns, hasDraftRow, displayRows, rowIndexByEntity]);

  useLayoutEffect(() => {
    if (gridWindowed) syncGridWindow();
  }, [gridWindowed, collectionIdentity, tab, gridRowCount]);

  // A formula-submit handoff is decided against the projection this render
  // displays, not the one the submit started from: the commit can reveal a row
  // that no earlier window held.
  useLayoutEffect(() => {
    renderedProjectionRef.current = { viewKey: viewKey ?? "", get order() { return readGridOrder(); }, rowIndexByEntity, windowed: gridWindowed };
    // This render's helpers own the handoff from now on, so a continuation
    // that runs after this commit settles through them, not its own closure.
    settleFormulaHandoffRef.current = settleFormulaHandoff;
    focusWorksheetCellRef.current = (rowIndex, columnIndex) => {
      const row = displayRows[rowIndex], column = columns[columnIndex];
      if (!row || !column) return;
      setSelectedEntity(rowEntity(row));
      focusCell(rowEntity(row), column.id, rowIndex);
    };
    focusWrittenCellRef.current = (at, offset) => focusWrittenCell(at, offset, {
      table, sheetColumns, columns, rowIndexByEntity, focusTableSpace, focusCell,
    });
    resumeTableTabEntryRef.current = ({ text, commit }) => {
      const destination = clipboardPosition(document.activeElement, true);
      if (!destination) return;
      flushSync(() => beginEdit(destination.entity, destination.field, text));
      if (commit) editorInputRef.current?.dispatchEvent(new KeyboardEvent("keydown", { key: commit, bubbles: true, cancelable: true }));
    };
    settleFormulaHandoff();
  });

  useLayoutEffect(() => {
    const scroller = gridScrollRef.current;
    const grid = scroller?.querySelector<HTMLElement>("table.ts-grid");
    if (!gridWindowed || !grid) return;
    const measure = () => {
      const pitch = measuredRowPitch([...grid.querySelectorAll<HTMLElement>("tbody tr.ts-row")].map(row => row.offsetHeight));
      const headerHeight = grid.querySelector<HTMLElement>("thead")?.offsetHeight ?? 0;
      if (headerHeight > 0 && headerHeight !== gridHeaderHeightRef.current) {
        gridHeaderHeightRef.current = headerHeight;
        setGridHeaderHeight(headerHeight);
      }
      const footerHeight = grid.querySelector<HTMLElement>("tfoot")?.offsetHeight ?? 0;
      if (footerHeight !== gridFooterHeightRef.current) {
        gridFooterHeightRef.current = footerHeight;
        setGridFooterHeight(footerHeight);
      }
      if (pitch !== null && Math.abs(pitch - gridRowHeightRef.current) > 0.5) {
        gridRowHeightRef.current = pitch;
        setGridRowHeight(pitch);
        syncGridWindow();
      }
    };
    measure();
    // Measure after layout when the grid resizes, rather than forcing layout
    // on every render of the pending editor and its confirmed values.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(grid);
    const head = grid.querySelector("thead");
    const foot = grid.querySelector("tfoot");
    if (head) observer?.observe(head);
    if (foot) observer?.observe(foot);
    return () => observer?.disconnect();
  }, [gridWindowed, collectionIdentity, tab, gridZoom, displayRows.length]);

  useLayoutEffect(() => {
    if (!gridWindowed) return;
    // A pending focus target only lives while the Table panel shows its row.
    if (pendingCellFocusRef.current && (tab !== "table" || !rowIndexByEntity.has(pendingCellFocusRef.current.entity))) {
      pendingCellFocusRef.current = null;
    }
    const pending = pendingCellFocusRef.current;
    if (pending && pending.generation !== focusIntentRef.current) {
      pendingCellFocusRef.current = null;
      return;
    }
    const node = pending ? cellRefs.current.get(cellKey(pending.entity, pending.field)) : null;
    if (node) {
      pendingCellFocusRef.current = null;
      withAppFocus(() => node.focus());
    }
  });

  useLayoutEffect(() => {
    const scroller = gridScrollRef.current;
    const row = scroller?.querySelector<HTMLElement>(".ts-entry-row");
    const feedback = scroller?.querySelector<HTMLElement>(".ts-entry-feedback");
    if (!scroller || !row || !feedback || !row.contains(document.activeElement)) return;
    const port = scroller.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const footerRect = feedback.getBoundingClientRect();
    const delta = focusRevealScrollDelta(
      { top: rowRect.top, bottom: footerRect.bottom },
      { top: port.top + scroller.clientTop, bottom: port.top + scroller.clientTop + scroller.clientHeight },
    );
    if (delta !== 0) scroller.scrollTop += delta;
  }, [focusedKey, editor?.entity, rowDraftActive, rowError, tab]);

  useEffect(() => () => {
    if (gridScrollFrameRef.current !== null) window.cancelAnimationFrame(gridScrollFrameRef.current);
    if (pasteRevealFrameRef.current !== null) window.cancelAnimationFrame(pasteRevealFrameRef.current);
  }, []);

  useEffect(() => {
    const onUserIntent = (event: Event) => {
      if (appFocusingRef.current) return;
      // Typing in the live editor is not a new choice; a click on the
      // disabled editor while its commit is pending is.
      const editorInput = editorInputRef.current;
      const tab = pendingTableTabRef.current;
      const pendingTabKey = tab?.collecting && tab.generation === focusIntentRef.current && event instanceof KeyboardEvent &&
        (event.target === editorInput || event.target === document.body);
      if (pendingTabKey && ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"].includes(event.key)) return;
      if (pendingTabKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing && event.keyCode !== 229 &&
          !props.appearancePreference.getSnapshot().composing) {
        const last = tab.entries.at(-1);
        if (event.key.length === 1 && (event.key !== " " || (last && !last.commit))) {
          if (last && !last.commit) last.text += event.key;
          else tab.entries.push({ text: event.key });
        } else if (event.key === "Backspace" && !last?.commit) {
          if (last) {
            last.text = last.text.slice(0, -1);
            if (!last.text) tab.entries.pop();
          }
        } else if (last && !last.commit && !event.shiftKey && !event.repeat && (event.key === "Enter" || event.key === "Tab")) {
          last.commit = event.key;
        } else {
          focusIntentRef.current += 1;
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.target === editorInput && editorInput && !editorInput.disabled) return;
      focusIntentRef.current += 1;
    };
    // focusin also covers focus moved by assistive technology or script.
    const events = ["pointerdown", "keydown", "focusin"] as const;
    for (const type of events) document.addEventListener(type, onUserIntent, true);
    return () => {
      for (const type of events) document.removeEventListener(type, onUserIntent, true);
    };
  }, [props.appearancePreference]);

  // The scrollport's height follows the window and panel layout; a taller
  // viewport must render more rows, not reveal blank spacer.
  useEffect(() => {
    const scroller = gridScrollRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (gridWindowed) onGridScroll();
      if (tableSpace) {
        const head = scroller.querySelector("thead")?.getBoundingClientRect().height ?? 0;
        const pitch = scroller.querySelector(".ts-entry-row")?.getBoundingClientRect().height || gridRowHeightRef.current * gridScale;
        setGridViewportRows(Math.ceil((scroller.clientHeight - head) / pitch));
      }
      correctPasteReveal();
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [gridWindowed, tab, collectionIdentity, gridZoom, tableSpace, gridRowCount]);

  useLayoutEffect(() => {
    const strip = tableTabsRef.current;
    const active = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !active) return;
    // Scroll this strip only, without moving the grid or the document.
    const reveal = () => {
      const port = strip.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.left < port.left) strip.scrollLeft -= port.left - item.left;
      else if (item.right > port.right) strip.scrollLeft += item.right - port.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [view?.table.collection.key, view?.collections, tab, compactColumnActions]);

  const selectedRow = useMemo(() => {
    if (!table) return null;
    const source = rowSource(table);
    return (selectedEntity === null ? undefined : source.byEntity(selectedEntity)) ?? source.rowAt(0) ?? null;
  }, [table, selectedEntity]);
  const notesField = useMemo(() => {
    if (!selectedRow) return null;
    return notesFieldFor(selectedRow, columns);
  }, [selectedRow, columns]);

  const notesCommitted = notesField ? seedTextOf(notesField) : "";
  const activeNotesDraft = notesDrafts.find(
    (draft) =>
      view &&
      selectedRow &&
      draft.occurrence === view.occurrence &&
      draft.entity === rowEntity(selectedRow),
  );
  const notesDraftBound = isNotesDraftBound(activeNotesDraft, notesCommitted);
  const notesValue = activeNotesDraft?.value ?? notesCommitted;
  const notesDirty = activeNotesDraft !== undefined && activeNotesDraft.value !== notesCommitted;
  const anyNotesDraft = notesDrafts.length > 0;
  const notesEditable = Boolean(notesField && notesField.editable_scalar === "text");
  const notesStale = notesDirty && !notesDraftBound;

  useEffect(() => {
    setNotesDrafts((drafts) => markNotesConflicts(drafts, view));
  }, [view]);

  function keepNotesDraft(): void {
    if (!activeNotesDraft) return;
    const kept = keptNotesDraft(activeNotesDraft, notesCommitted);
    setNotesDrafts((drafts) => drafts.map((draft) => (draft === activeNotesDraft ? kept : draft)));
  }

  useEffect(() => {
    if (captureCopyParentFailure) {
      if (message === null) {
        copyParentMessageAtAttemptRef.current = null;
      } else if (message !== copyParentMessageAtAttemptRef.current) {
        setCopyParentFailureMessage(message);
        setCaptureCopyParentFailure(false);
      }
      return;
    }
    if (copyParentFailureMessage !== null && message !== copyParentFailureMessage) {
      setCopyParentFailureMessage(null);
    }
  }, [captureCopyParentFailure, copyParentFailureMessage, message]);

  const controlsLocked = busy || commitPending || currentness === "unknown";
  const openingRowsLoading = openingWindowRows !== undefined;
  const openingLoadFailed = openingRowsLoading && currentness === "unknown";
  const [openingCommitPending, setOpeningCommitPending] = useState(false);
  function storedCellEditorLocked(position: GridPosition): boolean {
    return controlsLocked && !(openingRowsLoading && !commitPending && !openingCommitPending &&
      currentness !== "unknown" && storedRowFor(position.entity) && !tableSpaceAddress(position));
  }
  const saveUnavailableReason = closeSaveUnavailableReason({ saveStatus, currentness, busy: controlsLocked, workFileSaveUnavailableReason: view?.openedFromWorkFile ? workFileSaveUnavailableReason : null }, false);
  const modalInteractionOpen = shortcutHelp || deleteTable !== null || renameTable !== null || columnDialog !== null || ruleDialog !== null || alignmentDialog !== null || formatDialog !== null || formatCellsDialog !== null || rangeTableDialog !== null || deleteName !== null || newTableOpen || duplicateOpen || copyOpen || closeOpen || downloadFormat !== null || Boolean(interop?.importInspection);
  const historyDraftLocked = editor !== null || anyNotesDraft || rowDraftActive || formulaDraftActive;
  const historyInteractionLocked = historyDraftLocked || modalInteractionOpen;
  useLayoutEffect(() => {
    if (historyQueueIdentityRef.current !== collectionIdentity || historyInteractionLocked || currentness === "unknown") {
      historyQueueRef.current = [];
      historyQueueIdentityRef.current = collectionIdentity;
    }
  }, [collectionIdentity, historyInteractionLocked, currentness]);
  useLayoutEffect(() => {
    const request = historyFocusRequest;
    if (!request || historyFocusRequestRef.current !== request) return;
    if ((view && view.occurrence !== request.occurrence) || (!view && currentness !== "unknown")) {
      historyFocusRequestRef.current = null;
      setHistoryFocusRequest(null);
      return;
    }
    if (!request.settled || busy || commitPending) return;

    const retainedSelection = request.retainFillSelection && cellSelection?.fromFillHandle
      && cellSelection.identity === collectionIdentity
      && [cellSelection.anchor, cellSelection.end].every(position => rowIndexByEntity.has(position.entity) && columns.some(column => column.id === position.field))
      ? cellSelection : null;
    if (retainedSelection && view && retainedSelection.revision !== view.revision) {
      setCellSelection({ ...retainedSelection, revision: view.revision });
    }
    const shell = shellRef.current;
    let destination: HTMLElement | null = null;
    if (historyFocusDestinationIsUsable(request.userDestination, shell)) {
      destination = request.userDestination;
    } else if ((retainedSelection || request.publicationTarget) && view) {
      const target = retainedSelection?.anchor ?? request.publicationTarget!;
      const matches = readGridOrder().filter((entry) => entry.entity === target.entity && entry.field === target.field);
      const cell = matches.length === 1 ? cellRefs.current.get(cellKey(target.entity, target.field)) ?? null : null;
      if (historyFocusDestinationIsUsable(cell, shell)) destination = cell;
      const index = rowIndexByEntity.get(target.entity);
      if (!cell && matches.length === 1 && gridWindowed && tab === "table" && index !== undefined) {
        // The published cell is outside the rendered window: reveal it and
        // let the pending-focus pass focus it once it is mounted.
        pendingCellFocusRef.current = { entity: target.entity, field: target.field, generation: focusIntentRef.current };
        revealGridRow(index);
        historyFocusRequestRef.current = null;
        setHistoryFocusRequest(null);
        return;
      }
    }
    destination = firstUsableCompletionTarget([
      destination,
      request.initiator,
      currentness === "unknown" ? recoveryRefreshRef.current : null,
      commandOverflowSummaryRef.current,
      desktopRefreshRef.current,
    ], (target) => historyFocusDestinationIsUsable(target, shell));
    if (destination && document.activeElement !== destination) destination.focus();
    historyFocusRequestRef.current = null;
    setHistoryFocusRequest(null);
  }, [busy, commitPending, currentness, readGridOrder, gridWindowed, historyFocusRequest, rowIndexByEntity, view, cellSelection, collectionIdentity, columns]);

  useEffect(() => {
    if (controlsLocked || historyInteractionLocked || historyFocusRequestRef.current) return;
    while (historyQueueRef.current.length > 0 && !historyFocusRequestRef.current) {
      const next = historyQueueRef.current.shift()!;
      void requestHistory(next.direction, next.initiator);
    }
  });

  useLayoutEffect(() => {
    const occurrence = view?.occurrence ?? null;
    if (resultsOccurrenceRef.current !== occurrence) {
      if (resultsOccurrenceRef.current !== null) setResultsHidden(false);
      resultsOccurrenceRef.current = occurrence;
    }
  }, [view?.occurrence]);

  useLayoutEffect(() => {
    if (resultsWasHiddenRef.current && !resultsHidden) resultsHideButtonRef.current?.focus();
    resultsWasHiddenRef.current = resultsHidden;
  }, [resultsHidden]);

  function dismissSalesTip(): void {
    const occurrence = view?.occurrence;
    const revision = view?.revision;
    onDismissSalesEntryTip();
    window.requestAnimationFrame(() => {
      const prior = lastCellRef.current;
      if (prior?.isConnected && prior.dataset.workOccurrence === occurrence && prior.dataset.workRevision === revision) {
        prior.focus();
        return;
      }
      const first = gridPositionAt(0);
      if (!first) return;
      const cell = cellRefs.current.get(cellKey(first.entity, first.field));
      if (cell?.isConnected && cell.dataset.workOccurrence === occurrence && cell.dataset.workRevision === revision) cell.focus();
    });
  }

  useLayoutEffect(() => {
    if (!view || !salesCatalogLayoutEligible(view, salesCatalogLayout) || focusedSalesOccurrenceRef.current === view.occurrence) return;
    const target = salesCatalogFocusTarget(view, salesCatalogLayout);
    if (!target) return;
    const cell = cellRefs.current.get(cellKey(target.entity, target.field));
    if (!cell || cell.dataset.workOccurrence !== view.occurrence || cell.dataset.workRevision !== view.revision) return;
    focusedSalesOccurrenceRef.current = view.occurrence;
    setSelectedEntity(target.entity);
    cell.focus({ preventScroll: true });
    const gridScroll = gridScrollRef.current;
    if (gridScroll) scrollCellIntoGridNearest(cell, gridScroll);
  }, [salesCatalogLayout, view, readGridOrder]);

  useEffect(() => {
    function onHistoryKeyDown(event: KeyboardEvent): void {
      const shell = shellRef.current;
      if (!shell || !shell.isConnected || !view || currentness === "unknown" || event.defaultPrevented) return;
      const ownerDocument = shell.ownerDocument;
      const focusedElement = ownerDocument.activeElement;
      const target = event.target;
      const neutralFocus = focusedElement === ownerDocument.body || focusedElement === ownerDocument.documentElement;
      const neutralTarget = target === ownerDocument || target === ownerDocument.body || target === ownerDocument.documentElement;
      const targetInShell = target instanceof Node && shell.contains(target);
      const focusInShell = focusedElement instanceof Node && shell.contains(focusedElement);
      if (!((targetInShell && (focusInShell || neutralFocus)) || (neutralTarget && neutralFocus))) return;
      if ((rowDraftActive || formulaDraftActive) && !modalInteractionOpen && historyCommandForKey(event, target, props.appearancePreference.getSnapshot().composing || controlsLocked, focusedElement)) {
        event.preventDefault();
        setLocalError(formulaDraftActive ? "Apply or cancel the formula you are editing before using Undo or Redo." : "Add or discard the new row first.");
        return;
      }
      const direction = historyCommandForKey(
        event,
        target,
        historyInteractionLocked || props.appearancePreference.getSnapshot().composing,
        focusedElement,
      );
      if (!direction) return;
      event.preventDefault();
      requestKeyboardHistory(direction, focusedElement instanceof HTMLElement ? focusedElement : null);
    }
    window.addEventListener("keydown", onHistoryKeyDown);
    return () => window.removeEventListener("keydown", onHistoryKeyDown);
  }, [controlsLocked, currentness, formulaDraftActive, historyInteractionLocked, localHistory, modalInteractionOpen, onHistory, props.appearancePreference, rowDraftActive, view, boundSelection]);
  const cellDraftActive = editor !== null && editor.entity !== DRAFT_ROW && editor.value !== editor.original;
  const workFileDownloadLocked = controlsLocked || currentness !== "current" || cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft;
  // Downloads snapshot the published revision, so unpublished drafts block them.
  const spreadsheetDraftLocked = cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft;
  // Print, like a download, waits for unapplied edits: it prints Work's values.
  const printBlocked = controlsLocked || spreadsheetDraftLocked || displayRows.length === 0;
  const spreadsheetDownloadLocked = controlsLocked || currentness !== "current" || spreadsheetDraftLocked;
  useEffect(() => {
    if (!tableMenu) return;
    const outside = (event: PointerEvent) => { if (!tableMenuRef.current?.contains(event.target as Node)) setTableMenu(null); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [tableMenu]);
  useLayoutEffect(() => {
    if (tableMenu) (tableMenuRef.current?.querySelector<HTMLElement>("button:not(:disabled)") ?? tableMenuRef.current)?.focus();
  }, [tableMenu]);
  const draftActive =
    cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft || (copyOpen && copyName.trim() !== "") ||
    (renameTable !== null && renameTableDraftActive) || (newTableOpen && newTableDraftActive) || (duplicateOpen && duplicateDraftActive) || columnDialog !== null || ruleDialog !== null || alignmentDialog !== null || formatDialog !== null;
  const errorMessage = props.startupUnavailable ? null : localError ?? copyError ??
    (salesEntryOutcome?.kind === "refused" ? null : message && message.length > 0 ? message : null);
  const importErrorMessage = interop?.importInspection
    ? (importError && message && message.length > 0 ? importConfirmationMessage(message, interop.importInspection.source.ledger) : importError)
    : importError;
  const closeSaveError = closeSaveAttempted && (saveStatus === "failed" || localError !== null || (saveCsvAsWorkbook && interop?.downloadError))
    ? errorMessage ?? "The copy could not be saved on this device." : null;
  const closeSaveErrorIsInline = closeOpen && !copyOpen && !savedClose && closeSaveError !== null;
  const copyErrorIsInline = copyOpen && localError === null && (
    copyError !== null || (copyParentFailureMessage !== null && message === copyParentFailureMessage)
  );
  const importErrorIsInline = Boolean(
    importError && localError === null && copyError === null &&
      errorMessage !== null && (errorMessage === importErrorMessage || Boolean(interop?.importInspection) && errorMessage === message),
  );
  const downloadErrorIsInline = Boolean(
    tab === "interop" && interop?.downloadStatus === "failed" &&
      interop.downloadError !== null && errorMessage === message && message === interop.downloadError,
  );

  useLayoutEffect(() => {
    if (!importPending && importError && interop?.importInspection) {
      // A short Import dialog scrolls as one outer frame. Return focus to its
      // enabled retry action after rejection so the error and retry controls
      // are both visible after the pending heading handoff.
      importRetryButtonRef.current?.focus();
    }
  }, [importPending, importError, interop?.importInspection]);

  const salesGridLayout = view !== null && salesCatalogLayoutEligible(view, salesCatalogLayout);
  useLayoutEffect(() => {
    const grid = gridScrollRef.current;
    const appRoot = grid?.closest<HTMLElement>(".ts-app");
    const panel = grid?.closest<HTMLElement>(".ts-panel");
    if (!grid || !appRoot || !panel || tab !== "table") return;

    let frame: number | null = null;
    const measure = () => {
      frame = null;
      const gridTop = grid.getBoundingClientRect().top;
      const available = availableGridScrollHeight(gridTop, panel.getBoundingClientRect().bottom);
      grid.style.setProperty(
        "--ts-grid-available-height",
        `${available}px`,
      );
      if (salesGridLayout) {
        grid.style.setProperty("--ts-sales-grid-max-height", `${Math.max(168, Math.min(window.innerHeight * 0.55, available * 0.55))}px`);
      } else grid.style.removeProperty("--ts-sales-grid-max-height");
    };
    const scheduleMeasure = () => {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    };

    // Measure a new scrollport before its first paint. On subsequent updates,
    // retain its last height and let geometry settle together before measuring.
    if (grid.style.getPropertyValue("--ts-grid-available-height")) scheduleMeasure();
    else measure();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleMeasure);
    if (resizeObserver) {
      resizeObserver.observe(panel);
      appRoot.querySelectorAll<HTMLElement>(
        ".ts-workbook-head, .ts-work-context, .ts-workspace-footer, .ts-hint, .ts-notice, .ts-error",
      ).forEach((element) => resizeObserver.observe(element));
    }
    const profileObserver = new MutationObserver(scheduleMeasure);
    profileObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        "data-ts-profile-color-scheme",
        "data-ts-profile-typography",
        "data-ts-profile-density",
        "data-ts-profile-chrome",
      ],
    });
    const visualViewport = window.visualViewport;
    window.addEventListener("resize", scheduleMeasure);
    visualViewport?.addEventListener("resize", scheduleMeasure);

    return () => {
      window.removeEventListener("resize", scheduleMeasure);
      visualViewport?.removeEventListener("resize", scheduleMeasure);
      resizeObserver?.disconnect();
      profileObserver.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [collectionIdentity, tab, currentness, errorMessage, busy, commitPending, salesGridLayout, find !== null, replaceDraft !== null, replacePreviewId, replaceMessage]);

  useEffect(() => {
    onDraftChangeRef.current(draftActive);
  }, [draftActive, openingRowsLoading]);

  useEffect(() => {
    if (!savedClose || busy || copyPending) return;
    if (savedClose.intent !== closeSaveIntentRef.current) {
      setSavedClose(null);
      return;
    }
    // Closing the name dialog clears its disposable draft. Let that existing
    // notification update the parent's save/dirty indicators before confirming.
    if (savedClose.phase === "clear-draft") {
      setSavedClose({ ...savedClose, phase: "confirm" });
      return;
    }
    setSavedClose(null);
    if (savedCloseIsConfirmed(savedClose, { view, saveStatus, dirty, currentness }, draftActive || hasInvalidReportDraft)) {
      setCopyForClose(false);
      void closeWork();
    } else {
      setCopyOpen(true);
      setCopyName(savedClose.name);
      setCopyError("Saving the current changes could not be confirmed. Keep this work open and try again.");
    }
  }, [savedClose, busy, copyPending, saveStatus, dirty, draftActive, hasInvalidReportDraft, currentness, view]);

  useEffect(() => {
    const onPointerTermination = (event: PointerEvent) => clearOwnedSharedPointer(heldPointerOwnerRef, event.pointerId);
    const onWindowBlur = () => clearHeldSharedButtons(heldPointerOwnerRef);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("pointerup", onPointerTermination, true);
    document.addEventListener("pointercancel", onPointerTermination, true);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("pointerup", onPointerTermination, true);
      document.removeEventListener("pointercancel", onPointerTermination, true);
      clearHeldSharedButtons(heldPointerOwnerRef);
    };
  }, []);

  useEffect(() => {
    onReportDraftChangeRef.current(hasInvalidReportDraft);
  }, [hasInvalidReportDraft]);

  useEffect(
    () => () => {
      onDraftChangeRef.current(false);
      onReportDraftChangeRef.current(false);
    },
    [],
  );

  useEffect(() => {
    columnCompletionRef.current = null;
    completionSuffixRef.current = null;
    if (!editor || !viewKey || !witness || !table || !onQueryColumnValues) return;
    const column = columns.find(column => column.id === editor.field);
    if (column?.field_type !== "text" || column.constraint?.kind === "text_literal_set" ||
      (editor.entity !== DRAFT_ROW && formulaCellAt(editor))) return;
    const current = { instance: editor.instance, viewKey, values: [] as string[], completeOnReply: !selectEditorValueOnFocusRef.current };
    columnCompletionRef.current = current;
    onQueryColumnValues(witness, table.collection.key, editor.field).then(result => {
      const live = editorRef.current;
      if (columnCompletionRef.current !== current || live?.instance !== current.instance ||
        !result || result.revision !== witness.revision || result.truncated) return;
      current.values = result.values;
      const input = editorInputRef.current;
      if (!current.completeOnReply || !input || input.disabled || input.ownerDocument.activeElement !== input ||
        props.appearancePreference.getSnapshot().composing || live.value.startsWith("=") || input.value !== live.value ||
        input.selectionStart !== live.value.length || input.selectionEnd !== live.value.length) return;
      const candidate = completionFor(live.value, current.values);
      if (candidate === null || candidate.slice(0, live.value.length).toLowerCase() !== live.value.toLowerCase()) return;
      const value = candidate;
      const selection = { instance: live.instance, start: live.value.length, end: value.length, typed: live.value };
      completionSuffixRef.current = selection;
      completionSelectionRef.current = selection;
      if (live.entity === DRAFT_ROW) changeRowDraft(live.field, value);
      editorRef.current = { ...live, value };
      setEditor(editorRef.current);
    }, () => { /* Completion is optional; the typed value stays editable. */ });
    return () => { columnCompletionRef.current = null; completionSuffixRef.current = null; };
    // One list per editor instance and revision, independent of draft changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor?.instance, viewKey]);

  useEffect(() => { setTableMenu(null); }, [view?.occurrence]);

  const statisticsSelection = useMemo(() => {
    if (!boundSelection || !witness || !table || currentness !== "current" || tab !== "table") return null;
    const area = rectangle(address(boundSelection.anchor), address(boundSelection.end));
    if (area.top < 0 || area.left < 0 || area.bottom >= displayRows.length || area.right >= columns.length ||
      (area.bottom - area.top + 1) * (area.right - area.left + 1) < 2) return null;
    return { witness, area, rows: displayRows, columns, collection: table.collection.key,
      storedOrder: !gridSettings.filters?.length };
  }, [boundSelection, witness, table, currentness, tab, displayRows, columns, gridSettings.filters]);
  const [selectionStatistics, setSelectionStatistics] = useState<{
    selection: NonNullable<typeof statisticsSelection>; statistics: SelectionStatisticsProjection | "too-large";
  } | null>(null);
  const statisticsLive = useRef(statisticsSelection);
  const statisticsInFlight = useRef(false);
  const statisticsPending = useRef<(() => void) | null>(null);
  const statisticsQuery = useRef(props.onQuerySelectionStatistics);
  useLayoutEffect(() => { statisticsQuery.current = props.onQuerySelectionStatistics; });
  useLayoutEffect(() => {
    statisticsLive.current = dragSelecting ? null : statisticsSelection;
    statisticsPending.current = null;
    return () => { statisticsLive.current = null; statisticsPending.current = null; };
  }, [statisticsSelection, dragSelecting]);
  useEffect(() => {
    if (!statisticsSelection || dragSelecting) return;
    const selection = statisticsSelection;
    const send = () => {
      if (statisticsLive.current !== selection || !statisticsQuery.current) return;
      if (statisticsInFlight.current) { statisticsPending.current = send; return; }
      statisticsInFlight.current = true;
      void (async () => {
        try {
          const result = await statisticsQuery.current!(selection.witness,
            // Range anchors use stored order; filtered views need exact displayed targets.
            selection.storedOrder
              ? selectionStatisticsRange(selection.collection, selection.rows, selection.columns, selection.area)
              : selectionStatisticsTargets(selection.rows, selection.columns, selection.area));
          if (result && statisticsLive.current === selection) setSelectionStatistics({ selection, statistics: result });
        } catch { /* An advisory read never interrupts the grid. */ }
        finally {
          statisticsInFlight.current = false;
          const next = statisticsPending.current;
          statisticsPending.current = null;
          next?.();
        }
      })();
    };
    const timer = setTimeout(send, 150);
    return () => { clearTimeout(timer); };
  }, [statisticsSelection, dragSelecting]);

  // While a filter hides rows, the footer totals the rows shown. Work adds
  // them up; until it answers (or if it cannot), the footer keeps Work's
  // whole-table totals and says so.
  const shownEntities = useMemo(
    () => gridSettings.filters?.length && table && displayRows.length < rowSource(table).total ? displayRows.map(rowEntity) : null,
    [displayRows, gridSettings.filters, table],
  );
  const shownTotalsKey = shownEntities && witness && table
    ? `${witness.occurrence}\u0001${witness.revision}\u0001${table.collection.key}\u0001${shownEntities.join("\u0002")}`
    : null;
  const [shownTotals, setShownTotals] = useState<{ key: string; rows: number; totals: Record<string, number | null> } | null>(null);
  useEffect(() => {
    if (!shownTotalsKey || !shownEntities || !witness || !table || !onQueryShownTotals) return;
    let current = true;
    onQueryShownTotals(witness, table.collection.key, shownEntities).then(result => {
      if (current && result) setShownTotals({ key: shownTotalsKey, rows: result.rows, totals: result.column_totals });
    }, () => { /* The whole-table footer stays; its title says what it covers. */ });
    return () => { current = false; };
    // shownTotalsKey captures the witness, collection and shown entities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownTotalsKey, onQueryShownTotals]);
  const footerTotals = shownTotalsKey && shownTotals?.key === shownTotalsKey ? shownTotals : null;
  // Print carries totals only for the rows it prints: under a filter, the
  // shown-row totals once they arrive, never the whole-table fallback.
  const printTotals = shownEntities ? footerTotals?.totals : table?.column_totals;
  const printHasTotals = printTotals !== undefined && Object.keys(printTotals).length > 0;
  // Under a filter whose totals have not arrived (or failed), the printout
  // says it has none rather than silently dropping them.
  const printTotalsNote = shownEntities && !footerTotals && table?.column_totals && Object.keys(table.column_totals).length > 0
    ? "Totals for these rows were not ready when this was printed, so they are not shown."
    : null;

  // Grouped totals are a read too: Sheet picks the question, Work groups and sums.
  const groupFilterHidesRows = shownEntities !== null;
  const groupableColumnIds = useMemo(() => new Set(groupableColumns(columns).map(column => column.id)), [columns]);
  const hasMeasureColumns = useMemo(() => measureColumns(columns).length > 0, [columns]);
  const [groupPanel, setGroupPanel] = useState<{ setup: GroupSetup; occurrence: string; collection: string } | null>(null);
  const [groupScopeChoice, setGroupScopeChoice] = useState<GroupTotalsScopeChoice>("shown");
  // The answer for one question key; a null outcome means that question has no answer.
  const [groupResult, setGroupResult] = useState<{ key: string; outcome: GroupTotalsOutcome | null } | null>(null);
  const groupTriggerRef = useRef<HTMLElement | null>(null);

  function openGroupTotals(column: TableColumn, trigger: HTMLElement | null): void {
    if (!view || !table || !onQueryGroupTotals) return;
    setGroupPanel({ setup: defaultGroupSetup(column, columns), occurrence: view.occurrence, collection: table.collection.key });
    groupTriggerRef.current = trigger;
    setGroupScopeChoice("shown");
    // The query effect owns pending and results: reopening the same question
    // keeps its current answer instead of waiting for a query that never runs.
  }

  function closeGroupTotals(): void {
    setGroupPanel(null);
    setGroupResult(null);
    const trigger = groupTriggerRef.current;
    groupTriggerRef.current = null;
    const target = trigger?.isConnected ? trigger : gridScrollRef.current?.querySelector<HTMLElement>("td[data-work-field]:not([data-entry-field])");
    target?.focus();
  }

  // A panel whose table, dimension or measure disappeared closes and yields focus.
  const groupPanelLive = groupPanel !== null && table !== null && view !== null &&
    groupPanel.occurrence === view.occurrence &&
    groupPanel.collection === table.collection.key &&
    columns.some(column => column.id === groupPanel.setup.dimension) &&
    groupPanel.setup.measures.length > 0 &&
    groupPanel.setup.measures.every(id => columns.some(column => column.id === id && column.field_type === "number")) &&
    (groupPanel.setup.then === null || columns.some(column => column.id === groupPanel.setup.then));
  useEffect(() => {
    if (!groupPanel || groupPanelLive) return;
    const panelHadFocus = document.querySelector<HTMLElement>(".ts-group-totals")?.contains(document.activeElement) ?? false;
    setGroupPanel(null);
    setGroupResult(null);
    groupTriggerRef.current = null;
    if (panelHadFocus) gridScrollRef.current?.querySelector<HTMLElement>("td[data-work-field]:not([data-entry-field])")?.focus();
  }, [groupPanel, groupPanelLive]);

  const groupShownScope = useMemo(
    () => groupPanelLive && shownEntities && storedRows
      ? groupScopeFor(shownEntities, storedRows.map(rowEntity), COLUMN_TOTALS_ENTITY_BYTES)
      : null,
    [groupPanelLive, shownEntities, storedRows],
  );
  const groupScope = groupScopeChoice === "shown" && groupShownScope ? groupShownScope : { kind: "all" as const };
  const groupQueryDimensions = groupPanel && groupPanelLive ? groupDimensions(columns, groupPanel.setup) : null;
  const groupQueryKey = groupPanel && groupQueryDimensions && witness && table
    ? `${witness.occurrence}\u0001${witness.revision}\u0001${table.collection.key}\u0001${JSON.stringify(groupQueryDimensions)}\u0001${JSON.stringify(groupPanel.setup.measures)}\u0001${JSON.stringify(groupScope)}`
    : null;
  useEffect(() => {
    if (!groupQueryKey || !groupQueryDimensions || !groupPanel || !witness || !table || !onQueryGroupTotals) return;
    let current = true;
    onQueryGroupTotals(witness, table.collection.key, groupQueryDimensions, groupPanel.setup.measures, groupScope).then(outcome => {
      if (!current) return;
      // A reply at another revision is never shown as current.
      if (outcome?.kind === "result" && outcome.projection.revision !== witness.revision) {
        setGroupResult({ key: groupQueryKey, outcome: null });
        return;
      }
      setGroupResult({ key: groupQueryKey, outcome });
    }, () => {
      if (!current) return;
      // A failed read is not an answer: never leave older totals looking current.
      setGroupResult({ key: groupQueryKey, outcome: null });
    });
    return () => { current = false; };
    // groupQueryKey captures the witness, collection, setup and scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupQueryKey, onQueryGroupTotals]);

  const runCommit = useCallback(
    async (
      target: FieldProjection["target"],
      edit: Parameters<SheetShellProps["onCommit"]>[2],
    ): Promise<CommitOutcome | null> => {
      if (!witness) return null;
      setCommitPending(true);
      try {
        return await onCommit(witness, target, edit);
      } catch (error) {
        return { accepted: false, message: explain(error, "The work could not apply this change. The draft was kept.") };
      } finally {
        setCommitPending(false);
      }
    },
    [onCommit, witness],
  );

  function beginEdit(entity: string, fieldId: string, seed?: string): void {
    if (rowDraftActive && tableSpaceAddress({ entity, field: fieldId })) {
      setLocalError("Add or discard the new row first.");
      return;
    }
    const position = { entity, field: fieldId };
    const slot = currentEditorSlot(position, seed !== undefined);
    // Typing can replace a Text or Date formula. Opening its definition for
    // editing still uses the formula bar.
    if (formulaCellAt(position) && (seed === undefined || (slot?.kind !== "text" && slot?.kind !== "date"))) {
      announceClipboard(FORMULA_BAR_GUIDANCE, false, true);
      return;
    }
    // An unapplied formula draft would be dropped by the editor's publication,
    // even when both editors target the same cell.
    if (formulaDraftActive) {
      setLocalError("Apply or cancel the formula you are editing before editing this cell.");
      requestAnimationFrame(() => {
        const input = formulaInputRef.current;
        if (input && !input.disabled && !input.readOnly) input.focus();
      });
      return;
    }
    if (!slot || storedCellEditorLocked(position)) return;
    if (editor && editor.entity !== DRAFT_ROW && editor.value !== editor.original && (editor.entity !== entity || editor.field !== slot.target.field)) {
      setLocalError("Apply or cancel the value you are editing before you edit another cell.");
      focusCell(editor.entity, editor.field);
      return;
    }
    setClipboardMessage(null);
    const original = slot.original;
    selectEditorValueOnFocusRef.current = seed === undefined;
    focusRejectedEditorRef.current = null;
    setLocalError(null);
    setSelectedEntity(entity);
    setCopiedArea(null);
    setEditor({
      entity,
      field: slot.target.field,
      kind: slot.kind,
      value: seed === undefined ? original : seed,
      original,
      startedWithReplacement: seed !== undefined,
      instance: ++editorInstanceRef.current,
    });
  }

  function changeRowDraft(field: string, value: string): void {
    if (!view || !table || controlsLocked || rowCommandPendingRef.current) return;
    setClipboardMessage(null);
    setRowError(null);
    setRowDraft(current => ({
      occurrence: view.occurrence, collection: table.collection.id,
      needsReview: current?.occurrence === view.occurrence && current.collection === table.collection.id ? current.needsReview : undefined,
      values: { ...(current?.occurrence === view.occurrence && current.collection === table.collection.id ? current.values : {}), [field]: value },
    }));
  }

  function beginDraftEdit(column: TableColumn, seed?: string): void {
    if (!hasDraftRow || controlsLocked || currentness !== "current" || rowCommandPendingRef.current || refuseWhileCellDraft("editing the new row")) return;
    const kind = column.field_type;
    if (kind !== "text" && kind !== "number" && kind !== "date" && kind !== "boolean") return;
    setClipboardMessage(null);
    const original = boundRowDraft?.values[column.id] ?? "";
    selectEditorValueOnFocusRef.current = seed === undefined;
    focusRejectedEditorRef.current = null;
    setCopiedArea(null);
    setEditor({ entity: DRAFT_ROW, field: column.id, kind, original, value: seed ?? original, instance: ++editorInstanceRef.current });
    if (seed !== undefined) changeRowDraft(column.id, seed);
  }

  function cancelEdit(): void {
    if ((controlsLocked && !openingLoadFailed) || rowCommandPendingRef.current) return;
    const cancelled = editor;
    if (cancelled?.entity === DRAFT_ROW) changeRowDraft(cancelled.field, cancelled.original);
    setEditor(null);
    setLocalError(null);
    if (cancelled) focusCell(cancelled.entity, cancelled.field);
  }

  function formulaCellAt(position: GridPosition): boolean {
    const row = storedRowFor(position.entity);
    const column = columns.find((candidate) => candidate.id === position.field);
    return Boolean(row && column && isFormulaCell(row, column));
  }

  function beginFormulaEdit(position: GridPosition): void {
    const state = formulaBarState({
      viewIdentity: viewKey ?? "", table, columns,
      rows: a1RowAxis.items, rowIndexByEntity: a1RowAxis.indices,
      rowDisplayed: rowIndexByEntity.has(position.entity), headerRow, focus: position, currentness,
    });
    if (!state.editable || !state.target || controlsLocked || rowCommandPendingRef.current) return;
    if (refuseWhileCellDraft("editing a formula", false)) return;
    setCellSelection(null);
    setClipboardMessage(null);
    requestAnimationFrame(() => {
      const input = formulaInputRef.current;
      if (!input || input.disabled || input.readOnly) return;
      input.focus();
      input.select();
    });
  }

  function changeFormulaDraft(value: string): void {
    if (!formulaState.editable) return;
    // The reverse of an in-cell edit: a changed cell value is also unapplied,
    // and its publication would drop this formula draft.
    if (cellDraftActive) {
      setLocalError("Apply or cancel the value you are editing before editing a formula.");
      requestAnimationFrame(() => editorInputRef.current?.focus());
      return;
    }
    setClipboardMessage(null);
    setFormulaRefusal(null);
    setFormulaDraft({ identity: formulaState.identity, value });
  }

  function cancelFormulaEdit(): void {
    setFormulaDraft(null);
    setFormulaRefusal(null);
    if (focusedPosition) withAppFocus(() => focusCell(focusedPosition.entity, focusedPosition.field));
  }

  /** The bar owns the caret and can take text; grid clicks then insert references. */
  function formulaCaretInBar(): boolean {
    const input = formulaInputRef.current;
    return Boolean(input && !input.disabled && !input.readOnly && input.ownerDocument.activeElement === input);
  }

  function retainedDraftRefusal(outcome: CommitOutcome | null | undefined): string {
    return outcome?.ruleRefusal && outcome.message
      ? `${outcome.message} The draft was kept so you can correct it.`
      : "The work did not accept this value. The draft was kept so you can correct it.";
  }

  /**
   * The cell's own editor holds a formula ("=…", as in other spreadsheets) and
   * owns the caret, so a click on another cell names that cell instead. The
   * new-row draft is excluded: its values live in the row draft, and a formula
   * is never entered there (FORMULA_BAR_DRAFT_ROW_HINT).
   */
  function formulaCaretInCellEditor(): boolean {
    const input = editorInputRef.current;
    return Boolean(editor && cellEditorAcceptsFormulaReferences(editor) &&
      input && !input.disabled && input.ownerDocument.activeElement === input);
  }

  /**
   * A cell click while the bar or an in-cell formula holds the caret inserts
   * that cell's reference token instead of moving focus or committing. The
   * token comes from the projection, or from the cell's stored address
   * when the draft is A1 text.
   */
  function referenceForCell(row: TableRow | null, column: TableColumn, draft: boolean): { token: string; into: "bar" | "cell" } | null {
    const into = formulaCaretInBar() ? "bar" : formulaCaretInCellEditor() ? "cell" : null;
    if (!into || !table || worksheet) return null;
    const formulaEntity = into === "bar" ? formulaState.target?.entity : editor?.entity;
    // The editing cell itself is never a reference to insert.
    if (into === "cell" && row && rowEntity(row) === editor?.entity && column.id === editor?.field) return null;
    // A stub cell is drawn for every column, but only a projected field
    // instance has an address Work can resolve.
    const token = formulaReferenceInsertion({
      barHasCaret: true, draft, row, column,
      formulaRowKey: formulaEntity ? storedRowFor(formulaEntity)?.key ?? null : null,
      hasProjectedField: row !== null && fieldForColumn(row, column.id) !== null,
    });
    if (!token) return null;
    const draftText = into === "bar" ? formulaBarDraftValue(formulaState, formulaDraft) : editor?.value ?? "";
    // A draft that already has [brackets] keeps them; any other draft uses A1 addresses.
    if (!onTranslateA1Formula || isTachikoFormulaSource(draftText)) return { token, into };
    const rowIndex = row ? storedRowAxis.indices.get(rowEntity(row)) : undefined;
    const columnIndex = columnAxis.indices.get(column.id);
    if (rowIndex === undefined || columnIndex === undefined) return { token, into };
    return { token: `${a1ColumnLetter(columnIndex)}${a1RowNumber(rowIndex, headerRow)}`, into };
  }

  /** The bar or an in-cell formula owns the caret and this cell can name a Work address. */
  function cellInsertsReference(row: TableRow | null, column: TableColumn, draft: boolean): boolean {
    return referenceForCell(row, column, draft) !== null;
  }

  function insertReferenceFromCell(event: ReactMouseEvent<HTMLTableCellElement>, row: TableRow | null, column: TableColumn, draft: boolean): boolean {
    // A second click of a double-click adds no second token.
    if (event.button !== 0 || event.detail > 1) return false;
    const reference = referenceForCell(row, column, draft);
    if (reference?.into === "cell") {
      const input = editorInputRef.current;
      if (!input || !editor) return false;
      const next = insertFormulaReference(editor.value, reference.token, {
        start: input.selectionStart ?? editor.value.length,
        end: input.selectionEnd ?? editor.value.length,
      });
      setLocalError(null);
      // Rendered now, so the caret lands after the reference before the next
      // keystroke; a frame later could move it under fast typing.
      flushSync(() => setEditor((previous) => (previous ? { ...previous, value: next.value } : previous)));
      const node = editorInputRef.current;
      if (node && !node.disabled) {
        node.focus();
        node.setSelectionRange(next.caret, next.caret);
      }
      return true;
    }
    const input = formulaInputRef.current;
    const token = reference?.token;
    if (!token || !input) return false;
    const current = formulaBarDraftValue(formulaState, formulaDraft);
    const next = insertFormulaReference(current, token, {
      start: input.selectionStart ?? current.length,
      end: input.selectionEnd ?? current.length,
    });
    changeFormulaDraft(next.value);
    // The input is disabled while a commit runs; the frame after it is back.
    requestAnimationFrame(() => {
      const node = formulaInputRef.current;
      if (!node || node.disabled || node.readOnly) return;
      node.focus();
      node.setSelectionRange(next.caret, next.caret);
    });
    return true;
  }

  /** Work's A1 refusal as one line, quoting its span and keeping the column how-to hint. */
  function a1RefusalFor(
    source: string,
    refusal: { code: string; message: string; span: { start: number; end: number } },
  ): { message: string; start: number; end: number } {
    const [start, end] = utf8SpanToUtf16(source, refusal.span);
    // A bare word that names a column is the one Excel mistake worth naming
    // precisely; Work's A1 refusal calls it unreadable text instead.
    const hint = refusal.code === "formula_syntax" ? formulaColumnNameHint(source, start + 1, columns) : null;
    return {
      message: [
        a1RefusalText({
          code: refusal.code,
          message: refusal.message,
          spanText: source.slice(start, end),
          lastRow: a1RowNumber((storedRows?.length ?? 0) - 1, headerRow),
          lastColumn: a1ColumnLetter(sheetColumns.length - 1),
        }),
        hint,
      ].filter(Boolean).join(" "),
      start,
      end,
    };
  }

  /**
   * Send one formula source through the existing updateFormula path. A
   * translated Excel formula and the unmodified Tachiko path share it.
   * Returns whether Work accepted the commit.
   */
  async function commitFormulaSource(
    source: string,
    then: "stay" | "next" | "previous" = "stay",
  ): Promise<boolean> {
    // A second Enter can arrive before React has committed the pending state;
    // the ref is the synchronous gate.
    if (formulaCommitInFlightRef.current) return false;
    formulaCommitInFlightRef.current = true;
    try {
      return await commitFormulaSourceOnce(source, then);
    } finally {
      formulaCommitInFlightRef.current = false;
    }
  }

  async function commitFormulaSourceOnce(
    source: string,
    then: "stay" | "next" | "previous" = "stay",
  ): Promise<boolean> {
    const state = formulaState;
    if (!witness || !state.target) return false;
    setA1Note(null);
    const offset = formulaBarSource(formulaBarDraftValue(state, formulaDraft)).offset;
    const position = focusedPosition;
    // The handoff that follows this commit belongs to the focus and the open
    // work as they were at submit: any newer focus action cancels it.
    const intent = completionIntent();
    const generation = intent.generation;
    const startingViewKey = viewKey ?? "";
    setFormulaRefusal(null);
    setLocalError(null);
    // Sheet forwards the source unchanged; Work parses, validates and stores it.
    const outcome = await runCommit(state.target, { kind: "formula", source });
    if (!outcome || !outcome.accepted) {
      // The refusal belongs to this cell and this revision. A changed identity
      // means the projection moved on; never show this message under it.
      if (formulaIdentityRef.current !== state.identity) return false;
      // A refusal keeps the user's text in the bar and Work's words verbatim,
      // with Work's own character position when it supplies one.
      const hint = formulaColumnNameHint(source, outcome?.sourcePosition, columns);
      setFormulaRefusal({
        identity: state.identity,
        message: [outcome?.message ?? "The formula was not applied.", hint].filter(Boolean).join(" "),
        ...(outcome?.position !== undefined ? { position: outcome.position + offset } : {}),
      });
      // Submitting disables the input; the second frame runs after it is back.
      // The refusal stays in the bar either way, but focus returns only if the
      // user has not chosen somewhere else and no modal holds it.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!completionMayUpdateUi(intent) || document.querySelector('[aria-modal="true"]')) return;
        const input = formulaInputRef.current;
        if (!input || input.disabled || input.readOnly) return;
        withAppFocus(() => {
          input.focus();
          input.select();
        });
      }));
      return false;
    }
    setFormulaDraft(null);
    setFormulaRefusal(null);
    // The commit's publication can change what the filter displays, so
    // the order captured above is not a destination: queue the handoff and
    // resolve it from the projection the grid renders once the commit settles.
    if (position) {
      pendingFormulaHandoffRef.current = { position, then, viewKey: startingViewKey, generation, occurrence: intent.occurrence ?? "" };
      // Mark the handoff ready. This continuation belongs to the pre-submit
      // render, whose row map and window the commit may have replaced, so it
      // settles through the newest render's helpers; the layout effect retries
      // after every render in case the commit's projection is still pending.
      settleFormulaHandoffRef.current();
    }
    // If no cell took focus (none is displayed, e.g. a filter hides every row,
    // or the commit hid the destination, or a newer focus action cancelled the
    // handoff), hand focus back to the bar once it is enabled again. Anything
    // other than the body means focus landed.
    let frames = 0;
    const refocusBar = () => {
      if (document.querySelector('[aria-modal="true"]')) return;
      // A newer focus action than the submit's owns focus now, even when it
      // left focus on the body; refocusing the bar would undo it.
      if (focusIntentRef.current !== generation) return;
      const active = document.activeElement;
      if (active && active !== document.body) return;
      const node = formulaInputRef.current;
      // A windowed destination is still being revealed; let it land first.
      if (node && !node.disabled && pendingCellFocusRef.current === null) {
        withAppFocus(() => node.focus());
        return;
      }
      if (++frames < 10) requestAnimationFrame(refocusBar);
    };
    requestAnimationFrame(refocusBar);
    return true;
  }

  async function submitFormula(then: "stay" | "next" | "previous" = "stay"): Promise<void> {
    const state = formulaState;
    if (!witness || !state.target || !state.editable || commitPending || controlsLocked || rowCommandPendingRef.current) return;
    if (refuseWhileCellDraft("editing a formula", false)) return;
    // A first formula withdraws the native row profile, which would hide the
    // entry row while its draft keeps blocking Save and Undo.
    if (rowDraftActive) {
      setLocalError(FORMULA_BAR_DRAFT_ROW_HINT);
      return;
    }
    const typed = formulaBarDraftValue(state, formulaDraft);
    const { source, offset } = formulaBarSource(typed);
    if (typed === state.source || source === projectedFormulaState.source) {
      if (showA1 && then === "stay" && formulaCellIsDisplayed(focusedPosition)) {
        cancelFormulaEdit();
      } else {
        setFormulaDraft(null);
        setFormulaRefusal(null);
      }
      return;
    }
    // Text without a bracketed Tachiko reference may be Excel's A1 syntax:
    // Work reads it against the stored grid before anything is committed.
    // `state.editable` already means this table admits formulas — a check that
    // must not use `native_table_profile`, because the first formula withdraws
    // that profile while Work keeps accepting formulas in the same table.
    // Only text naming an address or a range can need Work's geometry; a
    // formula with no address commits exactly as it did before translation.
    const references = a1References(source);
    if (onTranslateA1Formula && table && state.editable && !isTachikoFormulaSource(source) && (references.rows.length > 0 || references.range)) {
      const geometry = a1GeometryFor(table.rows, sheetColumns, state.target.entity, references, requestByteLimit, headerRow);
      if (!geometry) {
        setFormulaRefusal({ identity: state.identity, message: A1_TOO_MANY_ROWS });
        return;
      }
      const requestedRows = displayRows;
      const translation = await onTranslateA1Formula(witness, {
        collectionId: table.collection.id,
        rowEntityId: state.target.entity,
        targetFieldId: state.target.field,
        text: source,
        geometry,
      });
      // The read belongs to the cell, revision, text and row order it started under.
      if (formulaIdentityRef.current !== state.identity || formulaInputRef.current?.value !== typed || displayRowsRef.current !== requestedRows) return;
      if (translation?.kind === "refused") {
        const { message, start, end } = a1RefusalFor(source, translation);
        setFormulaRefusal({ identity: state.identity, message });
        // The refusal stays in the bar; focus and the offending span return
        // only if the user has not chosen somewhere else and no modal holds it.
        // An Escape in these frames already reverted the text and handed focus
        // to the cell; taking it back would turn the next cell click into a
        // reference inserted for the old target.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (formulaIdentityRef.current !== state.identity || document.querySelector('[aria-modal="true"]')) return;
          const input = formulaInputRef.current;
          if (!input || input.disabled || input.readOnly || input.value !== typed) return;
          withAppFocus(() => {
            input.focus();
            input.setSelectionRange(offset + start, offset + end);
          });
        }));
        return;
      }
      if (translation) {
        if (await commitFormulaSource(translation.source, then)) {
          rememberFormulaInput(state.target, translation.source, typed, translation.notes);
          setA1Note(a1NoteText(translation.notes));
        }
        return;
      }
    }
    if (await commitFormulaSource(source, then) && isTachikoFormulaSource(source)) {
      rememberFormulaInput(state.target, source, typed);
    }
  }

  /** Focus is still where the commit left it: the bar, or the body its disabled input dropped to. */
  function formulaHandoffOwnsFocus(): boolean {
    const active = document.activeElement;
    return !active || active === document.body || active === formulaInputRef.current;
  }

  /**
   * Settle a queued formula-submit handoff against the projection this render
   * displays. Tab/Shift+Tab leave the bar through the grid's own displayed
   * order, never a wrap-around, and never into the entry row: the publication
   * may have hidden the bound row or moved it, so only the rendered order can
   * name the neighbour. With nothing displayed, focus stays in the bar.
   */
  function settleFormulaHandoff(): void {
    const handoff = pendingFormulaHandoffRef.current;
    if (!handoff) return;
    const outcome = formulaHandoffSettlement({
      handoff,
      generation: focusIntentRef.current,
      occurrence: liveOccurrenceRef.current ?? "",
      draftEntity: DRAFT_ROW,
      // The DOM check also catches a modal that opened during the commit.
      modalOpen: modalInteractionOpen || document.querySelector('[aria-modal="true"]') !== null,
      focusOnBar: formulaHandoffOwnsFocus(),
      rendered: renderedProjectionRef.current,
    });
    if (outcome.kind === "wait") return;
    pendingFormulaHandoffRef.current = null;
    if (outcome.kind === "stop") return;
    const destination = outcome.destination;
    // The row index comes from the rendered order that named the destination,
    // so a row the commit just revealed outside the mounted window is mounted
    // before focus moves instead of being dropped.
    withAppFocus(() => focusCell(destination.entity, destination.field, outcome.rowIndex));
  }

  /** The bar can hand focus back only to a cell the grid displays right now. */
  function formulaCellIsDisplayed(position: GridPosition | null): boolean {
    if (!position || !columns.some((column) => column.id === position.field)) return false;
    if (position.entity === DRAFT_ROW) return hasDraftRow;
    return rowIndexByEntity.has(position.entity);
  }

  function cycleFormulaReference(
    event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    changeDraft: (value: string, caret: number) => void,
  ): boolean {
    if (event.key !== "F4" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const input = event.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const edit = cycleA1Reference(input.value, start, input.selectionEnd ?? start);
    if (!edit) return false;
    const direction = input.selectionDirection ?? undefined;
    event.preventDefault();
    event.stopPropagation();
    flushSync(() => changeDraft(edit.value, edit.start));
    input.setSelectionRange(edit.start, edit.end, direction);
    return true;
  }

  function onFormulaKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    if (isComposingEvent(event) || props.appearancePreference.getSnapshot().composing) return;
    // The bar's input is not a cell editor; drop keys before the grid sees them.
    event.stopPropagation();
    if (formulaState.editable && !cellDraftActive && cycleFormulaReference(event, changeFormulaDraft)) return;
    const changed = formulaBarDraftValue(formulaState, formulaDraft) !== formulaState.source;
    const action = formulaBarKeyAction(event, changed);
    if (!action) return;
    if (action.kind === "cancel" && event.key === "Tab" && !formulaCellIsDisplayed(focusedPosition)) {
      // Nothing to apply and no displayed cell to return to (a filter hides
      // it): leave the native Tab so focus cannot stay stuck in the input.
      setFormulaDraft(null);
      setFormulaRefusal(null);
      return;
    }
    event.preventDefault();
    if (action.kind === "cancel") {
      cancelFormulaEdit();
      return;
    }
    void submitFormula(action.then);
  }

  function focusCell(entity: string, field: string, rowIndex: number | null = rowIndexByEntity.get(entity) ?? null): void {
    const node = cellRefs.current.get(cellKey(entity, field));
    if (node) {
      node.focus();
      return;
    }
    // A windowed row outside the rendered range: render it, then focus it.
    if (!gridWindowed || tab !== "table" || rowIndex === null) return;
    pendingCellFocusRef.current = { entity, field, generation: focusIntentRef.current };
    revealGridRow(rowIndex);
  }

  function visibleColumnCell(field: string): HTMLElement | undefined {
    const viewport = gridScrollRef.current?.getBoundingClientRect();
    const headerBottom = gridScrollRef.current?.querySelector<HTMLElement>("th.ts-column-header")?.getBoundingClientRect().bottom ?? viewport?.top ?? 0;
    return viewport ? displayRows.map(row => cellRefs.current.get(cellKey(rowEntity(row), field))).find(cell => {
      if (!cell) return false;
      const bounds = cell.getBoundingClientRect();
      return bounds.top >= headerBottom && bounds.top < viewport.bottom;
    }) : undefined;
  }

  function selectHeader(kind: "column" | "row", index: number, shift: boolean): void {
    if (historyInteractionLocked || !view || !collectionIdentity || !displayRows.length || !columns.length) return;
    const previous = boundSelection?.anchor ?? focusedPosition;
    const anchor = kind === "column"
      ? { entity: rowEntity(displayRows[0]!), field: shift && previous && columns.some(column => column.id === previous.field) ? previous.field : columns[index]!.id }
      : { entity: shift && previous && rowIndexByEntity.has(previous.entity) ? previous.entity : rowEntity(displayRows[index]!), field: columns[0]!.id };
    const end = kind === "column"
      ? { entity: rowEntity(displayRows.at(-1)!), field: columns[index]!.id }
      : { entity: rowEntity(displayRows[index]!), field: columns.at(-1)!.id };
    tabRunStartRef.current = null;
    const visibleCell = kind === "column" ? visibleColumnCell(anchor.field) : undefined;
    (visibleCell ?? cellRefs.current.get(cellKey(anchor.entity, anchor.field)))?.focus({ preventScroll: true });
    setCellSelection({ identity: collectionIdentity, revision: view.revision, anchor, end, wholeColumns: kind === "column", wholeRows: kind === "row" });
  }

  /**
   * The Name Box: a typed A1 address or range moves focus there, clearing any
   * selection. Anything else keeps the box and says why.
   */
  function goToAddress(text: string): boolean {
    tabRunStartRef.current = null;
    const target = a1GoToTarget(text, a1RowAxis.items.length, sheetColumns.length, headerRow);
    if (!target) {
      announceClipboard(`“${text.trim()}” isn't a cell in this table.`, true, true);
      return false;
    }
    const anchor = { entity: rowEntity(a1RowAxis.items[target.anchor.row]!), field: sheetColumns[target.anchor.column]!.id };
    const end = { entity: rowEntity(a1RowAxis.items[target.end.row]!), field: sheetColumns[target.end.column]!.id };
    if (!formulaCellIsDisplayed(anchor) || !formulaCellIsDisplayed(end)) {
      announceClipboard("Unhide the row or column before going to that cell.", true, true);
      return false;
    }
    focusCell(anchor.entity, anchor.field);
    if (target.top === target.bottom && target.left === target.right) {
      setCellSelection(null);
    } else {
      // A range keeps its first address as the active cell, even when reversed.
      extendSelection(anchor, end);
    }
    return true;
  }

  function goToFindMatch(direction: 1 | -1): void {
    // An unapplied cell or formula draft keeps its cell; Find never moves selection out from under it.
    if (!find || editor || formulaDraftActive) return;
    const match = findMatches[stepGridMatch(findMatches.length, findIndex, direction)];
    if (!match) return;
    tabRunStartRef.current = null;
    const key = cellKey(match.entity, match.field);
    setFind({ ...find, active: { entity: match.entity, field: match.field } });
    setCellSelection(null);
    setSelectedEntity(match.entity);
    setFocusedKey(key);
    revealGridRow(match.rowIndex);
    // A windowed row renders after this update; reveal its column once it exists. Focus stays in Find.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const cell = cellRefs.current.get(key);
      if (cell && gridScrollRef.current) scrollCellIntoGridNearest(cell, gridScrollRef.current);
    }));
  }

  function cancelReplacePreview(): void {
    replaceRequestRef.current++;
    if (replacePreviewId) onCancelCleanup();
    setReplacePreviewId(null);
    setReplaceMessage("");
  }

  function closeFind(): void {
    cancelReplacePreview();
    setReplaceDraft(null);
    const match = findIndex >= 0 ? findMatches[findIndex] : undefined;
    const origin = findOriginRef.current;
    const originKey = findOriginKeyRef.current;
    findOriginRef.current = null;
    findOriginKeyRef.current = null;
    setFind(null);
    requestAnimationFrame(() => {
      if (match) { tabRunStartRef.current = null; focusCell(match.entity, match.field, match.rowIndex); }
      else if (origin?.isConnected) origin.focus();
      else if (originKey) { const [entity, field] = originKey.split("\u0000"); if (entity && field) focusCell(entity, field); }
      else lastCellRef.current?.focus();
    });
  }

  function syncGridWindow(): void {
    const scroller = gridScrollRef.current;
    if (!scroller || !table) return;
    const next = gridWindowRange(scroller.scrollTop / gridScale, scroller.clientHeight / gridScale, gridRowHeightRef.current, gridRowCount);
    setGridRange((current) => current.start === next.start && current.end === next.end ? current : next);
  }

  function onGridScroll(): void {
    if (!gridWindowed || gridScrollFrameRef.current !== null) return;
    gridScrollFrameRef.current = window.requestAnimationFrame(() => {
      gridScrollFrameRef.current = null;
      syncGridWindow();
    });
  }

  /** Rows PageUp/PageDown covers: one screenful of the body, minus the overlap row Excel keeps. */
  function gridPageRows(): number {
    const scroller = gridScrollRef.current;
    const heights = [...(scroller?.querySelectorAll<HTMLElement>("tbody tr.ts-row") ?? [])].map((row) => row.offsetHeight);
    const pitch = measuredRowPitch(heights) ?? gridRowHeightRef.current;
    const body = scroller ? Math.max(0, scroller.clientHeight / gridScale - gridHeaderHeightRef.current) : 0;
    return Math.max(1, Math.floor(body / Math.max(1, pitch)) - 1);
  }

  function revealGridRow(index: number): void {
    const scroller = gridScrollRef.current;
    if (scroller) {
      const top = scrollTopToReveal(index, gridRowHeightRef.current, gridHeaderHeightRef.current, scroller.scrollTop / gridScale, scroller.clientHeight / gridScale);
      if (top !== null) scroller.scrollTop = top * gridScale;
    }
    const rowCount = displayRows.length;
    setGridRange((current) => gridWindowAround(index, current, rowCount));
  }

  async function requestHistory(direction: "undo" | "redo", initiator: HTMLElement | null): Promise<void> {
    if (historyInteractionLocked || controlsLocked || historyFocusRequestRef.current) return;
    if (!view || currentness !== "current" || localHistory.occurrence !== view.occurrence || localHistory.revision !== view.revision ||
        localHistory[direction].length === 0) return;
    const request: HistoryFocusRequest = {
      operationId: ++historyOperationIdRef.current,
      occurrence: view?.occurrence ?? null,
      initiator,
      publicationTarget: null,
      userDestination: null,
      retainFillSelection: Boolean(boundSelection?.fromFillHandle),
      settled: false,
    };
    historyFocusRequestRef.current = request;
    setHistoryFocusRequest(request);
    let publicationTarget: FieldTarget | null = null;
    try {
      publicationTarget = await onHistory(direction);
    } catch {
      // App owns outcome classification and recovery. Focus only restores after
      // that operation reaches its final, rendered state.
    }
    const currentRequest = historyFocusRequestRef.current;
    if (!mountedRef.current || !currentRequest || currentRequest.operationId !== request.operationId) return;
    const settledRequest = { ...currentRequest, publicationTarget, settled: true };
    historyFocusRequestRef.current = settledRequest;
    setHistoryFocusRequest(settledRequest);
  }

  function requestKeyboardHistory(direction: "undo" | "redo", initiator: HTMLElement | null): void {
    if (historyInteractionLocked || !view || currentness === "unknown") return;
    if (controlsLocked || historyFocusRequestRef.current || historyQueueRef.current.length > 0) {
      if (historyQueueRef.current.length < 20) historyQueueRef.current.push({ direction, initiator });
      return;
    }
    void requestHistory(direction, initiator);
  }

  function moveFocus(event: ReactKeyboardEvent<HTMLElement>, position: GridPosition, step: number): boolean {
    const target = offsetGridPosition(position, step);
    if (!target) return false;
    event.preventDefault();
    setSelectedEntity(target.entity);
    focusCell(target.entity, target.field);
    return true;
  }

  const queuedOpeningEditor = useRef<{ instance: number; viewKey: string | null; resume: (commit: () => Promise<boolean>) => void } | null>(null);
  useEffect(() => {
    if (busy || (openingRowsLoading && !openingLoadFailed) || !queuedOpeningEditor.current) return;
    const queued = queuedOpeningEditor.current;
    queuedOpeningEditor.current = null;
    setOpeningCommitPending(false);
    queued.resume(!openingRowsLoading && viewKey === queued.viewKey && editorRef.current?.instance === queued.instance
      ? commitEditor : async () => false);
  });

  async function commitEditor(): Promise<boolean> {
    const editor = editorRef.current;
    if (editor && openingRowsLoading && !queuedOpeningEditor.current && (openingLoadFailed || !storedCellEditorLocked(editor))) {
      setOpeningCommitPending(true);
      return new Promise<boolean>((resolve, reject) => {
        queuedOpeningEditor.current = { instance: editor.instance, viewKey, resume: commit => void commit().then(resolve, reject) };
        if (openingLoadFailed) void refresh();
      });
    }
    if (!editor || commitPending || controlsLocked || rowCommandPendingRef.current) return false;
    if (editor.entity === DRAFT_ROW) {
      setEditor(null);
      return true;
    }
    const slot = currentEditorSlot(editor, true);
    if (!slot) {
      setEditor(null);
      return false;
    }
    // Accepting an unchanged editor is navigation, not a Work mutation. Work
    // truthfully refuses no-op edits, which must not strand Enter/Tab here.
    if (cellEditorUnchanged(slot, editor.original, editor.value)) {
      setEditor(null);
      setLocalError(null);
      return true;
    }
    const formulaSource = cellEditorFormulaSource(editor);
    const openedWithStoredApostrophe = !editor.startedWithReplacement && editor.original.startsWith("'");
    const literalText = editor.value.startsWith("'")
      ? scalarEditOf("text", openedWithStoredApostrophe ? editor.value : editor.value.slice(1))
      : null;
    const references = formulaSource === null ? null : a1References(formulaSource);
    const blankWorksheetFormula = worksheet && slot.blank && editor.value.trimStart().startsWith("=");
    // Work can allocate an Auto formula atomically. A1 translation still
    // requires an existing target and the stored grid geometry.
    if (blankWorksheetFormula && (editor.kind !== "auto" || !references || references.rows.length > 0 || references.range)) {
      setLocalError(`${worksheetFormulaLimitation} The draft was kept.`);
      return false;
    }
    const unallocated = tableSpaceAddress(editor);
    const storedRow = storedRowFor(editor.entity);
    const storedColumn = table?.columns.find(column => column.id === editor.field);
    if (onWriteCellAt && witness && table && (unallocated || (
      worksheet && (formulaSource === null || blankWorksheetFormula) && (!storedRow || !storedColumn || slot.blank || editor.kind === "auto")
    ))) {
      if (formulaDraftActive) { setLocalError("Apply or cancel the formula you are editing before changing this cell."); return false; }
      const input = literalText ?? (editor.kind === "auto" ? formulaSource === null ? editor.value : `=${formulaSource}` : editor.kind === "boolean"
        ? parseBooleanDraft(editor.value) === null ? null : { kind: "boolean" as const, value: parseBooleanDraft(editor.value)! }
        : scalarEditOf(editor.kind, editor.value));
      if (input === null) { setLocalError("Enter true or false for this boolean cell. The draft was kept."); return false; }
      setCommitPending(true);
      try {
        // Positional allocation follows stored order.
        const row = unallocated?.row ?? (storedRow ? rowSource(table).indexOf(editor.entity) : Number(editor.entity.slice("worksheet-row:".length)));
        const column = unallocated?.column ?? columnAxis.indices.get(editor.field)!;
        const outcome = await onWriteCellAt(witness, table.collection.key, row, column, input);
        if (outcome.kind !== "confirmed") {
          setLocalError("message" in outcome ? outcome.message : "The cell could not be confirmed. Refresh the work before continuing.");
          return false;
        }
        setEditor(null); setLocalError(null);
        return true;
      } catch (error) {
        setLocalError(explain(error, "The work could not apply this change. The draft was kept."));
        return false;
      } finally { setCommitPending(false); }
    }
    // Publishing this value would install a new revision and drop the formula
    // draft the bar is still holding.
    if (formulaDraftActive) {
      setLocalError("Apply or cancel the formula you are editing before changing this cell.");
      return false;
    }
    keepGridRows([editor.entity]);
    if (editor.value === "" && table?.native_table_profile) {
      let change: CellEdit | null;
      try { change = emptyCellEdit(slot); }
      catch (error) { announceClipboard(error instanceof CellClearRefusal ? error.message : explain(error, "This cell needs a value."), true, true); return false; }
      // Keep the existing required Text scalar path; optional clears use the
      // atomic rows outcome so Work's formula refusal is shown verbatim.
      if (change?.input.kind === "clear") {
        const intent = completionIntent();
        if (!view || !witness || !onEditCells) { announceClipboard("Clearing cells is not available in this view.", true, true); return false; }
        const edits = [change];
        const accepted = await publishCells(() => onEditCells(witness, edits), 1, "Cleared", "clear");
        if (accepted) setEditor(null);
        else focusRejectedEditorRef.current = intent;
        return accepted;
      }
    }
    if (formulaSource !== null) {
      // Same rule as the formula bar: a first formula withdraws the native row
      // profile, which would hide the entry row while its draft blocks Save.
      if (rowDraftActive) {
        setLocalError(FORMULA_BAR_DRAFT_ROW_HINT);
        return false;
      }
      const intent = completionIntent();
      // A cell formula with no bracketed Tachiko reference may be Excel A1
      // text: Work reads it against the stored grid first, under the same
      // admission rule as the bar (never `native_table_profile`, which one
      // formula withdraws while Work still accepts formulas in that table).
      // The answer belongs to this cell's instance as it is at submit.
      const submissionIdentity = formulaState.identity;
      let sourceToCommit = formulaSource;
      let notes: A1TranslationNote[] = [];
      let translatedA1 = false;
      // Only text naming an address or a range can need Work's geometry; any
      // other formula commits exactly as it did before translation.
      if (witness && table && references && (worksheet || tableAdmitsFormulas(table)) && onTranslateA1Formula && !isTachikoFormulaSource(formulaSource) && (references.rows.length > 0 || references.range)) {
        const geometry = a1GeometryFor(
          table.rows,
          worksheet ? sheetColumns.slice(0, tableColumns(table).length) : sheetColumns,
          slot.target.entity, references, requestByteLimit, headerRow,
        );
        if (!geometry) {
          focusRejectedEditorRef.current = intent;
          setLocalError(A1_TOO_MANY_ROWS);
          return false;
        }
        const requestedRows = displayRows;
        // A second Enter or blur while this editor's read waits starts no
        // second request; the answer arrives for the instance that asked.
        if (a1TranslatingRef.current === editor.instance) return false;
        a1TranslatingRef.current = editor.instance;
        let translation: Awaited<ReturnType<NonNullable<SheetShellProps["onTranslateA1Formula"]>>>;
        try {
          translation = await onTranslateA1Formula(witness, {
            collectionId: table.collection.id,
            rowEntityId: slot.target.entity,
            targetFieldId: slot.target.field,
            text: formulaSource,
            geometry,
          });
        } finally {
          if (a1TranslatingRef.current === editor.instance) a1TranslatingRef.current = null;
        }
        // The read belongs to this cell, this text, this focus and this row
        // order. Typing more while Work decides, moving the grid focus to
        // another cell, cancelling and retyping, a changed revision, or rows
        // moving makes this answer obsolete: drop it without closing or
        // changing the editor. The live input value is the source of truth, as
        // in the bar's own guard, and the focus is read through a ref because
        // moving it need not have re-rendered this closure yet.
        const [focusEntity, focusField] = focusedKeyRef.current?.split("\u0000") ?? [];
        const liveEditor = editorRef.current && editorInputRef.current
          ? { entity: editorRef.current.entity, field: editorRef.current.field, value: editorInputRef.current.value, instance: editorRef.current.instance }
          : null;
        if (displayRowsRef.current !== requestedRows) return false;
        if (!a1EditorStillCurrent(
          { entity: editor.entity, field: editor.field, value: editor.value, identity: submissionIdentity, instance: editor.instance },
          {
            editor: liveEditor,
            focus: focusEntity && focusField ? { entity: focusEntity, field: focusField } : null,
            identity: formulaIdentityRef.current,
          },
        )) return false;
        if (translation?.kind === "refused") {
          focusRejectedEditorRef.current = intent;
          setLocalError(a1RefusalFor(formulaSource, translation).message);
          return false;
        }
        if (translation) {
          sourceToCommit = translation.source;
          notes = translation.notes;
          translatedA1 = true;
        }
      }
      // Sheet forwards the source unchanged; Work parses, validates and stores it.
      const outcome = await runCommit(slot.target, { kind: "formula", source: sourceToCommit });
      if (!outcome?.accepted) {
        focusRejectedEditorRef.current = intent;
        const hint = formulaColumnNameHint(sourceToCommit, outcome?.sourcePosition, columns);
        setLocalError([outcome?.message ?? "The formula was not applied. The draft was kept so you can correct it.", hint].filter(Boolean).join(" "));
        return false;
      }
      if (translatedA1 || isTachikoFormulaSource(formulaSource)) {
        rememberFormulaInput(slot.target, sourceToCommit, editor.value, translatedA1 ? notes : undefined);
      }
      setA1Note(a1NoteText(notes));
      setEditor(null);
      setLocalError(null);
      if (worksheet && completionMayUpdateUi(intent)) withAppFocus(() => focusCell(editor.entity, editor.field));
      return true;
    }
    let edit: Parameters<SheetShellProps["onCommit"]>[2];
    if (literalText) {
      edit = literalText;
    } else if (editor.kind === "boolean") {
      const parsed = parseBooleanDraft(editor.value);
      if (parsed === null) {
        setLocalError("Enter true or false for this boolean cell. The draft was kept.");
        return false;
      }
      edit = { kind: "boolean", value: parsed };
    } else {
      edit = scalarEditOf(editor.kind, editor.value);
    }
    const intent = completionIntent();
    const outcome = await runCommit(slot.target, edit);
    const accepted = outcome?.accepted === true;
    if (!accepted) {
      focusRejectedEditorRef.current = intent;
      // The cell editor keeps its established retained-draft copy; Work's own
      // detail stays in the status message rather than replacing it. A column
      // rule is the one reason worth naming here: it says what to enter.
      setLocalError(retainedDraftRefusal(outcome));
    }
    if (accepted) {
      setEditor(null);
      setLocalError(null);
      if (editor.value === "" && table?.native_table_profile) announceClipboard("Cleared 1 cell. Save to keep these changes.", false, true);
      // The key handler focuses the destination. Only worksheets defer that
      // move until the next frame, after their geometry has been installed.
      if (worksheet && completionMayUpdateUi(intent)) withAppFocus(() => focusCell(editor.entity, editor.field));
    }
    return accepted;
  }

  /** Focus moved by a completion itself is not a new user choice. */
  function withAppFocus(move: () => void): void {
    appFocusingRef.current = true;
    try {
      move();
    } finally {
      appFocusingRef.current = false;
    }
  }

  function completionIntent(): { generation: number; occurrence: string | null } {
    return { generation: focusIntentRef.current, occurrence: liveOccurrenceRef.current };
  }

  // Selection and DOM focus require unchanged intent. Roving state must
  // still name a surviving cell when the previously focused row disappears.
  function completionMayUpdateUi(intent: { generation: number; occurrence: string | null }): boolean {
    return completionIntentIsCurrent(intent, completionIntent());
  }

  useLayoutEffect(() => {
    const generation = newTableFocusIntentRef.current;
    if (generation === null || newTableOpen || !view) return;
    newTableFocusIntentRef.current = null;
    const intent = { generation, occurrence: view.occurrence };
    requestAnimationFrame(() => {
      if (!completionMayUpdateUi(intent)) return;
      withAppFocus(() => {
        const firstCell = gridScrollRef.current?.querySelector<HTMLElement>("td[data-work-field]:not([data-entry-field])");
        const firstEntry = shellRef.current?.querySelector<HTMLElement>(".ts-entry-row [data-entry-field]");
        (firstCell ?? firstEntry)?.focus();
      });
    });
  }, [newTableOpen, view]);

  // A confirmed duplicate makes its copy active; the Table panel then shows
  // the new table, whose first cell is the landing point. An empty copy has
  // only its entry row, exactly like a table New table just created.
  useLayoutEffect(() => {
    const generation = duplicateFocusIntentRef.current;
    if (generation === null || duplicateOpen || !view) return;
    duplicateFocusIntentRef.current = null;
    const intent = { generation, occurrence: view.occurrence };
    requestAnimationFrame(() => {
      if (!completionMayUpdateUi(intent)) return;
      withAppFocus(() => {
        const firstCell = gridScrollRef.current?.querySelector<HTMLElement>("td[data-work-field]:not([data-entry-field])");
        const firstEntry = shellRef.current?.querySelector<HTMLElement>(".ts-entry-row [data-entry-field]");
        (firstCell ?? firstEntry ?? duplicateTriggerRef.current)?.focus();
      });
    });
  }, [duplicateOpen, view]);

  useLayoutEffect(() => {
    const intent = addSheetFocus;
    if (!intent || !view || view.occurrence !== intent.occurrence || view.table.collection.key === intent.source || commitPending) return;
    setAddSheetFocus(null);
    requestAnimationFrame(() => {
      if (!completionMayUpdateUi(intent)) return;
      withAppFocus(() => {
        const first = gridScrollRef.current?.querySelector<HTMLElement>("td[data-work-field]:not([data-entry-field]), .ts-entry-row [data-entry-field]");
        first?.focus();
      });
    });
  }, [view, commitPending, tab, addSheetFocus]);

  function formatSelectionTargets(position: GridPosition, source: NonNullable<typeof table>) {
    const at = address(position);
    const area = selectionRectangle ?? rectangle(at, at);
    const selectedRows = displayRows.slice(area.top, area.bottom + 1);
    const stored = rowSource(source);
    const start = stored.indexOf(rowEntity(selectedRows[0]!));
    // The positional command uses stored order, including for outline edges.
    const rows = start >= 0 && selectedRows.every((row, offset) => row === stored.rowAt(start + offset))
      ? { row: start + 1, rowCount: selectedRows.length }
      : { entities: selectedRows.map(rowEntity) };
    const selectedColumns = columns.slice(area.left, area.right + 1);
    return { rows, selectedColumns };
  }

  function formatSelection(change: CellStyleChange): void {
    const position = focusedPosition;
    if (!position || position.entity === DRAFT_ROW || !table || !witness || !onSetCellStyle || cellStylingUnavailable || controlsLocked || cellDraftActive || formulaDraftActive) return;
    const { rows, selectedColumns } = formatSelectionTargets(position, table);
    void runStripCommand(async () => {
      const result = await onSetCellStyle(witness, table.collection.key, rows, selectedColumns.map(column => column.id), [change]);
      if (result.kind === "confirmed" && boundSelection) setWidthSelectionRebind({ identity: collectionIdentity, revision: boundSelection.revision });
      return result;
    }, "selection");
  }

  function openFormatCells(position: GridPosition, trigger: HTMLElement): void {
    if (!table || !witness || !onSetCellStyle || cellStylingUnavailable || columnChangesBlocked || stripPendingRef.current || modalInteractionOpen) return;
    const { rows, selectedColumns } = formatSelectionTargets(position, table);
    const fields = selectedColumns.map(column => column.id);
    const storedFields = new Set(table.columns.map(column => column.id));
    const numberUnavailable = !boundSelection?.wholeColumns ? "Number formats apply to whole columns for now."
      : fields.some(field => !storedFields.has(field)) ? "Number formats are unavailable while the selection includes an unused column."
      : !onSetColumnNumberFormat || !selectedColumns.every(column => column.field_type === "number" || column.field_type === "auto")
        ? "Select whole number columns to apply a number format." : null;
    setFormatCellsDialog({
      trigger, position, identity: collectionIdentity, collection: table.collection.key, witness, rows, fields,
      numberFields: numberUnavailable ? [] : fields,
      ...(selectedColumns.length === 1 ? { numberFormat: selectedColumns[0]?.number_format } : {}),
      numberUnavailable, numberResetFields: selectedColumns.filter(column => column.number_format).map(column => column.id),
    });
  }

  function openRangeTable(position: GridPosition, trigger: HTMLElement): void {
    if (!table || !witness || columnChangesBlocked || modalInteractionOpen) return;
    const at = address(position);
    const area = selectionRectangle ?? rectangle(at, at);
    const selectedRows = displayRows.slice(area.top, area.bottom + 1);
    const stored = rowSource(table);
    const range = selectionStatisticsRange(table.collection.key, displayRows, columns, area);
    const firstRow = stored.indexOf(range.first);
    const firstColumn = table.columns.findIndex(column => column.id === range.fields[0]);
    // Work accepts one stored rectangle. A gap or reordering in the grid
    // must not add unseen cells or change which row supplies the headers.
    if (firstRow < 0 || !selectedRows.every((row, offset) => row === stored.rowAt(firstRow + offset)) ||
      !range.fields.every((field, offset) => field === table.columns[firstColumn + offset]?.id)) {
      announceClipboard("Select a contiguous range of stored cells in their original order.", true);
      return;
    }
    const start = `${a1ColumnLetter(firstColumn)}${a1RowNumber(a1RowAxis.indices.get(range.first)!, headerRow)}`;
    const end = `${a1ColumnLetter(firstColumn + range.fields.length - 1)}${a1RowNumber(a1RowAxis.indices.get(range.last)!, headerRow)}`;
    setRangeTableDialog({ witness, range, label: start === end ? start : `${start}:${end}`, trigger });
  }

  function cancelRangeTable(): void {
    const trigger = rangeTableDialog!.trigger;
    setRangeTableDialog(null);
    requestAnimationFrame(() => trigger.focus());
  }

  async function createRangeTable(hasHeader: boolean): Promise<void> {
    if (!rangeTableDialog || !view || !onRangeToTable || columnChangesBlocked || rowCommandPendingRef.current || props.appearancePreference.getSnapshot().composing) return;
    const { witness, range } = rangeTableDialog;
    const used = new Set(view.collections.flatMap(collection => [collection.display_name, names.table(collection.id) ?? collection.display_name]).map(name => name.toLowerCase()));
    let number = 1;
    while (used.has(`table ${number}`)) number += 1;
    const intent = { ...completionIntent(), occurrence: witness.occurrence, source: range.collection };
    rowCommandPendingRef.current = true;
    setCommitPending(true);
    setLocalError(null);
    try {
      const result = await onRangeToTable(witness, range, `Table ${number}`, hasHeader);
      if (result.kind === "refused") {
        setRangeTableDialog({ ...rangeTableDialog, error: result.message });
        return;
      }
      setRangeTableDialog(null);
      if (result.kind === "confirmed") setAddSheetFocus(intent);
    } catch (cause) {
      setRangeTableDialog({ ...rangeTableDialog, error: explain(cause, "The table could not be created. Refresh to check the current work.") });
    } finally {
      rowCommandPendingRef.current = false;
      setCommitPending(false);
    }
  }

  function onCellKeyDown(
    event: ReactKeyboardEvent<HTMLTableCellElement>,
    entity: string,
    position: GridPosition,
  ): void {
    if (isComposingEvent(event) || props.appearancePreference.getSnapshot().composing) return;
    visibilityShortcut(event, position);
    if (event.defaultPrevented) return;
    const draft = entity === DRAFT_ROW;
    const unallocated = tableSpaceAddress(position);
    if (tableSpace && !editor && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const row = draft ? displayRows.length : entity.startsWith("table-space-row:")
        ? firstBlankRow + Number(entity.slice("table-space-row:".length)) : rowIndexByEntity.get(entity) ?? -1;
      const column = position.field === adjacentColumn?.id ? columns.length : address(position).column;
      if (!event.shiftKey && (unallocated || (draft && event.key === "ArrowDown") || (adjacentColumn && column === columns.length - 1 && event.key === "ArrowRight")) &&
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        const nextRow = row + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0);
        const nextColumn = column + (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0);
        if (focusTableSpace(nextRow, nextColumn) || unallocated) { event.preventDefault(); return; }
      }
      if (unallocated) startBlankCellEdit(event, seed => beginEdit(entity, position.field, seed));
    }
    if (unallocated) return;
    if (onAutoSum && !draft && !editor && !cellDraftActive && !formulaDraftActive && !event.ctrlKey && clipboardPosition(event.target) && (
      (event.altKey && !event.metaKey && !event.shiftKey && (event.code === "Equal" || event.key === "=")) ||
      (event.metaKey && event.shiftKey && !event.altKey && event.key.toLowerCase() === "t")
    )) {
      event.preventDefault();
      if (!event.repeat) autoSum(position);
      return;
    }
    if (!draft && !editor && wholeRowRange && clipboardPosition(event.target) && !event.altKey) {
      const insert = (event.ctrlKey || (event.metaKey && event.shiftKey))
        && (event.key === "=" || event.key === "+" || (event.shiftKey && event.code === "Equal"));
      const remove = event.ctrlKey && !event.shiftKey && event.key === "-";
      if ((insert && rowInsertAvailable) || (remove && rowDeleteAvailable)) {
        event.preventDefault();
        if (!event.repeat) {
          if (insert) void insertSelectedRows();
          else if (!rowDeleteBlocked) void deleteRow();
        }
        return;
      }
    }
    if (!draft && !editor && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === "1" && clipboardPosition(event.target)) {
      event.preventDefault();
      if (!event.repeat) openFormatCells(position, event.currentTarget);
      return;
    }
    if (onRangeToTable && !draft && !editor && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "t" && clipboardPosition(event.target)) {
      event.preventDefault();
      if (!event.repeat) openRangeTable(position, event.currentTarget);
      return;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Escape"].includes(event.key) || (event.key === "Enter" && (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey))) tabRunStartRef.current = null;
    const styleKey = event.key.toLowerCase();
    if (!draft && !editor && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (styleKey === "b" || styleKey === "i" || (cellStylingUnavailable && styleKey === "u")) && clipboardPosition(event.target)) {
      event.preventDefault();
      if (!event.repeat && styleKey !== "u") formatSelection({ kind: styleKey === "b" ? "toggle_bold" : "toggle_italic" });
      return;
    }
    // Paste Special: its choices at the cell (Ctrl+Alt+V, or Ctrl+⌘V on a Mac), or values straight away (Ctrl+Shift+V, ⌘⇧V).
    if (!draft && !editor && event.key.toLowerCase() === "v") {
      if (event.ctrlKey && (event.altKey || event.metaKey) && !event.shiftKey) {
        event.preventDefault();
        const corner = event.currentTarget.getBoundingClientRect();
        openCellMenu(corner.left, corner.bottom, position, true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey) {
        event.preventDefault();
        void pasteFromClipboard(position, "values");
        return;
      }
    }
    // Excel's keyboard menu key: open at the focused cell's lower-left corner.
    if (!draft && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
      event.preventDefault();
      const corner = event.currentTarget.getBoundingClientRect();
      openCellMenu(corner.left, corner.bottom, position);
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && clipboardPosition(event.target)) {
      event.preventDefault();
      if (!draft && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) clearGrid(position);
      return;
    }
    if (!draft && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "d" && clipboardPosition(event.target)) {
      event.preventDefault();
      if (!event.repeat) fillDown();
      return;
    }
    const quoteVariant: "copy" | "value" | null = event.code === "Quote" ? (event.shiftKey ? "value" : "copy")
      : event.key === "'" ? "copy" : event.key === '"' ? "value" : null;
    if (!draft && (event.ctrlKey || event.metaKey) && !event.altKey && clipboardPosition(event.target) && (quoteVariant || (event.shiftKey && event.code === "KeyL"))) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === "KeyL") {
        if (gridSettings.filters?.length) {
          if (clearGridFilters()) announceClipboard("Filters cleared.", false, true);
        } else openCellFilter(position);
        return;
      }
      const { row, column } = address(position);
      const above = displayRows[row - 1];
      if (row <= 0 || !above || column < 0) {
        announceClipboard("There is no cell above to copy.", true, true);
        return;
      }
      const abovePosition = { entity: rowEntity(above), field: position.field };
      if (quoteVariant === "copy" && formulaCellAt(abovePosition)) {
        fillDown({ top: row - 1, bottom: row, left: column, right: column });
      } else {
        const seed = currentEditorSlot(abovePosition)?.original
          ?? (formulaCellAt(abovePosition) ? fieldClipboardText(fieldForColumn(above, position.field)) : undefined);
        if (seed === undefined) announceClipboard("The cell above has no value to copy.", true, true);
        else beginEdit(entity, position.field, seed);
      }
      return;
    }
    if (event.key === "Escape" && (boundCopiedArea || !draft)) {
      event.preventDefault();
      if (boundCopiedArea) {
        setCopiedArea(null);
        if (copiedArea?.cut) announceClipboard("Cut cancelled.", false, true);
      } else setCellSelection(null);
      return;
    }
    const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
    const arrowKey = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key);
    const selectionIdentity = view && collectionIdentity && displayRows.length > 0 && columns.length > 0 ? { view, identity: collectionIdentity } : null;
    // Excel Ctrl/Cmd+Arrow jumps to the edge of the filled run, or the table edge.
    // A cell is filled when it shows text, "Calculation failed" included.
    if (!draft && mod && arrowKey) {
      const from = event.shiftKey ? selectionCursor(position) : position;
      const target = edgeAddress(address(from), event.key, displayRows.length, columns.length,
        (row, column) => cellDisplay(displayRows[row]!, columns[column]!).text === "");
      const row = displayRows[target.row], column = columns[target.column];
      if (row && column) {
        event.preventDefault();
        if (event.shiftKey) {
          const anchor = boundSelection && rowIndexByEntity.has(boundSelection.anchor.entity) ? boundSelection.anchor : position;
          extendSelection(anchor, { entity: rowEntity(row), field: column.id }, true,
            boundSelection?.wholeRows && (event.key === "ArrowUp" || event.key === "ArrowDown"));
        } else {
          setCellSelection(null);
          setSelectedEntity(rowEntity(row));
          focusCell(rowEntity(row), column.id);
        }
      }
      return;
    }
    // Home/End reach the row ends; with Ctrl/Cmd, the table corners.
    if (!draft && !event.altKey && (event.key === "Home" || event.key === "End")) {
      const from = event.shiftKey ? selectionCursor(position) : position;
      const target = homeEndAddress(address(from), event.key, mod, displayRows.length, columns.length);
      const row = displayRows[target.row], column = columns[target.column];
      if (row && column) {
        event.preventDefault();
        if (event.shiftKey) {
          const anchor = boundSelection && rowIndexByEntity.has(boundSelection.anchor.entity) ? boundSelection.anchor : position;
          extendSelection(anchor, { entity: rowEntity(row), field: column.id });
        } else {
          setCellSelection(null);
          setSelectedEntity(rowEntity(row));
          focusCell(rowEntity(row), column.id);
        }
      }
      return;
    }
    // PageUp/PageDown move by a screenful in the same column, never to the entry row.
    if (!draft && !mod && !event.altKey && (event.key === "PageUp" || event.key === "PageDown")) {
      const from = event.shiftKey ? selectionCursor(position) : position;
      const target = pageAddress(address(from), event.key, gridPageRows(), displayRows.length);
      const row = displayRows[target.row], column = columns[target.column];
      if (row && column) {
        event.preventDefault();
        if (event.shiftKey) {
          const anchor = boundSelection && rowIndexByEntity.has(boundSelection.anchor.entity) ? boundSelection.anchor : position;
          extendSelection(anchor, { entity: rowEntity(row), field: column.id });
        } else {
          setCellSelection(null);
          setSelectedEntity(rowEntity(row));
          focusCell(rowEntity(row), column.id);
        }
      }
      return;
    }
    // Ctrl/Cmd+A selects the whole table without moving focus.
    if (!draft && mod && !event.shiftKey && event.key.toLowerCase() === "a" && selectionIdentity && clipboardPosition(event.target)) {
      event.preventDefault();
      setCellSelection({
        identity: selectionIdentity.identity, revision: selectionIdentity.view.revision,
        anchor: { entity: rowEntity(displayRows[0]!), field: columns[0]!.id },
        end: { entity: rowEntity(displayRows.at(-1)!), field: columns.at(-1)!.id },
      });
      return;
    }
    // Shift+Space selects the focused row; Ctrl/Cmd+Space the focused column.
    if (!draft && event.key === " " && selectionIdentity && clipboardPosition(event.target)) {
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setCellSelection({
          identity: selectionIdentity.identity, revision: selectionIdentity.view.revision,
          anchor: { entity: position.entity, field: columns[0]!.id },
          end: { entity: position.entity, field: columns.at(-1)!.id },
          wholeRows: true,
        });
      } else if (mod && !event.shiftKey) {
        event.preventDefault();
        setCellSelection({
          identity: selectionIdentity.identity, revision: selectionIdentity.view.revision,
          anchor: { entity: rowEntity(displayRows[0]!), field: position.field },
          end: { entity: rowEntity(displayRows.at(-1)!), field: position.field },
          wholeColumns: true,
        });
      }
      return;
    }
    // Ctrl+` shows each formula cell's source instead of its result, and back.
    // Excel uses Control on every platform for this one.
    if (!draft && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && (event.key === "`" || event.code === "Backquote")) {
      event.preventDefault();
      const next = !showFormulas;
      setShowFormulas(next);
      announceClipboard(next ? "Showing formulas. Press Ctrl+` to show results." : "Showing results.", false, true);
      return;
    }
    // Ctrl/Cmd+; seeds today's date in an editable Date cell, as Excel does.
    if (!draft && mod && !event.shiftKey && event.key === ";") {
      event.preventDefault();
      const column = columns.find(candidate => candidate.id === position.field);
      const editable = Boolean(currentEditorSlot(position)) && !storedCellEditorLocked(position);
      if (column?.field_type === "date" && editable && !formulaCellAt(position)) beginEdit(entity, position.field, todayIsoDate());
      else announceClipboard(`${menuShortcut(";", isMacPlatform())} enters today’s date in a Date cell.`, false, true);
      return;
    }
    if (!draft && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
      const next = stepAddress(address(selectionCursor(position)), event.key, displayRows.length, columns.length);
      const row = displayRows[next.row], column = columns[next.column];
      if (row && column) {
        event.preventDefault();
        const anchor = boundSelection && rowIndexByEntity.has(boundSelection.anchor.entity) ? boundSelection.anchor : position;
        extendSelection(anchor, { entity: rowEntity(row), field: column.id }, true,
          boundSelection?.wholeRows && (event.key === "ArrowUp" || event.key === "ArrowDown"));
      }
      return;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Enter", "F2"].includes(event.key)) setCellSelection(null);
    const formulaCell = !draft && formulaCellAt(position);
    const editable = (draft || Boolean(currentEditorSlot(position))) && !storedCellEditorLocked(position);
    // Shift+F2 opens the formula bar for this exact cell instance.
    if (!draft && event.shiftKey && event.key === "F2" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      beginFormulaEdit(position);
      return;
    }
    if (draft && (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey && position.field === columns.at(-1)?.id))) {
      const mayPublish = Boolean(view && witness && onInsertRow) && !rowInsertBlocked();
      const action = draftKeyAction(event.key, event.shiftKey, position.field === columns.at(-1)?.id, draftReadiness(sheetColumns, boundRowDraft?.values ?? {}), mayPublish);
      if (action === "leave") {
        if (mayPublish) showMissingRowHint();
        // Keep the native Tab destination even when publication is blocked.
        return;
      }
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) { event.preventDefault(); return; }
      event.preventDefault();
      if (action === "previous") moveFocus(event, position, -columns.length);
      else if (action === "edit") beginDraftEdit(columns.find(column => column.id === position.field)!);
      else {
        const startField = event.key === "Enter" && tabRunStartRef.current?.entity === DRAFT_ROW ? tabRunStartRef.current.field : undefined;
        tabRunStartRef.current = null;
        void addRow(event.key === "Enter", startField);
      }
      return;
    }
    if (event.key === "Enter" || event.key === "F2") {
      if (formulaCell) {
        event.preventDefault();
        if (event.key === "F2" && showA1 && formulaState.editable) beginFormulaEdit(position);
        else announceClipboard(FORMULA_BAR_GUIDANCE, false, true);
        return;
      }
      if (!editable) return;
      event.preventDefault();
      if (draft) beginDraftEdit(columns.find(column => column.id === position.field)!);
      else beginEdit(entity, position.field);
      return;
    }
    if (event.key === "Tab") {
      tabRunStartRef.current = tabRunAfterMove(tabRunStartRef.current, position, offsetGridPosition(position, event.shiftKey ? -1 : 1));
      moveFocus(event, position, event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      moveFocus(event, position, event.key === "ArrowUp" ? -columns.length : columns.length);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      moveFocus(event, position, event.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (
      (editable || formulaCell) &&
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      if (draft) beginDraftEdit(columns.find(column => column.id === position.field)!, event.key);
      else beginEdit(entity, position.field, event.key);
    }
  }

  function onEditorKeyDown(event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void {
    if (isComposingEvent(event) || props.appearancePreference.getSnapshot().composing) return;
    if (event.key === "Enter" && (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)) tabRunStartRef.current = null;
    // Keep editor input and caret keys from being reinterpreted by the cell grid.
    event.stopPropagation();
    if (event.key === "Escape") {
      tabRunStartRef.current = null;
      event.preventDefault();
      cancelEdit();
      return;
    }
    if ((event.key === "Enter" || event.key === "Tab") && editor) {
      event.preventDefault();
      const position = { entity: editor.entity, field: editor.field };
      const unallocated = tableSpaceAddress(position);
      const mayPublish = Boolean(view && witness && onInsertRow) && !rowInsertBlocked();
      const action = draftKeyAction(event.key, event.shiftKey, editor.field === columns.at(-1)?.id, draftReadiness(sheetColumns, boundRowDraft?.values ?? {}), mayPublish);
      if (editor.entity === DRAFT_ROW) {
        if (action === "leave") {
          if (mayPublish) showMissingRowHint();
          const row = event.currentTarget.closest("tr");
          setEditor(null);
          if (row) focusAfterDraftRow(row);
          return;
        }
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        if (action === "edit") {
          // Empty Enter accepts this editor but cannot author an empty row.
          setEditor(null);
          withAppFocus(() => focusCell(DRAFT_ROW, editor.field));
          return;
        }
        if (action === "publish") {
          setEditor(null);
          const startField = event.key === "Enter" && tabRunStartRef.current?.entity === DRAFT_ROW ? tabRunStartRef.current.field : undefined;
          tabRunStartRef.current = null;
          void addRow(event.key === "Enter", startField);
          return;
        }
      }
      // Ctrl/Cmd+Enter fills the whole selection with this entry; without one it
      // behaves like Enter, keeping focus on the cell.
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && !event.repeat && editor.entity !== DRAFT_ROW) {
        tabRunStartRef.current = null;
        const area = selectionRectangle;
        if (area) void fillSelection(area);
        else {
          const intent = completionIntent();
          void commitEditor().then((accepted) => {
            if (accepted && completionMayUpdateUi(intent)) withAppFocus(() => focusCell(position.entity, position.field));
          });
        }
        return;
      }
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const direction = event.shiftKey ? -1 : 1;
      const step = direction * (event.key === "Enter" ? columns.length : 1);
      const start = tabRunStartRef.current;
      const returnTarget = event.key === "Enter" && !event.shiftKey && start?.entity === position.entity
        ? tabRunEnterTarget(start, position, readGridOrder(), columns.length) : null;
      const nextRun = event.key === "Tab" && !unallocated ? tabRunAfterMove(start, position, offsetGridPosition(position, step)) : null;
      const intent = completionIntent();
      // The adjacent cell cannot receive input until Work confirms allocation.
      const replayingTab = pendingTableTabRef.current?.collecting === false ? pendingTableTabRef.current : null;
      const tableTab = event.key === "Tab" && direction === 1 && unallocated && unallocated.column >= sheetColumns.length - 1
        ? { generation: intent.generation, entries: replayingTab?.entries ?? [], collecting: true }
        : null;
      if (tableTab) pendingTableTabRef.current = tableTab;
      const releaseTableTab = () => {
        if (tableTab && pendingTableTabRef.current === tableTab) pendingTableTabRef.current = null;
      };
      void commitEditor().then((accepted) => {
        if (!accepted || !completionMayUpdateUi(intent)) { releaseTableTab(); return; }
        withAppFocus(() => {
          tabRunStartRef.current = nextRun;
          if (unallocated && !returnTarget) {
            const offset = blankCellCommitOffset(event.key, direction);
            requestAnimationFrame(() => {
              let movedAcross = false;
              if (completionMayUpdateUi(intent)) withAppFocus(() => {
                const writtenPosition = focusWrittenCellRef.current(unallocated, offset);
                tabRunStartRef.current = writtenPosition && start?.entity === writtenPosition.entity ? start : writtenPosition;
                movedAcross = writtenPosition !== null;
              });
              if (tableTab && movedAcross) {
                tableTab.collecting = false;
                const entry = tableTab.entries.shift();
                if (entry) resumeTableTabEntryRef.current(entry);
              }
              releaseTableTab();
            });
          } else if (returnTarget) { setSelectedEntity(returnTarget.entity); focusCell(returnTarget.entity, returnTarget.field); }
          else if (worksheet) {
            const at = address(position);
            const next = event.key === "Enter" ? { row: Math.max(0, at.row + (event.shiftKey ? -1 : 1)), column: at.column }
              : { row: at.row, column: Math.max(0, at.column + (event.shiftKey ? -1 : 1)) };
            requestAnimationFrame(() => {
              if (completionMayUpdateUi(intent)) withAppFocus(() => focusWorksheetCellRef.current(next.row, next.column));
            });
          } else if (!moveFocus(event, position, step)) focusCell(position.entity, position.field);
        });
      });
    }
  }

  function focusAfterDraftRow(row: HTMLTableRowElement): void {
    const candidates = shellRef.current?.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]") ?? [];
    const next = Array.from(candidates).find(node =>
      !row.contains(node) && (row.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      node.tabIndex >= 0 && !node.matches(":disabled") && !node.closest("[inert]") && node.getClientRects().length > 0,
    );
    if (next) withAppFocus(() => next.focus());
  }

  function showMissingRowHint(): TableColumn | undefined {
    const values = boundRowDraft?.values ?? {};
    if (!hasDraftInput(values) || !table) return undefined;
    const missing = firstMissingDraftColumn(sheetColumns, values);
    if (missing) setRowError({ message: missing.hidden ? `Unhide ${missing.display_name} to add this row.` : `Add ${missing.display_name} to add this row.`, fields: [missing.id], missing: true });
    return missing;
  }

  // An unapplied cell value is never published implicitly. Anything else that
  // installs a new revision (or may clear the view) would drop it, so refuse
  // and return to the Table panel, whose editor autofocus retains the draft.
  function refuseWhileCellDraft(action: string, includeFormula = true): boolean {
    // The formula bar is an editor too: its unapplied text is refused by the
    // same rule and its input gets focus back. The bar's own paths pass false.
    if (includeFormula && formulaDraftActive) {
      setLocalError(`Apply or cancel the formula you are editing before ${action}.`);
      setTab("table");
      window.requestAnimationFrame(() => {
        const input = formulaInputRef.current;
        if (!input || input.disabled || input.readOnly) return;
        input.focus();
        input.select();
      });
      return true;
    }
    if (!cellDraftActive) return false;
    setLocalError(`Apply or cancel the value you are editing before ${action}.`);
    setTab("table");
    // Already on Table, the editor does not remount; return focus explicitly.
    window.requestAnimationFrame(() => editorInputRef.current?.focus());
    return true;
  }

  async function applyNotes(): Promise<void> {
    if (!notesField || !notesEditable || !notesDirty || !notesDraftBound || controlsLocked) return;
    if (refuseWhileCellDraft("applying notes")) return;
    const applied = activeNotesDraft;
    const entity = notesField.target.entity;
    const outcome = await runCommit(notesField.target, { kind: "text", value: notesValue });
    const accepted = outcome?.accepted === true;
    // Same retained-draft copy as the cell editor; Work's detail stays in the
    // status message.
    if (!accepted) setLocalError(retainedDraftRefusal(outcome));
    if (accepted && applied) {
      // Same as a cell edit: an applied Notes value keeps its row visible under
      // the filter that was active when it was written.
      keepGridRows([entity]);
      setNotesDrafts((drafts) => dropAppliedNotesDraft(drafts, applied));
      setLocalError(null);
    }
  }

  function onNotesKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if (isComposingEvent(event)) return;
    if (event.key === "Enter" && event.ctrlKey) {
      event.preventDefault();
      void applyNotes();
    }
  }

  async function openSaved(name: string): Promise<void> {
    setSalesEntryOutcome(null);
    setLocalError(null);
    try {
      await onOpenSaved(name);
    } catch (error) {
      setLocalError(explain(error, `Could not open the saved copy “${name}”.`));
    }
  }

  async function selectCollection(next: string): Promise<boolean> {
    if (!witness || next === view?.table.collection.key) return false;
    if (props.appearancePreference.getSnapshot().composing) {
      setLocalError("Finish composing the current input before switching tables.");
      return false;
    }
    if (controlsLocked || currentness !== "current" || rowCommandPendingRef.current) {
      setLocalError(currentness === "unknown"
        ? "The current work is not confirmed. Use Refresh to recheck it before editing."
        : "An operation is in progress; editing is disabled until it finishes.");
      return false;
    }
    if (anyNotesDraft || hasInvalidReportDraft) {
      setLocalError("Apply or cancel the current draft before switching tables.");
      return false;
    }
    if (formulaDraftActive) {
      setLocalError("Apply or cancel the formula you are editing before switching tables.");
      window.requestAnimationFrame(() => {
        const input = formulaInputRef.current;
        if (input && !input.disabled && !input.readOnly) input.focus();
      });
      return false;
    }
    if (cellDraftActive || rowDraftActive) {
      setLocalError(rowDraftActive ? "Add or discard the new row first." : "Apply or cancel the unfinished input before switching tables.");
      if (editor) focusCell(editor.entity, editor.field);
      return false;
    }
    if (editor && editor.value === editor.original) setEditor(null);
    setLocalError(null);
    try {
      await onSelectCollection(witness, next);
      return true;
    } catch (error) {
      setLocalError(explain(error, "Could not switch to that table."));
      return false;
    }
  }

  async function openExample(): Promise<void> {
    setSalesEntryOutcome(null);
    setLocalError(null);
    try {
      await onOpenExample();
    } catch (error) {
      setLocalError(explain(error, "Could not open the example work."));
    }
  }

  async function openJ4Canary(): Promise<void> {
    setSalesEntryOutcome(null);
    setLocalError(null);
    try {
      setSalesEntryOutcome(await onOpenJ4Canary());
    } catch (error) {
      setSalesEntryOutcome(null);
      setLocalError(explain(error, "Could not open the sales example."));
    }
  }

  async function openFiles(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    setSalesEntryOutcome(null);
    setLocalError(null);
    try {
      await onOpenFiles(files);
    } catch (error) {
      setLocalError(explain(error, "The selected folder could not be opened."));
    }
  }

  async function openWorkFile(file: File | null): Promise<void> {
    if (!file) return;
    setLocalError(null);
    try { await onOpenWorkFile(file); }
    catch (error) { setLocalError(workFileOpenRefusal(error)); }
  }

  useEffect(() => {
    if (import.meta.env.MODE !== "acceptance") return;
    // Acceptance exercises resident-work refusals through the same handler
    // as Home's picker, without exposing a second product Open control.
    const attempt = (event: Event) => {
      const detail = (event as CustomEvent<{ file: File; handled: boolean; complete: () => void }>).detail;
      detail.handled = true;
      void openWorkFile(detail.file).finally(detail.complete);
    };
    const attemptSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ name: string; handled: boolean; complete: () => void }>).detail;
      detail.handled = true;
      void openSaved(detail.name).finally(detail.complete);
    };
    window.addEventListener("tachiko-acceptance-open-work-file", attempt);
    window.addEventListener("tachiko-acceptance-open-saved-copy", attemptSaved);
    return () => {
      window.removeEventListener("tachiko-acceptance-open-work-file", attempt);
      window.removeEventListener("tachiko-acceptance-open-saved-copy", attemptSaved);
    };
  });

  function workFileInput(locked: boolean): ReactNode {
    return <label className={`ts-button ts-home-file-action${locked ? " ts-home-file-action--disabled" : ""}`} aria-disabled={locked}>
      <span>Open work file…</span>
      <input data-testid="open-work-file" aria-label="Open work file" type="file" accept=".ro" disabled={locked} onClick={async (event) => {
        if (!hostFiles.pickWorkFile) return;
        event.preventDefault();
        setLocalError(null);
        try {
          const opened = await hostFiles.pickWorkFile();
          if (!opened) return;
          if ("refused" in opened) { setLocalError(opened.refused); return; }
          await openWorkFile(opened.file);
        } catch (error) { setLocalError(workFileOpenRefusal(error)); }
      }} onChange={(event) => { const input = event.currentTarget; void openWorkFile(input.files?.[0] ?? null).finally(() => { input.value = ""; }); }} />
    </label>;
  }

  async function inspectSpreadsheet(file: File | null, csv?: ImportReread): Promise<void> {
    if (!file) return;
    spreadsheetFileRef.current = file;
    setLocalError(null);
    setImportError(null);
    try { await onInspectImport(file, csv); }
    catch (error) { setImportError(importRefusalMessage(error)); }
  }

  async function importCandidate(): Promise<void> {
    const inspection = interop?.importInspection;
    if (!inspection || importPending) return;
    setImportError(null);
    // Keep focus inside the modal before React disables the activated Import
    // button for this non-abortable dispatched operation.
    importPendingFocusRef.current?.focus();
    setImportPending(true);
    const selection: ImportSelection = {
      column_types: importTypes,
      extra_columns: inspection.source.sheets.map(() => []),
    };
    try {
      const accepted = await onImportCandidate(selection);
      if (!accepted) setImportError("The import was not applied. Your source selection is still available.");
    } catch (error) {
      setImportError(importConfirmationMessage(explain(error, "The import was not applied. Your source selection is still available."), interop?.importInspection?.source.ledger));
    } finally {
      setImportPending(false);
    }
  }

  function cancelImport(): void {
    if (importPending) return;
    setImportError(null);
    onCancelImport();
    // Wait for React to remove the dialog; focusing before that commit would
    // lose focus with the unmounted modal control.
    window.setTimeout(() => spreadsheetInputRef.current?.focus(), 0);
  }

  async function prepareDownload(format: "csv" | "xlsx" | "ro", trigger: HTMLElement | null): Promise<void> {
    downloadTriggerRef.current = trigger;
    setLocalError(null);
    if (await onPrepareDownload(format)) {
      setDownloadOmissions(format === "ro" ? [...workFileOmissions] : []);
      setDownloadFormat(format);
    }
  }

  function cancelDownload(): void {
    setDownloadFormat(null);
    window.requestAnimationFrame(() => {
      if (closeOpen) keepEditingButtonRef.current?.focus();
      else if (downloadTriggerRef.current?.isConnected) downloadTriggerRef.current.focus();
      else desktopRefreshRef.current?.focus();
    });
  }

  async function confirmDownload(format: "csv" | "xlsx" | "ro"): Promise<void> {
    downloadPendingFocusRef.current?.focus();
    try {
      if (await onDownload(format) && closeOpen) await closeWork();
    } catch (error) {
      setLocalError(explain(error, "The download was not created."));
    } finally {
      cancelDownload();
    }
  }

  async function refresh(): Promise<void> {
    setSalesEntryOutcome(null);
    if (currentness !== "unknown" && refuseWhileCellDraft("refreshing")) return;
    setLocalError(null);
    try {
      await onRefresh();
    } catch (error) {
      setLocalError(explain(error, "The work could not be refreshed."));
    }
  }

  function invalidateCloseSaveIntent(): void {
    closeSaveIntentRef.current = null;
    setSavedClose(null);
  }

  function openCopyDialog(forClose = false, reason: string | null = null): void {
    if (view?.openedFromWorkFile && workFileSaveUnavailableReason) return;
    if (cellDraftActive) { setLocalError("Finish or clear the unfinished changes before saving a copy."); return; }
    // A copy snapshots the published revision, so it must never silently
    // leave out an unapplied formula.
    if (formulaDraftActive) {
      setLocalError("Apply or cancel the formula you are editing before saving a copy.");
      requestAnimationFrame(() => {
        const input = formulaInputRef.current;
        if (input && !input.disabled && !input.readOnly) input.focus();
      });
      return;
    }
    invalidateCloseSaveIntent();
    if (forClose) closeSaveIntentRef.current = Symbol("close after copy save");
    setCopyError(null);
    setCopyReason(reason);
    setLocalError(null);
    setCopyName(suggestedCopyName(names.title ?? view?.title ?? null, copies.map((copy) => copy.name), savedCopyNamesInSessionRef.current));
    setCopyForClose(forClose);
    setCaptureCopyParentFailure(false);
    setCopyOpen(true);
  }

  function closeCopyDialog(): void {
    if (copyPending) return;
    invalidateCloseSaveIntent();
    setCopyOpen(false);
    setCopyError(null);
    setCopyName("");
    setCaptureCopyParentFailure(false);
    if (copyForClose) {
      setCopyForClose(false);
      requestAnimationFrame(() => closeSaveButtonRef.current?.focus());
    } else {
      saveCopyButtonRef.current?.focus();
    }
  }

  async function saveWork(forClose = false): Promise<void> {
    if (!view || controlsLocked || currentness !== "current" || saveStatus === "saving" || modalInteractionOpen && !forClose) return;
    // The copy dialog refuses an unapplied formula itself; check it before the
    // dialog-opening branch so the message is about the save, not the copy.
    if (formulaDraftActive) {
      setLocalError("Apply or cancel the formula you are editing before saving.");
      return;
    }
    if (cellDraftActive) { setLocalError("Finish or clear the unfinished changes before saving."); return; }
    if (saveCsvAsWorkbook && (!forClose || (hostFiles.confirmsFileSaves && !report))) {
      if (rowDraftActive || anyNotesDraft || hasInvalidReportDraft) {
        setLocalError(rowDraftActive ? "Add or discard the new row first." : "Finish or clear the unfinished changes before saving.");
        return;
      }
      setCloseSaveAttempted(forClose);
      await prepareDownload("xlsx", document.activeElement instanceof HTMLElement ? document.activeElement : null);
      return;
    }
    const saveName = openedXlsxName ?? boundCopyName;
    if (!saveName) { openCopyDialog(forClose, openedXlsxCopyReason); return; }
    if (!onSave || cellDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft) {
      setLocalError(rowDraftActive ? "Add or discard the new row first."
        : "Finish or clear the unfinished changes before saving.");
      return;
    }
    const witness = { occurrence: view.occurrence, revision: view.revision };
    const intent = forClose ? Symbol("close after save") : null;
    if (intent) closeSaveIntentRef.current = intent;
    setCloseSaveAttempted(forClose);
    setLocalError(null);
    try {
      const saved = await onSave();
      if (typeof saved === "object" && "saveNotice" in saved) {
        if (forClose) keepEditing();
        setLocalError(saved.saveNotice);
        return;
      }
      if (saved === "copy" || typeof saved === "object") {
        openCopyDialog(forClose, typeof saved === "object" ? saved.copyReason : null);
        return;
      }
      if (saved && intent && closeSaveIntentRef.current === intent) {
        setSavedClose({ ...witness, intent, name: saveName, phase: "confirm" });
      }
    } catch (error) {
      setLocalError(openedXlsxName && error instanceof Error
        ? error.message
        : explain(error, "The copy could not be saved on this device."));
    }
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!view || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
          !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      void saveWork();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  // A file the OS or File > Open gave the host waits there until the page can act on it.
  useEffect(() => {
    if (!takeOpenedFile || !openedFilePendingRef.current || controlsLocked || modalInteractionOpen || props.startupUnavailable === true || document.body.inert) return;
    openedFilePendingRef.current = false;
    void (async () => {
      let opened: OpenedFile | null;
      try { opened = await takeOpenedFile(); } catch { setLocalError("The file could not be opened."); return; }
      if (!opened) return;
      if ("refused" in opened) { setLocalError(opened.refused); return; }
      if (view) { setLocalError(`Close this work, then open “${opened.file.name}” again.`); return; }
      if (/\.ro$/i.test(opened.file.name)) void openWorkFile(opened.file);
      else void inspectSpreadsheet(opened.file);
    })();
  }, [openedFileSignal, controlsLocked, modalInteractionOpen]);

  // The desktop File and Edit menus: the same commands as the buttons and keys, with the same refusals.
  useEffect(() => {
    const menuCommand = (event: Event) => {
      const command = (event as CustomEvent<string>).detail;
      if (command === "file-opened") {
        openedFilePendingRef.current = true;
        setOpenedFileSignal((signal) => signal + 1);
        return;
      }
      if (document.body.inert) return;
      const active = document.activeElement;
      if (command === "undo" || command === "redo") {
        // A text field keeps its own Undo, which the menu took over from the webview.
        if (active?.closest('input, textarea, [contenteditable="true"]')) { document.execCommand(command); return; }
      }
      if (modalInteractionOpen) return;
      if (command === "new-table" && onNewBlankWorkbook) {
        void requestNewWorkbook();
        return;
      }
      if (command === "new-table") {
        if (view) { setLocalError("Close this work first to start a new table."); return; }
        // controlsLocked already covers unknown currentness.
        if (onNewTable && !controlsLocked && props.startupUnavailable !== true) {
          newTableTriggerRef.current = active instanceof HTMLButtonElement ? active : null;
          setNewTableOpen(true);
        }
        return;
      }
      if (!view) return;
      if (command === "freeze-first-column" && !phoneLayout) {
        updateGridSettings(current => ({ ...current, freezeFirstColumn: !current.freezeFirstColumn }));
      }
      if (command === "save") void saveWork();
      if (command === "save-copy") {
        if (view.openedFromWorkFile && workFileSaveUnavailableReason) setLocalError(workFileSaveUnavailableReason);
        else if (!controlsLocked && saveStatus !== "saving") openCopyDialog();
      }
      if (command === "print") {
        if (tab !== "table") setLocalError("Open the Table tab to print it.");
        else if (printBlocked) setLocalError("Apply or cancel the edit first, so the printout matches what you see.");
        else requestPrint();
      }
      if (command === "undo" || command === "redo") {
        if (formulaDraftActive || rowDraftActive) {
          setLocalError(formulaDraftActive ? "Apply or cancel the formula you are editing before using Undo or Redo." : "Add or discard the new row first.");
          return;
        }
        requestKeyboardHistory(command, active instanceof HTMLElement ? active : null);
      }
    };
    window.addEventListener("tachiko-menu", menuCommand);
    return () => window.removeEventListener("tachiko-menu", menuCommand);
  });

  // Ctrl/Cmd+F opens the view-only find bar on the Table tab; it never changes data.
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!view || tab !== "table" || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
          !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return;
      // An open cell or formula edit, or a dialog, keeps its own keys and focus.
      const target = event.target instanceof Element ? event.target : null;
      if (editor || formulaDraft || target?.closest('[role="dialog"], dialog')) return;
      event.preventDefault();
      if (!find) {
        findOriginRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        findOriginKeyRef.current = focusedKey;
      }
      setFind((current) => current ?? { query: "", active: null });
      requestAnimationFrame(() => { findInputRef.current?.focus(); findInputRef.current?.select(); });
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.altKey || event.shiftKey ||
          !(event.metaKey || event.ctrlKey) || (event.key !== "/" && event.code !== "Slash") || editor || formulaDraft || modalInteractionOpen || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      openShortcutHelp(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  // Ctrl/Cmd+P prints the table while focus is inside the grid, as in Excel.
  // Capture phase: the cell editor stops its keys from bubbling. Inside the
  // grid the shortcut never prints the app page; while an edit is unapplied
  // it does nothing, as Excel ignores Print in edit mode.
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!table || tab !== "table" || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
          !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "p") return;
      const target = event.target instanceof Node ? event.target : null;
      if (!target || !gridScrollRef.current?.contains(target)) return;
      event.preventDefault();
      if (!printBlocked) requestPrint();
    };
    window.addEventListener("keydown", keydown, { capture: true });
    return () => window.removeEventListener("keydown", keydown, { capture: true });
  });

  // The print-only table must be in the document before the system dialog
  // snapshots it, and gone afterwards. window.print() may return before the
  // page is read (the macOS app, Safari), so the table stays until afterprint
  // or the user's next press or key back in the window.
  useEffect(() => {
    if (!printing) return;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      // Only this request's copy: a newer Cmd/Ctrl+P in the same keydown wins.
      setPrinting(current => current === printing ? 0 : current);
    };
    const events = ["afterprint", "pointerdown", "keydown"];
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        window.addEventListener("afterprint", finish, { once: true, capture: true });
        window.print();
        for (const name of events.slice(1)) window.addEventListener(name, finish, { once: true, capture: true });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      for (const name of events) window.removeEventListener(name, finish, { capture: true });
    };
  }, [printing]);

  function cancelDelete(): void {
    if (deletePending) return;
    setDeleteSelection(null); setDeleteError(null);
    requestAnimationFrame(() => {
      const trigger = deleteTriggerRef.current;
      if (trigger?.isConnected) trigger.focus();
      else focusHomeAfterDelete();
    });
  }

  function focusHomeAfterDelete(): void {
    const shell = shellRef.current;
    const target = shell?.querySelector<HTMLElement>('.ts-home-copy-action:not(:disabled)') ??
      shell?.querySelector<HTMLElement>('.ts-home-new-command:not(:disabled)') ??
      shell?.querySelector<HTMLElement>('.ts-home-brand h1');
    target?.focus();
  }

  async function deleteCopy(): Promise<void> {
    if (!deleteSelection || !onDeleteCopy || deletePending || controlsLocked) return;
    deletePendingFocusRef.current?.focus();
    setDeletePending(true); setDeleteError(null);
    try {
      await onDeleteCopy(deleteSelection);
      setDeleteSelection(null);
      requestAnimationFrame(focusHomeAfterDelete);
    } catch (error) { setDeleteError(explain(error, "The copy could not be deleted.")); }
    finally { setDeletePending(false); }
  }

  async function createCopy(): Promise<void> {
    const name = copyName.trim();
    if (name === "" || copyPending || controlsLocked) return;
    if (cellDraftActive) { setCopyError("Finish or clear the unfinished changes before creating a copy."); return; }
    if (rowDraftActive) {
      setCopyError("Add or discard the new row first.");
      return;
    }
    if (formulaDraftActive) {
      setCopyError("Apply or cancel the formula you are editing before creating a copy.");
      return;
    }
    if (hasInvalidReportDraft) {
      setCopyError("Correct the invalid report presentation text before creating a copy.");
      return;
    }
    copyNameInputRef.current?.focus();
    setCopyError(null);
    copyParentMessageAtAttemptRef.current = message;
    setCaptureCopyParentFailure(true);
    setCopyPending(true);
    setLocalError(null);
    const intent = copyForClose ? closeSaveIntentRef.current : null;
    const closingView = intent && view ? { occurrence: view.occurrence, revision: view.revision, intent } : null;
    try {
      const outcome = await onCreateCopy(name);
      if (outcome.saved) {
        savedCopyNamesInSessionRef.current.add(name);
        setCaptureCopyParentFailure(false);
        setCopyParentFailureMessage(null);
        setCopyOpen(false);
        setCopyError(null);
        setCopyName("");
        if (closingView && closeSaveIntentRef.current === closingView.intent) setSavedClose({ ...closingView, name, phase: "clear-draft" });
        else saveCopyButtonRef.current?.focus();
      } else {
        // The parent owns the truthful reason: a Work refusal names Work's
        // code and message, and only a real duplicate name gets the hint.
        setCopyError(outcome.reason);
      }
    } catch (error) {
      // A rejection is not evidence of a duplicate name; classify it like any
      // other copy failure instead of repeating the name hint.
      setCopyError(copyFailureReason(name, error));
    } finally {
      setCopyPending(false);
    }
  }

  async function requestClose(): Promise<void> {
    if (busy || commitPending) return;
    invalidateCloseSaveIntent();
    setSalesEntryOutcome(null);
    if (dirty || draftActive || hasInvalidReportDraft || currentness === "unknown") {
      setCloseSaveAttempted(false);
      setCloseOpen(true);
      return;
    }
    await closeWork();
  }

  async function requestNewWorkbook(): Promise<void> {
    if (!onNewBlankWorkbook || controlsLocked || modalInteractionOpen || props.startupUnavailable) return;
    if (view) {
      newWorkbookAfterClose.current = true;
      await requestClose();
    } else {
      try { await onNewBlankWorkbook(); }
      catch (error) { setLocalError(explain(error, "The workbook could not be created.")); }
    }
  }

  useEffect(() => {
    if (!view && !controlsLocked && newWorkbookAfterClose.current) {
      newWorkbookAfterClose.current = false;
      void requestNewWorkbook();
    }
  }, [view, controlsLocked]);

  useEffect(() => {
    const keydown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "n" && !event.isComposing && onNewBlankWorkbook) {
        event.preventDefault();
        void requestNewWorkbook();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  async function closeWork(): Promise<void> {
    if (saveStatus === "saving") return;
    invalidateCloseSaveIntent();
    setSalesEntryOutcome(null);
    setCloseOpen(false);
    setLocalError(null);
    try {
      await onClose();
    } catch (error) {
      setLocalError(explain(error, "The work could not be closed."));
    }
  }

  function keepEditing(): void {
    newWorkbookAfterClose.current = false;
    invalidateCloseSaveIntent();
    setCloseSaveAttempted(false);
    setCloseOpen(false);
    requestAnimationFrame(() => {
      if (!view) {
        const recoveryTrigger = recoveryCloseTriggerRef.current;
        if (recoveryTrigger?.isConnected) {
          recoveryTrigger.focus();
          return;
        }
      }
      const prior = lastCellRef.current;
      if (prior?.isConnected && prior.closest('table[aria-label="Table"]')) {
        prior.focus();
        return;
      }
      const first = gridPositionAt(0);
      if (first) {
        const cell = cellRefs.current.get(cellKey(first.entity, first.field));
        if (cell?.isConnected) {
          cell.focus();
          return;
        }
      }
      document.getElementById(tabId(tab))?.focus();
    });
  }

  function currentEditorSlot(state: GridPosition, overwriteFormula = false): CellEditSlot | null {
    if (!table) return null;
    const unallocated = tableSpaceAddress(state);
    if (unallocated) {
      const column = sheetColumns[unallocated.column] ?? adjacentColumn!;
      return { target: state, kind: column.field_type as EditableKind, original: "", blank: true, formula: false, required: column.required };
    }
    const row = displayRows[rowIndexByEntity.get(state.entity) ?? -1];
    const column = columns.find(candidate => candidate.id === state.field);
    if (!row || !column) return null;
    if (worksheet && (row.id.startsWith("worksheet-row:") || column.id.startsWith("worksheet-column:"))) {
      return { target: { entity: state.entity, field: state.field }, kind: column.field_type as EditableKind,
        original: "", blank: true, formula: false, required: column.required };
    }
    if (overwriteFormula && (column.field_type === "text" || column.field_type === "date")) {
      const field = fieldForColumn(row, column.id);
      if (field?.formula) return { target: field.target, kind: column.field_type, original: `=${field.formula.source}`,
        blank: false, formula: true, required: column.required };
    }
    return cellEditSlot(row, column);
  }

  useEffect(() => {
    if ((view && rowDraft && (rowDraft.occurrence !== view.occurrence || rowDraft.collection !== view.table.collection.id)) || (!view && currentness === "current")) {
      setRowDraft(null);
      setRowError(null);
    }
  }, [view?.occurrence, view?.table.collection.id, currentness, rowDraft]);

  function discardRowDraft(): void {
    if (controlsLocked || cellDraftActive || formulaDraftActive || rowCommandPendingRef.current) return;
    setClipboardMessage(null);
    if (editor?.entity === DRAFT_ROW) setEditor(null);
    setRowDraft(null);
    setRowError(null);
    setLocalError(null);
    if (columns[0]) focusDraftAfterRender(columns[0].id, completionIntent());
  }

  function focusDraftAfterRender(field: string, intent: ReturnType<typeof completionIntent>): void {
    requestAnimationFrame(() => {
      if (completionMayUpdateUi(intent)) withAppFocus(() => focusCell(DRAFT_ROW, field));
    });
  }

  useLayoutEffect(() => {
    if (!rowInsertFocus) return;
    const request = rowInsertFocus;
    if (!completionMayUpdateUi(request.intent) || table?.collection.id !== request.collection) {
      setRowInsertFocus(null);
      return;
    }
    // Wait for the confirmed projection and unlocked cells, rather than using
    // the pre-insert render's draft/row inventory in an animation callback.
    if (!view || view.revision === request.revision || commitPending || props.busy || currentness !== "current") return;
    setRowInsertFocus(null);
    const target = rowInsertFocusTarget(table, hasDraftRow, request.previousEntities, request.field, request.draftFocusField);
    requestAnimationFrame(() => {
      if (target && completionMayUpdateUi(request.intent)) withAppFocus(() => focusCell(target.entity, target.field));
    });
  }, [rowInsertFocus, view, table, hasDraftRow, commitPending, props.busy, currentness]);

  // Tab and publication must agree about whether a request can be dispatched.
  function rowInsertBlocked(): boolean {
    return controlsLocked || rowCommandPendingRef.current || currentness !== "current" || cellDraftActive || formulaDraftActive || rowDraft?.needsReview === true || props.appearancePreference.getSnapshot().composing;
  }

  async function addRow(redirectMissing = false, draftFocusField?: string): Promise<void> {
    if (!view || !witness || !onInsertRow || rowInsertBlocked()) return;
    const draft = rowDraft?.occurrence === view.occurrence && rowDraft.collection === table?.collection.id
      ? rowDraft : { occurrence: view.occurrence, collection: view.table.collection.id, values: {} };
    if (!hasDraftInput(draft.values)) return;
    const missing = showMissingRowHint();
    if (missing) {
      setEditor(null);
      if (redirectMissing) focusDraftAfterRender(missing.id, completionIntent());
      return;
    }
    const initializers = draftInitializers(sheetColumns, draft.values);
    if (!initializers) return;
    if (editor?.entity === DRAFT_ROW || (editor && editor.value === editor.original)) setEditor(null);
    rowCommandPendingRef.current = true;
    const intent = completionIntent();
    const submittedField = editor?.entity === DRAFT_ROW ? editor.field
      : focusedKey?.startsWith(`${DRAFT_ROW}\u0000`) ? focusedKey.split("\u0000")[1] : undefined;
    setCommitPending(true);
    setRowError(null);
    setLocalError(null);
    try {
      const result = await onInsertRow(witness, view.table.collection.key, initializers);
      if (result.kind === "confirmed") {
        // Inputs are locked during dispatch. Clear only this submitted draft.
        setRowDraft((current) => current === rowDraft ? null : current);
        setRowInsertFocus({ intent, collection: view.table.collection.id, revision: view.revision,
          previousEntities: rowSource(view.table).allRowsForNow().map(rowEntity), field: submittedField ?? columns[0]?.id ?? "", draftFocusField });
        // The new row is already in the installed projection. Keep it visible
        // under the active filter, in this table's own settings. A publication
        // that named no row keeps nothing.
        keepGridRows(result.addedEntities ?? []);
      } else if (result.kind === "refused") {
        const refusal = result.refusalCode === "capacity_exceeded"
          ? { message: result.message }
          : draftRefusal(columns, draft.values, result.fieldType, result.message, column => column.display_name);
        setRowError(refusal);
        if (refusal.fields?.[0]) focusDraftAfterRender(refusal.fields[0], intent);
      } else {
        setRowDraft({ ...draft, needsReview: true });
        setRowError({ message: "The row request needs review. Refresh to check its outcome; it has not been retried." });
      }
    } catch {
      setRowDraft({ ...draft, needsReview: true });
      setRowError({ message: "The row request could not be confirmed. Refresh to check its outcome before adding another row." });
    } finally {
      rowCommandPendingRef.current = false;
      setCommitPending(false);
    }
  }

  async function deleteRow(): Promise<void> {
    if (!view || !witness || !selectedEntity || !onRemoveRows || rowDeleteBlocked || rowCommandPendingRef.current) return;
    const entities = selectionRectangle && selectionRectangle.bottom > selectionRectangle.top
      ? displayRows.slice(selectionRectangle.top, selectionRectangle.bottom + 1)
        .filter(row => !row.id.startsWith("worksheet-row:")).map(rowEntity)
      : [selectedEntity];
    if (editor && editor.value === editor.original) setEditor(null);
    rowCommandPendingRef.current = true;
    const intent = completionIntent();
    setCommitPending(true);
    setRowError(null);
    try {
      const result = await onRemoveRows(witness, view.table.collection.key, entities);
      if (result.kind === "refused") setRowError({ message: result.message });
      if (result.kind === "confirmed" && completionMayUpdateUi(intent)) {
        requestAnimationFrame(() => {
          if (!completionMayUpdateUi(intent)) return;
          withAppFocus(() => {
            const target = gridScrollRef.current?.querySelector<HTMLElement>("td[tabindex='0']")
              ?? shellRef.current?.querySelector<HTMLElement>(".ts-entry-row [data-entry-field]");
            target?.focus();
          });
        });
      }
    } catch (error) { setRowError({ message: explain(error, "The row request could not be confirmed. Refresh before trying again.") }); }
    finally { rowCommandPendingRef.current = false; setCommitPending(false); }
  }
  async function insertSelectedRows(): Promise<void> {
    if (!view || !witness || !onInsertRow || !wholeRowRange || !rowInsertAnchor || columnChangesBlocked || rowInsertBlocked()) return;
    const count = wholeRowRange.bottom - wholeRowRange.top + 1;
    if (!nativeInsertionFits(storedRowCount, count)) { setRowError({ message: NATIVE_INSERTION_LIMIT_MESSAGE, aboveGrid: true }); return; }
    rowCommandPendingRef.current = true; setCommitPending(true); setRowError(null);
    try {
      const result = await onInsertRow(witness, view.table.collection.key, [], rowInsertAnchor, count);
      if (result.kind === "confirmed") keepGridRows(result.addedEntities ?? []);
      else if (result.kind === "refused") setRowError({ message: result.message, aboveGrid: true });
    } catch (error) { setRowError({ message: explain(error, "The row request could not be confirmed. Refresh before trying again."), aboveGrid: true }); }
    finally { rowCommandPendingRef.current = false; setCommitPending(false); }
  }

  const columnChangesBlocked = controlsLocked || currentness !== "current" || cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft;
  const tableTabChangesBlocked = columnChangesBlocked || commitPending || modalInteractionOpen;
  const canCopyTableTab = !!onDuplicateTable && supportsDuplicateTable;
  const hasTableMenu = !!(onRenameTable || onDeleteTable || onMoveTable || canCopyTableTab);
  const tableMenuIndex = view?.collections.findIndex(collection => collection.key === tableMenu?.key) ?? -1;
  async function runStripCommand(command: () => Promise<RowCommandOutcome>, name: string, alignment = false) {
    if (stripPendingRef.current || columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
    stripPendingRef.current = true; setStripPending(true);
    try {
      const result = columnFormatSettlement(await command());
      if (result.error) setColumnAnnouncement(result.error);
      else if (result.confirmed) setColumnAnnouncement(`${alignment ? "Alignment" : "Format"} updated for ${name}. Undo restores it.`);
    } catch { setColumnAnnouncement("The format could not be sent. Try again."); }
    finally { stripPendingRef.current = false; setStripPending(false); }
  }

  function resizeChangesBlocked(): boolean {
    // The promise can settle before React renders the cleared busy state.
    const ownSave = (widthPublishing || widthPublishingRef.current) && !commitPending && currentness !== "unknown";
    return (controlsLocked && !ownSave) || (currentness !== "current" && !ownSave) || cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft || props.appearancePreference.getSnapshot().composing;
  }
  useEffect(() => {
    setDeferredWidths([]);
    setPendingColumnWidths({});
    cancelColumnResize();
    const keyboard = keyboardResizeRef.current;
    if (keyboard?.timer) clearTimeout(keyboard.timer);
    keyboardResizeRef.current = null;
  }, [collectionIdentity]);
  useEffect(() => {
    if (widthPublishing || widthPublishingRef.current || columnChangesBlocked || !witness || !table || !onSetColumnWidth) return;
    // Confirmed previews stay until the projection catches up. Never clear a
    // newer keyboard/drag preview when an older publication arrives.
    setPendingColumnWidths(current => {
      const next = { ...current };
      for (const column of columns) {
        if (column.width != null && next[column.id] === clampColumnWidth(columnWidthToPx(column.width)) &&
            keyboardResizeRef.current?.field !== column.id && columnResizeRef.current?.field !== column.id &&
            !deferredWidths.some(item => item.field === column.id)) delete next[column.id];
      }
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
    const next = deferredWidths[0];
    if (!next) return;
    setDeferredWidths(current => current.filter(item => item !== next));
    const stored = columns.find(column => column.id === next.field)?.width;
    if (next.occurrence !== witness.occurrence || next.collection !== table.collection.key ||
        (stored != null && next.width === clampColumnWidth(columnWidthToPx(stored)))) {
      setPendingColumnWidths(current => {
        if (current[next.field] !== next.width || keyboardResizeRef.current?.field === next.field || columnResizeRef.current?.field === next.field) return current;
        const widths = { ...current }; delete widths[next.field]; return widths;
      });
      return;
    }
    const identity = collectionIdentity;
    widthPublishingRef.current = true;
    setWidthPublishing(true);
    setColumnAnnouncement(null);
    const failed = (message: string) => {
      if (widthIdentityRef.current !== identity) return;
      setColumnAnnouncement(message);
      setPendingColumnWidths(current => {
        if (current[next.field] !== next.width || keyboardResizeRef.current?.field === next.field || columnResizeRef.current?.field === next.field) return current;
        const widths = { ...current }; delete widths[next.field]; return widths;
      });
    };
    void onSetColumnWidth(witness, next.collection, next.field, columnWidthToUnits(next.width)).then(result => {
      if (result.kind !== "confirmed") failed(result.kind === "refused" ? result.message : "Column width could not be changed.");
      else setWidthSelectionRebind({ identity, revision: witness.revision });
    }).catch(() => failed("Column width could not be changed.")).finally(() => {
      widthPublishingRef.current = false;
      setWidthPublishing(false);
    });
  }, [deferredWidths, widthPublishing, columnChangesBlocked, witness, table, columns, collectionIdentity, onSetColumnWidth]);
  // The toolbar button and the cell menu offer deleting rows, and disable it, under one condition.
  const rowInsertAvailable = Boolean(table?.native_table_profile && onInsertRow);
  const topSelectedRow = wholeRowRange ? displayRows[wholeRowRange.top] : undefined;
  const topSelectedEntity = topSelectedRow && rowEntity(topSelectedRow);
  const rowInsertAnchor = topSelectedEntity && storedRowAxis.indices.has(topSelectedEntity)
    ? topSelectedEntity
    : undefined;
  const rowDeleteAvailable = Boolean(table?.native_table_profile && onInsertRow && onRemoveRows);
  const rowDeleteBlocked = controlsLocked || currentness !== "current" || !selectedEntity || !rowIndexByEntity.has(selectedEntity)
    || displayRows[selectionRectangle?.top ?? rowIndexByEntity.get(selectedEntity)!]?.id.startsWith("worksheet-row:") === true
    || cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft;
  const columnChangeReason = "Finish the current input before changing columns.";
  useEffect(() => { setColumnDialog(null); setRuleDialog(null); setFormatDialog(null); setFormatCellsDialog(null); setColumnAnnouncement(null); }, [collectionIdentity]);
  useEffect(() => {
    if (columnChangesBlocked) {
      const disclosure = shellRef.current?.querySelector<HTMLDetailsElement>(".ts-column-toolbar[open]");
      if (disclosure) closeColumnToolbar(disclosure);
    }
  }, [columnChangesBlocked]);

  function repositionOpenColumnMenu(): void {
    const disclosure = shellRef.current?.querySelector<HTMLDetailsElement>(".ts-column-overflow[open]");
    if (disclosure) positionColumnToolbar(disclosure);
  }

  function positionColumnToolbar(disclosure: HTMLDetailsElement): void {
    const summary = disclosure.querySelector("summary");
    const menu = disclosure.querySelector<HTMLElement>(".ts-command-menu");
    if (!summary || !menu) return;
    const trigger = summary.getBoundingClientRect();
    // A fixed menu escapes both the grid and the surrounding panel scroller.
    // Wrap long names and clamp above/below the trigger to the actual viewport.
    // Place it horizontally first: wrapping, and therefore height, follows the
    // width the menu actually takes at its final position.
    const scale = disclosure.closest("table.ts-grid") ? gridScale : 1;
    if (disclosure.closest("table.ts-grid")) menu.style.maxHeight = `${(window.innerHeight - 32) / scale}px`;
    const width = menu.getBoundingClientRect().width;
    const left = disclosure.classList.contains("ts-column-toolbar") ? trigger.left : trigger.right - width;
    menu.style.left = `${Math.max(16, Math.min(left, window.innerWidth - width - 16)) / scale}px`;
    const height = menu.getBoundingClientRect().height;
    menu.style.top = `${Math.max(16, Math.min(trigger.bottom + 4, window.innerHeight - height - 16)) / scale}px`;
  }

  /**
   * The menu stays mounted after its disclosure closes, so its inline position
   * would still describe the previous column, viewport or content when it is
   * opened again (the toggle event that repositions runs later). Clear it on
   * every close, so each open positions the menu afresh.
   */
  function resetColumnToolbar(disclosure: HTMLDetailsElement): void {
    const menu = disclosure.querySelector<HTMLElement>(".ts-command-menu");
    if (!menu) return;
    menu.style.left = "";
    menu.style.top = "";
    menu.style.maxHeight = "";
  }

  /** Close synchronously: the position must be gone before the close renders. */
  function closeColumnToolbar(disclosure: HTMLDetailsElement): void {
    resetColumnToolbar(disclosure);
    disclosure.open = false;
  }

  // The filter editor mounts inside the menu after it was positioned, which
  // makes the menu taller. Re-clamp the open compact menu for that content.
  useLayoutEffect(() => {
    if (!filterDraft) return;
    repositionOpenColumnMenu();
  }, [filterDraft]);

  function openColumnDialog(kind: "add" | "rename" | "remove", trigger: HTMLElement, field?: string): void {
    if (!view || !table?.native_table_profile || columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
    if (!(kind === "add" ? onAddColumn : kind === "rename" ? renameAvailable : onRemoveColumn)) return;
    const column = columns.find(item => item.id === field);
    if (kind !== "add" && !column) return;
    if (editor) setEditor(null);
    columnTriggerRef.current = trigger;
    setColumnAnnouncement(null);
    const base = { ...witness!, collection: table.collection.key, rowEntities: rowSource(table).allRowsForNow().map(rowEntity) };
    setColumnDialog(kind === "add" ? { ...base, kind } : { ...base, kind, field: column!.id, name: column!.display_name });
  }

  function finishColumnDialog(confirmed = false, restoreFocus = true, focusInside = false): void {
    const state = columnDialog;
    // Tab/selection inside the pending modal does not choose a destination
    // outside it. Return focus when that same-occurrence dialog still owns it;
    // preserve the captured intent guard for any newer external destination.
    const stillOwnsFocus = focusInside && state?.occurrence === liveOccurrenceRef.current;
    const intent = confirmed && !stillOwnsFocus ? columnFocusIntentRef.current ?? completionIntent() : completionIntent();
    setColumnDialog(null);
    if (confirmed && state) {
      setCellSelection(null);
      setColumnAnnouncement(state.kind === "add" ? "Column added." : state.kind === "rename" ? "Column renamed." : "Column removed. Undo restores it.");
    }
    if (restoreFocus) requestAnimationFrame(() => {
      if (!completionMayUpdateUi(intent)) return;
      const trigger = columnTriggerRef.current;
      const fallback = shellRef.current?.querySelector<HTMLElement>(".ts-column-toolbar > summary") ?? gridScrollRef.current?.querySelector<HTMLElement>(".ts-column-overflow > summary, td[tabindex='0']");
      withAppFocus(() => (trigger?.isConnected ? trigger : fallback)?.focus());
    });
    columnFocusIntentRef.current = null;
  }

  async function changeRequiredness(field: string, trigger: HTMLElement) {
    if (!view || !table || !witness || !onSetColumnRequiredness ||
        !canChangeRequiredness(table, field) || columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
    const column = columns.find(item => item.id === field)!;
    const required = !column.required;
    const displayName = column.display_name;
    const count = currentness === "current" ? completeBlankCount(table, field, witness.revision) : null;
    const intent = completionIntent();
    setColumnAnnouncement(null);
    const result = await onSetColumnRequiredness(witness, table.collection.key, field, required);
    if (intent.occurrence !== liveOccurrenceRef.current) return;
    if (result.kind === "confirmed") setColumnAnnouncement(required ? `${displayName} now requires a value. Undo restores it.` : `${displayName} now allows blanks. Undo restores it.`);
    else if (result.kind === "refused") setColumnAnnouncement(required ? requirednessRefusal(result.message, result.refusalCode, result.refusalCode === "required_values_missing" ? result.blankCount ?? null : count, displayName) : result.message);
    requestAnimationFrame(() => { if (completionMayUpdateUi(intent) && trigger.isConnected) withAppFocus(() => trigger.focus()); });
  }

  async function moveColumn(field: string, offset: -1 | 1, trigger: HTMLElement) {
    if (!view || !table || !witness || !onMoveColumn || columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
    const from = columnAxis.indices.get(field) ?? -1;
    const to = from + offset;
    if (from < 0 || to < 0 || to >= sheetColumns.length) return;
    const displayName = sheetColumns[from]!.display_name;
    const intent = completionIntent();
    setColumnAnnouncement(null);
    const result = await onMoveColumn(witness, table.collection.key, field, to);
    if (intent.occurrence !== liveOccurrenceRef.current) return;
    if (result.kind === "confirmed") setColumnAnnouncement(`${displayName} moved ${offset < 0 ? "left" : "right"}. Undo restores it.`);
    else if (result.kind === "refused") setColumnAnnouncement(result.message);
    requestAnimationFrame(() => { if (completionMayUpdateUi(intent) && trigger.isConnected) withAppFocus(() => trigger.focus()); });
  }

  async function submitColumn(draft: ColumnDraft) {
    const state = columnDialog;
    if (!state || columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return { kind: "refused" as const, message: columnChangeReason };
    columnFocusIntentRef.current = completionIntent();
    return submitColumnIntent(state, draft, { table, metadata: interop?.metadata ?? null, onRenameColumn, onRemoveColumn, onAddColumn });
  }

  function renderHome(): ReactNode {
    const recoveryLocked = currentness === "unknown";
    const startupLocked = props.startupUnavailable === true;
    const fileActionsLocked = controlsLocked || recoveryLocked || startupLocked;
    const hasSavedCopies = copiesStatus === "ready" && copies.length > 0;
    const orderedCopies = [...copies].sort((left, right) => {
      const bySavedAt = Date.parse(right.savedAt) - Date.parse(left.savedAt);
      return Number.isNaN(bySavedAt) || bySavedAt === 0
        ? left.name.localeCompare(right.name)
        : bySavedAt;
    });
    const savedCopies = (
      <section className="ts-home-panel ts-home-saved" aria-label="Saved copies">
        <div className="ts-home-panel-heading">
          <h2 className="ts-home-panel-title">Saved copies</h2>
          <p className="ts-home-panel-subtitle">{hostCopy.savedCopiesLocation}</p>
        </div>
        {copiesStatus === "checking" ? <p className="ts-home-copy-state" role="status">Checking saved copies…</p> : null}
        {copiesStatus === "unavailable" ? (
          <div className="ts-home-copy-unavailable">
            <div className="ts-home-copy-state ts-home-copy-state--unavailable" role="status">
              <span className="ts-home-copy-unavailable-icon" aria-hidden="true">!</span>
              <div>
                <strong>Saved copies couldn’t be read.</strong>
                <span>{hostCopy.savedCopiesRetry}</span>
              </div>
            </div>
            <button type="button" className="ts-button" onClick={() => void onRetryCopies()} disabled={busy || startupLocked || recoveryLocked}>Try again</button>
          </div>
        ) : null}
        {copiesStatus === "ready" && copies.length === 0 ? (
          <div className="ts-home-copy-empty">
            <strong>No saved copies yet</strong>
            <span>When you save a copy of your work, it appears here.</span>
          </div>
        ) : null}
        {savedCopiesAreVisible(copiesStatus, copies.length) ? (
          <ul className="ts-home-copy-list">
            {orderedCopies.map((copy, index) => {
              const whitespaceDescription = describeSavedCopyNameWhitespace(copy.name);
              const whitespaceDescriptionId = `${copyNameDescriptionBaseId}-${index}`;
              const describedBy = [
                ...(busy ? [lockNoteId] : []),
                ...(whitespaceDescription ? [whitespaceDescriptionId] : []),
              ].join(" ") || undefined;
              return (
                <li key={copy.name} className="ts-home-copy-row" onKeyDown={(event) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  const actions = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
                  const target = event.key === "ArrowRight" ? actions[actions.length - 1] : actions[0];
                  if (target && !target.disabled) { event.preventDefault(); target.focus(); }
                }}>
                  <button
                    type="button"
                    className="ts-home-copy-action"
                    onClick={() => void openSaved(copy.name)}
                    disabled={controlsLocked || recoveryLocked || startupLocked}
                    aria-label={`Open saved ${copy.name}`}
                    aria-describedby={describedBy}
                  >
                    <span className="ts-home-copy-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><rect x="3" y="3.5" width="14" height="13" rx="1.5" /><path d="M3.5 8h13M8 8v8" /></svg></span>
                    <span className="ts-home-copy-text">
                      <span className="ts-home-copy-name">{copy.name}</span>
                      <span className="ts-home-copy-time">Saved {formatHomeSavedAt(copy.savedAt)}</span>
                    </span>
                    <svg className="ts-home-copy-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 4.5 5.5 5.5-5.5 5.5" /></svg>
                  </button>
                  {onDeleteCopy ? <button type="button" className="ts-button ts-button--ghost ts-home-copy-delete" tabIndex={-1}
                    aria-label={`Delete saved ${copy.name}`} disabled={controlsLocked || recoveryLocked || startupLocked}
                    onClick={event => { deleteTriggerRef.current = event.currentTarget; setDeleteSelection(copy); setDeleteError(null); }}>Delete</button> : null}
                  {whitespaceDescription ? <span className="ts-visually-hidden" id={whitespaceDescriptionId}>{whitespaceDescription}</span> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    );
    const example = (
      <section className={`ts-home-panel ts-home-example${salesEntryOutcome?.kind === "refused" ? " ts-home-example--refused" : ""}`} aria-label="Sales and catalog example">
        <span className="ts-home-eyebrow">Example</span>
        <h2 className="ts-home-example-title">Sales and catalog</h2>
        <p className="ts-home-example-copy">A price list and a few orders add up to sales by product. Change a price and watch the sales chart update.</p>
        <p className="ts-home-example-flow" aria-label="Catalog prices times Sales quantities gives Sales by product">
          <svg className="ts-home-flow-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M2.5 6.5h11M6.5 6.5v6"/></svg>
          <span className="ts-home-flow-table">catalog</span><span className="ts-home-flow-field">prices</span>
          <span className="ts-home-flow-times" aria-hidden="true">×</span>
          <svg className="ts-home-flow-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M2.5 6.5h11M6.5 6.5v6"/></svg>
          <span className="ts-home-flow-table">sales</span><span className="ts-home-flow-field">quantities</span>
          <span className="ts-home-flow-arrow" aria-hidden="true">→</span>
          <svg className="ts-home-flow-icon ts-home-flow-icon--chart" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 13.5h12M4 11V7M8 11V3M12 11V5"/></svg>
          <span className="ts-home-flow-result">Sales by product</span>
        </p>
        {salesEntryOutcome?.kind === "refused" ? (
          <div className="ts-home-example-error" role="alert">
            <strong>Couldn’t open the sales example.</strong>
            <span>Nothing was changed. You can try again.</span>
          </div>
        ) : null}
        <div className="ts-home-example-action">
          <button type="button" className="ts-button ts-button--primary" onClick={() => void openJ4Canary()} disabled={fileActionsLocked} aria-describedby={busy ? lockNoteId : undefined}>
            {busy ? "Opening…" : salesEntryOutcome?.kind === "refused" ? "Try again" : "Open sales example"}
          </button>
          {!fileActionsLocked ? <span className="ts-home-example-persistence">Opens as new work. Nothing is saved until you choose Save a copy.</span> : null}
        </div>
        {busy ? <span className="ts-visually-hidden" id={lockNoteId} role="note">An operation is in progress; controls are disabled until it finishes.</span> : null}
      </section>
    );
    const otherWays = (
      <section className="ts-home-other" aria-label="Other ways to start">
        <h2 className="ts-home-other-title">Other ways to start</h2>
        <div className="ts-home-other-list">
          {onNewTable && !recoveryLocked && !startupLocked ? <div className="ts-home-other-row">
            <span className="ts-home-other-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M3 3h14v14H3zM3 7h14M7 3v14M12 3v14" /></svg></span>
            <span className="ts-home-other-copy"><strong>New table</strong><span>Start an empty table with your own columns.</span></span>
            <button type="button" className="ts-button" disabled={fileActionsLocked} onClick={(event) => { newTableTriggerRef.current = event.currentTarget; setNewTableOpen(true); }}>New table…</button>
          </div> : null}
          <div className="ts-home-other-row">
            <span className="ts-home-other-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M5 2.5h7l3 3v12H5z" /><path d="M12 2.5v3h3M7.5 10h5M7.5 13h5" /></svg></span>
            <span className="ts-home-other-copy"><strong>Open a Tachiko work file</strong><span>Open tables, values, formulas and summaries from a .ro file. The file stays unchanged.</span></span>
            {workFileInput(fileActionsLocked)}
          </div>
          <div className="ts-home-other-row">
            <span className="ts-home-other-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M5 2.5h7l3 3v12H5z" /><path d="M12 2.5v3h3M7.5 10h5M7.5 13h5" /></svg></span>
            <span className="ts-home-other-copy"><strong>Import a CSV or Excel file</strong><span>You check the columns and their types before anything is added. Up to 32 sheets of 32 columns and 128 rows each (1,024 rows in all). One plain sheet without formulas can hold up to 8,406 rows and 25,218 cells. {HOME_IMPORT_LIMITS_DESCRIPTION}</span></span>
            <label className={`ts-button ts-home-file-action${fileActionsLocked ? " ts-home-file-action--disabled" : ""}`} aria-disabled={fileActionsLocked}>
              <span>Choose file…</span>
              <input ref={spreadsheetInputRef} id={spreadsheetInputId} type="file" accept=".csv,.xlsx,.tsv,.txt,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={fileActionsLocked} onClick={async (event) => {
                const pick = hostFiles.pickSpreadsheet;
                if (!pick) return;
                event.preventDefault();
                setImportError(null);
                try {
                  const opened = await pick();
                  if (!opened) return;
                  if ("refused" in opened) { setImportError(opened.refused); return; }
                  await inspectSpreadsheet(opened.file);
                } catch (error) { setImportError(importRefusalMessage(error)); }
              }} onChange={(event) => { const input = event.currentTarget; void inspectSpreadsheet(input.files?.[0] ?? null).finally(() => { input.value = ""; }); }} />
            </label>
          </div>
          {importError && !interop?.importInspection ? <p className="ts-dialog-error" role="alert">{importError}</p> : null}
          <div className="ts-home-other-row">
            <span className="ts-home-other-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M2.5 5.5h6l1.5 2h7.5v9h-15z" /><path d="M2.5 7.5h15" /></svg></span>
            <span className="ts-home-other-copy"><strong>Open a project folder</strong><span>Open a Tachiko project folder from this computer. Its files stay unchanged.</span></span>
            <label className={`ts-button ts-home-file-action${fileActionsLocked ? " ts-home-file-action--disabled" : ""}`} aria-disabled={fileActionsLocked}>
              <span>Choose folder…</span>
              <input id={fileInputId} data-testid="open-project" type="file" multiple disabled={fileActionsLocked} aria-describedby={busy ? lockNoteId : undefined} onChange={(event) => { const input = event.currentTarget; void openFiles(input.files).finally(() => { input.value = ""; }); }} {...directoryInputAttributes} />
            </label>
          </div>
          <div className="ts-home-other-row">
            <span className="ts-home-other-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M6.5 4.5h10M6.5 10h10M6.5 15.5h10" /><circle cx="3" cy="4.5" r=".75" /><circle cx="3" cy="10" r=".75" /><circle cx="3" cy="15.5" r=".75" /></svg></span>
            <span className="ts-home-other-copy"><strong>Release plan example</strong><span>A small team plan with a calculated priority column.</span></span>
            <button type="button" className="ts-button" onClick={() => void openExample()} disabled={fileActionsLocked} aria-label="Open release plan example">Open</button>
          </div>
        </div>
        {onOpenTemplate && !recoveryLocked && !startupLocked && import.meta.env.MODE !== "desktop"
          ? <TemplatePicker disabled={fileActionsLocked} onOpenTemplate={onOpenTemplate} />
          : null}
      </section>
    );
    const mobileReturning = hasSavedCopies && compactHomeLayout;
    return (
      <main className={`ts-home${hasSavedCopies ? " ts-home--has-copies" : ""}${recoveryLocked ? " ts-home--recovery" : ""}${startupLocked ? " ts-home--startup-unavailable" : ""}`}>
        <header className="ts-home-head">
          <div className="ts-home-brand"><img src="/tachiko-sheet-mark.svg" alt="" aria-hidden="true" /><h1 className="ts-brand" tabIndex={-1}>Tachiko Sheet</h1></div>
            {onNewTable && !recoveryLocked && !startupLocked ? <button type="button" className="ts-button ts-home-new-command" aria-label="New table" disabled={fileActionsLocked} onClick={(event) => { newTableTriggerRef.current = event.currentTarget; setNewTableOpen(true); }}><span className="ts-home-new-label">New table</span><span className="ts-home-new-symbol" aria-hidden="true">+</span></button> : null}
          {renderAppearanceSelector("home")}
        </header>
        <div className="ts-home-content">
          {startupLocked ? (
            <section className="ts-home-startup-alert" aria-label="Startup unavailable" role="alert">
              <span className="ts-home-alert-icon" aria-hidden="true">!</span>
              <div className="ts-home-alert-copy"><strong>{hostCopy.startupFailedTitle}</strong><span>Examples, files and saved copies can’t be opened until it starts. {hostCopy.startupFailedRetry}</span></div>
              <button type="button" className="ts-button" onClick={() => window.location.reload()}>Reload page</button>
            </section>
          ) : null}
          {currentness === "unknown" ? (
            <section className="ts-card ts-home-recovery-card" aria-label="Recovery">
              <h2 className="ts-h2">Refresh required</h2>
              <p className="ts-subtle">The open work could not be confirmed. Refresh to read it again.</p>
              <div className="ts-status-strip" aria-label="Recovery status">
                <span className="ts-chip" data-testid="currentness" data-currentness={currentness}>
                  {currentnessLabel(currentness)}
                </span>
                {dirty ? (
                  <span className="ts-chip ts-chip--edited" data-testid="persistence-status">
                    Not saved yet
                  </span>
                ) : null}
                {outcome !== "idle" ? (
                  <span className={`ts-chip ts-chip--${outcome}`} data-testid="operation-outcome">
                    {outcomeLabel(outcome)}
                  </span>
                ) : null}
              </div>
              <div className="ts-home-recovery-actions">
                <button type="button" className="ts-button" ref={recoveryRefreshRef} onClick={() => void refresh()} disabled={busy || commitPending}>
                  Refresh
                </button>
                <button type="button" className="ts-button ts-button--ghost" ref={recoveryCloseTriggerRef} onClick={() => void requestClose()} disabled={busy || commitPending}>
                  Close and abandon recovery
                </button>
              </div>
              <p className="ts-home-recovery-note">Other ways to start are paused until the work is refreshed or closed.</p>
            </section>
          ) : null}
          <section className="ts-home-intro" aria-labelledby="home-purpose-title">
            <h2 className="ts-home-purpose" id="home-purpose-title">Change a value, and the summaries and charts that use it update.</h2>
            <p>Tachiko Sheet connects your tables to the summaries and charts built on them. Start with the sales example, bring in a CSV or Excel file, or open a copy you saved.</p>
          </section>
          <div className="ts-home-grid">
            {mobileReturning ? savedCopies : example}
            {mobileReturning ? example : null}
            {mobileReturning ? null : savedCopies}
            {otherWays}
          </div>
        </div>
      </main>
    );
  }

  function renderToolbar(): ReactNode {
    return (
      <header className="ts-workbook-head" inert={openingRowsLoading}>
        <div className="ts-document-identity">
          <img className="ts-document-mark" src="/tachiko-sheet-mark.svg" alt="" aria-hidden="true" />
          <div className="ts-title-block">
            <span className="ts-wordmark">Tachiko Sheet</span>
            <h1 className="ts-title">{view ? names.title ?? view.title : ""}</h1>
          </div>
        </div>
        {renderAppearanceSelector("workbook")}
        <div className="ts-header-commands">
          {renderWorkbookActions()}
        </div>
      </header>
    );
  }

  function renderWorkbookActions(): ReactNode {
    const closeButton = (className = "ts-button") => (
      <button
        type="button"
        className={className}
        onClick={() => void requestClose()}
        disabled={busy}
        aria-describedby={busy ? lockNoteId : undefined}
      >
        Close project
      </button>
    );
    const helpButton = (className: string) => <button type="button" className={className} title={`Keyboard shortcuts (${menuShortcut("/", isMacPlatform())})`} onClick={event => openShortcutHelp(event.currentTarget)}>Keyboard shortcuts</button>;
    return (
      <div className="ts-actions ts-header-actions" role="group" aria-label="Document commands">
        <button
          type="button"
          className="ts-button ts-history-command"
          onClick={(event) => void requestHistory("undo", event.currentTarget)}
          title={rowDraftActive ? "Add or discard the new row first." : undefined} disabled={controlsLocked || historyInteractionLocked || localHistory.undo.length === 0 || localHistory.occurrence !== view?.occurrence || localHistory.revision !== view?.revision}
          aria-describedby={controlsLocked ? lockNoteId : undefined}
        >
          Undo
        </button>
        <button
          type="button"
          className="ts-button ts-history-command"
          onClick={(event) => void requestHistory("redo", event.currentTarget)}
          title={rowDraftActive ? "Add or discard the new row first." : undefined} disabled={controlsLocked || historyInteractionLocked || localHistory.redo.length === 0 || localHistory.occurrence !== view?.occurrence || localHistory.revision !== view?.revision}
          aria-describedby={controlsLocked ? lockNoteId : undefined}
        >
          Redo
        </button>
        <button
          type="button"
          className="ts-button ts-refresh-command"
          ref={desktopRefreshRef}
          onClick={() => void refresh()}
          disabled={busy || commitPending}
          aria-describedby={controlsLocked ? lockNoteId : undefined}
        >
          Refresh
        </button>
        <div className={`ts-save-status ts-save-status--${saveStatus}`} role="status">
          <span className={`ts-save-indicator ts-chip--${saveStatus}`} data-testid="save-status">
            {saveLabel(saveStatus)}
          </span>
          <span className="ts-save-scope">{openedXlsxName ?? hostCopy.copiesScope}</span>
        </div>
        <button
          type="button"
          className="ts-button ts-button--primary"
          onClick={() => void saveWork()}
          title={saveCsvAsWorkbook ? "Save all sheets as an XLSX workbook." : openedXlsxName ? `Save changes to “${openedXlsxName}”.` : boundCopyName ? SAVE_BOUND_DESCRIPTION : SAVE_UNBOUND_DESCRIPTION}
          disabled={controlsLocked || saveStatus === "saving" || Boolean(view?.openedFromWorkFile && workFileSaveUnavailableReason)}
          aria-describedby={view?.openedFromWorkFile && workFileSaveUnavailableReason ? saveUnavailableId : controlsLocked ? lockNoteId : undefined}
        >
          Save
        </button>
        <button type="button" ref={saveCopyButtonRef} className="ts-button ts-save-copy-secondary" onClick={() => openCopyDialog()}
          title={SAVE_COPY_DESCRIPTION}
          aria-describedby={view?.openedFromWorkFile && workFileSaveUnavailableReason ? saveUnavailableId : controlsLocked ? lockNoteId : undefined}
          disabled={controlsLocked || saveStatus === "saving" || Boolean(view?.openedFromWorkFile && workFileSaveUnavailableReason)}>
          Save a copy
        </button>
        {view?.openedFromWorkFile && workFileSaveUnavailableReason ? <span className="ts-hint" id={saveUnavailableId}>{saveUnavailableReason}</span> : null}
        {helpButton("ts-button ts-button--ghost ts-shortcut-help-desktop")}
        {closeButton("ts-button ts-close-project-desktop")}
        <details className="ts-command-overflow">
          <summary ref={commandOverflowSummaryRef} aria-label="More document commands">…</summary>
          <div className="ts-command-menu">
            <button type="button" className="ts-button ts-button--ghost" onClick={(event) => void requestHistory("undo", event.currentTarget)} title={rowDraftActive ? "Add or discard the new row first." : undefined} disabled={controlsLocked || historyInteractionLocked || localHistory.undo.length === 0}>Undo</button>
            <button type="button" className="ts-button ts-button--ghost" onClick={(event) => void requestHistory("redo", event.currentTarget)} title={rowDraftActive ? "Add or discard the new row first." : undefined} disabled={controlsLocked || historyInteractionLocked || localHistory.redo.length === 0}>Redo</button>
            {helpButton("ts-button ts-button--ghost")}
            {closeButton("ts-button ts-button--ghost")}
          </div>
        </details>
      </div>
    );
  }

  function renderStatusStrip(): ReactNode {
    return (
        <div className="ts-status-strip">
          <span className="ts-status-pair">
            <span className="ts-status-label">Work:</span>
            <span
              className={`ts-chip ${salesInitialNotSaved ? "ts-chip--unchanged" : dirty ? "ts-chip--edited" : "ts-chip--unchanged"}`}
              data-testid="work-state"
              data-work-state={dirty ? "edited" : "unchanged"}
            >
              {salesInitialNotSaved ? "Not saved yet" : workStateLabel(dirty)}
            </span>
          </span>
          <span className="ts-status-pair">
            <span className="ts-status-label">Values:</span>
            <span className={`ts-chip ts-chip--${currentness}`} data-testid="currentness" data-currentness={currentness}>
            {currentnessLabel(currentness, resultsNeedAttention)}
            </span>
          </span>
          {currentness === "pending" && j4Results.length > 0 && !salesTipVisibleForCurrentOccurrence() ? <span className="ts-notice" role="status">Updating… — showing previous results.</span> : null}
          {outcome !== "idle" ? (
            <span className={`ts-chip ts-chip--${outcome}`} data-testid="operation-outcome">
              {outcomeLabel(outcome)}
            </span>
          ) : null}
          {!dragSelecting && statisticsSelection && selectionStatistics?.selection === statisticsSelection
            ? <SelectionStatisticsBar statistics={selectionStatistics.statistics}
                format={statisticsSelection.area.left === statisticsSelection.area.right ? columns[statisticsSelection.area.left]?.number_format : undefined} />
            : null}
          <span className="ts-workbook-row-count">
            {table ? props.capacity && props.capacity.maximum > 0 && props.capacity.rows >= props.capacity.maximum * 0.8
              ? <><span className="ts-capacity-warn">{props.capacity.rows} of {props.capacity.maximum} rows</span> · {columns.length} columns</>
              : `${rowSource(table).total} rows · ${columns.length} columns` : ""}
          </span>
        </div>
    );
  }

  function renderTablePanel(): ReactNode {
    if (!table) return null;
    const totals = footerTotals?.totals ?? table.column_totals;
    const hasColumnTotals = totals !== undefined && Object.keys(totals).length > 0;
    const focusedColumn = columns.find(column => column.id === focusedPosition?.field) ?? columns[0];
    const focusedRow = focusedPosition ? storedRowFor(focusedPosition.entity) : undefined;
    const focusedColumnIndex = focusedPosition ? columnAxis.indices.get(focusedPosition.field) : undefined;
    const projectedFill = focusedColumnIndex === undefined ? undefined : focusedRow?.styles?.[focusedColumnIndex]?.fill;
    const fillColour = projectedFill ? `#${projectedFill}` : "#000000";
    const compactFilterEditorColumn = columns.find(column => column.id === filterDraft?.field) ?? focusedColumn;
    const focusedColumnName = focusedColumn ? focusedColumn.display_name : "";
    const viewActionsBlocked = columnChangesBlocked || editor !== null;
    const viewStatus = rowViewStatusText(columns, gridSettings, displayRows.length, rowSource(table).total);
    const hasResults = j4DefinitionIds.length > 0;
    const visibleSalesTip = hasResults && !resultsHidden && salesEntryTip?.occurrence === view?.occurrence
      ? salesEntryTip
      : null;
    const resultsNeedAttention = j4DefinitionIds.some((id) => {
      const result = j4Results.find((candidate) => candidate.definitionId === id);
      return !result || result.diagnostics.length > 0;
    });
    const salesCatalog = salesCatalogLayoutEligible(view!, salesCatalogLayout);
    // Widths belong to columns the grid shows; a resize is available wherever
    // the dense header actions are.
    const resizable = !compactColumnActions && !salesCatalog;
    const gridColumnCount = columns.length + 1 + Number(adjacentColumn !== null);
    const gridTable = (
      <table style={{ zoom: gridScale, width: sizedGrid ? undefined : `${gridZoom}%` }} className={`ts-grid${salesCatalog ? " ts-grid--sales-catalog" : ""}${sizedGrid ? " ts-grid--sized" : ""}${dragSelecting ? " ts-grid--drag-selecting" : ""}`} role="grid" aria-label="Table"
        aria-description={blankRowCount > 0 ? `${storedRowCount} stored ${storedRowCount === 1 ? "record" : "records"}. Blank grid rows are available for entry.` : undefined}
        onCopy={event => copyGrid(clipboardPosition(event.target), event.clipboardData, () => event.preventDefault())} onCut={event => cutGrid(clipboardPosition(event.target), event.clipboardData, () => event.preventDefault())} onPaste={pasteGrid} aria-busy={busy} aria-rowcount={gridWindowed ? firstBlankRow + 1 + Number(hasColumnTotals) + blankRowCount : undefined}>
        <thead inert={openingRowsLoading}>
          <tr aria-rowindex={gridWindowed ? 1 : undefined}>
            {/* The gutter reads "Row" in the DOM (frozen seeds and accessible
                readback); the A1 row number is drawn by CSS, like the letters. */}
            <th scope="col" className="ts-gutter-head" data-row-number={A1_HEADER_ROW} aria-label="Row 1 (column names)"><span className="ts-visually-hidden">Row</span>
              {renderFullyHiddenAxis("row")}
              {renderFullyHiddenAxis("column")}
            </th>
            {columns.map((column, index) => <th key={column.id} scope="col" className={`ts-column-header${frozenColumnClass(column.id)}${focusedKey?.endsWith(`\u0000${column.id}`) ? " ts-column-header--focused" : ""}`} aria-label={column.display_name} data-column-letter={a1ColumnLetter(columnAxis.indices.get(column.id)!)} data-hidden-gap={visibilityGap(columnAxis, column.id)} style={(columnWidths[column.id] ?? (sizedGrid ? drawnColumnWidths[column.id] : undefined)) !== undefined ? { width: columnWidths[column.id] ?? drawnColumnWidths[column.id] } : undefined} onMouseDown={event => { if (!(event.target as Element).closest("details, button, input, select, textarea, a, [role='separator']")) event.preventDefault(); }} onClick={event => { if (!(event.target as Element).closest("details, button, input, select, textarea, a, [role='separator']")) selectHeader("column", index, event.shiftKey); }} onContextMenu={event => { if ((event.target as Element).closest("details, button, input, select, textarea, a, [role='separator']")) return; event.preventDefault(); openColumnMenu(event.clientX, event.clientY, index, event.currentTarget); }}>
              <div className="ts-column-heading" data-column-letter={a1ColumnLetter(columnAxis.indices.get(column.id)!)}><span className="ts-col-head" tabIndex={!compactColumnActions ? 0 : undefined} onDoubleClick={!compactColumnActions && renameAvailable ? event => openColumnDialog("rename", event.currentTarget, column.id) : undefined} onKeyDown={!compactColumnActions ? event => {
                if (isComposingEvent(event) || props.appearancePreference.getSnapshot().composing) return;
                if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) { event.preventDefault(); event.stopPropagation(); const header = event.currentTarget.closest("th")!; const rect = header.getBoundingClientRect(); openColumnMenu(rect.left, rect.bottom, index, header); }
                else if (renameAvailable && (event.key === "F2" || event.key === "Enter")) { event.preventDefault(); openColumnDialog("rename", event.currentTarget, column.id); }
              } : undefined}>{column.display_name}</span>
              {gridSettings.filters?.filter(filter => filter.field === column.id).map(filter => <span key={filter.field} className="ts-column-view-marker" aria-hidden="true" title={`Filtered: ${filter.kind === "contains" ? `contains "${filter.text}"` : filter.kind === "values" ? `${filter.values.length} values` : `${filter.op} ${filter.value}`}`}>▽</span>)}
              {!compactColumnActions ? <>
                <details className="ts-column-overflow" onToggle={event => {
                  const disclosure = event.currentTarget;
                  if (!disclosure.open) { setActiveColumnDisclosure(current => current === disclosure ? null : current); resetColumnToolbar(disclosure); setFilterDraft(null); return; }
                  if (columnChangesBlocked) { disclosure.open = false; return; }
                  gridScrollRef.current?.querySelectorAll<HTMLDetailsElement>(".ts-column-overflow[open]").forEach(other => { if (other !== disclosure) other.open = false; });
                  setActiveColumnDisclosure(disclosure);
                  positionColumnToolbar(disclosure);
                }} onBlur={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    event.currentTarget.open = false;
                    setFilterDraft(null);
                  }
                }} onKeyDown={event => {
                  if (event.key !== "Escape" || isComposingEvent(event) || props.appearancePreference.getSnapshot().composing || !event.currentTarget.open) return;
                  event.preventDefault(); event.stopPropagation();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector<HTMLElement>("summary")?.focus();
                }}>
                  <summary role="button" aria-label={`Column actions for ${column.display_name}`} aria-disabled={columnChangesBlocked} tabIndex={columnChangesBlocked ? -1 : 0} data-column-action="…" onClick={event => {
                    event.preventDefault();
                    if (columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
                    const disclosure = event.currentTarget.closest("details")!;
                    disclosure.open = !disclosure.open;
                    if (disclosure.open) positionColumnToolbar(disclosure);
                    else resetColumnToolbar(disclosure);
                  }} />
                  <div className="ts-command-menu">
                    {table.native_table_profile ? ([...(renameAvailable ? ["rename"] : []), ...(onRemoveColumn ? ["remove"] : [])] as Array<"rename" | "remove">).map(kind => <button key={kind} type="button" className="ts-button" aria-label={kind === "rename" ? "Rename…" : "Remove…"} data-column-action={kind === "rename" ? "Rename…" : "Remove…"} disabled={columnChangesBlocked} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                      disclosure.open = false;
                      openColumnDialog(kind, trigger, column.id);
                    }} />) : null}
                    {table.native_table_profile && onMoveColumn ? ([[-1, "Move left"], [1, "Move right"]] as const).map(([offset, label]) => <button key={label} type="button" className="ts-button" aria-label={label} data-column-action={label} disabled={columnChangesBlocked || index + offset < 0 || index + offset >= columns.length} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                      disclosure.open = false;
                      void moveColumn(column.id, offset, trigger);
                    }} />) : null}
                    {table.native_table_profile && onSetColumnRequiredness && canChangeRequiredness(table, column.id) ? <button type="button" className="ts-button" aria-label={column.required ? "Allow blanks" : "Require a value"} data-column-action={column.required ? "Allow blanks" : "Require a value"} disabled={columnChangesBlocked} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                      disclosure.open = false;
                      void changeRequiredness(column.id, trigger);
                    }} /> : null}
                    {table.native_table_profile && onSetColumnConstraint && columnRuleKind(column.field_type) !== null ? <button type="button" className="ts-button" aria-label="Rule…" data-column-action="Rule…" disabled={columnChangesBlocked} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                      disclosure.open = false;
                      setRuleDialog({ field: column.id, trigger, collection: table.collection.id, occurrence: view!.occurrence });
                    }} /> : null}
                    {((table.native_table_profile && onSetColumnNumberFormat && column.field_type === "number") || (onSetColumnDateFormat && column.field_type === "date")) ? <button type="button" className="ts-button" aria-label={column.field_type === "date" ? "Date format…" : "Number format…"} data-column-action={column.field_type === "date" ? "Date format…" : "Number format…"} disabled={columnChangesBlocked} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                      disclosure.open = false;
                      setFormatDialog({ field: column.id, trigger, collection: table.collection.id, occurrence: view!.occurrence });
                    }} /> : null}
                    {onSetColumnAlignment ? <button type="button" className="ts-button" aria-label="Alignment…" data-column-action="Alignment…" disabled={columnChangesBlocked} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                      disclosure.open = false;
                      setAlignmentDialog({ field: column.id, trigger, collection: table.collection.id, occurrence: view!.occurrence });
                    }} /> : null}
                    {index === 0 ? <><button type="button" className="ts-button" aria-label="Freeze first column" data-column-action="Freeze first column" aria-pressed={Boolean(gridSettings.freezeFirstColumn)} disabled={phoneLayout} title={phoneLayout ? "Not available on narrow screens" : undefined} onClick={event => {
                      updateGridSettings(current => ({ ...current, freezeFirstColumn: !current.freezeFirstColumn }));
                      const disclosure = event.currentTarget.closest("details")!;
                      disclosure.open = false;
                      disclosure.querySelector<HTMLElement>("summary")?.focus();
                    }} />{freezeRequested && firstColumnTooWide ? <span className="ts-column-freeze-hint">Column A is too wide to freeze in this window.</span> : null}</> : null}
                    <button type="button" className="ts-button" aria-label="Sort A → Z" data-column-action="Sort A → Z" disabled={viewActionsBlocked || !onSortTable} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      disclosure.open = false;
                      void sortGridRows(column.id, "asc");
                    }} />
                    <button type="button" className="ts-button" aria-label="Sort Z → A" data-column-action="Sort Z → A" disabled={viewActionsBlocked || !onSortTable} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      disclosure.open = false;
                      void sortGridRows(column.id, "desc");
                    }} />
                    <button type="button" className="ts-button" aria-label="Filter…" data-column-action="Filter…" disabled={viewActionsBlocked} onClick={() => startGridFilter(column)} />
                    {onQueryGroupTotals && hasMeasureColumns && groupableColumnIds.has(column.id) ? <button type="button" className="ts-button" aria-label="Totals by this column…" data-column-action="Totals by this column…" disabled={viewActionsBlocked} onClick={event => {
                      const disclosure = event.currentTarget.closest("details")!;
                      const trigger = disclosure.querySelector<HTMLElement>("summary");
                      disclosure.open = false;
                      openGroupTotals(column, trigger);
                    }} /> : null}
                    {renderFilterEditor(column)}
                  </div>
                </details>
                {table.native_table_profile && index === columns.length - 1 && onAddColumn ? <button type="button" className="ts-button ts-column-add" disabled={columnChangesBlocked} onClick={event => openColumnDialog("add", event.currentTarget)} aria-label="+ column" data-column-action="+ column" /> : null}
              </> : null}</div>
              {resizable ? <span
                className="ts-col-resize"
                role="separator"
                aria-orientation="vertical"
                aria-disabled={Boolean(onSetColumnWidth && resizeChangesBlocked())}
                aria-label={`Resize ${column.display_name}`}
                aria-valuenow={columnWidths[column.id] ?? (sizedGrid ? drawnColumnWidths[column.id] : undefined) ?? SIZED_COLUMN_DEFAULT_WIDTH}
                aria-valuemin={COLUMN_WIDTH_MIN}
                aria-valuemax={COLUMN_WIDTH_MAX}
                tabIndex={0}
                onPointerDown={event => startColumnResize(event, column.id)}
                onPointerMove={moveColumnResize}
                onPointerUp={event => endColumnResize(event, column.id)}
                onPointerCancel={cancelColumnResize}
                onDoubleClick={event => { event.stopPropagation(); autoFitColumn(column.id, event.currentTarget.closest("th")); }}
                onKeyDown={event => onColumnResizeKeyDown(event, column.id)}
                onKeyUp={event => {
                  const session = keyboardResizeRef.current;
                  if (session && session.field === column.id && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                    if (session.timer) clearTimeout(session.timer);
                    session.timer = setTimeout(() => finishKeyboardResizeRef.current(), 400);
                  }
                }}
                onBlur={finishKeyboardResize}
              /> : null}
            </th>)}
            {adjacentColumn ? <th scope="col" className="ts-column-header" style={{ width: 96 }} aria-label={adjacentColumn.display_name}>
              <div className="ts-column-heading" data-column-letter={adjacentColumn.display_name} />
            </th> : null}
          </tr>
        </thead>
        <tbody>
          {gridWindowed ? gridWindowSegments(gridRange, pinnedGridRows(), gridRowCount).map((segment) => segment.kind === "spacer"
            ? <tr key={segment.key} className="ts-grid-spacer" aria-hidden="true"><td colSpan={gridColumnCount} style={{ height: segment.rows * gridRowHeight, padding: 0, border: 0 }} /></tr>
            : displayRows[segment.index] ? renderRow(displayRows[segment.index]!, segment.index) : null)
            : displayRows.map((row, index) => renderRow(row, index))}
        </tbody>
        {/* One tfoot per table (HTML): Work's totals row, then the entry row and its actions. */}
        {hasColumnTotals || hasDraftRow ? <tfoot role="rowgroup" inert={openingRowsLoading} className={[hasColumnTotals ? "ts-totals-footer" : "", hasDraftRow ? "ts-entry-footer" : ""].filter(Boolean).join(" ")}>
        {hasColumnTotals ? <tr className={footerTotals ? "ts-totals-row ts-totals-row--shown" : "ts-totals-row"} aria-label={footerTotals ? "Column totals for the rows shown" : "Column totals"} aria-rowindex={gridWindowed ? gridRowCount + 2 : undefined}>
            <th scope="row" className="ts-row-head" data-testid="totals-scope" title={footerTotals
              ? `Totals for the ${footerTotals.rows === 1 ? "1 row" : `${footerTotals.rows} rows`} shown. Clear the filter to total every row.`
              : "Totals for every row in the table, including rows a filter hides."}>{footerTotals ? <>Σ<span className="ts-column-view-marker" aria-hidden="true">▽</span></> : "Σ"}</th>
            {columns.map(column => {
              const hasTotal = Object.prototype.hasOwnProperty.call(totals, column.id);
              const total = totals[column.id];
              return <td key={column.id} className={(total === null && hasTotal ? "ts-total-cell ts-total-cell--unavailable" : "ts-total-cell") + frozenColumnClass(column.id)} data-testid={`total:${column.id}`} title={total === null && hasTotal ? "A value in this column has no available result." : undefined}>
                {hasTotal ? total === null ? "Unavailable" : formatNumberFor(total, column.number_format) : null}
              </td>;
            })}
            {adjacentColumn ? <td /> : null}
          </tr> : null}
        {hasDraftRow ? <>
          <tr className="ts-entry-row" aria-label="New row" aria-rowindex={gridWindowed ? gridRowCount + (hasColumnTotals ? 3 : 2) : undefined}>
            <th scope="row" className="ts-row-head" aria-label="New row">{tableSpace ? a1RowNumber(storedRowCount, headerRow) : "+"}</th>
            {columns.map((column, index) => renderCell(null, DRAFT_ROW, column, index))}
            {adjacentColumn ? <td /> : null}
          </tr>
          <tr role="presentation" className="ts-entry-feedback"><td role="presentation" colSpan={gridColumnCount}>
            <div className="ts-entry-actions">
              <button type="button" className="ts-button" disabled={controlsLocked || cellDraftActive || formulaDraftActive || currentness !== "current" || rowDraft?.needsReview === true} onClick={() => void addRow()}>Add row</button>
              <button type="button" className="ts-button ts-button--ghost" disabled={controlsLocked || cellDraftActive || formulaDraftActive} onClick={discardRowDraft}>Discard</button>
              {rowDraftActive ? <span className="ts-hint">{rowDraft?.needsReview ? "Review the row, then discard this draft before adding another." : "Press Enter to add this row."}</span> : null}
              {rowError && !rowError.aboveGrid ? <span className="ts-row-error" id="ts-row-error" role="alert">{rowError.message}</span> : null}
            </div>
          </td></tr>
        </> : null}
        {Array.from({ length: blankRowCount }, (_, offset) => {
          const entity = blankRowEntity(offset);
          const index = firstBlankRow + offset;
          const rowNumber = a1RowNumber(storedRowCount + 1 + offset, headerRow);
          return <tr key={entity} aria-rowindex={gridWindowed ? index + 2 + Number(hasColumnTotals) : undefined}>
            <th scope="row" className="ts-row-head" aria-label={`Blank grid row ${rowNumber}`}>{rowNumber}</th>
            {columns.map((column, index) => renderCell(null, entity, column, index))}
            {adjacentColumn ? renderCell(null, entity, adjacentColumn, -1) : null}
          </tr>;
        })}
        </tfoot> : null}
      </table>
    );
    return (
      <div role="tabpanel" id={panelId("table")} aria-labelledby={tabId("table")} className={`ts-panel ts-table-panel${hasResults ? " ts-table-panel--results" : ""}`}>
        {currentness === "current" || visibleSalesTip ? null : <p className="ts-notice">{freshnessNotice(currentness)}</p>}
        <div className={`ts-table-composition${hasResults && !resultsHidden ? " ts-table-composition--results" : ""}${salesCatalogLayoutEligible(view!, salesCatalogLayout) ? " ts-table-composition--sales-catalog" : ""}`} data-focus-reveal-view-key={`${view!.occurrence}\u0000${view!.revision}`}>
          <div className="ts-work-region">
            {visibleSalesTip ? <SalesTip
              marker={visibleSalesTip}
              reportTitle={report?.title ?? "Results"}
              changed={salesExampleChanged}
              currentness={currentness}
              hasAttention={resultsNeedAttention}
              dismiss={dismissSalesTip}
            /> : null}
            {viewStatus ? <div className="ts-row-view-status" data-testid="row-view-status">
              <span className="ts-row-view-status-text" role="status" aria-live="polite">{viewStatus}</span>
              {blankRowsFiltered ? <span className="ts-hint" role="status">Clear the filter to edit blank grid rows.</span> : null}
              {gridSettings.filters?.length ? <button type="button" className="ts-button ts-button--ghost" disabled={controlsLocked || currentness !== "current"} onClick={clearGridFilters}>{gridSettings.filters.length === 1 ? "Clear filter" : `Clear ${gridSettings.filters.length} filters`}</button> : null}
            </div> : null}
            {find ? <div className="ts-find-bar" role="search" data-testid="find-bar" onKeyDown={(event) => {
              if (isComposingEvent(event) || event.key !== "Escape") return;
              event.preventDefault(); event.stopPropagation(); closeFind();
            }}>
              <input ref={findInputRef} type="search" aria-label="Find in table" placeholder="Find…" value={find.query}
                onChange={(event) => { cancelReplacePreview(); setFind({ query: event.currentTarget.value, active: null }); }}
                onKeyDown={(event) => {
                  if (isComposingEvent(event) || event.key !== "Enter") return;
                  event.preventDefault(); goToFindMatch(event.shiftKey ? -1 : 1);
                }} />
              <span className="ts-find-status" role="status" aria-live="polite">{find.query.trim() ? findStatusText(findMatches.length, findIndex) : ""}</span>
              <button type="button" className="ts-button ts-button--ghost" aria-label="Previous match" disabled={findMatches.length === 0 || editor !== null || formulaDraftActive} onClick={() => goToFindMatch(-1)}>↑</button>
              <button type="button" className="ts-button ts-button--ghost" aria-label="Next match" disabled={findMatches.length === 0 || editor !== null || formulaDraftActive} onClick={() => goToFindMatch(1)}>↓</button>
              {onPreviewReplace ? <button type="button" className="ts-button ts-button--ghost" onClick={() => { cancelReplacePreview(); setReplaceDraft(replaceDraft === null ? "" : null); }}>Replace…</button> : null}
              <button type="button" className="ts-button ts-button--ghost" onClick={closeFind}>Close</button>
              {replaceDraft !== null ? <div className="ts-replace-area">
                <div className="ts-replace-row">
                  <input aria-label="Replace with" placeholder="Replace with…" value={replaceDraft} onChange={event => { cancelReplacePreview(); setReplaceDraft(event.currentTarget.value); }} />
                  <button type="button" className="ts-button" disabled={controlsLocked || currentness !== "current" || !!editor || formulaDraftActive || rowDraftActive || !find.query || !witness} onClick={() => {
                    if (!witness || !onPreviewReplace) return;
                    cancelReplacePreview();
                    const targets = replaceTargets(displayRows, columns, find.query);
                    if (!targets.length) { setReplaceMessage(`No Text cells contain exactly “${find.query}”. Replace matches upper and lower case exactly, and only in Text cells.`); return; }
                    if (targets.length > EDIT_CELLS_MAX) { setReplaceMessage(`Replace covers up to ${EDIT_CELLS_MAX.toLocaleString("en-US")} cells at a time. Nothing was changed.`); return; }
                    const request = replaceRequestRef.current;
                    void onPreviewReplace(witness, targets, find.query, replaceDraft).then(result => {
                      if (request !== replaceRequestRef.current) { if (result) onCancelCleanup(); return; }
                      if (result) setReplacePreviewId(result.preview_id);
                    });
                  }}>Preview replace</button>
                </div>
                {replaceMessage ? <p role="status">{replaceMessage}</p> : null}
                {interop?.cleanupPreview && interop.cleanupPreview.preview_id === replacePreviewId ? (() => {
                  const preview = interop.cleanupPreview;
                  const count = preview.changes.length;
                  return <div className="ts-replace-preview">
                    <strong>{count} {count === 1 ? "cell" : "cells"} would change</strong>
                    <div className="ts-replace-table-scroll"><table className="ts-interop-targets" aria-label="Replace preview">
                      <thead><tr><th scope="col">Target</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
                      <tbody>{preview.changes.slice(0, 20).map((change, index) => <tr key={`${change.target.entity}-${change.target.field}-${index}`}><td>{cleanupTargetLabel(change.target)}</td><td>{fieldClipboardText(change.before)}</td><td>{String(change.after && "value" in change.after ? change.after.value : "")}</td></tr>)}</tbody>
                    </table></div>
                    {count > 20 ? <p>and {count - 20} more.</p> : null}
                    {findMatches.length !== count ? <p>Find ignores case and looks at all shown text. Replace changes only Text cells that match exactly.</p> : null}
                    <div className="ts-row-actions"><button type="button" className="ts-button" onClick={cancelReplacePreview}>Cancel preview</button>
                      <button type="button" className="ts-button ts-button--primary" disabled={!count || controlsLocked || !witness} onClick={() => {
                        if (!witness || refuseWhileCellDraft("applying a replace preview")) return;
                        void onCommitCleanup(witness, preview.preview_id).then(ok => { if (ok) { setReplacePreviewId(null); announceClipboard(`Replaced ${count} ${count === 1 ? "cell" : "cells"}. Save to keep these changes.`, false, true); } });
                      }}>Replace {count} {count === 1 ? "cell" : "cells"}</button></div>
                  </div>;
                })() : null}
              </div> : null}
            </div> : null}
            <FormulaBar
              state={formulaState}
              draft={formulaDraft}
              formulaTextUnavailable={formulaText === undefined}
              pending={commitPending}
              error={formulaError}
              translationNote={a1Note}
              goToLocked={Boolean(editor) || formulaDraftActive || commitPending}
              autoSum={onAutoSum ? {
                disabled: columnChangesBlocked || cellDraftActive || formulaDraftActive || Boolean(editor) || modalInteractionOpen || !focusedPosition || !rowIndexByEntity.has(focusedPosition.entity),
                run: () => { if (focusedPosition) autoSum(focusedPosition); },
              } : undefined}
              onGoTo={goToAddress}
              onGoToCancel={() => { if (focusedPosition) focusCell(focusedPosition.entity, focusedPosition.field); }}
              inputRef={bindFormulaInput}
              onChange={changeFormulaDraft}
              onKeyDown={onFormulaKeyDown}
            />
            {rowError?.aboveGrid ? <p className="ts-dialog-error ts-row-error" role="alert">{rowError.message}</p> : null}
            <div className="ts-grid-scroll" ref={gridScrollRef} tabIndex={onSetTableVisibility && (!displayRows.length || !columns.length) ? -1 : undefined} onKeyDown={event => { if (event.target === event.currentTarget) visibilityShortcut(event, null); }} onWheelCapture={cancelPasteReveal} onTouchMoveCapture={cancelPasteReveal} onScroll={() => { if (gridWindowed) onGridScroll(); schedulePasteReveal(); repositionOpenColumnMenu(); }}>
              {/* React removes old keyed rows/spacers before adding their replacements.
                  Reserve the full extent outside the table so WebKit cannot clamp
                  scrollTop against a temporarily shorter table during that commit.
                  A table min-height would instead stretch the rendered row heights. */}
              {gridWindowed
                ? <div className="ts-grid-extent" style={{ minHeight: gridWindowScrollHeight(gridRowCount, gridRowHeight, gridHeaderHeight, gridFooterHeight) * gridScale }}>{gridTable}</div>
                : gridTable}
            </div>
        {cellMenu ? <CellContextMenu key={cellMenu.pasteSpecial ? "paste-special" : "context"} x={cellMenu.x} y={cellMenu.y} items={cellMenu.column && cellMenu.trigger ? columnMenuItems(cellMenu.column, cellMenu.trigger) : cellMenu.pasteSpecial ? pasteSpecialItems(cellMenu.position) : !cellMenu.position.field ? visibilityMenuItems("row", cellMenu.position) : cellMenuItems(cellMenu.position)} label={cellMenu.pasteSpecial ? "Paste Special" : cellMenu.column ? "Column actions" : undefined} onClose={closeCellMenu} /> : null}
        <p className="ts-hint ts-column-status" role="status" aria-live="polite">{columnAnnouncement}</p>
        <p className="ts-hint ts-clipboard-status" role="status" aria-live="polite" aria-atomic="true">{clipboardMessage && (!clipboardMessage.refused || clipboardMessage.polite) ? clipboardMessage.text : null}</p>
        {clipboardMessage?.refused && !clipboardMessage.polite ? <p className="ts-dialog-error ts-row-error ts-clipboard-status" role="alert" aria-live="assertive" aria-atomic="true">{clipboardMessage.text}</p> : null}
        {insertionLimitReached ? <p className="ts-hint ts-native-insertion-limit" role="status">{NATIVE_INSERTION_LIMIT_MESSAGE}</p> : null}
        {table.native_table_profile ? <p className="ts-hint ts-table-row-note">{saveStatus === "saved" ? "A copy of this work is saved on this device." : "Nothing is saved until you choose Save a copy."}</p> : null}
        <div className="ts-actions ts-row-actions ts-table-row-actions">
          {focusedColumn ? <div role="toolbar" aria-label="Format" className="ts-format-strip">
            {onSetCellStyle ? <CellFormatControls fillColour={fillColour} cellStylingUnavailable={cellStylingUnavailable} columnChangesBlocked={columnChangesBlocked} formatSelection={formatSelection} /> : null}
            {onSetColumnAlignment ? ([ ["left", "Align left", "≡←"], ["center", "Align center", "≡"], ["right", "Align right", "→≡"] ] as const).map(([value, label, glyph]) => <button key={value} type="button" className="ts-button" aria-label={label} title={label} aria-pressed={focusedColumn.style?.alignment === value} aria-disabled={stripPending || undefined} disabled={(columnChangesBlocked && !stripPending) || !witness} onClick={() => {
              if (!witness) return;
              void runStripCommand(() => onSetColumnAlignment(witness, table.collection.key, focusedColumn.id, nextStripAlignment(focusedColumn.style?.alignment, value)), focusedColumnName, true);
            }}>{glyph}</button>) : null}
            {table.native_table_profile && onSetColumnNumberFormat && focusedColumn.field_type === "number" ? ([ ["currency", "Currency", "$"], ["percent", "Percent", "%"], ["separator", "Thousands separator", ","], ["fewer", "Fewer decimals", ".0←"], ["more", "More decimals", "→.0"] ] as const).map(([action, label, glyph]) => {
              const format = focusedColumn.number_format ?? { decimals: 2, kind: { type: "plain" as const }, thousands_separator: false };
              const pressed = action === "currency" || action === "percent" ? format.kind.type === action : action === "separator" ? format.thousands_separator : undefined;
              return <button key={action} type="button" className="ts-button" aria-label={label} title={label} aria-pressed={pressed} aria-disabled={stripPending || undefined} disabled={(columnChangesBlocked && !stripPending) || !witness || stripNumberActionDisabled(format, action)} onClick={() => {
                if (!witness) return;
                void runStripCommand(() => onSetColumnNumberFormat(witness, table.collection.key, focusedColumn.id, nextStripNumberFormat(focusedColumn.number_format, action as StripNumberAction)), focusedColumnName);
              }}>{glyph}</button>;
            }) : null}
            {onSetColumnDateFormat && focusedColumn.field_type === "date" ? <select className="ts-button" aria-label="Date format" title="Date format" value={focusedColumn.date_format ?? "iso"} aria-disabled={stripPending || undefined} disabled={(columnChangesBlocked && !stripPending) || !witness} onChange={event => {
              if (!witness) return;
              const value = event.currentTarget.value as DateFormat;
              void runStripCommand(() => onSetColumnDateFormat(witness, table.collection.key, focusedColumn.id, value === "iso" ? null : value), focusedColumnName);
            }}>{([ ["iso", "2026-01-31"], ["mdy", "1/31/2026"], ["dmy", "31/1/2026"], ["ymd_slash", "2026/1/31"], ["ymd_cjk", "2026年1月31日"], ["month_day_year", "Jan 31, 2026"], ["day_month_year", "31 Jan 2026"] ] as const).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : null}
          </div> : null}
          {rowDeleteAvailable ? <button type="button" className="ts-button" disabled={rowDeleteBlocked} title={rowDraftActive ? "Add or discard the new row first." : undefined} onClick={() => void deleteRow()}>{selectionRectangle && selectionRectangle.bottom > selectionRectangle.top ? `Delete ${selectionRectangle.bottom - selectionRectangle.top + 1} rows` : "Delete row"}</button> : null}
          {compactColumnActions && focusedColumn ? <details className="ts-column-overflow ts-column-toolbar" onToggle={event => {
            if (!event.currentTarget.open) { const disclosure = event.currentTarget; setActiveColumnDisclosure(current => current === disclosure ? null : current); resetColumnToolbar(disclosure); setFilterDraft(null); return; }
            if (columnChangesBlocked) { closeColumnToolbar(event.currentTarget); return; }
            setActiveColumnDisclosure(event.currentTarget);
            positionColumnToolbar(event.currentTarget);
          }} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              closeColumnToolbar(event.currentTarget);
              setFilterDraft(null);
            }
          }} onKeyDown={event => {
            if (event.key !== "Escape" || isComposingEvent(event) || props.appearancePreference.getSnapshot().composing || !event.currentTarget.open) return;
            event.preventDefault(); event.stopPropagation();
            closeColumnToolbar(event.currentTarget);
            event.currentTarget.querySelector<HTMLElement>("summary")?.focus();
          }}>
            <summary role="button" className="ts-button" aria-label="Column" aria-disabled={columnChangesBlocked} tabIndex={columnChangesBlocked ? -1 : 0} title={columnChangesBlocked ? columnChangeReason : undefined} onClick={event => {
              if (columnChangesBlocked || props.appearancePreference.getSnapshot().composing) { event.preventDefault(); return; }
              // The summary closes the disclosure natively; drop the old
              // position before that close can be seen and measured.
              const disclosure = event.currentTarget.closest("details");
              if (disclosure?.open) resetColumnToolbar(disclosure);
            }}>Column</summary>
            <div className="ts-command-menu">
              {table.native_table_profile ? ([...(onAddColumn ? ["add"] : []), ...(renameAvailable ? ["rename"] : []), ...(onRemoveColumn ? ["remove"] : [])] as Array<"add" | "rename" | "remove">).map(kind => <button key={kind} type="button" className="ts-button" disabled={columnChangesBlocked} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                closeColumnToolbar(disclosure);
                openColumnDialog(kind, trigger, focusedColumn.id);
              }}>{kind === "add" ? "Add column…" : kind === "rename" ? `Rename “${focusedColumnName}”…` : `Remove “${focusedColumnName}”…`}</button>) : null}
              {table.native_table_profile && onMoveColumn ? ([[-1, "left"], [1, "right"]] as const).map(([offset, side]) => {
                const target = columns.findIndex(column => column.id === focusedColumn.id) + offset;
                return <button key={side} type="button" className="ts-button" disabled={columnChangesBlocked || target < 0 || target >= columns.length} onClick={event => {
                  const disclosure = event.currentTarget.closest("details")!;
                  const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                  closeColumnToolbar(disclosure);
                  void moveColumn(focusedColumn.id, offset, trigger);
                }}>{`Move “${focusedColumnName}” ${side}`}</button>;
              }) : null}
              {table.native_table_profile && onSetColumnRequiredness && canChangeRequiredness(table, focusedColumn.id) ? <button type="button" className="ts-button" disabled={columnChangesBlocked} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                closeColumnToolbar(disclosure);
                void changeRequiredness(focusedColumn.id, trigger);
              }}>{focusedColumn.required ? "Allow blanks" : "Require a value"}</button> : null}
              {table.native_table_profile && onSetColumnConstraint && columnRuleKind(focusedColumn.field_type) !== null ? <button type="button" className="ts-button" disabled={columnChangesBlocked} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                closeColumnToolbar(disclosure);
                setRuleDialog({ field: focusedColumn.id, trigger, collection: table.collection.id, occurrence: view!.occurrence });
              }}>{`Rule for “${focusedColumnName}”…`}</button> : null}
              {((table.native_table_profile && onSetColumnNumberFormat && focusedColumn.field_type === "number") || (onSetColumnDateFormat && focusedColumn.field_type === "date")) ? <button type="button" className="ts-button" disabled={columnChangesBlocked} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                closeColumnToolbar(disclosure);
                setFormatDialog({ field: focusedColumn.id, trigger, collection: table.collection.id, occurrence: view!.occurrence });
              }}>{`${focusedColumn.field_type === "date" ? "Date" : "Number"} format for “${focusedColumnName}”…`}</button> : null}
              {onSetColumnAlignment ? <button type="button" className="ts-button" disabled={columnChangesBlocked} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                const trigger = disclosure.querySelector<HTMLElement>("summary")!;
                closeColumnToolbar(disclosure);
                setAlignmentDialog({ field: focusedColumn.id, trigger, collection: table.collection.id, occurrence: view!.occurrence });
              }}>{`Alignment for “${focusedColumnName}”…`}</button> : null}
              <button type="button" className="ts-button" disabled={viewActionsBlocked || !onSortTable} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                closeColumnToolbar(disclosure);
                void sortGridRows(focusedColumn.id, "asc");
              }}>Sort A → Z</button>
              <button type="button" className="ts-button" disabled={viewActionsBlocked || !onSortTable} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                closeColumnToolbar(disclosure);
                void sortGridRows(focusedColumn.id, "desc");
              }}>Sort Z → A</button>
              <button type="button" className="ts-button" disabled={viewActionsBlocked} onClick={() => startGridFilter(focusedColumn)}>Filter…</button>
              {onQueryGroupTotals && hasMeasureColumns && groupableColumnIds.has(focusedColumn.id) ? <button type="button" className="ts-button" disabled={viewActionsBlocked} onClick={event => {
                const disclosure = event.currentTarget.closest("details")!;
                const trigger = disclosure.querySelector<HTMLElement>("summary");
                closeColumnToolbar(disclosure);
                openGroupTotals(focusedColumn, trigger);
              }}>{`Totals by “${focusedColumnName}”…`}</button> : null}
              {renderFilterEditor(compactFilterEditorColumn)}
            </div>
          </details> : null}
          {table.native_table_profile && onInsertRow && onRemoveRows ? <span className="ts-hint ts-table-row-note">Focus a row to delete it, or select cells across several rows to delete those rows. Undo restores deleted rows.</span>
            : onInsertRow && onRemoveRows && !table.native_table_profile ? <span className="ts-hint ts-table-row-note">Rows can't be added or deleted in this table.</span> : null}
          <button type="button" className="ts-button" data-testid="print-table" disabled={printBlocked} title={spreadsheetDraftLocked ? "Apply or cancel the edit first, so the printout matches what you see." : undefined} onClick={requestPrint}>Print…</button>
        </div>
        {!hasDraftRow && rowError && !rowError.aboveGrid ? <p className="ts-dialog-error ts-row-error" id="ts-row-error" role="alert">{rowError.message}</p> : null}
          </div>
          {groupPanel && groupPanelLive ? <GroupTotalsPane
            columns={columns}
            setup={groupPanel.setup}
            // Until the current question is answered, the last answer stays dimmed as pending.
            outcome={groupResult?.outcome ?? null}
            pending={groupResult?.key !== groupQueryKey}
            filterHidesRows={groupFilterHidesRows}
            shownRows={displayRows.length}
            totalRows={table ? rowSource(table).total : 0}
            shownScopeAvailable={shownEntities === null || groupShownScope !== null}
            scopeChoice={groupScopeChoice}
            onChange={setup => setGroupPanel(panel => panel ? { ...panel, setup } : panel)}
            onScopeChange={setGroupScopeChoice}
            onClose={closeGroupTotals}
          /> : null}
          {hasResults ? resultsHidden ? <button ref={resultsShowButtonRef} type="button" className="ts-button ts-results-show" onClick={() => setResultsHidden(false)}>Show results</button> : <>
            <ResultsPane
              view={view!}
              currentness={currentness}
              results={j4Results}
              definitionIds={j4DefinitionIds}
              report={report}
              busy={controlsLocked}
              priorChartModes={priorChartModesRef.current}
              onChartMode={(occurrence, definitionId, mode) => {
                const key = `${occurrence}\u0000${definitionId}`;
                if (priorChartModesRef.current.get(key) !== mode) priorChartModesRef.current.set(key, mode);
              }}
              onRefresh={onRefreshJ4}
              onOpenSummary={() => selectTab("summary")}
              onOpenReport={() => selectTab("report")}
              onHide={() => { setResultsHidden(true); window.requestAnimationFrame(() => resultsShowButtonRef.current?.focus()); }}
              hideButtonRef={resultsHideButtonRef}
              chartFontKey={appearanceSnapshot.selection.kind === "built-in"
                ? `${appearanceSnapshot.selection.profileId}:${appearanceSnapshot.selection.density}`
                : `${appearanceSnapshot.selection.profile.name}:${appearanceSnapshot.selection.profile.density}:${JSON.stringify(appearanceSnapshot.selection.profile.typography)}`}
            />
          </> : null}
        </div>
      </div>
    );
  }

  function salesTipVisibleForCurrentOccurrence(): boolean {
    return Boolean(view && j4DefinitionIds.length > 0 && !resultsHidden && salesEntryTip?.occurrence === view.occurrence);
  }

  function renderRow(row: TableRow, index: number): ReactNode {
    const entity = rowEntity(row);
    const isSelectedRow = entity === selectedEntity;
    return <tr key={row.id || entity} className={isSelectedRow ? "ts-row ts-row--selected" : "ts-row"} aria-rowindex={gridWindowed ? index + 2 : undefined}>
      <th scope="row" className="ts-row-head" data-hidden-gap={visibilityGap(rowAxis, entity)} onMouseDown={event => event.preventDefault()} onClick={event => selectHeader("row", index, event.shiftKey)} onContextMenu={event => {
        event.preventDefault();
        openRowMenu(event.clientX, event.clientY, index, event.currentTarget);
      }}>{a1RowNumber(a1RowAxis.indices.get(entity)!, headerRow)}</th>
      {columns.map((column, index) => renderCell(row, entity, column, index))}
      {adjacentColumn ? renderCell(row, entity, adjacentColumn, -1) : null}
    </tr>;
  }

  /** Rows kept mounted outside the window: editor, selection/focus and the default tab stop. */
  function pinnedGridRows(): number[] {
    return gridPinnedRows(
      [editor?.entity, selectedEntity, focusedEntity, pendingCellFocusRef.current?.entity],
      rowIndexByEntity,
      focusedEntity,
    );
  }

  function renderCellEditor(editor: EditorState, column: TableColumn, key: string, draft: boolean): ReactNode {
    const allCellOptions = cellEditorOptions(column);
    const formulaMode = cellEditorFormulaSource(editor) !== null;
    const suggestions = formulaMode ? functionSuggestions(editor.value, formulaCaret) : null;
    const hint = formulaMode ? functionHint(editor.value, formulaCaret) : null;
    const cellOptions = formulaMode ? suggestions?.names ?? [] : cellOptionMatches(allCellOptions, editor.value);
    const cellOptionsId = formulaMode ? `ts-formula-functions-${column.id}` : `ts-cell-options-${column.id}`;
    const hintId = `ts-formula-hint-${column.id}`;
    const optionsKey = formulaMode ? `${key}\u0000${suggestions?.start ?? ""}\u0000${suggestions?.names.join(",") ?? ""}` : key;
    const optionsUi: CellOptionsUi = formulaMode ? formulaOptionsUi(cellOptionsUi, optionsKey, key) : cellOptionsUi?.key === key ? cellOptionsUi : { open: true, index: -1 };
    // A pending commit owns the editor value; a pick then would be silently dropped.
    const optionsOpen = optionsUi.open && cellOptions.length > 0 && !commitPending;
    const pickCellOption = (value: string): void => {
      setClipboardMessage(null);
      if (formulaMode && suggestions && editor) {
        const inserted = insertFunction(editor.value, suggestions, value);
        if (draft) changeRowDraft(column.id, inserted.value);
        setEditor(previous => previous ? { ...previous, value: inserted.value } : previous);
        setFormulaCaret(inserted.caret);
        requestAnimationFrame(() => editorInputRef.current?.setSelectionRange(inserted.caret, inserted.caret));
      } else {
        if (draft) changeRowDraft(column.id, value);
        setEditor(previous => previous ? { ...previous, value } : previous);
      }
      setLocalError(null);
      setCellOptionsUi({ key: optionsKey, open: false, index: -1 });
    };
    // A text cell that offers no list of allowed values edits in a textarea, so
    // Alt+Enter can hold a line break; every other editor keeps the input.
    const textEditor = editor.kind === "text" && allCellOptions.length === 0;
    const lineCount = editor.value.split("\n").length;
    const applyEditorValue = (value: string): void => {
      setClipboardMessage(null);
      if (draft) changeRowDraft(column.id, value);
      setLocalError(null);
      const live = editorRef.current;
      const next = live ? { ...live, value } : null;
      editorRef.current = next;
      setEditor(next);
      if (allCellOptions.length > 0 || value.startsWith("=")) setCellOptionsUi({ key, open: true, index: -1 });
    };
    const editorProps: CellEditorProps = {
      className: "ts-cell-input",
      "aria-label": "Edit cell",
      "aria-describedby": [draft && rowError?.fields?.includes(column.id) ? "ts-row-error" : null, hint && !optionsOpen ? hintId : null].filter(Boolean).join(" ") || undefined,
      // Work's declared rule is shown as a hint; Work still decides what
      // is admitted, so typing another value reaches its refusal.
      placeholder: column.constraint?.kind === "number_inclusive_range" ? `${column.constraint.min}–${column.constraint.max}`
        : column.constraint?.kind === "text_literal_set" ? column.constraint.values.join(" / ") : draft ? column.field_type === "boolean" ? "true / false" : column.field_type === "date" ? "YYYY-MM-DD" : undefined : undefined,
      "aria-busy": commitPending || openingCommitPending,
      "data-testid": "cell-editor",
      ...cellEditorListAttributes(suggestions?.names.length ?? 0, allCellOptions.length, optionsOpen),
      "aria-controls": optionsOpen ? cellOptionsId : undefined,
      "aria-activedescendant": optionsOpen && optionsUi.index >= 0 ? `${cellOptionsId}-${optionsUi.index}` : undefined,
      disabled: controlsLocked && !openingRowsLoading,
      readOnly: openingCommitPending,
      value: editor.value,
      ref: focusEditorInput,
      onDoubleClick: (event) => event.stopPropagation(),
      onBlur: () => {
        if (columnCompletionRef.current) columnCompletionRef.current.completeOnReply = false;
        if (draft && !rowCommandPendingRef.current) setEditor(current => current?.entity === DRAFT_ROW && current.field === column.id ? null : current);
      },
      onChange: (event) => {
        const input = event.currentTarget;
        const native = event.nativeEvent as InputEvent;
        const values = columnCompletionRef.current;
        const suffix = completionSuffixRef.current;
        const typed = suffix && native.inputType?.startsWith("insert")
          ? suffix.typed + input.value.slice(suffix.start) : input.value;
        completionSuffixRef.current = null;
        completionSelectionRef.current = null;
        const composing = native.isComposing || props.appearancePreference.getSnapshot().composing;
        const insertionAtEnd = !composing && Boolean(native.inputType?.startsWith("insert")) &&
          input.selectionStart === typed.length && input.selectionEnd === typed.length;
        if (values) values.completeOnReply = insertionAtEnd;
        const candidate = insertionAtEnd && !typed.startsWith("=") &&
          values && editor && values.instance === editor.instance && values.viewKey === viewKey
          ? completionFor(typed, values.values) : null;
        let value = typed;
        if (candidate !== null && editor) {
          value = candidate;
          const selection = { instance: editor.instance, start: typed.length, end: value.length, typed };
          completionSuffixRef.current = selection;
          completionSelectionRef.current = selection;
        }
        setFormulaCaret(input.selectionStart ?? typed.length);
        applyEditorValue(value);
      },
      onSelect: (event) => {
        const input = event.currentTarget;
        const suffix = completionSuffixRef.current;
        if (suffix && (input.selectionStart !== suffix.start || input.selectionEnd !== suffix.end)) completionSuffixRef.current = null;
        setFormulaCaret(input.selectionStart ?? input.value.length);
      },
      onKeyUp: (event) => setFormulaCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length),
      onKeyDown: (event) => {
        const composing = isComposingEvent(event) || props.appearancePreference.getSnapshot().composing;
        if (columnCompletionRef.current && (composing || event.key.length > 1)) columnCompletionRef.current.completeOnReply = false;
        if (!composing && formulaMode && cycleFormulaReference(event, (value, caret) => {
          setFormulaCaret(caret);
          applyEditorValue(value);
        })) return;
        const suffix = completionSuffixRef.current;
        if (!composing && (event.key === "Backspace" || event.key === "Delete") &&
          suffix && editor && suffix.instance === editor.instance && event.currentTarget.selectionStart === suffix.start &&
          event.currentTarget.selectionEnd === suffix.end) {
          event.preventDefault();
          event.stopPropagation();
          completionSuffixRef.current = null;
          completionSelectionRef.current = { ...suffix, end: suffix.start };
          applyEditorValue(suffix.typed);
          return;
        }
        // Alt+Enter holds a line break in the multiline editor; elsewhere it
        // leaves the editor untouched, with no commit and no character.
        if (event.key === "Enter" && event.altKey && !composing) {
          event.preventDefault();
          event.stopPropagation();
          if (textEditor) {
            const start = event.currentTarget.selectionStart ?? event.currentTarget.value.length;
            const end = event.currentTarget.selectionEnd ?? start;
            // execCommand keeps the break in the editor's own Undo; onChange follows it.
            if (!event.currentTarget.ownerDocument.execCommand("insertText", false, "\n")) {
              event.currentTarget.setRangeText("\n", start, end, "end");
              applyEditorValue(event.currentTarget.value);
            }
          }
          return;
        }
        const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
        const pickIndex = formulaOptionIndex(optionsUi.index, cellOptions.length);
        const exactField = Boolean(suggestions && editor && columns.some(column => column.key === editor.value.slice(suggestions.start, suggestions.end)));
        if (!composing && !modified && event.key === "Tab" && formulaTabKeepsField(exactField, optionsUi)) { onEditorKeyDown(event); return; }
        const action = composing || modified ? null : formulaMode && optionsOpen && event.key === "Tab" && pickIndex !== null ? { kind: "pick" as const, index: pickIndex } : cellOptionsKeyAction(event.key, formulaMode && optionsUi.index >= 0 && pickIndex !== null ? { ...optionsUi, index: pickIndex } : optionsUi, cellOptions.length);
        if (!action) { onEditorKeyDown(event); return; }
        // The open list owns this key; Enter picks without committing, so a second Enter commits.
        event.preventDefault();
        event.stopPropagation();
        if (action.kind === "move") setCellOptionsUi({ key: optionsKey, ...action.ui, navigated: true });
        else if (action.kind === "pick") pickCellOption(cellOptions[action.index]!);
        else setCellOptionsUi({ key: optionsKey, open: false, index: -1 });
      },
    };
    return <>
        {(
          textEditor
            ? <textarea {...editorProps} rows={lineCount} className={`ts-cell-input ts-cell-input--text${lineCount > 1 ? " ts-cell-input--lines" : ""}`} />
            : <input {...editorProps} />
        )}
        {optionsOpen ? <CellOptionsPopup
          id={cellOptionsId}
          label={formulaMode ? "Functions" : `${column.display_name} allowed values`}
          options={cellOptions}
          activeIndex={optionsUi.index}
          anchor={cellRefs.current.get(key) ?? null}
          container={shellRef.current}
          onPick={pickCellOption}
        /> : null}
        {hint && !optionsOpen ? <FormulaHint id={hintId} text={`${hint.name}(${hint.args})`} summary={hint.summary} anchor={cellRefs.current.get(key) ?? null} container={shellRef.current} /> : null}
    </>;
  }

  function renderCell(row: TableRow | null, entity: string, column: TableColumn, columnIndex: number): ReactNode {
    if (!view) return null;
    const draft = entity === DRAFT_ROW;
    const position = { entity, field: column.id };
    const unallocated = tableSpaceAddress(position);
    const raw = boundRowDraft?.values[column.id] ?? "";
    const draftBoolean = column.field_type === "boolean" ? parseBooleanDraft(raw) : null;
    const sheetColumnIndex = columnAxis.indices.get(column.id) ?? -1;
    const denseField = row?.fields[sheetColumnIndex];
    const field = denseField?.target.field === column.id ? denseField : row && fieldForColumn(row, column.id);
    const shownFormula = showFormulas && !unallocated ? field?.formula?.source ?? null : null;
    const display: FieldDisplay = draft ? { text: draftBoolean !== null ? booleanText(draftBoolean) : raw, tone: "plain", title: null }
      : shownFormula !== null ? { text: `=${shownFormula}`, tone: "plain", title: null }
      : unallocated ? { text: "", tone: "plain", title: null } : cellDisplay(row!, column, field);
    const key = cellKey(entity, column.id);
    const cellIdentity = `${viewKey ?? ""}\u0000${key}`;
    const editing = editor !== null && editor.entity === entity && editor.field === column.id;
    // A formula field instance is read-only in the grid; the bar edits it.
    const formulaCell = field?.formula != null;
    const editable = !storedCellEditorLocked(position) && (draft ? !cellDraftActive && currentness === "current"
      : formulaCell ? column.field_type === "text" || column.field_type === "date"
      : unallocated !== null || Boolean(row && (
        (worksheet && (row.id.startsWith("worksheet-row:") || column.id.startsWith("worksheet-column:"))) ||
        (field ? field.editable_scalar : blankCellEditable(row, column))
      )));
    const classes = ["ts-cell", `ts-cell--${display.tone}`];
    if (frozenColumnClass(column.id)) classes.push("ts-frozen-first-column");
    if (display.calculationFailed) classes.push("ts-cell--calc-failed");
    if (formulaCell) classes.push("ts-cell--formula");
    const coordinate = { row: rowIndexByEntity.get(entity) ?? -1, column: columnIndex };
    const rangeSelected = !draft && selectionRectangle && coordinate.row >= selectionRectangle.top && coordinate.row <= selectionRectangle.bottom && coordinate.column >= selectionRectangle.left && coordinate.column <= selectionRectangle.right;
    // Highlight the same stored rows Work resolves when the formula is applied.
    const referencedRow = a1RowNumber(a1RowAxis.indices.get(entity) ?? -1, headerRow);
    const formulaReferenced = !worksheet && !draft && referencedRanges.length > 0
      && referencedRanges.some((range) => referencedRow >= range.top && referencedRow <= range.bottom
        && sheetColumnIndex >= range.left && sheetColumnIndex <= range.right);
    // The fill handle sits on the active range's lower-right cell, or on the
    // focused cell when there is no range.
    const fillHandleCorner = !draft && !unallocated && !editor && !controlsLocked && Boolean(table?.native_table_profile)
      && (selectionRectangle
        ? coordinate.row === selectionRectangle.bottom && coordinate.column === selectionRectangle.right
        : focusedKey === key);
    const fillPreviewed = Boolean(fillPreview && coordinate.row >= fillPreview.top
      && coordinate.row <= fillPreview.bottom
      && coordinate.column >= fillPreview.left && coordinate.column <= fillPreview.right
      && !(fillDragRef.current && coordinate.row >= fillDragRef.current.source.top && coordinate.row <= fillDragRef.current.source.bottom
        && coordinate.column >= fillDragRef.current.source.left && coordinate.column <= fillDragRef.current.source.right));
    if (display.emptyTextMarker) classes.push("ts-cell--empty-text");
    if (rangeSelected) classes.push("ts-cell--range-selected");
    const edges = !draft && boundCopiedArea ? copiedEdges(boundCopiedArea, coordinate.row, coordinate.column) : null;
    if (edges) classes.push("ts-cell--copied", ...edges.map(edge => `ts-cell--copied-${edge}`));
    if (formulaReferenced) classes.push("ts-cell--formula-ref");
    if (fillPreviewed) classes.push("ts-cell--fill-preview");
    if (editing) classes.push("ts-cell--editing");
    if (focusedKey === key) classes.push("ts-cell--focused");
    const cellStyle = row?.styles?.[sheetColumnIndex];
    const borderSides = cellStyle?.border_sides ?? (cellStyle?.border ? ["top", "right", "bottom", "left"] : []);
    return (
      <td
        key={column.id}
        ref={bindCell}
        className={classes.join(" ")}
        style={{ textAlign: column.style?.alignment ?? (column.field_type === "number" || column.field_type === "date" ? "right" : column.field_type === "boolean" ? "center" : "left"), fontWeight: cellStyle?.bold ? 700 : undefined, fontStyle: cellStyle?.italic ? "italic" : undefined, backgroundColor: cellStyle?.fill ? `#${cellStyle.fill}` : undefined, borderTop: borderSides.includes("top") ? "1px solid black" : undefined, borderRight: borderSides.includes("right") ? "1px solid black" : undefined, borderBottom: borderSides.includes("bottom") ? "1px solid black" : undefined, borderLeft: borderSides.includes("left") ? "1px solid black" : undefined }}
        data-testid={unallocated ? `table-space:${a1ColumnLetter(unallocated.column)}${a1RowNumber(unallocated.row, headerRow)}` : worksheet ? `worksheet:${a1ColumnLetter(sheetColumnIndex)}${referencedRow}` : `cell:${entity}:${column.id}`}
        data-address={worksheet ? `${a1ColumnLetter(sheetColumnIndex)}${referencedRow}` : undefined}
        data-entry-field={draft ? column.id : undefined}
        aria-label={draft ? `New row ${column.display_name} (${column.field_type === "boolean" ? "Yes/No" : column.field_type === "number" ? "Number" : column.field_type === "date" ? "Date" : "Text"})` : undefined}
        aria-description={draft ? undefined : display.description}
        aria-invalid={draft && !rowError?.missing && rowError?.fields?.includes(column.id) ? true : undefined}
        aria-describedby={draft && rowError?.fields?.includes(column.id) ? editing ? "ts-row-error" : `ts-draft-message-${column.id}` : undefined}
        data-work-occurrence={view.occurrence}
        data-work-revision={view.revision}
        data-work-entity={unallocated ? undefined : entity}
        data-work-field={unallocated ? undefined : column.id}
        data-unallocated-entity={unallocated ? entity : undefined}
        data-unallocated-field={unallocated ? column.id : undefined}
        data-work-currentness={currentness}
        tabIndex={focusedKey === key || (!focusedEntityVisible && isFirstCell(entity, column)) ? 0 : -1}
        aria-selected={Boolean(rangeSelected) || (!selectionRectangle && focusedKey === key)}
        aria-readonly={!editable}
        title={display.title === display.description ? undefined : display.title ?? undefined}
        onMouseDown={(event) => {
          // A press inside the cell's own editor belongs to that editor: its
          // native caret placement must survive, and it inserts no reference.
          if (cellEditorOwnsPointer(event.target as Element | null)) return;
          tabRunStartRef.current = null;
          // The bar owns the caret and the cell has an address: this click
          // inserts its reference and never moves focus or commits. Cells
          // without one (the entry row, stubs) keep their normal behaviour.
          if (!unallocated && cellInsertsReference(row, column, draft)) {
            event.preventDefault();
            insertReferenceFromCell(event, row, column, draft);
            return;
          }
          if (!unallocated && event.button === 0 && !event.shiftKey && !draft && !editor) {
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            dragSelectRef.current = { anchor: { entity, field: column.id }, moved: false };
            suppressClickRef.current = false;
          }
          if (event.shiftKey && !draft && !editor) event.preventDefault();
        }}
        onMouseEnter={(event) => {
          if (fillDragRef.current) {
            if (event.buttons === 0) { fillDragRef.current = null; fillPreviewRef.current = null; setFillPreview(null); return; }
            updateFillPreviewAt(event.clientX, event.clientY);
            return;
          }
        }}
        onContextMenu={(event) => {
          // The editor and the new row keep the browser's own menu.
          if (draft || unallocated || cellEditorOwnsPointer(event.target as Element | null)) return;
          event.preventDefault();
          openCellMenu(event.clientX, event.clientY, { entity, field: column.id });
        }}
        onClick={(event) => {
          if (cellEditorOwnsPointer(event.target as Element | null)) return;
          // The press above only inserted a reference; the bar keeps the caret.
          if (!unallocated && cellInsertsReference(row, column, draft)) return;
          if (suppressClickRef.current) { suppressClickRef.current = false; setSelectedEntity(entity); return; }
          setSelectedEntity(entity);
          if (event.shiftKey && !draft && !unallocated && focusedKey) {
            const [priorEntity, priorField] = focusedKey.split("\u0000");
            const anchor = boundSelection?.anchor ?? (priorEntity && priorField && priorEntity !== DRAFT_ROW ? { entity: priorEntity, field: priorField } : null);
            // A filter can hide the anchor row. A range must never start from a
            // row that is not displayed, or copy/paste sees an empty rectangle.
            if (anchor && rowIndexByEntity.has(anchor.entity)) extendSelection(anchor, { entity, field: column.id });
            else { setCellSelection(null); focusCell(entity, column.id); }
          } else { setCellSelection(null); focusCell(entity, column.id); }
        }}
        onDoubleClick={() => !unallocated && cellInsertsReference(row, column, draft) ? undefined : draft ? beginDraftEdit(column) : beginEdit(entity, column.id)}
        onFocus={(event) => {
          if (freezeFirstColumn && gridScrollRef.current) scrollCellIntoGridNearest(event.currentTarget, gridScrollRef.current);
          // The bar only ever shows the focused cell instance, so a draft for
          // another cell would become invisible while still holding the user's
          // text. Keep the caret in the bar until it is applied or cancelled.
          if (formulaDraftActive && formulaDraft && formulaDraft.identity !== cellIdentity) {
            // While a submission is pending the bar cannot take focus back;
            // the refusal/accepted path returns it once the input is enabled.
            if (!commitPending) setLocalError("Apply or cancel the formula you are editing before moving to another cell.");
            requestAnimationFrame(() => {
              const input = formulaInputRef.current;
              if (!input || input.disabled || input.readOnly) return;
              input.focus();
            });
            return;
          }
          setSelectedEntity(entity);
          setFocusedKey(key);
          lastCellRef.current = cellRefs.current.get(key) ?? null;
        }}
        onKeyDown={(event) => onCellKeyDown(event, entity, { entity, field: column.id })}
      >
        {editing && editor ? renderCellEditor(editor, column, key, draft) : null}
        {editing && editor ? null : (
          <span className="ts-cell-value" aria-hidden={display.emptyTextMarker ? true : undefined}>{display.text}</span>
        )}
        {fillHandleCorner ? <span
          className="ts-fill-handle"
          aria-hidden="true"
          data-testid="fill-handle"
          onMouseDown={(event) => {
            if (event.button !== 0) return;
            // The handle owns the press: no selection drag, text drag or focus move.
            event.preventDefault();
            event.stopPropagation();
            // The second press of a double-click must not start a fill drag.
            if (event.detail > 1) return;
            const source = selectionRectangle ?? rectangle(coordinate, coordinate);
            fillDragRef.current = { source, startX: event.clientX, startY: event.clientY, identity: collectionIdentity, revision: view?.revision };
            fillPreviewRef.current = null;
            setFillPreview(null);
          }}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => {
            event.stopPropagation();
            const source = selectionRectangle ?? rectangle(coordinate, coordinate);
            if (source.bottom > source.top) {
              announceClipboard("Double-click to fill from one row, or drag the handle to extend a series.", true, true);
              return;
            }
            const bottom = adjacentFillBottom(source, columns.length, (row, column) => {
              const adjacentRow = displayRows[row], adjacentColumn = columns[column];
              return Boolean(adjacentRow && adjacentColumn && cellDisplay(adjacentRow, adjacentColumn).text !== "");
            }, displayRows.length);
            if (bottom !== null) fillDown({ ...source, bottom }, true);
          }}
        /> : null}
        {draft && !editing && rowError?.fields?.includes(column.id) ? <span id={`ts-draft-message-${column.id}`} className={`ts-draft-cell-message ${rowError.missing ? "ts-hint" : "ts-row-error"}`}>{rowError.message}</span> : null}
      </td>
    );
  }

  function isFirstCell(entity: string, column: TableColumn): boolean {
    if (!table) return false;
    const firstRow = displayRows[0];
    if (!firstRow) return entity === DRAFT_ROW && columns[0]?.id === column.id;
    return rowEntity(firstRow) === entity && columns[0]?.id === column.id;
  }

  function renderBriefPanel(): ReactNode {
    if (!view) return null;
    if (!selectedRow) return <div role="tabpanel" id={panelId("brief")} aria-labelledby={tabId("brief")} className="ts-panel ts-brief-panel">
      <h1 className="ts-content-heading">Brief</h1>
      <p className="ts-empty">Add a row in Table to see its linked facts here.</p>
    </div>;
    const entity = rowEntity(selectedRow);
    // The number follows the worksheet address shown in the Table tab.
    const displayIndex = rowIndexByEntity.get(entity);
    return (
      <div role="tabpanel" id={panelId("brief")} aria-labelledby={tabId("brief")} className="ts-panel ts-brief-panel">
        {currentness === "current" ? null : <p className="ts-notice">{freshnessNotice(currentness)}</p>}
        <h1 className="ts-content-heading">Brief</h1>
        <p className="ts-content-meta">{displayIndex === undefined ? "Same record as Table" : `Row ${a1RowNumber(a1RowAxis.indices.get(entity)!, headerRow)} · same record as Table`}</p>
        <div className="ts-brief-layout">
          <section className="ts-brief-facts" aria-labelledby="brief-facts-heading">
            <h2 className="ts-content-heading" id="brief-facts-heading">Linked facts</h2>
            <BriefFacts
              entity={entity}
              occurrence={view.occurrence}
              revision={view.revision}
              currentness={currentness}
              row={selectedRow}
              columns={columns}
            />
          </section>
          {notesField ? <section className="ts-brief-notes" aria-label="Decision notes">
            <h2 className="ts-content-heading">Decision notes</h2>
            <p className="ts-subtle">
              Apply notes to the open work. Saving a copy is a separate action.
            </p>
            <label className="ts-field-label" htmlFor={notesId}>
              Decision notes
            </label>
            <textarea
              id={notesId}
              className="ts-notes"
              data-testid="notes-input"
              rows={5}
              value={notesValue}
              disabled={!notesEditable}
              // Read-only while a commit is pending, so an Apply's outcome
              // never races newer typing.
              readOnly={commitPending}
              aria-describedby={notesEditable ? undefined : `${notesId}-hint`}
              onChange={(event) => {
                setLocalError(null);
                if (view && selectedRow) {
                  const target = { occurrence: view.occurrence, entity: rowEntity(selectedRow) };
                  const value = event.currentTarget.value;
                  setNotesDrafts((drafts) => upsertNotesDraft(drafts, target, value, notesCommitted));
                }
              }}
              onKeyDown={onNotesKeyDown}
            />
            {notesEditable ? null : (
              <p className="ts-hint" id={`${notesId}-hint`}>
                {notesField
                  ? "This notes field is not editable in the current work."
                  : "This work has no notes column to write to."}
              </p>
            )}
            <div className="ts-row-actions">
              <button
                type="button"
                className="ts-button ts-button--primary"
                onClick={() => void applyNotes()}
                disabled={!notesEditable || controlsLocked || !notesDirty || !notesDraftBound}
                title={notesDirty ? undefined : "Change the notes before applying."}
              >
                Apply notes
              </button>
              {notesStale ? (
                <>
                  <span className="ts-hint" role="status">These notes were changed after you started editing. Check them, then keep your draft to apply it.</span>
                  <button type="button" className="ts-button" onClick={keepNotesDraft} disabled={controlsLocked}>Keep my draft</button>
                </>
              ) : <span className="ts-hint">{notesDirty ? "Unapplied notes draft" : "No unapplied notes"}</span>}
            </div>
          </section> : <p className="ts-subtle">This work has no notes column. Brief shows the linked facts for the selected row.</p>}
        </div>
      </div>
    );
  }

  function cleanupTargetLabel(target: FieldTarget): string {
    const displayIndex = rowIndexByEntity.get(target.entity);
    const name = sheetColumns.find(candidate => candidate.id === target.field)?.display_name ?? target.field;
    const row = storedRowFor(target.entity);
    return displayIndex === undefined ? hiddenRowTargetLabel(row ? rowLabel(row, sheetColumns) : "", name) : `Row ${a1RowNumber(a1RowAxis.indices.get(target.entity)!, headerRow)}, ${name}`;
  }

  function renderInteropPanel(): ReactNode {
    if (!view || !table) return null;
    const rows = rowSource(table).allRowsForNow();
    const allFields = rows.flatMap((row) => row.fields.filter((field) => field.editable_scalar === "text").map((field) => field.target));
    const entities = rows.map(rowEntity);
    const keyFields = columns.map((column) => column.id);
    const preview = interop?.cleanupPreview ?? null;
    return <div role="tabpanel" id={panelId("interop")} aria-labelledby={tabId("interop")} className="ts-panel ts-interop">
      <h2 className="ts-content-heading">Import &amp; export</h2>
      <section className="ts-interop-section" aria-label="Import & export changes and warnings">
        <h3 className="ts-content-heading">Changes and warnings</h3>
        {interop?.ledger.length ? <ul className="ts-ledger">{interop.ledger.map((finding, index) => <li key={`${finding.code}-${index}`}><strong>{findingCategoryLabel(finding.category)}</strong>: {findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul> : <p className="ts-empty">No import or export details are available for this work.</p>}
      </section>
      <section className="ts-interop-section" aria-label="Cleanup preview">
        <h3 className="ts-content-heading">Cleanup</h3>
        <p className="ts-subtle">Review the proposed cleanup. Nothing changes until you apply this preview.</p>
        <div className="ts-row-actions">
          <button type="button" className="ts-button" disabled={controlsLocked || allFields.length === 0} onClick={() => witness && void onPreviewTrim(witness, allFields)}>Preview trimming spaces</button>
          <button type="button" className="ts-button" disabled={controlsLocked || entities.length < 2 || keyFields.length === 0} onClick={() => witness && void onPreviewDeduplicate(witness, entities, keyFields)}>Preview removing duplicate rows</button>
        </div>
        {preview ? (
          <div className="ts-preview" data-testid="cleanup-preview">
            <p>{preview.changes.length} cell changes and {preview.removed_entities.length} rows would change.</p>
            {preview.changes.length ? (
              <table className="ts-interop-targets" aria-label="Cleanup targets">
                <thead><tr><th scope="col">Target</th></tr></thead>
                <tbody>{preview.changes.map((change, index) => {
                  return <tr key={`${change.target.entity}-${change.target.field}-${index}`}>
                    <td>{cleanupTargetLabel(change.target)}</td>
                  </tr>;
                })}</tbody>
              </table>
            ) : null}
            <div className="ts-row-actions">
              <button type="button" className="ts-button" onClick={onCancelCleanup}>Cancel preview</button>
              <button type="button" className="ts-button ts-button--primary" disabled={controlsLocked || !witness} onClick={() => witness && !refuseWhileCellDraft("applying a cleanup preview") && void onCommitCleanup(witness, preview.preview_id)}>Apply preview</button>
            </div>
          </div>
        ) : null}
      </section>
      <section className="ts-interop-section" aria-label="Download spreadsheet">
        <h3 className="ts-content-heading">Download</h3>
        <p className="ts-subtle">Prepare a file from your current work. Review what it includes and any changes or warnings before downloading. {PREPARE_XLSX_DESCRIPTION}</p>
        <div className="ts-row-actions">
          <button type="button" className="ts-button" disabled={workFileDownloadLocked} onClick={(event) => void prepareDownload("ro", event.currentTarget)}>Download work file (.ro)</button>
          <button type="button" className="ts-button" disabled={spreadsheetDownloadLocked} aria-describedby={spreadsheetDraftLocked ? spreadsheetDraftLockId : !interop?.metadata ? exportUnavailableId : undefined} onClick={(event) => void prepareDownload("csv", event.currentTarget)}>Prepare CSV</button>
          <button type="button" className="ts-button" disabled={spreadsheetDownloadLocked} aria-describedby={spreadsheetDraftLocked ? spreadsheetDraftLockId : !interop?.metadata ? exportUnavailableId : undefined} onClick={(event) => void prepareDownload("xlsx", event.currentTarget)}>Prepare XLSX</button>
        </div>
        {spreadsheetDraftLocked ? <p className="ts-hint" id={spreadsheetDraftLockId}>Finish or cancel unfinished edits before preparing a CSV or XLSX download.</p> : null}
        {!interop?.metadata ? <p className="ts-hint" id={exportUnavailableId}>CSV downloads the active table. XLSX downloads all supported tables. Summaries and charts are not included. {view.openedFromWorkFile ? "Download the work file to keep these changes." : "Save a copy to keep your work on this device."}</p> : null}
        {interop?.downloadStatus === "failed" ? <p className="ts-dialog-error" role="alert">{interop.downloadError ?? "The download failed; the current work is still open and unsaved changes were preserved."}</p> : null}
      </section>
    </div>;
  }

  function renderSummaryPanel(): ReactNode {
    if (!view) return null;
    const liveWitness: ViewWitness = { occurrence: view.occurrence, revision: view.revision };
    const collection = (key: string) => j4PresentationCatalog?.collections.find((candidate) => candidate.key === key) ?? null;
    const fields = (key: string) => collection(key)?.fields ?? [];
    const choose = (key: keyof KeyedGroupedSumBindingChoice, value: string) => {
      setJ4Binding((current) => {
        if (!current) return current;
        if (key === "ordersCollection") return { ...current, ordersCollection: value, orderLookupKeyField: "", orderQuantityField: "" };
        if (key === "productsCollection") return { ...current, productsCollection: value, productKeyField: "", productCategoryField: "", productPriceField: "" };
        return { ...current, [key]: value };
      });
    };
    const prepare = async () => {
      if (controlsLocked || j4Pending) return;
      setJ4Pending(true);
      setLocalError(null);
      try {
        const catalog = await onPrepareJ4Bindings(liveWitness);
        const first = catalog.collections[0];
        setJ4Catalog(catalog);
        setJ4Binding(first ? {
          ordersCollection: first.key,
          orderLookupKeyField: first.fields[0]?.key ?? "",
          orderQuantityField: first.fields[0]?.key ?? "",
          productsCollection: first.key,
          productKeyField: first.fields[0]?.key ?? "",
          productCategoryField: first.fields[0]?.key ?? "",
          productPriceField: first.fields[0]?.key ?? "",
        } : null);
      } catch (error) {
        setLocalError(explain(error, "Could not read the current table and field names."));
      } finally {
        setJ4Pending(false);
      }
    };
    const create = async () => {
      if (!j4Binding || controlsLocked || j4Pending) return;
      // Publishing the summary advances the revision, so any unapplied editor
      // draft must be resolved first. Returning to Table lets the existing
      // autofocus callbacks retain the draft for correction.
      if (refuseWhileCellDraft("creating a cross-table summary")) return;
      setJ4Pending(true);
      setLocalError(null);
      try {
        await onCreateJ4(liveWitness, j4Binding);
      } finally {
        setJ4Pending(false);
      }
    };
    const selector = (label: string, key: keyof KeyedGroupedSumBindingChoice, values: Array<{ key: string; displayName?: string }>) => (
      <div className="ts-summary-field"><label className="ts-field-label" htmlFor={`j4-${key}`}>{label}</label>
      <select id={`j4-${key}`} value={j4Binding?.[key] ?? ""} onChange={(event) => choose(key, event.currentTarget.value)} disabled={controlsLocked || j4Pending}>
        <option value="">Choose a field</option>
        {values.map((value) => <option key={value.key} value={value.key}>{value.displayName ?? value.key}</option>)}
      </select></div>
    );
    const hasField = (collectionKey: string, fieldKey: string) => fields(collectionKey).some((field) => field.key === fieldKey);
    const bindingReady = Boolean(j4Binding && j4Catalog &&
      [j4Binding.ordersCollection, j4Binding.productsCollection].every(Boolean) &&
      hasField(j4Binding.ordersCollection, j4Binding.orderLookupKeyField) &&
      hasField(j4Binding.ordersCollection, j4Binding.orderQuantityField) &&
      hasField(j4Binding.productsCollection, j4Binding.productKeyField) &&
      hasField(j4Binding.productsCollection, j4Binding.productCategoryField) &&
      hasField(j4Binding.productsCollection, j4Binding.productPriceField));
    const missingDefinitionIds = missingJ4DefinitionIds;
    const hasConfiguredSummary = Boolean(j4Catalog || j4Results.length > 0 || j4DefinitionIds.length > 0);
    return <div role="tabpanel" id={panelId("summary")} aria-labelledby={tabId("summary")} className={`ts-panel ${hasConfiguredSummary ? "ts-summary-panel" : "ts-brief"}`}>
      <section className={hasConfiguredSummary ? "ts-summary-binding" : "ts-card"} aria-label="Cross-table summary setup">
        <h2 className={hasConfiguredSummary ? "ts-content-heading" : "ts-h2"}>Cross-table summary</h2>
        <p className="ts-subtle">Choose the tables and columns to calculate your summary.</p>
        {!j4Catalog ? <button type="button" className="ts-button" onClick={() => void prepare()} disabled={controlsLocked || j4Pending}>{j4Pending ? "Loading names…" : "Choose tables and fields"}</button> : <>
          <div className="ts-summary-fields">
            {selector("Orders table", "ordersCollection", j4PresentationCatalog?.collections ?? j4Catalog.collections)}
            {selector("Order lookup key", "orderLookupKeyField", fields(j4Binding?.ordersCollection ?? ""))}
            {selector("Order quantity", "orderQuantityField", fields(j4Binding?.ordersCollection ?? ""))}
            {selector("Products table", "productsCollection", j4PresentationCatalog?.collections ?? j4Catalog.collections)}
            {selector("Product key", "productKeyField", fields(j4Binding?.productsCollection ?? ""))}
            {selector("Product category", "productCategoryField", fields(j4Binding?.productsCollection ?? ""))}
            {selector("Product price", "productPriceField", fields(j4Binding?.productsCollection ?? ""))}
          </div>
          <p className="ts-hint">Download a work file from Import & export to keep your tables and summaries.</p>
          <button type="button" className="ts-button ts-button--primary" onClick={() => void create()} disabled={controlsLocked || j4Pending || !bindingReady}>{j4Pending ? "Creating…" : "Create cross-table summary"}</button>
        </>}
      </section>
      <section className={hasConfiguredSummary ? "ts-summary-result" : "ts-card"} aria-label="Cross-table summary result">
        <h2 className={hasConfiguredSummary ? "ts-content-heading" : "ts-h2"}>{hasConfiguredSummary
          ? currentness === "pending" ? "Previous grouped result" : resultsNeedAttention ? "Grouped results need attention" : "Current grouped result"
          : "Calculated result"}</h2>
        {resultsNeedAttention && currentness === "current" ? <p className="ts-notice" role="status">Some results need attention. Check the affected summaries.</p> : null}
        {j4Results.length === 0 && j4DefinitionIds.length === 0 ? <p className="ts-empty">No current cross-table result is available. Create a summary after choosing its columns.</p> : null}
        {j4Results.map((result, index) => <div key={result.definitionId} className="ts-preview" data-testid={`j4-result-${index}`}>
          {result.diagnostics.length > 0 ? <><p role="status">{currentness === "pending" ? "This previous result has source issues. Its values are hidden while results update." : "The source data has problems. Group values are hidden until those problems are corrected."}</p><ul className="ts-ledger" aria-label="Summary problems">{result.diagnostics.map((diagnostic, diagnosticIndex) => <li key={`${diagnostic.code}-${diagnosticIndex}`}>{diagnostic.code}: {diagnostic.lookup_key ?? "(no lookup key)"}</li>)}</ul></> : <>
            <p className="ts-content-meta">{currentness === "pending" ? "Previous result" : resultsNeedAttention ? "Current result" : "Complete result"} · {result.groups.length} groups{resultsNeedAttention || currentness === "pending" ? "" : ` · ${currentness === "current" && result.revision === view.revision ? "up to date" : freshnessNotice(currentness)}`}</p>
            <table className="ts-summary-groups" aria-label="Cross-table groups">
              <thead><tr><th scope="col">Product</th><th scope="col">Value</th></tr></thead>
              <tbody>{result.groups.map((group) => <tr key={group.category}><td>{group.category}</td><td>{group.value}</td></tr>)}</tbody>
            </table>
            <div className="ts-row-actions ts-summary-actions"><button type="button" className="ts-button ts-button--primary" onClick={() => createReportFromSummary(result.definitionId, "bar")} disabled={controlsLocked}>Create bar report</button><button type="button" className="ts-button" onClick={() => createReportFromSummary(result.definitionId, "line")} disabled={controlsLocked}>Create line report</button><button type="button" className="ts-button" onClick={() => void onRefreshJ4(liveWitness, result.definitionId)} disabled={controlsLocked || j4Pending}>Refresh summary</button></div>
          </>}
          {result.diagnostics.length > 0 ? <button type="button" className="ts-button" onClick={() => void onRefreshJ4(liveWitness, result.definitionId)} disabled={controlsLocked || j4Pending}>Refresh summary</button> : null}
        </div>)}
        {missingDefinitionIds.length > 0 ? <div className="ts-preview">
          <p className="ts-empty">This summary has no confirmed current result. Refresh it to try again.</p>
          {missingDefinitionIds.map((definitionId) => {
            const index = j4DefinitionIds.indexOf(definitionId);
            return <button key={definitionId} type="button" className="ts-button" onClick={() => void onRefreshJ4(liveWitness, definitionId)} disabled={controlsLocked || j4Pending}>Refresh cross-table summary {index + 1}</button>;
          })}
        </div> : null}
      </section>
    </div>;
  }

  function createReportFromSummary(definitionId: string, type: ReportConfiguration["type"]): void {
    if (hasInvalidReportDraft) {
      setLocalError("Correct the invalid report presentation text before replacing this report.");
      selectTab("report");
      return;
    }
    onCreateReport(definitionId, type);
    selectTab("report");
  }

  function renderReportPanel(): ReactNode {
    if (!view) return null;
    const reportSourceHasDiagnostics = Boolean(report && j4Results.some((candidate) =>
      candidate.definitionId === report.definitionId && candidate.revision === view.revision && candidate.diagnostics.length > 0,
    ));
    const result = report && j4Results.find((candidate) =>
      candidate.definitionId === report.definitionId &&
      candidate.revision === view.revision &&
      candidate.diagnostics.length === 0,
    );
    const reportSourceHasNoCurrentResult = Boolean(report &&
      j4DefinitionIds.includes(report.definitionId) &&
      missingJ4DefinitionIds.includes(report.definitionId));
    const update = (patch: Partial<NonNullable<typeof report>>) => {
      if (report) {
        setReportRenderReady(false);
        onUpdateReport({ ...report, ...patch });
      }
    };
    const textValue = (field: ReportPresentationTextField): string =>
      activeReportTextDraft?.values[field] ?? report?.[field] ?? "";
    const textViolation = (field: ReportPresentationTextField) =>
      reportPresentationTextLimitViolation(field, textValue(field));
    const updateText = (field: ReportPresentationTextField, value: string): void => {
      if (!report || !view) return;
      if (reportPresentationTextLimitViolation(field, value)) {
        setReportTextDraft((current) => ({
          occurrence: view.occurrence,
          definitionId: report.definitionId,
          type: report.type,
          values: {
            ...(current && current.occurrence === view.occurrence && current.definitionId === report.definitionId && current.type === report.type
              ? current.values
              : {}),
            [field]: value,
          },
        }));
        return;
      }
      setReportTextDraft((current) => {
        if (!current || current.occurrence !== view.occurrence || current.definitionId !== report.definitionId || current.type !== report.type) return current;
        const { [field]: _discarded, ...remaining } = current.values;
        return Object.keys(remaining).length > 0 ? { ...current, values: remaining } : null;
      });
      update({ [field]: value });
    };
    const exportPng = async () => {
      if (!report || !result || controlsLocked) return;
      if (hasInvalidReportDraft) {
        setLocalError("Correct the invalid report presentation text before exporting PNG.");
        return;
      }
      if (!onExportReportPng({ occurrence: view.occurrence, revision: view.revision }, report)) return;
      const canvas = reportCanvasRef.current;
      if (!canvas || canvas.dataset.reportReady !== "true") {
        setLocalError("The current report image could not be rendered, so no PNG was downloaded.");
        return;
      }
      const encodingFailed = "The current report image could not be encoded, so no PNG was downloaded.";
      // The save is requested before encoding finishes, so it already counts
      // as work in progress while the PNG is being produced.
      const png = new Promise<Blob>((resolve, reject) => {
        try {
          canvas.toBlob((blob) => {
            if (!blob || blob.type !== "image/png" || blob.size === 0) reject(new Error(encodingFailed));
            else resolve(blob);
          }, "image/png");
        } catch {
          reject(new Error(encodingFailed));
        }
      });
      hostFiles.saveFile("tachiko-sheet-report.png", png).catch((error: unknown) => {
        setLocalError(error instanceof Error && error.message ? error.message : encodingFailed);
      });
    };
    const removeReport = () => {
      if (!onRemoveReport()) return;
      setReportTextDraft(null);
      window.setTimeout(() => document.getElementById(tabId("report"))?.focus(), 0);
    };
    const reportLayoutState = !report ? "empty" : !result ? "stale" : "configured";
    return <div role="tabpanel" id={panelId("report")} aria-labelledby={tabId("report")} className="ts-panel ts-report-panel">
      <section className="ts-report-composition" aria-label="Current report">
        <h1 className="ts-content-heading">Current report</h1>
        <div className={`ts-report-layout ts-report-layout--${reportLayoutState}`}>
        <div className="ts-report-settings">
          {!report ? <p className="ts-empty">Create a bar or line report from a current cross-table result.</p> : <>
            {!result ? <p role="status">{currentness === "pending"
              ? "Updating… — the report is unavailable until previous results are confirmed."
              : reportSourceHasDiagnostics
                ? "This summary needs attention. Correct the source data to see the report. Previous chart values are hidden."
                : currentness === "current" && reportSourceHasNoCurrentResult
                  ? "This summary has no confirmed current result. Refresh it to try again. Previous chart values are hidden."
                  : "This report source is not current. Refresh the cross-table summary before viewing or sharing it, or remove this report configuration before saving."}</p> : null}
            <div className="ts-report-controls">
              {(["title", "categoryLabel", "valueLabel"] as const).map((field) => {
                const labels = { title: "Title", categoryLabel: "Category label", valueLabel: "Value label" };
                const ids = { title: "report-title", categoryLabel: "report-category-label", valueLabel: "report-value-label" };
                const violation = textViolation(field);
                const errorId = `${ids[field]}-error`;
                return <div key={field}>
                  <label className="ts-field-label" htmlFor={ids[field]}>{labels[field]}</label>
                  <input id={ids[field]} value={textValue(field)} onChange={(event) => updateText(field, event.currentTarget.value)} disabled={controlsLocked} aria-invalid={violation ? true : undefined} aria-describedby={violation ? errorId : undefined} />
                  {violation ? <p id={errorId} className="ts-subtle" role="status">{labels[field]} must be {violation.limit} Unicode code points or fewer ({violation.length} entered). This value has not been applied.</p> : null}
                </div>;
              })}
              <label className="ts-check"><input type="checkbox" checked={report.legendVisible} onChange={(event) => update({ legendVisible: event.currentTarget.checked })} disabled={controlsLocked} /> Show legend</label>
            </div>
          </>}
        </div>
        <div className="ts-report-document">
          {report && result ? <>
            <h2 className="ts-report-document-heading">Complete current group result</h2>
            <dl className="ts-report-data" aria-label="Current report data">
              {result.groups.map((group) => <div key={group.category}><dt>{group.category}</dt><dd>{group.value}</dd></div>)}
              <div className="ts-report-currentness"><dt>Results</dt><dd>{currentness === "current" && result.revision === view.revision ? "up to date" : freshnessNotice(currentness)}</dd></div>
            </dl>
            <p className="ts-subtle ts-report-output-note">This {report.type} report shows the complete current summary. It does not store a separate copy of the values.</p>
            {result.groups.length === 0 ? <p role="status">No groups in the current result.</p> : null}
            <div role="region" aria-label="Report chart" tabIndex={0} className="ts-report-scroll"><ReportCanvas key={reportRenderKey} canvasRef={reportCanvasRef} report={report} groups={result.groups} onRenderState={onReportRenderState} /></div>
            {!reportCanvasReady ? <p role="status">The current report image could not be rendered. PNG export is unavailable.</p> : null}
            {hasInvalidReportDraft ? <p role="status">Correct the invalid report presentation text before saving or exporting. The current report has not been changed.</p> : null}
            <button type="button" className="ts-button ts-button--primary" onClick={exportPng} disabled={controlsLocked || !reportCanvasReady || hasInvalidReportDraft}>Export current PNG</button>
          </> : null}
        </div>
        {report ? <div className="ts-report-remove">
          <button type="button" className="ts-button ts-button--ghost" onClick={removeReport} disabled={controlsLocked}>Remove report</button>
          <p className="ts-subtle">This removes only the report configuration{hasInvalidReportDraft ? " and discards the uncommitted presentation text" : ""}. Table data and the cross-table definition stay available.</p>
        </div> : null}
        </div>
      </section>
    </div>;
  }

  function renderWorkbook(): ReactNode {
    if (!view || !table) return null;
    return (
      <div className="ts-workbook" data-testid={openingRowsLoading ? "opening-window" : "project-ready"} aria-busy={busy}>
        {renderToolbar()}
        <nav className="ts-work-context" aria-label="Workbook actions" inert={openingRowsLoading}>
          <div className="ts-actions ts-view-commands" role="group" aria-label="View commands">
            <span className="ts-field-label">View</span>
            <button type="button" className="ts-button" aria-pressed={Boolean(gridSettings.freezeFirstColumn)} onClick={() => updateGridSettings(current => ({ ...current, freezeFirstColumn: !current.freezeFirstColumn }))}>Freeze First Column</button>
          </div>
          <div className="ts-context-table">
            <label className="ts-field-label" htmlFor="ts-active-table">Table</label>
            <select id="ts-active-table" value={view.table.collection.key} onChange={(event) => void selectCollection(event.currentTarget.value)} title={rowDraftActive ? "Add or discard the new row first." : undefined} disabled={controlsLocked || cellDraftActive || formulaDraftActive || rowDraftActive}>
              {view.collections.map((collection) => <option key={collection.key} value={collection.key}>{names.table(collection.id) ?? collection.display_name}</option>)}
            </select>
          </div>
          {onDuplicateTable && supportsDuplicateTable ? <div className="ts-actions ts-context-commands">
            <button
              type="button"
              ref={duplicateTriggerRef}
              className="ts-button"
              disabled={columnChangesBlocked}
              aria-describedby={controlsLocked ? lockNoteId : undefined}
              title={!controlsLocked && columnChangesBlocked ? "Finish the current input before duplicating a sheet." : undefined}
              onClick={(event) => {
                if (columnChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
                duplicateTriggerRef.current = event.currentTarget;
                setDuplicateOpen(true);
              }}
            >Duplicate sheet…</button>
          </div> : null}
        </nav>
        <div className="ts-tabs" role="tablist" aria-label="Workbook views" onKeyDown={onTabListKeyDown}>
          <span className="ts-views-label" aria-hidden="true">Views</span>
          <button type="button" role="tab" id={tabId("table")} aria-selected={tab === "table"} aria-controls={panelId("table")} tabIndex={tab === "table" ? 0 : -1} className={tab === "table" ? "ts-tab ts-tab--active" : "ts-tab"} onClick={() => selectTab("table")}>Table</button>
          <button type="button" role="tab" id={tabId("summary")} aria-selected={tab === "summary"} aria-controls={panelId("summary")} tabIndex={tab === "summary" ? 0 : -1} className={tab === "summary" ? "ts-tab ts-tab--active" : "ts-tab"} onClick={() => selectTab("summary")}>Cross-table summary</button>
          <button type="button" role="tab" id={tabId("report")} aria-selected={tab === "report"} aria-controls={panelId("report")} tabIndex={tab === "report" ? 0 : -1} className={tab === "report" ? "ts-tab ts-tab--active" : "ts-tab"} onClick={() => selectTab("report")}>Report</button>
          <button type="button" role="tab" id={tabId("brief")} aria-selected={tab === "brief"} aria-controls={panelId("brief")} tabIndex={tab === "brief" ? 0 : -1} className={tab === "brief" ? "ts-tab ts-tab--active" : "ts-tab"} onClick={() => selectTab("brief")}>Brief</button>
          <button type="button" role="tab" id={tabId("interop")} aria-selected={tab === "interop"} aria-controls={panelId("interop")} tabIndex={tab === "interop" ? 0 : -1} className={tab === "interop" ? "ts-tab ts-tab--active" : "ts-tab"} onClick={() => selectTab("interop")}>Import & export</button>
        </div>
        {rowDraftActive && tab !== "table" ? <div className="ts-entry-actions">
          <span className="ts-hint">Add or discard the new row first.</span>
          <button type="button" className="ts-button" disabled={controlsLocked} onClick={() => { setTab("table"); if (columns[0]) focusDraftAfterRender(columns[0].id, completionIntent()); }}>Review new row</button>
        </div> : null}
        {controlsLocked ? (
          <p className="ts-hint ts-operation-notice" id={lockNoteId} role="note">
            {currentness === "unknown" ? openingLoadFailed ? "Press Enter to refresh and apply your draft, or Escape to cancel it." : "The current work is not confirmed. Use Refresh to recheck it before editing."
              : openingRowsLoading ? "Loading the remaining rows. You can edit loaded cells."
              : "An operation is in progress; editing is disabled until it finishes."}
          </p>
        ) : null}
        <div className="ts-workspace" role="tabpanel" id="ts-table-workspace" tabIndex={-1} aria-labelledby={tableTabId(view.table.collection.key)} onKeyDown={onWorkspaceTableKeyDown}>
          <div className="ts-workbook-panel-slot ts-workbook-table-slot">
            {tab === "table" ? renderTablePanel() : null}
          </div>
          <div className="ts-workbook-panel-slot ts-workbook-secondary-slot">
            {tab === "table" ? null : tab === "summary" ? renderSummaryPanel() : tab === "report" ? renderReportPanel() : tab === "brief" ? renderBriefPanel() : renderInteropPanel()}
          </div>
        </div>
        <footer className="ts-workspace-footer" inert={openingRowsLoading}>
          <div ref={tableTabsRef} className="ts-tabs" role="tablist" aria-label="Sheets" onKeyDown={onTableTabsKeyDown}
            onDragOver={event => {
              if (!tableDragRef.current || tableTabChangesBlocked) return;
              const copy = isMacPlatform() ? event.altKey : event.ctrlKey;
              if (copy ? !canCopyTableTab : !onMoveTable) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = copy ? "copy" : "move";
            }} onDrop={dropTableTab}>
            {view.collections.map((collection, index) => {
              const active = collection.key === view.table.collection.key;
              const name = names.table(collection.id) ?? collection.display_name;
              return <button key={collection.key} type="button" role="tab" id={tableTabId(collection.key)}
                aria-label={tableTabName(name, index, view.collections.length)} aria-selected={active} aria-controls="ts-table-workspace"
                tabIndex={active ? 0 : -1} className={active ? "ts-tab ts-table-tab ts-tab--active" : "ts-tab ts-table-tab"} title={name}
                draggable={!tableTabChangesBlocked && (!!onMoveTable || canCopyTableTab)}
                onDragStart={event => {
                  if (!witness || tableTabChangesBlocked || props.appearancePreference.getSnapshot().composing) { event.preventDefault(); return; }
                  tableDragRef.current = { key: collection.key, witness };
                  event.dataTransfer.effectAllowed = onMoveTable && canCopyTableTab ? "copyMove" : onMoveTable ? "move" : "copy";
                  event.dataTransfer.setData("application/x-tachiko-sheet-tab", collection.key);
                }}
                onDragEnd={() => { tableDragRef.current = null; }}
                onContextMenu={event => { event.preventDefault(); openTableMenu(collection, event.clientX, event.clientY); }}
                onDoubleClick={() => { if (onRenameTable && witness && !columnChangesBlocked && (!names.table(collection.id) || importedSheetLifecycle)) setRenameTable({ key: collection.key, name, witness }); }}
                onKeyDown={event => {
                  if (!witness || tableTabChangesBlocked || isComposingEvent(event)) return;
                  if (event.key === "F2" && onRenameTable && (!names.table(collection.id) || importedSheetLifecycle)) { event.preventDefault(); setRenameTable({ key: collection.key, name, witness }); }
                  else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); openTableMenu(collection, rect.left, rect.top); }
                }}
                onClick={() => void selectCollection(collection.key)}>{name}</button>;
            })}
            <button type="button" className="ts-tab" aria-label="Add sheet"
              disabled={!onAddTable || (!!interop?.metadata && !importedSheetLifecycle) || columnChangesBlocked || commitPending || modalInteractionOpen}
              title={interop?.metadata && !importedSheetLifecycle ? "Adding sheets to imported work is not available yet." : "Add sheet (Shift+F11)"}
              onClick={() => void addSheet()}>+</button>
            {hasTableMenu ? <button type="button" className="ts-tab" aria-label="Sheet actions" aria-haspopup="menu" title="Sheet actions"
              disabled={tableTabChangesBlocked}
              onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                openTableMenu(view.table.collection, rect.left, rect.top);
              }}>…</button> : null}
          </div>
          <div className="ts-workbook-status">{renderStatusStrip()}
            <div className="ts-grid-zoom" role="group" aria-label="Grid zoom">
              <button type="button" aria-label="Zoom out grid" disabled={gridZoom === 50} onClick={() => stepGridZoom(-10)}>−</button>
              <input type="range" aria-label="Grid zoom percentage" min="50" max="200" step="5" value={gridZoom} onChange={event => setGridZoom(Number(event.target.value))} />
              <button type="button" aria-label="Zoom in grid" disabled={gridZoom === 200} onClick={() => stepGridZoom(10)}>+</button>
              <output aria-live="polite">{gridZoom}%</output>
              <button type="button" aria-label="Reset grid zoom" onClick={() => setGridZoom(100)}>Reset</button>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  function openTableMenu(collection: WorkbookView["collections"][number], x: number, y: number) {
    if (!hasTableMenu || !witness || tableTabChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
    setTableMenu({ key: collection.key, id: collection.id, name: names.table(collection.id) ?? collection.display_name, x, y, witness });
  }

  function dropTableTab(event: ReactDragEvent<HTMLDivElement>) {
    const drag = tableDragRef.current;
    tableDragRef.current = null;
    if (!drag || !view) return;
    event.preventDefault();
    const copy = isMacPlatform() ? event.altKey : event.ctrlKey;
    const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>(".ts-table-tab");
    const next = Array.from(tabs).findIndex(tab => {
      const rect = tab.getBoundingClientRect();
      return event.clientX < rect.left + rect.width / 2;
    });
    const slot = next < 0 ? tabs.length : next;
    const from = view.collections.findIndex(collection => collection.key === drag.key);
    if (from < 0 || drag.witness.occurrence !== view.occurrence || drag.witness.revision !== view.revision) return;
    const toIndex = copy || slot <= from ? slot : slot - 1;
    if (copy || from !== toIndex) void changeTableTab(drag.witness, drag.key, toIndex, copy);
  }

  async function changeTableTab(target: ViewWitness, key: string, toIndex: number, copy: boolean) {
    if (!view || tableTabChangesBlocked || props.appearancePreference.getSnapshot().composing) return;
    const source = view.collections.find(collection => collection.key === key);
    if (!source) return;
    setLocalError(null);
    try {
      if (copy && onDuplicateTable && canCopyTableTab) {
        const name = names.table(source.id) ?? source.display_name;
        const used = new Set(view.collections.flatMap(collection => [collection.display_name, names.table(collection.id) ?? collection.display_name]).map(name => name.toLowerCase()));
        let number = 2;
        while (used.has(`${name} (${number})`.toLowerCase())) number += 1;
        const generation = focusIntentRef.current;
        const result = await onDuplicateTable(target, key, `${name} (${number})`, undefined, toIndex);
        if (result.kind === "confirmed") {
          duplicateFocusIntentRef.current = generation;
          setTab("table");
        } else if (result.kind === "refused") setLocalError(result.message);
      } else if (!copy && onMoveTable) {
        const result = await onMoveTable(target, key, toIndex);
        if (result.kind === "refused") setLocalError(result.message);
      }
    } catch (cause) {
      setLocalError(explain(cause, "The sheet change could not be confirmed. Refresh to check the current work."));
    }
  }

  async function addSheet(): Promise<void> {
    if (interop?.metadata && !importedSheetLifecycle) {
      setLocalError("Adding sheets to imported work is not available yet.");
      return;
    }
    if (!view || !witness || !onAddTable || columnChangesBlocked || rowCommandPendingRef.current || editor || modalInteractionOpen || props.appearancePreference.getSnapshot().composing) return;
    const used = new Set(view.collections.map(collection => (names.table(collection.id) ?? collection.display_name).toLowerCase()));
    let number = view.collections.length + 1;
    while (used.has(`sheet ${number}`)) number += 1;
    const intent = { ...completionIntent(), occurrence: view.occurrence, source: view.table.collection.key };
    rowCommandPendingRef.current = true;
    setCommitPending(true);
    setLocalError(null);
    try {
      const result = await onAddTable(witness, `Sheet ${number}`, [{ name: "A", field_type: "text", required: false }]);
      if (result.kind === "confirmed") {
        setAddSheetFocus(intent);
        setTab("table");
      } else if (result.kind === "refused") setLocalError(result.message);
    } catch (cause) {
      setLocalError(explain(cause, "The sheet could not be added. Refresh to check the current work."));
    } finally {
      rowCommandPendingRef.current = false;
      setCommitPending(false);
    }
  }

  function onAddSheetKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
    if (event.key !== "F11" || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented ||
      isComposingEvent(event) || props.appearancePreference.getSnapshot().composing || editor || modalInteractionOpen) return false;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]') ||
      !target.closest('[role="grid"], [role="tablist"][aria-label="Sheets"]')) return false;
    event.preventDefault();
    if (!event.repeat) void addSheet();
    return true;
  }

  function tableTabId(key: string): string { return `ts-table-tab-${encodeURIComponent(key)}`; }

  async function switchTableAt(index: number, focusTab: boolean): Promise<void> {
    const collection = view?.collections[index];
    const origin = document.activeElement;
    if (!collection || !await selectCollection(collection.key)) return;
    window.requestAnimationFrame(() => {
      const target = document.getElementById(tableTabId(collection.key));
      if (target?.getAttribute("aria-selected") !== "true") return;
      // Do not overtake a newer focus destination while the Worker replies.
      if (focusTab && document.activeElement === origin) target.focus({ preventScroll: true });
      else if (!focusTab && origin && !origin.isConnected && document.activeElement === document.body) {
        document.getElementById("ts-table-workspace")?.focus({ preventScroll: true });
      }
    });
  }

  function onTableTabsKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (onAddSheetKeyDown(event)) return;
    if (!view || isComposingEvent(event) || props.appearancePreference.getSnapshot().composing) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    const index = view.collections.findIndex(collection => tableTabId(collection.key) === (event.target as HTMLElement).id);
    if (index < 0) return;
    const next = tableTabIndex(event.key, index, view.collections.length);
    if (next === null) return;
    event.preventDefault();
    void switchTableAt(next, true);
  }

  function onWorkspaceTableKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (onAddSheetKeyDown(event)) return;
    if (!view || !isTableSwitchShortcut(event) || event.defaultPrevented || isComposingEvent(event) ||
      props.appearancePreference.getSnapshot().composing || editor !== null || modalInteractionOpen) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')) return;
    const index = view.collections.findIndex(collection => collection.key === view.table.collection.key);
    const next = tableTabIndex(event.key, index, view.collections.length);
    if (next === null) return;
    event.preventDefault();
    void switchTableAt(next, false);
  }

  function onTabListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const tabs: ActiveTab[] = ["table", "summary", "report", "brief", "interop"];
    const focused = (event.target as HTMLElement).id;
    const index = Math.max(0, tabs.findIndex((name) => tabId(name) === focused));
    selectTab(tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length]!);
  }

  function selectTab(next: ActiveTab): void {
    setTab(next);
    document.getElementById(tabId(next))?.focus();
  }

  function revealFocusedResult(target: HTMLElement, scrollport: HTMLElement, tablePanel: HTMLElement): void {
    const portRect = scrollport.getBoundingClientRect();
    const clipRect = tablePanel.getBoundingClientRect();
    const portTop = portRect.top + scrollport.clientTop;
    const portBottom = portTop + scrollport.clientHeight;
    const clipTop = clipRect.top + tablePanel.clientTop;
    const clipBottom = clipTop + tablePanel.clientHeight;
    const visible = { top: Math.max(portTop, clipTop), bottom: Math.min(portBottom, clipBottom) };
    if (visible.bottom <= visible.top) return;
    const targetRect = target.getBoundingClientRect();
    const delta = focusRevealScrollDelta({ top: targetRect.top, bottom: targetRect.bottom }, visible);
    if (delta === 0) return;
    const maximum = Math.max(0, scrollport.scrollHeight - scrollport.clientHeight);
    const next = focusRevealNextScrollTop(scrollport.scrollTop, delta, maximum);
    if (next !== scrollport.scrollTop) scrollport.scrollTop = next;
  }

  function scheduleFocusedResultReveal(target: HTMLElement): void {
    if (target.closest(".ts-workspace-footer, .ts-sales-tip, .ts-grid-scroll, [role='grid'], .ts-notes, .ts-cell-editor, [contenteditable='true']")) return;
    const shell = shellRef.current;
    const composition = target.closest<HTMLElement>(".ts-table-composition");
    const tablePanel = target.closest<HTMLElement>(".ts-table-panel");
    const resultsPane = target.closest<HTMLElement>(".ts-results-pane");
    const isShowResults = target.closest(".ts-results-show") !== null;
    if (!shell || !composition || !tablePanel || (!resultsPane && !isShowResults)) return;
    const expectedViewKey = composition.dataset.focusRevealViewKey;
    if (!expectedViewKey) return;
    if (resultsFocusRevealFrameRef.current !== null) window.cancelAnimationFrame(resultsFocusRevealFrameRef.current);
    resultsFocusRevealFrameRef.current = window.requestAnimationFrame(() => {
      resultsFocusRevealFrameRef.current = null;
      const currentShell = shellRef.current;
      const stillCurrent = focusRevealStillCurrent({
        targetConnected: target.isConnected && Boolean(currentShell?.contains(target)),
        targetIsActive: target.ownerDocument.activeElement === target,
        compositionConnected: composition.isConnected,
        compositionIsCurrent: Boolean(currentShell && currentShell.querySelector(".ts-table-composition") === composition &&
          composition.dataset.focusRevealViewKey === expectedViewKey && composition.closest(".ts-table-panel") === tablePanel && tablePanel.isConnected),
      });
      if (!stillCurrent) return;
      if (window.innerWidth < 1024) {
        revealFocusedResult(target, composition, tablePanel);
        return;
      }
      if (resultsPane?.isConnected) revealFocusedResult(target, resultsPane, tablePanel);
      revealFocusedResult(target, composition, tablePanel);
    });
  }

  if (props.reloadRequired) {
    return (
      <div className="ts-app" data-view="reload-required" role="alert">
        <main className="ts-home">
          <section className="ts-card" aria-label="Reload required">
            <h1 className="ts-h2">Reload required</h1>
            <p className="ts-dialog-error">{message ?? LOCAL_RUNTIME_RELOAD_REQUIRED_MESSAGE}</p>
            <button type="button" className="ts-button ts-button--primary" onClick={() => window.location.reload()}>
              Reload page
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div
      ref={shellRef}
      className="ts-app"
      data-view={view ? "workbook" : "home"}
      data-sales-entry-tip={salesEntryTip ? `${salesEntryTip.collection}.${salesEntryTip.field}` : undefined}
      data-sales-catalog-layout={view && salesCatalogLayoutEligible(view, salesCatalogLayout) ? "true" : undefined}
      onCompositionStartCapture={beginAppearanceComposition}
      onCompositionEndCapture={scheduleAppearanceCompositionEnd}
      onFocusCapture={(event) => {
        const request = historyFocusRequestRef.current;
        const destination = event.target;
        if (destination instanceof HTMLElement) {
          scheduleFocusedResultReveal(destination);
          if (request && !request.settled && destination !== request.initiator && historyFocusDestinationIsUsable(destination, shellRef.current)) {
            const updated = { ...request, userDestination: destination };
            historyFocusRequestRef.current = updated;
            setHistoryFocusRequest(updated);
          }
        }
      }}
      onPointerDownCapture={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        clearOwnedSharedPointer(heldPointerOwnerRef);
        const button = holdSharedButton(event.target);
        if (button) heldPointerOwnerRef.current = { button, pointerId: event.pointerId };
      }}
      onPointerOverCapture={(event) => {
        const owner = heldPointerOwnerRef.current;
        if (!owner || event.pointerId !== owner.pointerId || !event.isPrimary || (event.buttons & 1) !== 1) return;
        if (sharedButtonFromTarget(event.target) !== owner.button) return;
        if (sharedButtonIsEligible(owner.button)) owner.button.setAttribute("data-ts-held", "");
        else clearOwnedSharedPointer(heldPointerOwnerRef, event.pointerId);
      }}
      onPointerOutCapture={(event) => {
        const owner = heldPointerOwnerRef.current;
        const button = sharedButtonFromTarget(event.target);
        const next = event.relatedTarget;
        if (!owner || !button || owner.button !== button || owner.pointerId !== event.pointerId || !event.isPrimary) return;
        if (next instanceof Node && button.contains(next)) return;
        button.removeAttribute("data-ts-held");
        if ((event.buttons & 1) !== 1) clearOwnedSharedPointer(heldPointerOwnerRef, event.pointerId);
      }}
      onKeyDownCapture={(event) => {
        if (!event.defaultPrevented && (event.key === "Enter" || event.key === " ")) holdSharedButton(event.target);
      }}
      onKeyUpCapture={(event) => {
        if (event.key === "Enter" || event.key === " ") releaseSharedKeyboardButton(event.target, heldPointerOwnerRef);
      }}
      onClickCapture={(event) => releaseSharedButton(event.target, heldPointerOwnerRef)}
      onBlurCapture={(event) => releaseSharedButton(event.target, heldPointerOwnerRef)}
    >
      {errorMessage && !closeSaveErrorIsInline && !copyErrorIsInline && !importErrorIsInline && !downloadErrorIsInline ? (
        <div className="ts-error" role="alert">
          {errorMessage}
        </div>
      ) : null}
      {view ? renderWorkbook() : renderHome()}
      {tableMenu && view && witness && tableMenu.witness.occurrence === witness.occurrence ? <div ref={tableMenuRef} role="menu" aria-label="Sheet actions" tabIndex={-1} className="ts-cell-menu" style={{ left: Math.max(8, Math.min(tableMenu.x, window.innerWidth - 240)), bottom: Math.max(8, window.innerHeight - tableMenu.y), maxHeight: tableMenu.y - 8, zIndex: 1000 }} onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          setTableMenu(null);
          document.getElementById(tableTabId(tableMenu.key))?.focus();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const offset = event.key === "ArrowDown" ? 1 : -1;
          event.preventDefault();
          items[(index + offset + items.length) % items.length]?.focus();
        }
      }}>
        <button type="button" role="menuitem" className="ts-cell-menu-item" disabled={!onRenameTable || (!!names.table(tableMenu.id) && !importedSheetLifecycle)} title={!onRenameTable ? "Renaming sheets is not available." : names.table(tableMenu.id) && !importedSheetLifecycle ? "Renaming imported sheets is not available yet." : undefined} onClick={() => { setTableMenu(null); if (onRenameTable && !columnChangesBlocked) setRenameTable({ key: tableMenu.key, name: tableMenu.name, witness: tableMenu.witness }); }}>Rename sheet…</button>
        {onMoveTable ? ([-1, 1] as const).map(offset => {
          const toIndex = tableMenuIndex + offset;
          return <button key={offset} type="button" role="menuitem" className="ts-cell-menu-item"
            disabled={tableTabChangesBlocked || tableMenuIndex < 0 || toIndex < 0 || toIndex >= view.collections.length}
            onClick={() => {
              setTableMenu(null);
              document.getElementById(tableTabId(tableMenu.key))?.focus();
              void changeTableTab(tableMenu.witness, tableMenu.key, toIndex, false);
            }}>Move {offset < 0 ? "left" : "right"}</button>;
        }) : null}
        {canCopyTableTab ? <button type="button" role="menuitem" className="ts-cell-menu-item" disabled={tableTabChangesBlocked || tableMenuIndex < 0}
          onClick={() => {
            setTableMenu(null);
            document.getElementById(tableTabId(tableMenu.key))?.focus();
            void changeTableTab(tableMenu.witness, tableMenu.key, tableMenuIndex + 1, true);
          }}>Duplicate</button> : null}
        {onDeleteTable ? <button type="button" role="menuitem" className="ts-cell-menu-item" disabled={(view?.collections.length ?? 0) <= 1} title={(view?.collections.length ?? 0) <= 1 ? "Keep at least one sheet in this work." : undefined} onClick={() => { setTableMenu(null); if (!columnChangesBlocked) setDeleteTable({ key: tableMenu.key, name: tableMenu.name, witness: tableMenu.witness }); }}>Delete sheet…</button> : null}
        {(view?.collections.length ?? 0) <= 1 ? <span className="ts-hint">Keep at least one sheet in this work.</span> : null}
        {names.table(tableMenu.id) && !importedSheetLifecycle ? <span className="ts-hint">Renaming imported sheets is not available yet.</span> : null}
      </div> : null}
      {renameTable && onRenameTable ? <RenameTableDialog onDraftChange={setRenameTableDraftActive} initialName={renameTable.name} composing={() => props.appearancePreference.getSnapshot().composing} onRename={name => onRenameTable(renameTable.witness, renameTable.key, name)} onClose={() => { const key = renameTable.key; setRenameTable(null); setRenameTableDraftActive(false); requestAnimationFrame(() => document.getElementById(tableTabId(key))?.focus()); }} /> : null}
      {shortcutHelp ? <ShortcutHelpDialog mac={isMacPlatform()} desktop={import.meta.env.MODE === "desktop"} onClose={closeShortcutHelp} /> : null}
      {deleteTable && onDeleteTable ? <DeleteTableDialog name={deleteTable.name} onDelete={() => onDeleteTable(deleteTable.witness, deleteTable.key)} onClose={() => { const key = deleteTable.key; setDeleteTable(null); requestAnimationFrame(() => {
        const target = document.getElementById(tableTabId(key))
          ?? tableTabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
          ?? gridScrollRef.current?.querySelector<HTMLElement>('td[tabindex="0"]');
        target?.focus();
      }); }} /> : null}
      {columnDialog ? <ColumnDialog state={columnDialog} onSubmit={submitColumn} onCancel={() => finishColumnDialog()} onComplete={(confirmed, focusInside) => finishColumnDialog(confirmed, confirmed, focusInside)} composing={() => props.appearancePreference.getSnapshot().composing} /> : null}
      {newTableOpen && onNewTable ? <NewTableDialog onCreate={async (name, columns) => {
        const generation = focusIntentRef.current;
        const created = await onNewTable(name, columns);
        if (created) newTableFocusIntentRef.current = generation;
        return created;
      }} onSuccess={() => setNewTableOpen(false)} onDraftChange={setNewTableDraftActive} onCancel={() => { setNewTableOpen(false); requestAnimationFrame(() => newTableTriggerRef.current?.focus()); }} /> : null}
      {rangeTableDialog ? <Modal label="Create table" variant="save" onCancel={cancelRangeTable} dismissDisabled={commitPending}>
        <form onSubmit={event => {
          event.preventDefault();
          void createRangeTable(new FormData(event.currentTarget).has("hasHeader"));
        }}>
          <div className="ts-dialog-intro"><h2 className="ts-h2">Create table</h2><p>Selected range: {rangeTableDialog.label}</p></div>
          <div className="ts-dialog-field"><label><input type="checkbox" name="hasHeader" disabled={commitPending} /> My table has headers</label></div>
          {rangeTableDialog.error ? <p className="ts-dialog-error" role="alert">{rangeTableDialog.error}</p> : null}
          <div className="ts-dialog-actions">
            <button type="button" className="ts-button" disabled={commitPending} onClick={cancelRangeTable}>Cancel</button>
            <button type="submit" className="ts-button ts-button--primary" data-autofocus="true" disabled={commitPending}>Create table</button>
          </div>
        </form>
      </Modal> : null}
      {duplicateOpen && onDuplicateTable && view && witness ? <DuplicateTableDialog
        tableName={names.table(view.table.collection.id) ?? view.table.collection.display_name}
        composing={() => props.appearancePreference.getSnapshot().composing}
        onDuplicate={async (name) => {
          const generation = focusIntentRef.current;
          // Imported headings live in the import's metadata, not in Work's
          // fields; the copy keeps the names this table shows.
          const columnNames = copyColumnNames(view.table.columns, field => names.column(view.table.collection.id, field));
          const result = await onDuplicateTable(witness, view.table.collection.key, name, columnNames);
          if (duplicateLanding(result).switchToTable) {
            duplicateFocusIntentRef.current = generation;
            // The copy is active on the Table panel; land there from any tab.
            setTab("table");
          }
          return result;
        }}
        onSuccess={() => setDuplicateOpen(false)}
        onDraftChange={setDuplicateDraftActive}
        onCancel={() => { setDuplicateOpen(false); requestAnimationFrame(() => duplicateTriggerRef.current?.focus()); }}
      /> : null}
      {ruleDialog && onSetColumnConstraint && view && witness && table
        && ruleDialog.collection === table.collection.id && ruleDialog.occurrence === view.occurrence ? (() => {
        const column = columns.find(item => item.id === ruleDialog.field);
        if (!column) return null;
        const trigger = ruleDialog.trigger;
        const restore = () => requestAnimationFrame(() => { if (trigger.isConnected) withAppFocus(() => trigger.focus()); });
        return <ColumnRuleDialog
          column={column}
          composing={() => props.appearancePreference.getSnapshot().composing}
          onSubmit={input => onSetColumnConstraint(witness, table.collection.key, column.id, input)}
          onSuccess={confirmed => { setRuleDialog(null); if (confirmed) setColumnAnnouncement(`Rule updated for ${column.display_name}. Undo restores it.`); restore(); }}
          onCancel={() => { setRuleDialog(null); restore(); }}
        />;
      })() : null}
      {alignmentDialog && view && witness && table && onSetColumnAlignment
        && alignmentDialog.collection === table.collection.id && alignmentDialog.occurrence === view.occurrence ? (() => {
        const column = columns.find(item => item.id === alignmentDialog.field);
        if (!column) return null;
        const trigger = alignmentDialog.trigger;
        const restore = () => requestAnimationFrame(() => { if (trigger.isConnected) withAppFocus(() => trigger.focus()); });
        return <ColumnAlignmentDialog columnName={column.display_name} alignment={column.style?.alignment ?? null}
          composing={() => props.appearancePreference.getSnapshot().composing}
          onSubmit={alignment => onSetColumnAlignment(witness, table.collection.key, column.id, alignment)}
          onSuccess={confirmed => { setAlignmentDialog(null); if (confirmed) setColumnAnnouncement(`Alignment updated for ${column.display_name}. Undo restores it.`); restore(); }}
          onCancel={() => { setAlignmentDialog(null); restore(); }} />;
      })() : null}
      {formatDialog && view && witness && table
        && formatDialog.collection === table.collection.id && formatDialog.occurrence === view.occurrence ? (() => {
        const column = columns.find(item => item.id === formatDialog.field);
        if (!column || (column.field_type !== "number" && column.field_type !== "date")) return null;
        const trigger = formatDialog.trigger;
        const restore = () => requestAnimationFrame(() => { if (trigger.isConnected) withAppFocus(() => trigger.focus()); });
        return <ColumnFormatDialog
          columnName={column.display_name}
          format={column.number_format}
          dateFormat={column.field_type === "date" ? (column.date_format ?? "iso") : undefined}
          composing={() => props.appearancePreference.getSnapshot().composing}
          onSubmit={format => onSetColumnNumberFormat!(witness, table.collection.key, column.id, format)}
          onSubmitDate={format => onSetColumnDateFormat!(witness, table.collection.key, column.id, format)}
          onSuccess={confirmed => { setFormatDialog(null); if (confirmed) setColumnAnnouncement(`Format updated for ${column.display_name}. Undo restores it.`); restore(); }}
          onCancel={() => { setFormatDialog(null); restore(); }}
        />;
      })() : null}
      {formatCellsDialog && formatCellsDialog.identity === collectionIdentity && onSetCellStyle ? (() => {
        const { trigger, position, collection, witness: openedAt, rows, fields, numberFields, numberResetFields, numberFormat, numberUnavailable } = formatCellsDialog;
        const close = () => {
          setFormatCellsDialog(null);
          requestAnimationFrame(() => withAppFocus(() => {
            if (trigger.isConnected) trigger.focus();
            else focusCell(position.entity, position.field);
          }));
        };
        return <FormatCellsDialog
          numberFormat={numberFormat} canResetNumberFormat={numberResetFields.length > 0}
          numberUnavailable={numberUnavailable}
          numberColumnCount={numberFields.length}
          composing={() => props.appearancePreference.getSnapshot().composing}
          onStyles={changes => onSetCellStyle(openedAt, collection, rows, fields, changes)}
          onNumber={format => onSetColumnNumberFormat!(openedAt, collection, format === null ? numberResetFields : numberFields, format)}
          onCancel={close}
          onSuccess={confirmed => {
            if (confirmed) {
              if (cellSelection) setWidthSelectionRebind({ identity: collectionIdentity, revision: openedAt.revision });
              setColumnAnnouncement("Format updated.");
            }
            close();
          }}
        />;
      })() : null}
      {deleteName !== null ? <Modal variant="close" label="Delete copy" onCancel={cancelDelete} dismissDisabled={deletePending}>
        <div className="ts-dialog-intro"><h2 ref={deletePendingFocusRef} className="ts-h2" tabIndex={deletePending || deleteError !== null ? 0 : -1}>Delete “{deleteName}”?</h2><p>This deletes the saved copy from this device. It cannot be undone.</p></div>
        {deleteError ? <p role="alert" className="ts-dialog-error">{deleteError}</p> : null}
        <div className="ts-dialog-actions">
          <button type="button" className="ts-button" data-autofocus="true" onClick={cancelDelete} disabled={deletePending}>Cancel</button>
          <button type="button" className="ts-button ts-button--danger" onClick={() => void deleteCopy()} disabled={deletePending || controlsLocked}>Delete</button>
        </div>
      </Modal> : null}
      {copyOpen ? (
        <Modal variant="save" label="Save a copy" onCancel={closeCopyDialog} dismissDisabled={copyPending}>
          <div className="ts-dialog-intro">
            <h2 className="ts-h2">Save a copy</h2>
            {copyReason ? <p className="ts-subtle">{copyReason}</p> : null}
            <p className="ts-subtle">{hostCopy.createCopyScope}<br />It does not update an existing one.</p>
          </div>
          <div className="ts-dialog-field">
            <label className="ts-field-label" htmlFor={copyNameId}>Copy name</label>
            <input
              id={copyNameId}
              className="ts-text-input"
              ref={copyNameInputRef}
              data-autofocus="true"
              value={copyName}
              readOnly={copyPending}
              aria-describedby={copyError ? copyErrorId : undefined}
              onChange={(event) => {
                setCopyError(null);
                setCopyName(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !isComposingEvent(event)) {
                  event.preventDefault();
                  void createCopy();
                }
              }}
            />
          </div>
          {rowDraftActive ? <p className="ts-hint">Add or discard the new row first. Cancel to return to your draft.</p> : null}
          {copyError ? (
            <p className="ts-dialog-error" id={copyErrorId} role="alert">
              {copyError}
            </p>
          ) : null}
          <div className="ts-dialog-actions">
            <button
              type="button"
              className="ts-button"
              onClick={closeCopyDialog}
              disabled={copyPending}
            >
              Cancel
            </button>
            <button
              type="button"
              className="ts-button ts-button--primary"
              onClick={() => void createCopy()}
              disabled={copyPending || copyName.trim() === "" || hasInvalidReportDraft || rowDraftActive}
              aria-busy={copyPending}
            >
              {copyPending ? "Working…" : "Create copy"}
            </button>
          </div>
        </Modal>
      ) : null}
      {interop?.importInspection ? (
        <Modal variant="import" label="Review import preview" onCancel={cancelImport} dismissDisabled={importPending}>
          <div className="ts-dialog-intro">
            <h2
              ref={importPendingFocusRef}
              className="ts-h2"
              tabIndex={interop.importInspection.source.ledger.length || importPending || Boolean(importError) ? 0 : -1}
              data-autofocus={interop.importInspection.source.ledger.length ? "true" : undefined}
            >Review import preview</h2>
            <p className="ts-subtle">{interop.importInspection.name}: {interop.importInspection.source.sheets.length} sheet(s). {interop.importInspection.format === "xlsx" ? "Review column types. Auto keeps source types when possible." : "Check each column's type before importing. Suggested: Number for plain numbers, Date for YYYY-MM-DD dates, otherwise Text."}</p>
            {(() => {
              const csv = interop?.importInspection?.csv;
              if (!csv) return null;
              const reread = (delimiter: CsvDelimiter, encoding: CsvEncoding) => void inspectSpreadsheet(spreadsheetFileRef.current, { delimiter, encoding });
              return <><div className="ts-import-csv">
                <label className="ts-summary-field">
                  <span className="ts-field-label">Separator</span>
                  <select aria-label="Separator" value={csv.delimiter} disabled={importPending || controlsLocked} onChange={(event) => reread(event.currentTarget.value as CsvDelimiter, csv.encoding)}>
                    {(Object.keys(CSV_DELIMITER_LABELS) as CsvDelimiter[]).map((value) => <option key={value} value={value}>{CSV_DELIMITER_LABELS[value]}</option>)}
                  </select>
                </label>
                <label className="ts-summary-field">
                  <span className="ts-field-label">Text encoding</span>
                  <select aria-label="Text encoding" value={csv.encoding} disabled={importPending || controlsLocked} onChange={(event) => reread(csv.delimiter, event.currentTarget.value as CsvEncoding)}>
                    {(Object.keys(CSV_ENCODING_LABELS) as CsvEncoding[]).map((value) => <option key={value} value={value}>{CSV_ENCODING_LABELS[value]}</option>)}
                  </select>
                </label>
              </div>
              {csv.encoding !== "utf-8" && csv.samples.length ? <div className="ts-import-encoding-check">
                <p className="ts-hint">This file is not UTF-8, so it was read as {CSV_ENCODING_LABELS[csv.encoding]}. Check that these lines look right, or choose another Text encoding.</p>
                <ul aria-label="Lines with non-English text">{csv.samples.map((line, index) => <li key={index}>{line}</li>)}</ul>
              </div> : null}</>;
            })()}
          </div>
          <div className="ts-dialog-scroll">
            {(() => {
              // Changes, losses and refusals stay in view; notes that only
              // confirm faithful reading are available on request.
              const ledger = interop.importInspection.source.ledger;
              const attention = ledger.filter((finding) => finding.blocking || !INFORMATIONAL_FINDINGS.has(finding.category));
              // Work leaves a recognised Total row out unless asked; the choice
              // stays visible once made, when the finding is gone.
              const keepSummaryRows = interop.importInspection.keepSummaryRows === true;
              const summaryChoice = keepSummaryRows || ledger.some((finding) => finding.code === "summary_row_excluded");
              return <>
                {summaryChoice ? <div className="ts-dialog-field ts-import-summary-choice"><label>
                  <input type="checkbox" checked={keepSummaryRows} disabled={importPending || controlsLocked}
                    onChange={(event) => {
                      carriedImportTypesRef.current = importChoice?.basis === importSuggestions ? { file: spreadsheetFileRef.current, choice: importChoice } : null;
                      void inspectSpreadsheet(spreadsheetFileRef.current, { keepSummaryRows: event.currentTarget.checked });
                    }} />
                  {" "}Keep the Total row as data
                </label></div> : null}
                {attention.length ? <ul className="ts-ledger" aria-label="Import preview changes and warnings">{attention.map((finding, index) => <li key={`${finding.code}-${index}`}>{finding.location}: {findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul> : <p className="ts-hint ts-dialog-success">Nothing in this file needs your attention before import.</p>}
              </>;
            })()}
            <div className="ts-import-columns">{interop.importInspection.source.sheets.map((sheet, sheetIndex) => <section key={sheet.name}><h3 className="ts-h2">{sheet.name}</h3>{sheet.rows.length ? <div className="ts-import-preview-scroll"><table className="ts-import-preview" aria-label={`First rows of ${sheet.name}`}><thead><tr>{sheet.columns.map((column, columnIndex) => <th key={columnIndex} scope="col">{column.name}</th>)}</tr></thead><tbody>{sheet.rows.slice(0, 5).map((row, rowIndex) => <tr key={rowIndex}>{sheet.columns.map((_, columnIndex) => <td key={columnIndex}>{sourcePreviewText(row[columnIndex]?.value)}</td>)}</tr>)}</tbody></table><p className="ts-hint">{sheet.rows.length > 5 ? `First 5 of ${sheet.rows.length.toLocaleString("en-US")} rows` : `${sheet.rows.length} row${sheet.rows.length === 1 ? "" : "s"}`}</p></div> : null}{sheet.columns.map((column, columnIndex) => <label className="ts-import-column" key={column.name}>{column.name}{importSuggestions[sheetIndex]?.[columnIndex] === "number" ? <span className="ts-import-suggested"> · Number suggested from its values</span> : null}<select value={importTypes[sheetIndex]?.[columnIndex] ?? "text"} disabled={importPending} onChange={(event) => { const nextType = event.currentTarget.value as ImportColumnType | "auto"; setImportChoice((current) => chooseImportType(current, importSuggestions, sheetIndex, columnIndex, nextType)); }}>
              {importFormat === "xlsx" && supportsAutoImport(sheet.rows, columnIndex) ? <option value="auto">Keep as in Excel</option> : null}
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="boolean">Boolean</option>
              <option value="date">Date</option>
            </select>{importFormat === "xlsx" && importTypes[sheetIndex]?.[columnIndex] === "auto" && mixesNumbersAndText(sheet.rows, columnIndex) ? <span className="ts-hint">Numbers stay numbers and text stays text, as in your file.</span> : null}</label>)}</section>)}</div>
            {(() => {
              const notes = interop.importInspection.source.ledger.filter((finding) => !finding.blocking && INFORMATIONAL_FINDINGS.has(finding.category));
              return notes.length ? <details className="ts-import-notes"><summary>Import details ({notes.length})</summary><ul className="ts-ledger" aria-label="Import details">{notes.map((finding, index) => <li key={`${finding.code}-${index}`}>{finding.location}: {findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul></details> : null;
            })()}
          </div>
          {importErrorMessage ? <p className="ts-dialog-error ts-dialog-error--import" role="alert">{importErrorMessage}</p> : null}
          <div className="ts-dialog-actions"><button type="button" className="ts-button" onClick={cancelImport} disabled={importPending}>Cancel</button><button ref={importRetryButtonRef} type="button" className="ts-button ts-button--primary" data-autofocus={interop.importInspection.source.ledger.length ? undefined : "true"} onClick={() => void importCandidate()} disabled={controlsLocked || importPending} aria-busy={importPending}>Import file</button></div>
        </Modal>
      ) : null}
      {downloadFormat ? <Modal variant="review" label="Confirm download" onCancel={cancelDownload} dismissDisabled={busy}>
        <div className="ts-dialog-intro">
          <h2 ref={downloadPendingFocusRef} className="ts-h2" tabIndex={0} data-autofocus="true">Review and download {downloadFormat === "ro" ? "work file (.ro)" : downloadFormat.toUpperCase()}</h2>
          <p>The file has been prepared. {hostCopy.exportConsent}</p>
          {downloadFormat === "ro" ? <p>Includes tables, values, formulas and summaries. Downloading does not save a copy on this device or allow unsaved work to close.</p> : null}
        </div>
        <div className="ts-dialog-scroll">
          {downloadFormat === "ro" ? downloadOmissions.length > 0 ? <>
            <h3 className="ts-content-heading">Not included in this file</h3>
            <ul className="ts-ledger" aria-label="Not included in this file">{downloadOmissions.map((omission) => <li key={omission} data-loss-category="lossy_on_export">{omission}</li>)}</ul>
          </> : <p className="ts-hint">This work has no attached spreadsheet file or report settings to leave out.</p> : interop?.ledger.length ? <ul className="ts-ledger" aria-label="Export changes and warnings">{interop.ledger.map((finding, index) => <li key={`${finding.code}-${index}`}><strong>{findingCategoryLabel(finding.category)}</strong>: {((location) => location ? <><span className="ts-ledger-location">{location}</span>: </> : null)(findingLocation(finding.location,
                (collection) => names.table(collection) ?? view?.collections.find((summary) => summary.id === collection)?.display_name,
                (collection, field) => (table?.collection.id === collection ? names.column(collection, field) : null)
                  ?? ledgerColumns?.collections.find((summary) => summary.id === collection)?.fields.find((column) => column.id === field)?.displayName, finding.code))}{findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul> : <p className="ts-hint ts-dialog-success">No changes or losses were reported for this file.</p>}
        </div>
        <div className="ts-dialog-actions">
          <button type="button" className="ts-button" disabled={busy} onClick={cancelDownload}>Cancel</button>
          <button type="button" className="ts-button ts-button--primary" disabled={busy} onClick={() => void confirmDownload(downloadFormat)}>{closeOpen ? "Download and close" : "Download"}</button>
        </div>
      </Modal> : null}
      {closeOpen && !copyOpen && !savedClose && !downloadFormat ? (() => {
        const closeSaveReason = closeSaveUnavailableReason({ saveStatus, currentness, busy: controlsLocked, workFileSaveUnavailableReason: view?.openedFromWorkFile ? workFileSaveUnavailableReason : null }, cellDraftActive || formulaDraftActive || rowDraftActive || anyNotesDraft || hasInvalidReportDraft);
        return (
        <Modal variant="close" label="Unsaved work" onCancel={keepEditing}>
          <div className="ts-dialog-intro">
            <h2 className="ts-h2">Unsaved work</h2>
            <p>This work has changes that are not saved. Keep editing to return to the sheet, or close without saving.</p>
            {closeSaveError ? <p className="ts-dialog-error" role="alert">{closeSaveError}</p> : null}
            {closeSaveReason ? <p className="ts-hint" id={closeSaveUnavailableId}>{closeSaveReason}</p> : null}
          </div>
          <div className="ts-dialog-actions">
            <button type="button" className="ts-button" ref={keepEditingButtonRef} data-autofocus="true" onClick={keepEditing}>
              Keep editing
            </button>
            {view?.openedFromWorkFile ? <button type="button" className="ts-button" disabled={workFileDownloadLocked} onClick={(event) => { invalidateCloseSaveIntent(); setCloseOpen(false); void prepareDownload("ro", event.currentTarget); }}>Download work file (.ro)</button> : null}
            <span className="ts-close-save-action">
              <button type="button" className="ts-button ts-button--primary" onClick={() => { keepEditingButtonRef.current?.focus(); void saveWork(true); }} disabled={closeSaveReason !== null} aria-describedby={closeSaveReason ? closeSaveUnavailableId : undefined}>
                Save
              </button>
              <button type="button" className="ts-button" ref={closeSaveButtonRef} onClick={() => openCopyDialog(true)} disabled={closeSaveReason !== null} aria-describedby={closeSaveReason ? closeSaveUnavailableId : undefined}>
                Save a copy…
              </button>
            </span>
            <button type="button" className="ts-button ts-button--danger" onClick={() => void closeWork()} disabled={saveStatus === "saving"}>
              Close without saving
            </button>
          </div>
        </Modal>
        );
      })() : null}
      {printing > 0 && table ? <PrintTable
        tableName={names.table(table.collection.id) ?? table.collection.display_name}
        columns={columns}
        rows={displayRows}
        totals={printHasTotals ? printTotals : undefined}
        totalsNote={printTotalsNote}
        viewStatus={rowViewStatusText(columns, gridSettings, displayRows.length, rowSource(table).total)}
      /> : null}
    </div>
  );
}

function currentnessLabel(currentness: SheetShellProps["currentness"], resultsNeedAttention = false): string {
  if (currentness === "current") return resultsNeedAttention ? "Results need attention" : "Up to date";
  if (currentness === "pending") return "Updating…";
  return "Needs refresh";
}

function freshnessNotice(currentness: SheetShellProps["currentness"]): string {
  return currentness === "pending"
    ? "These values are being updated; wait for confirmation before editing."
    : "These values could not be confirmed. Refresh before editing.";
}

function saveLabel(saveStatus: SheetShellProps["saveStatus"]): string {
  switch (saveStatus) {
    case "saving":
      return "Saving…";
    case "saved":
      return "Saved on this device";
    case "failed":
      return "Save failed";
    default:
      return "Not saved yet";
  }
}

function workStateLabel(dirty: boolean): string {
  return dirty ? "Edited — not saved" : "Unchanged";
}

function outcomeLabel(outcome: SheetShellProps["outcome"]): string {
  if (outcome === "pending") return "Applying changes…";
  if (outcome === "unknown") return "Outcome needs review";
  return "";
}

const INFORMATIONAL_FINDINGS = new Set<string>(["native_equivalent", "preserved_readable"]);

function explain(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) return `${fallback} (Details: ${error.message})`;
  return fallback;
}
