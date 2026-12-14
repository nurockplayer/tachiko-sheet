/** Table tab filters and their mapping to Work's stored sort request. */
import type { ViewFilter } from "../../public/core-kit/runtime/protocol.js";
import type { StoredSortRequest } from "../contracts.js";
import { cellDisplay } from "./field-display.js";
import { fieldForColumn, rowEntity, type TableColumn, type TableRow } from "./projection-access.js";

export type RowViewComparison = "=" | "<>" | "<" | "<=" | ">" | ">=";
export type RowViewFilter =
  | { field: string; kind: "contains"; text: string }
  | { field: string; kind: "values"; values: readonly string[] }
  | { field: string; kind: "number"; op: RowViewComparison; value: number }
  | { field: string; kind: "date"; op: RowViewComparison; value: string };

export interface RowViewSettings {
  filters?: readonly RowViewFilter[];
  /** Rows just added or edited while a filter is active; visible until it changes. */
  kept?: ReadonlySet<string>;
  /** Column id → CSS px. A view width, never part of the work file. */
  widths?: Readonly<Record<string, number>>;
  /** Session-only per collection; never sent to Work or stored in .ro/XLSX. */
  freezeFirstColumn?: boolean;
}

export function storedSortRequest(
  revision: string,
  collection: string,
  field: string,
  direction: "asc" | "desc",
  { filters, kept }: Pick<RowViewSettings, "filters" | "kept">,
): StoredSortRequest {
  return {
    type: "sort_table",
    expected_revision: revision,
    collection,
    sort: [{ field, direction, text_order: "natural" }],
    ...(filters?.length ? { filters: filters.map((filter): ViewFilter => {
      switch (filter.kind) {
        case "contains": return { kind: "display_contains", field: filter.field, value: filter.text };
        case "values": return { kind: "display_in", field: filter.field, values: [...filter.values] };
        case "number": return { ...filter, kind: "number_compare" };
        case "date": return { ...filter, kind: "date_compare" };
      }
    }), ...(kept?.size ? { keep_entities: [...kept] } : {}) } : {}),
  };
}

/** The narrowest and widest a column may be dragged, in CSS px. */
export const COLUMN_WIDTH_MIN = 48;
export const COLUMN_WIDTH_MAX = 800;

/** A dragged width is a whole number of CSS pixels inside the allowed range. */
export function clampColumnWidth(px: number): number {
  const rounded = Math.round(px);
  if (!Number.isFinite(rounded)) return COLUMN_WIDTH_MIN;
  return Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, rounded));
}

/** Convert Work's 1/256-character widths using Excel's seven-pixel digit. */
export function columnWidthToPx(units: number): number {
  return Math.trunc((units / 256) * 7 + 5);
}

export function columnWidthToUnits(px: number): number {
  return Math.min(65280, Math.max(1, Math.ceil(Math.max(0, (px - 5) / 7) * 256)));
}

/** Set one column's width; an unchanged width returns the same settings object. */
export function rowViewWithWidth(settings: RowViewSettings, field: string, px: number): RowViewSettings {
  const width = clampColumnWidth(px);
  if (settings.widths?.[field] === width) return settings;
  return { ...settings, widths: { ...settings.widths, [field]: width } };
}

/**
 * The width a double-click fits: the header plus its filter marker and
 * menu, or the widest cell text, plus the cell padding and its border.
 */
export function autoFitWidth(texts: readonly string[], header: string, measure: (text: string) => number): number {
  let widest = measure(header) + 28;
  for (const text of texts) widest = Math.max(widest, measure(text));
  return clampColumnWidth(widest + 22);
}

/** View settings scoped to one work occurrence; the record survives a missing projection. */
export interface RowViewRecord {
  occurrence: string | null;
  byCollection: Record<string, RowViewSettings>;
}

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const NO_KEPT: ReadonlySet<string> = new Set();

/** True when the pasted block would run past the last row the filter shows. */
export function pastePastVisibleRows(startRow: number, pastedRows: number, visibleRows: number): boolean {
  return startRow + pastedRows > visibleRows;
}

