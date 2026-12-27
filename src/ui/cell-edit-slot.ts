import type { CellEdit, FieldTarget } from "../contracts.js";
import { FORMULA_BAR_GUIDANCE } from "./clipboard.js";
import { parseBooleanDraft, scalarEditOf, seedTextOf } from "./field-display.js";
import { fieldForColumn, rowEntity, type TableColumn, type TableRow } from "./projection-access.js";
import { supportsOptional } from "./column-requiredness.js";

export interface CellEditSlot {
  target: FieldTarget;
  kind: "auto" | "text" | "number" | "date" | "boolean";
  original: string;
  blank: boolean;
  formula: boolean;
  required: boolean;
}

/** UI edit address, never a fabricated FieldProjection. Missing is not blank. */
export function cellEditSlot(row: TableRow, column: TableColumn): CellEditSlot | null {
  const field = fieldForColumn(row, column.id);
  if (field) return field.editable_scalar ? {
    target: field.target, kind: field.editable_scalar, original: seedTextOf(field), blank: false, formula: Boolean(field.formula), required: column.required,
  } : null;
  if (blankCellEditable(row, column)) {
    return { target: { entity: rowEntity(row), field: column.id }, kind: column.field_type as CellEditSlot["kind"], original: "", blank: true, formula: false, required: false };
  }
  return null;
}

export function blankCellEditable(row: TableRow, column: TableColumn): boolean {
  return !column.required && (supportsOptional(column.field_type) || column.field_type === "auto") &&
    row.blank_fields?.includes(column.id) === true;
}

/** Choices for the cell editor: an allowed-values column's declared values. Work still validates the commit. */
export function cellEditorOptions(column: TableColumn): readonly string[] {
  return column.constraint?.kind === "text_literal_set" ? column.constraint.values : [];
}

/** All choices until the typed text narrows them; an exact choice keeps the full list visible. */
export function cellOptionMatches(options: readonly string[], value: string): readonly string[] {
  const needle = value.trim().toLocaleLowerCase();
  if (!needle || options.includes(value)) return options;
  return options.filter(option => option.toLocaleLowerCase().includes(needle));
}

export interface CellOptionsUi { open: boolean; index: number; navigated?: boolean }
export type CellOptionsKeyAction = { kind: "move"; ui: CellOptionsUi } | { kind: "pick"; index: number } | { kind: "close" } | null;

/** Keys the choice list owns; any other key (and Enter/Escape with no list) keeps the editor's own handling. */
export function cellOptionsKeyAction(key: string, ui: CellOptionsUi, count: number): CellOptionsKeyAction {
  if (count === 0) return null;
  if (key === "ArrowDown") return { kind: "move", ui: { open: true, index: ui.open ? Math.min(ui.index + 1, count - 1) : 0 } };
  if (key === "ArrowUp") return { kind: "move", ui: { open: true, index: ui.open ? Math.max(ui.index - 1, 0) : count - 1 } };
  if (key === "Enter" && ui.open && ui.index >= 0 && ui.index < count) return { kind: "pick", index: ui.index };
  if (key === "Escape" && ui.open) return { kind: "close" };
  return null;
}

export function cellEditorUnchanged(slot: CellEditSlot, original: string, raw: string): boolean {
  return raw === original || (slot.blank && raw === "");
}

/** Empty clipboard input on an authoritative blank is unchanged, not empty Text.
 * Plain text carries no presence: copying/cutting explicit empty Text (Empty)
 * serializes as "". In the native edit path, pasting it into optional Text
 * normalizes Empty to Blank via emptyCellEdit; required Text stays empty Text.
 * The caller validates the whole rectangle and cap before omitting no-op slots.
 * Boolean tokens have already been validated and folded by routePaste. */
export function pastedCellEdit(slot: CellEditSlot, raw: string, native = false): CellEdit | null {
  if (native && raw === "") return emptyCellEdit(slot);
  if (slot.blank && raw === "") return null;
  return { target: slot.target, input: slot.kind === "boolean" ? { kind: "boolean", value: raw === "true" } : scalarEditOf(slot.kind, raw) };
}

export class CellClearRefusal extends Error {}

export function requiredCellValueMessage(kind: string): string {
  const label = kind === "boolean" ? "Yes/No" : kind === "date" ? "Date" : "Number";
  return `This ${label} column needs a value in every row.`;
}

/** Request shaping only. Requiredness/presence come from Work's projection. */
export function emptyCellEdit(slot: CellEditSlot): CellEdit | null {
  if (slot.formula) throw new CellClearRefusal(FORMULA_BAR_GUIDANCE);
  if (slot.blank) return null;
  if (slot.required) {
    if (slot.kind !== "text") throw new CellClearRefusal(requiredCellValueMessage(slot.kind));
    return slot.original === "" ? null : { target: slot.target, input: { kind: "text", value: "" } };
  }
  if (!supportsOptional(slot.kind) && slot.kind !== "auto") throw new CellClearRefusal("This column cannot be cleared here.");
  return { target: slot.target, input: { kind: "clear" } };
}

/** A retained result starts as a scalar in the bar. Only an explicit formula replaces it with a calculation. */
export function retainedValueEdit(slot: CellEditSlot, typed: string): CellEdit["input"] | string {
  if (typed === "") {
    try { return emptyCellEdit(slot)!.input; }
    catch (error) {
      if (error instanceof CellClearRefusal) return error.message;
      throw error;
    }
  }
  if (slot.kind !== "boolean") return scalarEditOf(slot.kind, typed);
  const value = parseBooleanDraft(typed);
  return value === null ? "Enter true or false for this boolean cell." : { kind: "boolean", value };
}

export function completionFor(typed: string, values: string[]): string | null {
  if (!typed || typed.startsWith("=") || !/\p{L}/u.test(typed)) return null;
  const prefix = typed.toLowerCase();
  const seen = new Set<string>();
  let match: string | null = null;
  for (const value of values) {
    const folded = value.toLowerCase();
    if (seen.has(folded)) continue;
    seen.add(folded);
    if (value.slice(0, typed.length).toLowerCase() !== prefix) continue;
    if (match !== null) return null;
    match = value;
  }
  return match !== null && match.length > typed.length ? match : null;
}
