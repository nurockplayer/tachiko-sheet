import type { FieldTarget } from "../contracts.js";
import type { FormulaCopy } from "../../public/core-kit/runtime/protocol.js";
import { cellEditSlot } from "./cell-edit-slot.js";
import { EDIT_CELLS_MAX, type CellRectangle } from "./clipboard.js";
import { FORMULA_COPY_AXES } from "./fill-down.js";
import { fieldForColumn, rowEntity, type TableColumn, type TableRow } from "./projection-access.js";

/** A deliberately copied formula cell: its source formula and the text the clipboard holds. */
export interface CopiedFormula {
  entity: string;
  field: string;
  formula: string;
  text: string;
  calculationUnavailable?: boolean;
}

export class FormulaPasteRefusal extends Error {}

/**
 * A copied formula without a value leaves empty clipboard text. Any paste that
 * reaches the ordinary value path (Paste, Paste Values, Transpose) would submit
 * it as a clear, so it is refused instead.
 */
export function valuelessFormulaPasteRefusal(copied: CopiedFormula | null, clipboardMatches: boolean): string | null {
  return copied?.calculationUnavailable && clipboardMatches ? "The copied formula has no value to paste. Nothing was pasted." : null;
}

export type FormulaPastePlan =
  | null
  | { kind: "cross-column-value"; message: string; input?: { kind: "text"; value: "" } }
  | { kind: "unchanged" }
  | { kind: "formula"; request: FormulaCopy; count: number };

/**
 * Plans a paste of the last copied formula. `null` leaves ordinary value paste
 * handling to the caller; `stored` is false while a sort or filter is active
 * to preserve the existing stored-order restriction.
 */
export function formulaPastePlan(
  rows: readonly TableRow[],
  columns: readonly TableColumn[],
  area: CellRectangle | null,
  copied: CopiedFormula,
  stored = true,
): FormulaPastePlan {
  // A copied formula without a value has empty clipboard text; every fallback to
  // ordinary paste would submit that as a clear, so refuse instead of returning null.
  const valueless = copied.calculationUnavailable;
  if (!area || area.right !== area.left) {
    if (valueless) throw new FormulaPasteRefusal("The copied formula has no value to paste. Nothing was pasted.");
    return null;
  }
  const column = columns[area.left];
  if (!column) return null;
  if (column.id !== copied.field && valueless) throw new FormulaPasteRefusal("The copied formula has no value to paste into that column. Nothing was pasted.");
  const sourceIndex = rows.findIndex(row => rowEntity(row) === copied.entity);
  const sourceRow = rows[sourceIndex];
  const sourceField = sourceRow ? fieldForColumn(sourceRow, copied.field) : null;
  // A deleted row or an edited formula leaves only the value to paste.
  if (!sourceRow || !sourceField || sourceField.formula?.source !== copied.formula) {
    if (valueless) throw new FormulaPasteRefusal("The copied formula has no value to paste. Nothing was pasted.");
    return null;
  }
  if (column.id !== copied.field) {
    return {
      kind: "cross-column-value",
      message: "Pasted the value because the formula cannot be moved to that column.",
      input: copied.text === "" ? { kind: "text", value: "" } : undefined,
    };
  }
  if (!stored) throw new FormulaPasteRefusal("Clear the sort and filter to paste a formula. Nothing was pasted.");

  const destinations: FieldTarget[] = [];
  for (let rowIndex = area.top; rowIndex <= area.bottom; rowIndex += 1) {
    if (rowIndex === sourceIndex) continue;
    const row = rows[rowIndex];
    // An editable value or an existing formula (Work projects formula cells
    // with no editable_scalar) may be replaced; Undo restores it.
    const slot = row ? cellEditSlot(row, column) : null;
    const formulaField = row ? fieldForColumn(row, column.id) : undefined;
    const target = slot?.target ?? (formulaField?.formula != null ? formulaField.target : undefined);
    if (!target) throw new FormulaPasteRefusal("The paste range includes a calculated or non-editable cell. Nothing was pasted.");
    destinations.push(target);
  }
  if (!destinations.length) return { kind: "unchanged" };
  if (destinations.length > EDIT_CELLS_MAX) throw new FormulaPasteRefusal(`The paste range exceeds the ${EDIT_CELLS_MAX.toLocaleString("en-US")}-cell limit. Nothing was pasted.`);
  return { kind: "formula", request: { source: sourceField.target, destinations, ...FORMULA_COPY_AXES }, count: destinations.length };
}