/**
 * The publish/add-rows paste route addresses the stored order, so a paste that
 * would extend past the displayed rows cannot carry display-order mapping.
 * Refuse the whole paste whenever a filter is active.
 */
export function rowViewPasteRefusal(
  settings: Pick<RowViewSettings, "filters">,
  startRow: number,
  pastedRows: number,
  visibleRows: number,
): string | null {
  if (!pastePastVisibleRows(startRow, pastedRows, visibleRows)) return null;
  return settings.filters?.length ? "Clear the filter to paste past the visible rows." : null;
}

/**
 * Keep the installed view settings while a projection is temporarily missing.
 * Only a different, confirmed occurrence (a replaced work) clears them.
 */
export function rowViewRecordForOccurrence(current: RowViewRecord, occurrence: string | null | undefined): RowViewRecord {
  if (!occurrence || current.occurrence === occurrence) return current;
  return { occurrence, byCollection: {} };
}

/**
 * Drop settings that point at a column which no longer exists, so restoring
 * the column (Undo) cannot silently revive a filter. A renamed column
 * keeps its id and therefore its settings.
 */
export function rowViewSettingsForColumns(settings: RowViewSettings, columnIds: ReadonlySet<string>): RowViewSettings {
  const filters = settings.filters?.filter(filter => columnIds.has(filter.field));
  const dropFilter = filters?.length !== settings.filters?.length;
  const keptWidths = settings.widths
    ? Object.fromEntries(Object.entries(settings.widths).filter(([field]) => columnIds.has(field)))
    : undefined;
  const dropWidths = keptWidths !== undefined && Object.keys(keptWidths).length !== Object.keys(settings.widths!).length;
  if (!dropFilter && !dropWidths) return settings;
  return {
    ...settings,
    filters: dropFilter ? (filters?.length ? filters : undefined) : settings.filters,
    kept: dropFilter ? undefined : settings.kept,
    widths: dropWidths ? (Object.keys(keptWidths!).length > 0 ? keptWidths : undefined) : settings.widths,
  };
}

/** Apply a filter; changing or clearing it discards kept rows. */
export function rowViewSettingsForFilter(settings: RowViewSettings, field: string, next: RowViewFilter | null): RowViewSettings {
  if (next?.kind === "contains") next = next.text.trim() ? { ...next, text: next.text.trim() } : null;
  const previous = settings.filters?.find(filter => filter.field === field);
  const canonical = (filter: RowViewFilter | null | undefined) => JSON.stringify(filter?.kind === "values" ? { ...filter, values: [...filter.values].sort() } : filter ?? null);
  if (canonical(previous) === canonical(next)) return settings;
  const filters = [...(settings.filters ?? []).filter(filter => filter.field !== field), ...(next ? [next] : [])];
  return { ...settings, filters: filters.length ? filters : undefined, kept: undefined };
}

/**
 * Identity of the displayed membership. A different filter remaps display
 * addresses, so anything
 * anchored to them (a rectangular selection) is invalid once this changes.
 */
export function rowViewDisplaySignature(settings: Pick<RowViewSettings, "filters">): string {
  return JSON.stringify([...(settings.filters ?? [])].sort((a, b) => a.field < b.field ? -1 : a.field > b.field ? 1 : 0).map(item => item.kind === "values" ? { ...item, values: [...item.values].sort() } : item));
}

/**
 * Keep a confirmed insertion visible under the active filter, like an edited
 * row. Without a filter the row is visible anyway, so nothing is kept.
 */
export function rowViewKeepingRows(settings: RowViewSettings, entities: readonly string[]): RowViewSettings {
  if (!settings.filters?.length || entities.length === 0) return settings;
  const kept = new Set(settings.kept);
  for (const entity of entities) kept.add(entity);
  return { ...settings, kept };
}

/**
 * Paste and clear target the displayed rows, skipping filtered-out rows.
 */
export function rowViewBlockRows(rows: readonly TableRow[], startRow: number, height: number): TableRow[] {
  return rows.slice(startRow, startRow + height);
}

export type RowViewFilterKeyAction = "apply" | "cancel" | null;

/**
 * Keys for the Filter… input. Enter applies and Escape cancels, but an IME
 * composition key (isComposing, or the 229 legacy keyCode) does neither.
 * Enter is handled on the input itself: the menu's implicit form submission
 * does not fire, although its Apply button still submits the form.
 */
export function rowViewFilterKeyAction(event: { key: string; composing?: boolean; keyCode?: number }): RowViewFilterKeyAction {
  if (event.composing === true || event.keyCode === 229) return null;
  if (event.key === "Enter") return "apply";
  if (event.key === "Escape") return "cancel";
  return null;
}

/**
 * Filter rows for display in their stored order. The grid owns the draft row.
 */
export function rowViewOrder(
  rows: readonly TableRow[],
  columns: readonly TableColumn[],
  settings: RowViewSettings = {},
): TableRow[] {
  const filters = (settings.filters ?? []).flatMap(filter => {
    const column = columns.find(item => item.id === filter.field);
    return column ? [{ filter, column }] : [];
  });
  const kept = settings.kept ?? NO_KEPT;
  return rows.filter(row => kept.has(rowEntity(row)) || filters.every(({ filter, column }) => matchesFilter(row, column, filter)));
}

export function rowViewValueChoices(rows: readonly TableRow[], column: TableColumn, limit = 200): { values: string[]; truncated: boolean } {
  const values = [...new Set(rows.map(row => cellDisplay(row, column).text))].sort((a, b) => a === "" ? (b === "" ? 0 : -1) : b === "" ? 1 : COLLATOR.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0));
  return { values: values.slice(0, limit), truncated: values.length > limit };
}

/** What a condition's draft still needs. Text kept from Contains can be a partial date, which the date box shows as empty. */
export function rowViewConditionError(fieldType: string, text: string): string | null {
  if (fieldType === "date") return /^\d{4}-\d{2}-\d{2}$/.test(text) ? null : "Enter a date.";
  return text.trim() && Number.isFinite(Number(text)) ? null : "Enter a number.";
}

/** Whether every value on offer is checked, so the filter would hide nothing. A checked value an edit has since removed doesn't count. */
export function rowViewChoicesAllChecked(choices: { values: readonly string[]; truncated: boolean }, checked: readonly string[]): boolean {
  return !choices.truncated && choices.values.every(value => checked.includes(value));
}

function matchesFilter(row: TableRow, column: TableColumn, filter: RowViewFilter): boolean {
  const display = cellDisplay(row, column).text;
  if (filter.kind === "contains") return display.trim().toLowerCase().includes(filter.text.trim().toLowerCase());
  if (filter.kind === "values") return filter.values.includes(display);
  const field = fieldForColumn(row, column.id);
  if (isBlank(row, column, field === null)) return false;
  const calculated = field?.calculated;
  const result = calculated
    ? calculated.status === "value" ? calculated.result ?? { kind: "number" as const, value: calculated.value } : null
    : field?.stored;
  if (result?.kind !== filter.kind) return false;
  const value = result.value;
  if (result.kind === "number" && !Number.isFinite(value)) return false;
  switch (filter.op) {
    case "=": return value === filter.value;
    case "<>": return value !== filter.value;
    case "<": return value < filter.value;
    case "<=": return value <= filter.value;
    case ">": return value > filter.value;
    case ">=": return value >= filter.value;
  }
}

function isBlank(row: TableRow, column: TableColumn, missing: boolean): boolean {
  if (row.blank_fields?.includes(column.id)) return true;
  if (missing) return true;
  const field = fieldForColumn(row, column.id);
  if (field?.blank === true) return true;
  return !field?.formula && field?.stored?.kind === "text" && field.stored.value === "";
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

export function updateGridViewRecord(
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

export function rowViewHistoryChange(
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
